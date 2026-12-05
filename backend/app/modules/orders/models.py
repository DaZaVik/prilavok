from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, Enum, ForeignKey, Index, Numeric, Sequence, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, Entity, Timestamped


class OrderSource(StrEnum):
    MAX = "max"
    MCP = "mcp"


class OrderStatus(StrEnum):
    AWAITING_PAYMENT = "awaiting_payment"
    PAID = "paid"
    ACCEPTED = "accepted"
    READY = "ready"
    COMPLETED = "completed"
    CANCELLED = "cancelled"
    EXPIRED = "expired"


def enum_column(enum: type[StrEnum], name: str):
    return Enum(enum, name=name, native_enum=False, create_constraint=True,
                values_callable=lambda members: [member.value for member in members])


order_numbers = Sequence("order_numbers", start=1000, metadata=Base.metadata)


class Order(Entity, Timestamped, Base):
    __tablename__ = "orders"
    __table_args__ = (
        UniqueConstraint("shop_id", "source", "customer_external_id", "idempotency_key", name="uq_order_checkout"),
        Index("ix_order_shop_pickup_date", "shop_id", "pickup_date"),
        Index("ix_order_shop_created_at", "shop_id", "created_at"),
        Index("ix_order_shop_paid_at", "shop_id", "paid_at"),
        Index("ix_order_status_expiry", "status", "reservation_expires_at"),
        CheckConstraint("total_amount > 0 AND currency = 'RUB'", name="ck_order_amount"),
    )

    order_number: Mapped[str] = mapped_column(String(32), unique=True)
    shop_id: Mapped[UUID] = mapped_column(ForeignKey("shops.id"))
    customer_external_id: Mapped[str] = mapped_column(String(255))
    customer_name: Mapped[str | None] = mapped_column(String(200))
    source: Mapped[OrderSource] = mapped_column(enum_column(OrderSource, "order_source"))
    status: Mapped[OrderStatus] = mapped_column(enum_column(OrderStatus, "order_status"))
    pickup_date: Mapped[date]
    total_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    currency: Mapped[str] = mapped_column(String(3), default="RUB")
    reservation_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    idempotency_key: Mapped[str] = mapped_column(String(255))
    request_hash: Mapped[str] = mapped_column(String(64))
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    items: Mapped[list["OrderItem"]] = relationship(lazy="raise", order_by="OrderItem.product_id")


class OrderItem(Entity, Base):
    __tablename__ = "order_items"
    __table_args__ = (
        UniqueConstraint("order_id", "product_id", name="uq_order_item_product"),
        CheckConstraint("quantity > 0 AND unit_price > 0 AND subtotal = unit_price * quantity",
                        name="ck_order_item_amount"),
    )

    order_id: Mapped[UUID] = mapped_column(ForeignKey("orders.id"))
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    product_name: Mapped[str] = mapped_column(String(200))
    quantity: Mapped[int]
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    subtotal: Mapped[Decimal] = mapped_column(Numeric(12, 2))
