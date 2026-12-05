from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, File, Query, UploadFile
from sqlalchemy import func, select
from starlette.concurrency import run_in_threadpool

from app.core.dependencies import DB
from app.core.schema import Money, Page
from app.modules.auth.router import Owner
from app.modules.catalog.importer import MAX_BYTES, import_products, parse_catalog
from app.modules.catalog.models import Product
from app.modules.catalog.schemas import AvailableProduct, ImportResult, People, ProductCreate, ProductPatch, ProductView
from app.modules.catalog.service import flush_product, get_available_products, get_product
from app.modules.shops.service import get_shop, get_shop_by_slug

router = APIRouter(tags=["catalog"])
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0)]
Search = Annotated[str | None, Query(max_length=200)]


@router.get("/public/shops/{slug}/products")
async def public_products(
    slug: str, db: DB, pickup_date: Annotated[date | None, Query(alias="date")] = None,
    search: Search = None, category: Search = None, max_price: Money | None = None,
    people_count: People | None = None, available_only: bool = True,
    limit: Limit = 50, offset: Offset = 0,
) -> Page[AvailableProduct]:
    shop = await get_shop_by_slug(db, slug)
    return await get_available_products(
        db, shop.id, pickup_date, max_price, people_count, search,
        category=category, available_only=available_only, limit=limit, offset=offset,
    )


@router.get("/shops/{shop_id}/products")
async def list_products(shop_id: UUID, db: DB, owner: Owner, limit: Limit = 50,
                        offset: Offset = 0) -> Page[ProductView]:
    await get_shop(db, shop_id, owner_id=owner.id)
    stmt = select(Product).where(Product.shop_id == shop_id)
    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    products = await db.scalars(stmt.order_by(Product.name, Product.id).limit(limit).offset(offset))
    return Page(items=[ProductView.model_validate(product) for product in products], total=total or 0)


@router.post("/shops/{shop_id}/products", status_code=201)
async def create_product(shop_id: UUID, data: ProductCreate, db: DB, owner: Owner) -> ProductView:
    await get_shop(db, shop_id, owner_id=owner.id)
    product = Product(shop_id=shop_id, **data.model_dump())
    db.add(product)
    await flush_product(db)
    await db.commit()
    return ProductView.model_validate(product)


@router.post("/shops/{shop_id}/products/import")
async def upload_catalog(shop_id: UUID, db: DB, owner: Owner,
                         file: Annotated[UploadFile, File()]) -> ImportResult:
    await get_shop(db, shop_id, owner_id=owner.id)
    products = await run_in_threadpool(parse_catalog, await file.read(MAX_BYTES + 1), file.filename or "")
    result = await import_products(db, shop_id, products)
    await db.commit()
    return result


@router.get("/shops/{shop_id}/products/{product_id}")
async def read_product(shop_id: UUID, product_id: UUID, db: DB, owner: Owner) -> ProductView:
    await get_shop(db, shop_id, owner_id=owner.id)
    return ProductView.model_validate(await get_product(db, shop_id, product_id))


@router.patch("/shops/{shop_id}/products/{product_id}")
async def edit_product(shop_id: UUID, product_id: UUID, data: ProductPatch, db: DB, owner: Owner) -> ProductView:
    await get_shop(db, shop_id, owner_id=owner.id)
    product = await get_product(db, shop_id, product_id, lock=True)
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(product, field, value)
    await flush_product(db)
    await db.commit()
    return ProductView.model_validate(product)


@router.delete("/shops/{shop_id}/products/{product_id}", status_code=204)
async def deactivate_product(shop_id: UUID, product_id: UUID, db: DB, owner: Owner) -> None:
    await get_shop(db, shop_id, owner_id=owner.id)
    product = await get_product(db, shop_id, product_id, lock=True)
    product.is_active = False
    await db.commit()
