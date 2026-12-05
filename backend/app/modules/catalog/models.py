from decimal import Decimal
from uuid import UUID

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Numeric, String, Text, UniqueConstraint, true
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Entity, Timestamped


class Product(Entity, Timestamped, Base):
    __tablename__ = "products"
    __table_args__ = (
        UniqueConstraint("shop_id", "sku", name="uq_product_shop_sku"),
        CheckConstraint("price > 0 AND currency = 'RUB'", name="ck_product_price"),
        CheckConstraint("default_daily_limit >= 0 AND (people_count IS NULL OR people_count > 0)", name="ck_product_limits"),
    )

    shop_id: Mapped[UUID] = mapped_column(ForeignKey("shops.id"))
    sku: Mapped[str] = mapped_column(String(255))
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, server_default="")
    category: Mapped[str | None] = mapped_column(String(200))
    price: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    currency: Mapped[str] = mapped_column(String(3), server_default="RUB")
    people_count: Mapped[int | None]
    default_daily_limit: Mapped[int]
    image_url: Mapped[str | None] = mapped_column(String(2048))
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=true())
