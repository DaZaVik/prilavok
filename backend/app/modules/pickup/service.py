from datetime import UTC, datetime
from hashlib import sha256
from hmac import compare_digest
from secrets import token_urlsafe
from uuid import UUID

from cryptography.fernet import Fernet
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError
from app.modules.orders.models import Order, OrderStatus
from app.modules.pickup.models import PickupToken


async def get_token(db: AsyncSession, order_id: UUID) -> PickupToken | None:
    return await db.scalar(select(PickupToken).where(PickupToken.order_id == order_id).execution_options(populate_existing=True))


def issue_token(db: AsyncSession, order_id: UUID, cipher: Fernet) -> str:
    code = token_urlsafe(24)
    db.add(PickupToken(order_id=order_id, code_hash=sha256(code.encode()).hexdigest(),
                       encrypted_code=cipher.encrypt(code.encode()).decode()))
    return code


async def read_code(db: AsyncSession, order_id: UUID, cipher: Fernet) -> str | None:
    token = await get_token(db, order_id)
    if token is not None and token.used_at is None and token.encrypted_code:
        return cipher.decrypt(token.encrypted_code.encode()).decode()
    return None


async def complete_pickup(db: AsyncSession, order: Order, code: str) -> None:
    # The caller locks the order before accessing the pickup token.
    token = await get_token(db, order.id)
    if token is not None and token.used_at is not None:
        raise DomainError(409, "PICKUP_CODE_ALREADY_USED", "Pickup code was already used")
    if order.status != OrderStatus.READY or order.paid_at is None:
        raise DomainError(409, "INVALID_ORDER_STATUS", "Order must be paid and ready")
    if token is None or not compare_digest(token.code_hash, sha256(code.encode()).hexdigest()):
        raise DomainError(400, "INVALID_PICKUP_CODE", "Invalid pickup code")
    now = datetime.now(UTC)
    token.used_at = now
    token.encrypted_code = None
    order.status = OrderStatus.COMPLETED
    order.completed_at = now
