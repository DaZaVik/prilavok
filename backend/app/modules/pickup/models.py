from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Entity


class PickupToken(Entity, Base):
    __tablename__ = "pickup_tokens"

    order_id: Mapped[UUID] = mapped_column(ForeignKey("orders.id"), unique=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    encrypted_code: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
