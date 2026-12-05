from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, model_validator

from app.core.schema import Amount, Identifier, Input, Money, Name, Output, Quantity

People = Annotated[int, Field(gt=0, le=2_147_483_647)]


class ProductPatch(Input):
    sku: Identifier | None = None
    name: Name | None = None
    description: str | None = Field(default=None, max_length=10000)
    category: Name | None = None
    price: Money | None = None
    currency: Literal["RUB"] | None = None
    people_count: People | None = None
    default_daily_limit: Quantity | None = None
    image_url: str | None = Field(default=None, max_length=2048)
    is_active: bool | None = None

    @model_validator(mode="after")
    def reject_clear(self):
        for field in self.model_fields_set - {"category", "people_count", "image_url"}:
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


class ProductCreate(ProductPatch):
    sku: Identifier
    name: Name
    price: Money
    default_daily_limit: Quantity
    description: str = Field(default="", max_length=10000)
    currency: Literal["RUB"] = "RUB"
    is_active: bool = True


class ProductView(Output):
    id: UUID
    shop_id: UUID
    sku: str
    name: str
    description: str
    category: str | None
    price: Amount
    currency: str
    people_count: int | None
    default_daily_limit: int
    image_url: str | None
    is_active: bool


class AvailableProduct(ProductView):
    available_quantity: int
    is_available: bool


class ImportResult(Output):
    created: int
    updated: int
    errors: list[dict] = Field(default_factory=list)
