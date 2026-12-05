from collections import Counter
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from hashlib import sha256
import json
from uuid import UUID, uuid4

from cryptography.fernet import Fernet
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import DomainError
from app.modules.catalog.models import Product
from app.modules.inventory.models import DailyStock
from app.modules.inventory.service import lock_stock, reserve
from app.modules.orders.models import Order, OrderItem, OrderSource, OrderStatus, order_numbers
from app.modules.orders.schemas import Checkout
from app.modules.payments.models import Payment, PaymentStatus
from app.modules.pickup.service import issue_token, read_code
from app.modules.shops.service import get_shop, shop_today


async def get_order(db: AsyncSession, shop_id: UUID, order_id: UUID, *, lock: bool = False) -> Order:
    stmt = select(Order).where(Order.shop_id == shop_id, Order.id == order_id).options(selectinload(Order.items))
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    order = await db.scalar(stmt)
    if order is None:
        raise DomainError(404, "ORDER_NOT_FOUND", "Order not found")
    return order


async def get_customer_order(
    db: AsyncSession, shop_id: UUID, order_id: UUID, *, source: OrderSource, customer_external_id: str,
) -> Order:
    order = await db.scalar(select(Order).where(
        Order.shop_id == shop_id, Order.id == order_id, Order.source == source,
        Order.customer_external_id == customer_external_id,
    ).options(selectinload(Order.items)))
    if order is None:
        raise DomainError(404, "ORDER_NOT_FOUND", "Order not found")
    return order


async def create_order(db: AsyncSession, shop_id: UUID, data: Checkout, *, expire_minutes: int) -> Order:
    quantities: Counter[UUID] = Counter()
    for item in data.items:
        quantities[item.product_id] += item.quantity
    payload = data.model_dump(mode="json", exclude={"items", "idempotency_key"})
    payload["items"] = sorted((str(product_id), quantity) for product_id, quantity in quantities.items())
    fingerprint = sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()

    # Lock retries for one checkout, including the first request before an order row exists.
    scope = json.dumps([str(shop_id), data.source, data.customer_external_id, data.idempotency_key])
    advisory_key = int.from_bytes(sha256(scope.encode()).digest()[:8], "big", signed=True)
    await db.execute(select(func.pg_advisory_xact_lock(advisory_key)))
    previous = await db.scalar(select(Order).where(
        Order.shop_id == shop_id, Order.source == data.source,
        Order.customer_external_id == data.customer_external_id,
        Order.idempotency_key == data.idempotency_key,
    ).options(selectinload(Order.items)))
    if previous is not None:
        if previous.request_hash != fingerprint:
            raise DomainError(409, "IDEMPOTENCY_CONFLICT", "Checkout key is already associated with other data")
        return previous

    shop = await get_shop(db, shop_id, active=True, lock=True)
    if data.pickup_date < shop_today(shop):
        raise DomainError(400, "INVALID_PICKUP_DATE", "Pickup date is in the past")
    products = list(await db.scalars(select(Product).where(
        Product.shop_id == shop_id, Product.id.in_(quantities)
    ).order_by(Product.id).with_for_update().execution_options(populate_existing=True)))
    found = {product.id for product in products}
    missing = quantities.keys() - found
    if missing:
        raise DomainError(404, "PRODUCT_NOT_FOUND", "Product not found", product_id=str(min(missing)))
    for product in products:
        if not product.is_active:
            raise DomainError(409, "PRODUCT_INACTIVE", "Product is inactive", product_id=str(product.id))
    stock_rows = await lock_stock(db, products, data.pickup_date)
    items = []
    total = Decimal("0.00")
    for product, stock in zip(products, stock_rows, strict=True):
        quantity = quantities[product.id]
        reserve(stock, quantity)
        subtotal = product.price * quantity
        total += subtotal
        items.append(OrderItem(product_id=product.id, product_name=product.name,
                               quantity=quantity, unit_price=product.price, subtotal=subtotal))
    if total > Decimal("9999999999.99"):
        raise DomainError(400, "ORDER_AMOUNT_TOO_LARGE", "Order exceeds the maximum amount")
    order_id = uuid4()
    number = await db.scalar(select(order_numbers.next_value()))
    order = Order(
        id=order_id, order_number=str(number), shop_id=shop_id, source=data.source,
        customer_external_id=data.customer_external_id, customer_name=data.customer_name,
        status=OrderStatus.AWAITING_PAYMENT, pickup_date=data.pickup_date, total_amount=total,
        reservation_expires_at=datetime.now(UTC) + timedelta(minutes=expire_minutes),
        idempotency_key=data.idempotency_key, request_hash=fingerprint, items=items,
    )
    db.add(order)
    await db.flush()
    return order


async def settle_reservation(db: AsyncSession, order: Order, *, sold: bool) -> None:
    quantities = {item.product_id: item.quantity for item in order.items}
    stocks = list(await db.scalars(select(DailyStock).where(
        DailyStock.date == order.pickup_date, DailyStock.product_id.in_(quantities)
    ).order_by(DailyStock.product_id).with_for_update().execution_options(populate_existing=True)))
    if len(stocks) != len(quantities):
        raise RuntimeError("Order reservation missing")
    for stock in stocks:
        quantity = quantities[stock.product_id]
        if stock.reserved_quantity < quantity:
            raise RuntimeError("Order reservation is inconsistent")
        stock.reserved_quantity -= quantity
        if sold:
            stock.sold_quantity += quantity


async def get_payment(db: AsyncSession, order_id: UUID) -> Payment | None:
    return await db.scalar(select(Payment).where(Payment.order_id == order_id).execution_options(populate_existing=True))


