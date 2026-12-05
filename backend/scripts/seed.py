"""Seed two demo shops in a development database."""

import asyncio
from datetime import timedelta
import os

from argon2 import PasswordHasher
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import Settings
from app.modules.auth.models import User
from app.modules.catalog.importer import import_products
from app.modules.catalog.models import Product
from app.modules.catalog.schemas import ProductCreate
from app.modules.inventory.service import lock_stock
from app.modules.orders.schemas import Checkout, CheckoutItem
from app.modules.orders.service import create_order
from app.modules.shops.models import Shop
from app.modules.shops.service import shop_today

SHOPS = (
    ("demo-french-bakery", "Французская пекарня", (
        ("Французский завтрак", 1790, 6), ("Сладкая компания", 1950, 6),
        ("Семейный набор", 2490, 8), ("Классический круассан", 180, 1),
        ("Шоколадный круассан", 230, 1), ("Набор мини-десертов", 1490, 6),
    )),
    ("demo-sweet-house", "Сладкий дом", (
        ("Ягодный чизкейк", 2200, 8), ("Лимонная тарталетка", 260, 1),
        ("Шоколадный брауни", 310, 1), ("Набор эклеров", 1300, 5),
        ("Медовик", 1800, 6), ("Яблочная галета", 1150, 4),
    )),
)


async def main():
    config = Settings()
    if config.app_env != "development":
        raise SystemExit("Demo data requires APP_ENV=development")
    password = os.environ.get("DEMO_OWNER_PASSWORD", "")
    if len(password) < 12:
        raise SystemExit("Set DEMO_OWNER_PASSWORD with at least 12 characters")
    password_hash = PasswordHasher().hash(password)
    engine = create_async_engine(config.database_url, hide_parameters=True)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    try:
        for index, (slug, name, menu) in enumerate(SHOPS, start=1):
            email = f"demo-owner-{index}@example.com"
            async with sessions.begin() as db:
                owner = await db.scalar(select(User).where(User.email == email))
                if owner is None:
                    owner = User(email=email, full_name="Демо-владелец", password_hash=password_hash)
                    db.add(owner)
                    await db.flush()
                shop = await db.scalar(select(Shop).where(Shop.slug == slug))
                if shop is None:
                    shop = Shop(owner_id=owner.id, slug=slug, name=name,
                                description="Демонстрационный магазин",
                                pickup_address="Москва, демонстрационный адрес",
                                timezone=config.default_timezone)
                    db.add(shop)
                    await db.flush()
                elif shop.owner_id != owner.id:
                    raise RuntimeError(f"Demo slug already belongs to another owner: {slug}")
                await import_products(db, shop.id, [
                    ProductCreate(sku=f"DEMO-{number:03}", name=product_name, price=price,
                                  people_count=people, default_daily_limit=20)
                    for number, (product_name, price, people) in enumerate(menu, start=1)
                ])
                products = list(await db.scalars(select(Product).where(
                    Product.shop_id == shop.id, Product.sku.in_([f"DEMO-{n:03}" for n in range(1, len(menu) + 1)])
                ).order_by(Product.id).with_for_update()))
                day = shop_today(shop) + timedelta(days=1)
                await lock_stock(db, products, day)
                await lock_stock(db, products, day + timedelta(days=1))
                for sequence, product in enumerate(products[:2], start=1):
                    await create_order(db, shop.id, Checkout(
                        customer_external_id=f"demo-buyer-{sequence}", customer_name="Демо-покупатель",
                        source="max", pickup_date=day, items=[CheckoutItem(product_id=product.id, quantity=1)],
                        idempotency_key=f"demo-{day.isoformat()}",
                    ), expire_minutes=config.reservation_expire_minutes)
            print(f"{email} — {slug}")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
