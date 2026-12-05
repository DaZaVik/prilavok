from datetime import date
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter
from sqlalchemy import func, select

from app.core.dependencies import DB
from app.core.schema import Amount, Output
from app.modules.auth.router import Owner
from app.modules.orders.models import Order, OrderStatus
from app.modules.orders.service import shop_date_bounds
from app.modules.shops.service import get_shop

router = APIRouter(tags=["analytics"])


class Stats(Output):
    paid_orders_count: int
    revenue: Amount
    average_order_amount: Amount
    ready_orders_count: int
    completed_orders_count: int


@router.get("/shops/{shop_id}/stats")
async def stats(shop_id: UUID, db: DB, owner: Owner, date_from: date | None = None,
                date_to: date | None = None) -> Stats:
    shop = await get_shop(db, shop_id, owner_id=owner.id)
    lower, upper = shop_date_bounds(date_from, date_to, shop.timezone)
    stmt = select(
        func.count(), func.sum(Order.total_amount), func.avg(Order.total_amount),
        func.count().filter(Order.status == OrderStatus.READY),
        func.count().filter(Order.status == OrderStatus.COMPLETED),
    ).where(Order.shop_id == shop_id, Order.paid_at.is_not(None))
    if lower is not None:
        stmt = stmt.where(Order.paid_at >= lower)
    if upper is not None:
        stmt = stmt.where(Order.paid_at < upper)
    paid, revenue, average, ready, completed = (await db.execute(stmt)).one()
    return Stats(paid_orders_count=paid, revenue=revenue or Decimal(0), average_order_amount=average or Decimal(0),
                 ready_orders_count=ready, completed_orders_count=completed)
