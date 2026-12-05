from datetime import date
from decimal import Decimal
from uuid import UUID

from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError
from app.core.schema import Page
from app.modules.catalog.models import Product
from app.modules.catalog.schemas import AvailableProduct
from app.modules.inventory.models import DailyStock
from app.modules.shops.service import get_shop, shop_today


async def get_product(db: AsyncSession, shop_id: UUID, product_id: UUID, *, lock: bool = False) -> Product:
    stmt = select(Product).where(Product.id == product_id, Product.shop_id == shop_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    product = await db.scalar(stmt)
    if product is None:
        raise DomainError(404, "PRODUCT_NOT_FOUND", "Product not found", product_id=str(product_id))
    return product


async def get_available_products(
    db: AsyncSession, shop_id: UUID, pickup_date: date | None = None,
    max_price: Decimal | None = None, people_count: int | None = None, search: str | None = None,
    *, category: str | None = None, available_only: bool = True, limit: int = 50, offset: int = 0,
) -> Page[AvailableProduct]:
    shop = await get_shop(db, shop_id, active=True)
    today = shop_today(shop)
    pickup_date = pickup_date or today
    if pickup_date < today:
        raise DomainError(400, "INVALID_PICKUP_DATE", "Pickup date is in the past")
    availability = case(
        (DailyStock.is_closed, 0),
        else_=func.coalesce(
            DailyStock.daily_limit - DailyStock.reserved_quantity - DailyStock.sold_quantity,
            Product.default_daily_limit,
        ),
    )
    stmt = (
        select(Product, availability.label("available"))
        .outerjoin(DailyStock, and_(DailyStock.product_id == Product.id, DailyStock.date == pickup_date))
        .where(Product.shop_id == shop_id, Product.is_active)
    )
    if available_only:
        stmt = stmt.where(availability > 0)
    if search:
        pattern = "%" + search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        stmt = stmt.where(or_(Product.name.ilike(pattern), Product.description.ilike(pattern),
                              Product.sku.ilike(pattern)))
    if category is not None:
        stmt = stmt.where(Product.category == category)
    if max_price is not None:
        stmt = stmt.where(Product.price <= max_price)
    if people_count is not None:
        stmt = stmt.where(Product.people_count >= people_count)
    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = await db.execute(stmt.order_by(Product.name, Product.id).limit(limit).offset(offset))
    return Page(items=[
        AvailableProduct.model_validate({
            **{name: getattr(product, name) for name in Product.__table__.columns.keys()},
            "available_quantity": available, "is_available": available > 0,
        })
        for product, available in rows
    ], total=total or 0)


async def flush_product(db: AsyncSession) -> None:
    try:
        await db.flush()
    except IntegrityError as error:
        if getattr(error.orig, "sqlstate", None) == "23505":
            raise DomainError(409, "SKU_ALREADY_EXISTS", "SKU already exists in this shop") from None
        raise
