from datetime import date
from uuid import UUID

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, UniqueConstraint, false
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Entity, Timestamped


class DailyStock(Entity, Timestamped, Base):
    __tablename__ = "daily_stock"
    __table_args__ = (
        UniqueConstraint("product_id", "date", name="uq_daily_stock_product_date"),
        CheckConstraint(
            "daily_limit >= 0 AND reserved_quantity >= 0 AND sold_quantity >= 0 "
            "AND daily_limit >= reserved_quantity + sold_quantity",
            name="ck_daily_stock_quantities",
        ),
    )

    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"))
    date: Mapped[date]
    daily_limit: Mapped[int]
    reserved_quantity: Mapped[int] = mapped_column(server_default="0")
    sold_quantity: Mapped[int] = mapped_column(server_default="0")
    is_closed: Mapped[bool] = mapped_column(Boolean, server_default=false())
