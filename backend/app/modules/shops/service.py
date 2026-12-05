from datetime import datetime
import re
import unicodedata
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError
from app.modules.shops.models import Shop

CYRILLIC = dict(zip("абвгдеёжзийклмнопрстуфхцчшщъыьэюя",
                    "a b v g d e yo zh z i y k l m n o p r s t u f h c ch sh sch - y - e yu ya".split()))


def make_slug(name: str) -> str:
    latin = "".join(CYRILLIC.get(char, char) for char in name.lower())
    latin = unicodedata.normalize("NFKD", latin).encode("ascii", "ignore").decode()
    base = re.sub(r"[^a-z0-9]+", "-", latin)[:75].strip("-")
    return f"{base or 'shop'}-{uuid4().hex[:12]}"


async def get_shop(db: AsyncSession, shop_id: UUID, *, owner_id: UUID | None = None,
                   active: bool = False, lock: bool = False) -> Shop:
    stmt = select(Shop).where(Shop.id == shop_id)
    if owner_id is not None:
        stmt = stmt.where(Shop.owner_id == owner_id)
    if lock:
        stmt = stmt.with_for_update(read=True).execution_options(populate_existing=True)
    shop = await db.scalar(stmt)
    if shop is None:
        raise DomainError(404, "SHOP_NOT_FOUND", "Shop not found")
    if active and not shop.is_active:
        raise DomainError(409, "SHOP_INACTIVE", "Shop is inactive")
    return shop


async def get_shop_by_slug(db: AsyncSession, slug: str) -> Shop:
    shop = await db.scalar(select(Shop).where(Shop.slug == slug, Shop.is_active))
    if shop is None:
        raise DomainError(404, "SHOP_NOT_FOUND", "Shop not found")
    return shop


def shop_today(shop: Shop):
    return datetime.now(ZoneInfo(shop.timezone)).date()
