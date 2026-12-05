from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field

from app.core.schema import Amount, Identifier, Input, Name, Output
from app.modules.orders.models import OrderSource, OrderStatus


class CheckoutItem(Input):
    product_id: UUID
    quantity: Annotated[int, Field(gt=0, le=2_147_483_647)]


class Checkout(Input):
    customer_external_id: Identifier
    customer_name: Name | None = None
    source: OrderSource
    pickup_date: date
    items: Annotated[list[CheckoutItem], Field(min_length=1, max_length=100)]
    idempotency_key: Identifier


class ItemView(Output):
    product_id: UUID
    product_name: str
    quantity: int
    unit_price: Amount
    subtotal: Amount


class OrderView(Output):
    id: UUID
    order_number: str
    shop_id: UUID
    customer_external_id: str
    customer_name: str | None
    source: OrderSource
    status: OrderStatus
    pickup_date: date
    total_amount: Amount
    currency: str
    reservation_expires_at: datetime | None
    created_at: datetime
    paid_at: datetime | None
    completed_at: datetime | None
    items: list[ItemView]


class InternalOrderView(OrderView):
    pickup_code: str | None = None


class StatusChange(Input):
    status: Literal["accepted", "ready", "cancelled"]


class PickupRequest(Input):
    code: Annotated[str, Field(min_length=1, max_length=128)]
