from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.core.dependencies import Config, DB, internal_access
from app.core.schema import Identifier, Page
from app.modules.auth.router import Owner
from app.modules.orders.models import Order, OrderSource, OrderStatus
from app.modules.orders.schemas import Checkout, InternalOrderView, OrderView, PickupRequest, StatusChange
from app.modules.orders.service import change_status, create_order, get_customer_order, get_order, shop_date_bounds
from app.modules.pickup.service import complete_pickup, read_code
from app.modules.shops.service import get_shop

router = APIRouter(prefix="/shops/{shop_id}/orders", tags=["orders"])
internal = APIRouter(prefix="/internal/shops/{shop_id}/orders", dependencies=[Depends(internal_access)],
                     tags=["checkout"])


@internal.post("", status_code=201)
async def checkout(shop_id: UUID, data: Checkout, db: DB, config: Config) -> OrderView:
    order = await create_order(db, shop_id, data, expire_minutes=config.reservation_expire_minutes)
    await db.commit()
    return OrderView.model_validate(order)


@internal.get("/{order_id}")
async def internal_order(
    shop_id: UUID, order_id: UUID, db: DB, config: Config, response: Response,
    source: Annotated[OrderSource, Header(alias="X-Order-Source")],
    customer_external_id: Annotated[Identifier, Header(alias="X-Customer-External-Id")],
) -> InternalOrderView:
    order = await get_customer_order(db, shop_id, order_id, source=source, customer_external_id=customer_external_id)
    response.headers["Cache-Control"] = "no-store"
    return InternalOrderView(
        **OrderView.model_validate(order).model_dump(),
        pickup_code=await read_code(db, order.id, config.cipher()),
    )


@router.get("")
async def list_orders(
    shop_id: UUID, db: DB, owner: Owner, status: OrderStatus | None = None, pickup_date: date | None = None,
    date_from: date | None = None, date_to: date | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50, offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[OrderView]:
    shop = await get_shop(db, shop_id, owner_id=owner.id)
    stmt = select(Order).where(Order.shop_id == shop_id)
    if status is not None:
        stmt = stmt.where(Order.status == status)
    if pickup_date is not None:
        stmt = stmt.where(Order.pickup_date == pickup_date)
    lower, upper = shop_date_bounds(date_from, date_to, shop.timezone)
    if lower is not None:
        stmt = stmt.where(Order.created_at >= lower)
    if upper is not None:
        stmt = stmt.where(Order.created_at < upper)
    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    orders = await db.scalars(stmt.options(selectinload(Order.items))
                             .order_by(Order.created_at.desc(), Order.id).offset(offset).limit(limit))
    return Page(items=[OrderView.model_validate(order) for order in orders], total=total or 0)


@router.get("/{order_id}")
async def owner_order(shop_id: UUID, order_id: UUID, db: DB, owner: Owner) -> OrderView:
    await get_shop(db, shop_id, owner_id=owner.id)
    return OrderView.model_validate(await get_order(db, shop_id, order_id))


@router.patch("/{order_id}/status")
async def update_status(shop_id: UUID, order_id: UUID, data: StatusChange, db: DB, owner: Owner) -> OrderView:
    await get_shop(db, shop_id, owner_id=owner.id)
    order = await get_order(db, shop_id, order_id, lock=True)
    await change_status(db, order, OrderStatus(data.status))
    await db.commit()
    return OrderView.model_validate(order)


@router.post("/{order_id}/pickup")
async def pickup(shop_id: UUID, order_id: UUID, data: PickupRequest, db: DB, owner: Owner) -> OrderView:
    await get_shop(db, shop_id, owner_id=owner.id)
    order = await get_order(db, shop_id, order_id, lock=True)
    await complete_pickup(db, order, data.code)
    await db.commit()
    return OrderView.model_validate(order)
