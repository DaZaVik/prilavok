from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query
from pydantic import model_validator
from sqlalchemy import and_, func, select

from app.core.dependencies import DB
from app.core.errors import DomainError
from app.core.schema import Input, Output, Page, Quantity
from app.modules.auth.router import Owner
from app.modules.catalog.models import Product
from app.modules.catalog.service import get_product
from app.modules.inventory.models import DailyStock
from app.modules.inventory.service import lock_stock
from app.modules.shops.service import get_shop, shop_today

router = APIRouter(prefix="/shops/{shop_id}/inventory", tags=["inventory"])


class StockPatch(Input):
    date: date
    daily_limit: Quantity | None = None
    is_closed: bool | None = None

    @model_validator(mode="after")
    def validate_changes(self):
        edits = self.model_fields_set - {"date"}
        if not edits or any(getattr(self, field) is None for field in edits):
            raise ValueError("Provide a daily limit or is_closed")
        return self


class StockView(Output):
    product_id: UUID
    date: date
    daily_limit: int
    reserved_quantity: int
    sold_quantity: int
    is_closed: bool
    available_quantity: int


def render_stock(product: Product, day: date, stock: DailyStock | None) -> StockView:
    if stock is None:
        return StockView(product_id=product.id, date=day, daily_limit=product.default_daily_limit,
                         reserved_quantity=0, sold_quantity=0, is_closed=False,
                         available_quantity=product.default_daily_limit)
    return StockView(product_id=product.id, date=day, daily_limit=stock.daily_limit,
                     reserved_quantity=stock.reserved_quantity, sold_quantity=stock.sold_quantity,
                     is_closed=stock.is_closed, available_quantity=0 if stock.is_closed else
                     stock.daily_limit - stock.reserved_quantity - stock.sold_quantity)


@router.get("")
async def list_inventory(
    shop_id: UUID, db: DB, owner: Owner, day: Annotated[date, Query(alias="date")],
    limit: Annotated[int, Query(ge=1, le=100)] = 50, offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[StockView]:
    await get_shop(db, shop_id, owner_id=owner.id)
    total = await db.scalar(select(func.count()).select_from(Product).where(Product.shop_id == shop_id))
    rows = await db.execute(select(Product, DailyStock).outerjoin(
        DailyStock, and_(DailyStock.product_id == Product.id, DailyStock.date == day)
    ).where(Product.shop_id == shop_id).order_by(Product.name, Product.id).limit(limit).offset(offset))
    return Page(items=[render_stock(product, day, stock) for product, stock in rows], total=total or 0)


@router.patch("/{product_id}")
async def update_inventory(shop_id: UUID, product_id: UUID, data: StockPatch,
                           db: DB, owner: Owner) -> StockView:
    shop = await get_shop(db, shop_id, owner_id=owner.id, lock=True)
    if data.date < shop_today(shop):
        raise DomainError(400, "INVALID_PICKUP_DATE", "Pickup date is in the past")
    product = await get_product(db, shop_id, product_id, lock=True)
    stock, = await lock_stock(db, [product], data.date)
    if data.daily_limit is not None:
        if data.daily_limit < stock.reserved_quantity + stock.sold_quantity:
            raise DomainError(409, "LIMIT_BELOW_COMMITMENTS", "Daily limit is below reserved and sold quantity")
        stock.daily_limit = data.daily_limit
    if data.is_closed is not None:
        stock.is_closed = data.is_closed
    await db.commit()
    return render_stock(product, data.date, stock)
