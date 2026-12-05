from typing import Annotated
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from uuid import UUID

from fastapi import APIRouter
from pydantic import Field, StringConstraints, field_validator, model_validator
from sqlalchemy import select

from app.core.config import Settings
from app.core.dependencies import Config, DB
from app.core.schema import Input, Name, Output
from app.modules.auth.router import Owner
from app.modules.shops.models import Shop
from app.modules.shops.service import get_shop, get_shop_by_slug, make_slug

router = APIRouter(tags=["shops"])
Address = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class ShopPatch(Input):
    name: Name | None = None
    description: str | None = Field(default=None, max_length=10000)
    pickup_address: Address | None = None
    timezone: str | None = Field(default=None, max_length=100)
    is_active: bool | None = None

    @field_validator("timezone")
    @classmethod
    def check_timezone(cls, value: str | None):
        return Settings.validate_timezone(value) if value is not None else None

    @model_validator(mode="after")
    def reject_clear(self):
        for field in self.model_fields_set - {"description"}:
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


class ShopCreate(ShopPatch):
    name: Name
    pickup_address: Address


class ShopView(Output):
    id: UUID
    name: str
    slug: str
    description: str | None
    pickup_address: str
    timezone: str
    is_active: bool
    bot_url: str | None = None
    mcp_url: str | None = None


def render_shop(shop: Shop, config: Settings) -> ShopView:
    view = ShopView.model_validate(shop)
    if config.max_bot_url:
        url = urlsplit(config.max_bot_url)
        query = dict(parse_qsl(url.query))
        query["start"] = shop.slug
        view.bot_url = urlunsplit(url._replace(query=urlencode(query)))
    if config.mcp_base_url:
        view.mcp_url = f"{config.mcp_base_url.rstrip('/')}/{shop.slug}"
    return view


@router.post("/shops", status_code=201)
async def create_shop(data: ShopCreate, db: DB, config: Config, owner: Owner) -> ShopView:
    values = data.model_dump(exclude_unset=True)
    values.setdefault("timezone", config.default_timezone)
    shop = Shop(**values, owner_id=owner.id, slug=make_slug(data.name))
    db.add(shop)
    await db.flush()
    view = render_shop(shop, config)
    await db.commit()
    return view


@router.get("/shops")
async def list_shops(db: DB, config: Config, owner: Owner) -> list[ShopView]:
    shops = await db.scalars(select(Shop).where(Shop.owner_id == owner.id).order_by(Shop.created_at, Shop.id))
    return [render_shop(shop, config) for shop in shops]


@router.get("/shops/{shop_id}")
async def read_shop(shop_id: UUID, db: DB, config: Config, owner: Owner) -> ShopView:
    return render_shop(await get_shop(db, shop_id, owner_id=owner.id), config)


@router.patch("/shops/{shop_id}")
async def update_shop(shop_id: UUID, data: ShopPatch, db: DB, config: Config, owner: Owner) -> ShopView:
    shop = await get_shop(db, shop_id, owner_id=owner.id)
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(shop, field, value)
    await db.commit()
    return render_shop(shop, config)


@router.get("/public/shops/{slug}")
async def public_shop(slug: str, db: DB, config: Config) -> ShopView:
    return render_shop(await get_shop_by_slug(db, slug), config)
