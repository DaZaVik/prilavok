from datetime import date

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError
from app.modules.catalog.models import Product
from app.modules.inventory.models import DailyStock


async def lock_stock(db: AsyncSession, products: list[Product], pickup_date: date) -> list[DailyStock]:
    """The caller already holds product row locks in product ID order."""
    if not products:
        return []
    await db.execute(insert(DailyStock).values([
        {"product_id": product.id, "date": pickup_date, "daily_limit": product.default_daily_limit}
        for product in products
    ]).on_conflict_do_nothing(constraint="uq_daily_stock_product_date"))
    return list(await db.scalars(
        select(DailyStock).where(DailyStock.date == pickup_date,
                                 DailyStock.product_id.in_([product.id for product in products]))
        .order_by(DailyStock.product_id).with_for_update().execution_options(populate_existing=True)
    ))


def reserve(stock: DailyStock, quantity: int) -> None:
    available = stock.daily_limit - stock.reserved_quantity - stock.sold_quantity
    if stock.is_closed:
        raise DomainError(409, "SALES_CLOSED", "Sales closed for this date", product_id=str(stock.product_id))
    if available < quantity:
        raise DomainError(409, "INSUFFICIENT_STOCK", "Insufficient stock for this date",
                          product_id=str(stock.product_id), available_quantity=available,
                          requested_quantity=quantity)
    stock.reserved_quantity += quantity