async def get_order_for_payment(
    db: AsyncSession, shop_id: UUID, order_id: UUID, *, lock: bool = False,
) -> Order:
    """Load the order and its calculated amount. Lock the order before writing payment state."""
    return await get_order(db, shop_id, order_id, lock=lock)


async def lock_payable_order(db: AsyncSession, shop_id: UUID, order_id: UUID) -> Order:
    """Validate a new payment attempt while holding the order lock."""
    order = await get_order_for_payment(db, shop_id, order_id, lock=True)
    if (order.status != OrderStatus.AWAITING_PAYMENT or order.reservation_expires_at is None
            or order.reservation_expires_at <= datetime.now(UTC)):
        raise DomainError(409, "INVALID_ORDER_STATUS", "Order is unavailable for payment")
    return order


async def confirm_order_payment(
    db: AsyncSession, shop_id: UUID, order_id: UUID, *,
    external_payment_id: str, amount: Decimal, currency: str, cipher: Fernet,
) -> tuple[Order, str | None]:
    """Apply a verified provider payment in the caller's transaction."""
    order = await get_order(db, shop_id, order_id, lock=True)
    payment = await get_payment(db, order.id)
    if not external_payment_id or payment is None or payment.external_payment_id != external_payment_id:
        raise DomainError(409, "PAYMENT_ID_MISMATCH", "Payment ID does not match the order")
    if not isinstance(amount, Decimal) or not amount.is_finite() or amount != order.total_amount or amount != payment.amount:
        raise DomainError(400, "PAYMENT_AMOUNT_MISMATCH", "Payment amount does not match the order")
    if currency != order.currency or currency != payment.currency:
        raise DomainError(400, "PAYMENT_CURRENCY_MISMATCH", "Payment currency does not match the order")
    paid_states = {OrderStatus.PAID, OrderStatus.ACCEPTED, OrderStatus.READY, OrderStatus.COMPLETED}
    if payment.status == PaymentStatus.SUCCEEDED and order.status in paid_states and order.paid_at is not None:
        return order, await read_code(db, order.id, cipher)
    if (order.status != OrderStatus.AWAITING_PAYMENT or order.paid_at is not None
            or payment.status == PaymentStatus.CANCELED):
        raise DomainError(409, "INVALID_ORDER_STATUS", "Order cannot receive this payment")
    await settle_reservation(db, order, sold=True)
    now = datetime.now(UTC)
    payment.status = PaymentStatus.SUCCEEDED
    payment.paid_at = now
    order.status = OrderStatus.PAID
    order.paid_at = now
    code = issue_token(db, order.id, cipher)
    await db.flush()
    return order, code


async def cancel_unpaid_order(db: AsyncSession, shop_id: UUID, order_id: UUID) -> Order:
    """Cancel an unpaid order after the payment module has settled any payment attempt."""
    order = await get_order(db, shop_id, order_id, lock=True)
    if order.status != OrderStatus.CANCELLED:
        await cancel_order(db, order)
        await db.flush()
    return order


async def cancel_order(db: AsyncSession, order: Order, *, expired: bool = False) -> None:
    payment = await get_payment(db, order.id)
    if (order.status != OrderStatus.AWAITING_PAYMENT or order.paid_at is not None
            or payment is not None and payment.status != PaymentStatus.CANCELED):
        raise DomainError(409, "INVALID_ORDER_STATUS", "Order cannot be safely cancelled")
    await settle_reservation(db, order, sold=False)
    order.status = OrderStatus.EXPIRED if expired else OrderStatus.CANCELLED


async def change_status(db: AsyncSession, order: Order, target: OrderStatus) -> None:
    if target == OrderStatus.CANCELLED:
        await cancel_order(db, order)
        return
    allowed = {OrderStatus.PAID: OrderStatus.ACCEPTED, OrderStatus.ACCEPTED: OrderStatus.READY}
    if allowed.get(order.status) != target or order.paid_at is None:
        raise DomainError(409, "INVALID_ORDER_STATUS", "Order cannot move to this status")
    order.status = target


async def expire_reservations(session_factory, *, batch_size: int = 100) -> int:
    """Run each expiration in a separate transaction to keep stock lock ordering global."""
    async with session_factory() as db:
        eligible = select(Order).where(
            Order.status == OrderStatus.AWAITING_PAYMENT, Order.reservation_expires_at <= func.now(),
            ~select(Payment.id).where(Payment.order_id == Order.id, Payment.status != PaymentStatus.CANCELED).exists(),
        )
        candidates = list(await db.scalars(eligible.with_only_columns(Order.id)
                                            .order_by(Order.reservation_expires_at).limit(batch_size)))
    expired = 0
    for order_id in candidates:
        async with session_factory.begin() as db:
            order = await db.scalar(eligible.where(Order.id == order_id)
                                    .options(selectinload(Order.items)).with_for_update(skip_locked=True))
            if order is None:
                continue
            # Payment registration may have committed between selection and acquisition of the lock.
            payment = await get_payment(db, order.id)
            if payment is not None and payment.status != PaymentStatus.CANCELED:
                continue
            await cancel_order(db, order, expired=True)
            expired += 1
    return expired


def shop_date_bounds(start: date | None, end: date | None, timezone: str):
    from datetime import time
    from zoneinfo import ZoneInfo

    zone = ZoneInfo(timezone)
    if start and end and start > end:
        raise DomainError(400, "INVALID_DATE_RANGE", "date_from must be on or before date_to")
    lower = datetime.combine(start, time.min, zone) if start else None
    upper = datetime.combine(end + timedelta(days=1), time.min, zone) if end and end != date.max else None
    return lower, upper
