from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from uuid import UUID

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Numeric, String, Text, true
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Entity, Timestamped
from app.modules.orders.models import enum_column


class PaymentStatus(StrEnum):
    CREATING = "creating"
    PENDING = "pending"
    WAITING_FOR_CAPTURE = "waiting_for_capture"
    SUCCEEDED = "succeeded"
    CANCELED = "canceled"
    UNKNOWN = "unknown"


class Payment(Entity, Timestamped, Base):
    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint("amount > 0 AND currency = 'RUB'", name="ck_payment_amount"),
        CheckConstraint("status <> 'succeeded' OR (paid_at IS NOT NULL AND external_payment_id IS NOT NULL)",
                        name="ck_payment_succeeded"),
    )

    order_id: Mapped[UUID] = mapped_column(ForeignKey("orders.id"), unique=True)
    external_payment_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    idempotency_key: Mapped[str] = mapped_column(String(64), unique=True)
    status: Mapped[PaymentStatus] = mapped_column(enum_column(PaymentStatus, "payment_status"))
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    currency: Mapped[str] = mapped_column(String(3))
    confirmation_url: Mapped[str | None] = mapped_column(Text)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PaymentConfig(Entity, Timestamped, Base):
    __tablename__ = "payment_configs"

    shop_id: Mapped[UUID] = mapped_column(ForeignKey("shops.id"), unique=True)
    encrypted_mcp_token: Mapped[str] = mapped_column(Text)
    is_connected: Mapped[bool] = mapped_column(Boolean, server_default=true())
