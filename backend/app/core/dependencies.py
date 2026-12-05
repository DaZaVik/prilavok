from hmac import compare_digest
from typing import Annotated

from fastapi import Depends, Request, Security
from fastapi.security import APIKeyHeader
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import DomainError


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


Config = Annotated[Settings, Depends(get_settings)]


async def get_session(request: Request):
    async with request.app.state.sessions() as session:
        yield session


DB = Annotated[AsyncSession, Depends(get_session)]


def require_key(actual: str | None, expected: str) -> None:
    if actual is None or not compare_digest(actual.encode(), expected.encode()):
        raise DomainError(401, "INVALID_SERVICE_KEY", "Service authentication required")


def internal_access(
    config: Config,
    key: Annotated[str | None, Security(APIKeyHeader(name="X-Internal-API-Key", scheme_name="CheckoutKey", auto_error=False))],
):
    require_key(key, config.internal_api_key.get_secret_value())
