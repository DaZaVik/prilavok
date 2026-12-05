from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import UUID

import jwt
from anyio import CapacityLimiter, to_thread
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, Depends, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import EmailStr, StringConstraints
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.core.dependencies import Config, DB
from app.core.errors import DomainError
from app.core.schema import Input, Name, Output
from app.modules.auth.models import User

router = APIRouter(prefix="/auth", tags=["auth"])
hasher = PasswordHasher()
password_workers = CapacityLimiter(4)
dummy_hash = hasher.hash("dummy-password-for-nonexistent-account")


class Credentials(Input):
    email: EmailStr
    password: Annotated[str, StringConstraints(min_length=8, max_length=128)]


class Registration(Credentials):
    full_name: Name


class Token(Output):
    access_token: str
    token_type: str = "bearer"


class Profile(Output):
    id: UUID
    email: EmailStr
    full_name: str
    is_active: bool


def issue_token(user_id: UUID, config: Config) -> Token:
    now = datetime.now(UTC)
    return Token(access_token=jwt.encode(
        {"sub": str(user_id), "iat": now,
         "exp": now + timedelta(minutes=config.access_token_expire_minutes)},
        config.jwt_secret_key.get_secret_value(),
        algorithm=config.jwt_algorithm,
    ))


async def current_user(
    db: DB,
    config: Config,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Security(HTTPBearer(auto_error=False))],
) -> User:
    error = DomainError(401, "INVALID_AUTHORIZATION", "Valid bearer token required")
    if credentials is None:
        raise error
    try:
        payload = jwt.decode(credentials.credentials, config.jwt_secret_key.get_secret_value(),
                             algorithms=[config.jwt_algorithm], options={"require": ["sub", "exp"]})
        user_id = UUID(payload["sub"])
    except (jwt.InvalidTokenError, ValueError):
        raise error from None
    user = await db.get(User, user_id)
    if user is None or not user.is_active:
        raise error
    return user


Owner = Annotated[User, Depends(current_user)]


@router.post("/register", status_code=201)
async def register(data: Registration, db: DB, config: Config) -> Token:
    password_hash = await to_thread.run_sync(hasher.hash, data.password, limiter=password_workers)
    stmt = insert(User).values(email=data.email.lower(), password_hash=password_hash,
                               full_name=data.full_name).on_conflict_do_nothing(index_elements=[User.email])
    user_id = await db.scalar(stmt.returning(User.id))
    if user_id is None:
        raise DomainError(409, "EMAIL_ALREADY_EXISTS", "Email already registered")
    await db.commit()
    return issue_token(user_id, config)


@router.post("/login")
async def login(data: Credentials, db: DB, config: Config) -> Token:
    user = await db.scalar(select(User).where(User.email == data.email.lower()))
    password_hash = user.password_hash if user else dummy_hash
    user_id = user.id if user and user.is_active else None
    await db.rollback()
    try:
        await to_thread.run_sync(hasher.verify, password_hash, data.password, limiter=password_workers)
    except VerificationError:
        raise DomainError(401, "INVALID_CREDENTIALS", "Invalid email or password") from None
    if user_id is None:
        raise DomainError(401, "INVALID_CREDENTIALS", "Invalid email or password")
    return issue_token(user_id, config)


@router.get("/me")
async def me(owner: Owner) -> Profile:
    return Profile.model_validate(owner)
