import asyncio
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from io import BytesIO
from uuid import UUID, uuid4

from openpyxl import Workbook
import pytest
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from app.core.dependencies import get_session
from app.core.errors import DomainError
from app.modules.inventory.models import DailyStock
from app.modules.orders.schemas import Checkout
from app.modules.orders.models import Order, OrderStatus
from app.modules.orders.service import (
    cancel_unpaid_order, confirm_order_payment, create_order, expire_reservations, get_order_for_payment,
    get_payment, lock_payable_order,
)
from app.modules.payments.models import Payment, PaymentStatus
from zoneinfo import ZoneInfo

ROOT = "/api/v1"
CATALOG = "sku,name,price,daily_limit,people_count\nCR-1,Croissant,175.50,2,1\nSET-1,Box,1250.00,10,6\n"


def pickup_day(days: int = 1):
    return (datetime.now(ZoneInfo("Europe/Moscow")).date() + timedelta(days=days)).isoformat()


async def import_csv(client, path, headers, content=CATALOG):
    return await client.post(path + "/products/import", headers=headers, files={"file": ("menu.csv", content)})


def checkout(product_id, *, day=None, key=None, quantity=1):
    return {
        "customer_external_id": "max-test", "source": "max", "pickup_date": day or pickup_day(),
        "items": [{"product_id": product_id, "quantity": quantity}], "idempotency_key": key or uuid4().hex,
    }


def buyer_headers(service_headers, *, source="max", customer_id="max-test"):
    return service_headers | {"X-Order-Source": source, "X-Customer-External-Id": customer_id}


async def product(client, path, headers, *, limit=2):
    reply = await client.post(path + "/products", headers=headers,
                              json={"sku": uuid4().hex, "name": "Croissant",
                                    "price": "175.50", "default_daily_limit": limit})
    assert reply.status_code == 201, reply.text
    return reply.json()["id"]


async def test_auth(api):
    client, _ = api
    credentials = {"email": f"owner-{uuid4().hex}@example.com", "password": "a-test-password"}
    registration = {**credentials, "full_name": "Owner"}
    assert (await client.post(ROOT + "/auth/register", json=registration)).status_code == 201
    assert (await client.post(ROOT + "/auth/register", json=registration)).status_code == 409
    assert (await client.post(ROOT + "/auth/login", json=dict(credentials, password="wrong-password"))).status_code == 401
    login = await client.post(ROOT + "/auth/login", json=credentials)
    assert login.status_code == 200
    assert (await client.get(ROOT + "/auth/me")).status_code == 401
    assert (await client.get(ROOT + "/auth/me", headers={
        "Authorization": "Bearer " + login.json()["access_token"],
    })).json()["email"] == credentials["email"]
    assert (await client.get("/health")).status_code == 200
    schema = (await client.get("/openapi.json")).json()
    schemes = schema["components"]["securitySchemes"]
    assert "CheckoutKey" in schemes
    assert "PaymentKey" not in schemes
    assert not any("/payment" in path for path in schema["paths"])


async def test_checkout_to_pickup(api, shop, customer_headers, settings):
    client, app = api
    (data, owner), (other, outsider) = shop
    path = f"{ROOT}/shops/{data['id']}"
    internal = f"{ROOT}/internal/shops/{data['id']}/orders"
    assert (await import_csv(client, path, owner)).json() == {"created": 2, "updated": 0, "errors": []}
    assert (await import_csv(client, path, owner)).json()["updated"] == 2

    public = f"{ROOT}/public/shops/{data['slug']}/products"
    reply = await client.get(public, params={"date": pickup_day(), "max_price": "200.00",
                                            "search": "croiss", "people_count": 1})
    assert reply.status_code == 200, reply.text
    croissant, = reply.json()["items"]
    product_id = croissant["id"]
    request = checkout(product_id, quantity=2)
    assert (await client.post(internal, json=request)).status_code == 401
    assert (await client.post(internal, headers=customer_headers,
                              json=dict(request, total_amount="1.00"))).status_code == 422
    reply = await client.post(internal, headers=customer_headers, json=request)
    assert reply.status_code == 201, reply.text
    order = reply.json()
    assert order["total_amount"] == "351.00"
    assert order["status"] == "awaiting_payment"
    assert (await client.post(internal, headers=customer_headers, json=request)).json()["id"] == order["id"]
    changed = checkout(product_id, key=request["idempotency_key"])
    assert (await client.post(internal, headers=customer_headers, json=changed)).status_code == 409
    assert (await client.patch(path + f"/products/{product_id}", headers=owner,
                               json={"name": "New Croissant", "price": "999.00"})).status_code == 200
    assert (await client.post(internal, headers=customer_headers, json=checkout(product_id))).status_code == 409
    stock_path = path + f"/inventory/{product_id}"
    assert (await client.patch(stock_path, headers=owner,
                               json={"date": pickup_day(), "daily_limit": 0})).status_code == 409
    assert (await client.patch(stock_path, headers=owner,
                               json={"date": pickup_day(), "is_closed": True})).status_code == 200

    owner_order = path + f"/orders/{order['id']}"
    internal_order = internal + f"/{order['id']}"
    assert (await client.get(owner_order, headers=outsider)).status_code == 404
    assert (await client.get(f"{ROOT}/shops/{other['id']}/orders/{order['id']}", headers=outsider)).status_code == 404
    assert (await client.patch(owner_order + "/status", headers=owner, json={"status": "ready"})).status_code == 409
    assert (await client.post(owner_order + "/pickup", headers=owner, json={"code": "invalid"})).status_code == 409

    shop_id, order_id = UUID(data["id"]), UUID(order["id"])
    external_id = str(uuid4())
    async with app.state.sessions.begin() as db:
        payable = await lock_payable_order(db, shop_id, order_id)
        assert payable.total_amount == Decimal("351.00")
        db.add(Payment(
            order_id=order_id, external_payment_id=external_id, idempotency_key=str(uuid4()),
            status=PaymentStatus.PENDING, amount=payable.total_amount, currency=payable.currency,
            confirmation_url="https://example.com/pay",
        ))

    async def confirm(**overrides):
        params = {"external_payment_id": external_id, "amount": Decimal("351.00"), "currency": "RUB"}
        async with app.state.sessions.begin() as db:
            return await confirm_order_payment(db, shop_id, order_id, cipher=settings.cipher(), **(params | overrides))

    for overrides, error_code in (
        ({"amount": Decimal("1.00")}, "PAYMENT_AMOUNT_MISMATCH"),
        ({"currency": "USD"}, "PAYMENT_CURRENCY_MISMATCH"),
        ({"external_payment_id": "someone-else"}, "PAYMENT_ID_MISMATCH"),
    ):
        with pytest.raises(DomainError) as rejected:
            await confirm(**overrides)
        assert rejected.value.detail["code"] == error_code
    async with app.state.sessions.begin() as db:
        await db.execute(update(Order).where(Order.id == order_id)
                         .values(reservation_expires_at=datetime.now(UTC) - timedelta(minutes=1)))

    wrong_shop_id = UUID(other["id"])
    async with app.state.sessions() as db:
        for operation, kwargs in (
            (get_order_for_payment, {}),
            (cancel_unpaid_order, {}),
            (confirm_order_payment, {
                "external_payment_id": external_id, "amount": Decimal("351.00"),
                "currency": "RUB", "cipher": settings.cipher(),
            }),
        ):
            with pytest.raises(DomainError) as rejected:
                await operation(db, wrong_shop_id, order_id, **kwargs)
            assert rejected.value.detail["code"] == "ORDER_NOT_FOUND"

    # Core only flushes. If an integration aborts the transaction, all effects roll back.
    async with app.state.sessions() as db:
        _, uncommitted_code = await confirm_order_payment(
            db, shop_id, order_id, external_payment_id=external_id,
            amount=Decimal("351.00"), currency="RUB", cipher=settings.cipher(),
        )
        assert uncommitted_code
        await db.rollback()
    initial = (await client.get(internal_order, headers=buyer_headers(customer_headers))).json()
    assert initial["status"] == "awaiting_payment" and initial["pickup_code"] is None
    (paid, code), (retried, retry_code) = await asyncio.gather(confirm(), confirm())
    assert paid.status == retried.status == OrderStatus.PAID
    assert code and code == retry_code
    buyer_view = await client.get(internal_order, headers=buyer_headers(customer_headers))
    assert buyer_view.json()["pickup_code"] == code
    assert buyer_view.headers["Cache-Control"] == "no-store"
    wrong_buyer = await client.get(internal_order, headers=buyer_headers(customer_headers, customer_id="other"))
    assert wrong_buyer.status_code == 404 and code not in wrong_buyer.text
    wrong_source = await client.get(internal_order, headers=buyer_headers(customer_headers, source="mcp"))
    assert wrong_source.status_code == 404 and code not in wrong_source.text
    assert (await client.get(internal_order, headers=customer_headers)).status_code == 422
    assert (await client.get(internal_order)).status_code == 401
    assert "pickup_code" not in (await client.get(owner_order, headers=owner)).json()
    assert (await client.patch(owner_order + "/status", headers=owner, json={"status": "cancelled"})).status_code == 409
    assert (await client.patch(owner_order + "/status", headers=owner, json={"status": "ready"})).status_code == 409
    for status in ("paid", "completed", "expired"):
        assert (await client.patch(owner_order + "/status", headers=owner, json={"status": status})).status_code == 422
    assert paid.items[0].unit_price == Decimal("175.50")
    assert paid.items[0].product_name == "Croissant"
    async with app.state.sessions() as db:
        stored = await get_payment(db, order_id)
        assert stored.status == PaymentStatus.SUCCEEDED
        assert stored.confirmation_url == "https://example.com/pay"
    stock = (await client.get(path + "/inventory", headers=owner, params={"date": pickup_day()})).json()
    row = next(item for item in stock["items"] if item["product_id"] == product_id)
    assert (row["reserved_quantity"], row["sold_quantity"]) == (0, 2)
    for status in ("accepted", "ready"):
        assert (await client.patch(owner_order + "/status", headers=owner, json={"status": status})).status_code == 200
    assert (await client.post(owner_order + "/pickup", headers=owner, json={"code": "wrong"})).status_code == 400
    assert (await client.post(owner_order + "/pickup", headers=outsider, json={"code": code})).status_code == 404
    pickups = await asyncio.gather(*(client.post(owner_order + "/pickup", headers=owner, json={"code": code})
                                     for _ in range(2)))
    assert sorted(reply.status_code for reply in pickups) == [200, 409]
    assert (await client.get(internal_order, headers=buyer_headers(customer_headers))).json()["pickup_code"] is None
    completed, used_code = await confirm()
    assert completed.status == OrderStatus.COMPLETED
    assert used_code is None
    stats = (await client.get(path + "/stats", headers=owner)).json()
    assert stats == {"paid_orders_count": 1, "revenue": "351.00", "average_order_amount": "351.00",
                     "ready_orders_count": 0, "completed_orders_count": 1}


async def test_catalog_validation_and_tenant_scope(api, shop, customer_headers):
    client, _ = api
    (data, owner), (other, outsider) = shop
    path = f"{ROOT}/shops/{data['id']}"
    other_path = f"{ROOT}/shops/{other['id']}"
    assert [item["id"] for item in (await client.get(ROOT + "/shops", headers=owner)).json()] == [data["id"]]
    assert (await client.patch(path, headers=outsider, json={"name": "Hijacked"})).status_code == 404
    product_id = await product(client, path, owner)
    outsider_product = await product(client, other_path, outsider)
    assert (await client.patch(other_path + f"/products/{product_id}", headers=outsider,
                               json={"price": "10.00"})).status_code == 404
    assert (await client.patch(path + f"/products/{product_id}", headers=owner,
                               json={"price": "-10.00"})).status_code == 422
    invalid_csv = CATALOG + "BAD,Invalid,-5,2,1\n"
    assert (await import_csv(client, path, owner, invalid_csv)).status_code == 422
    assert (await client.get(path + "/products", headers=owner)).json()["total"] == 1

    workbook = Workbook()
    workbook.active.append(["sku", "name", "price", "daily_limit"])
    workbook.active.append(["XLSX-1", "Cake", 500.5, 5])
    content = BytesIO()
    workbook.save(content)
    workbook.close()
    reply = await client.post(path + "/products/import", headers=owner,
                              files={"file": ("menu.xlsx", content.getvalue())})
    assert reply.status_code == 200, reply.text

    internal = f"{ROOT}/internal/shops/{data['id']}/orders"
    mixed = checkout(product_id)
    mixed["items"].append({"product_id": outsider_product, "quantity": 1})
    assert (await client.post(internal, headers=customer_headers, json=mixed)).status_code == 404
    assert (await client.post(internal, headers=customer_headers,
                              json=checkout(product_id, day=pickup_day(-1)))).status_code == 400
    assert (await client.delete(path + f"/products/{product_id}", headers=owner)).status_code == 204
    assert (await client.post(internal, headers=customer_headers, json=checkout(product_id))).status_code == 409


@pytest.mark.parametrize("same_key", [False, True])
async def test_checkout_race(api, shop, customer_headers, same_key):
    client, _ = api
    (data, owner), _ = shop
    path = f"{ROOT}/shops/{data['id']}"
    product_id = await product(client, path, owner, limit=1)
    internal = f"{ROOT}/internal/shops/{data['id']}/orders"
    request = checkout(product_id)
    responses = await asyncio.gather(*(client.post(internal, headers=customer_headers, json=payload)
                                       for payload in (request, request if same_key else checkout(product_id))))
    if same_key:
        assert [response.status_code for response in responses] == [201, 201]
        assert responses[0].json()["id"] == responses[1].json()["id"]
    else:
        assert sorted(response.status_code for response in responses) == [201, 409]
    item, = (await client.get(path + "/inventory", headers=owner, params={"date": pickup_day()})).json()["items"]
    assert (item["available_quantity"], item["reserved_quantity"], item["sold_quantity"]) == (0, 1, 0)


@pytest.mark.parametrize("payment_status", [
    PaymentStatus.CREATING, PaymentStatus.PENDING, PaymentStatus.WAITING_FOR_CAPTURE, PaymentStatus.UNKNOWN,
])
async def test_expiry_preserves_uncertain_payment(api, shop, customer_headers, payment_status):
    client, app = api
    (data, owner), _ = shop
    path = f"{ROOT}/shops/{data['id']}"
    product_id = await product(client, path, owner)
    internal = f"{ROOT}/internal/shops/{data['id']}/orders"
    first, second = [(await client.post(internal, headers=customer_headers,
                                         json=checkout(product_id))).json()["id"] for _ in range(2)]
    shop_id, second_id = UUID(data["id"]), UUID(second)
    async with app.state.sessions.begin() as db:
        payable = await lock_payable_order(db, shop_id, second_id)
        db.add(Payment(order_id=second_id, idempotency_key=str(uuid4()), status=payment_status,
                       amount=payable.total_amount, currency=payable.currency))
        await db.execute(update(Order).where(Order.id.in_([UUID(first), second_id]))
                         .values(reservation_expires_at=datetime.now(UTC) - timedelta(minutes=1)))
    with pytest.raises(DomainError) as rejected:
        async with app.state.sessions.begin() as db:
            await cancel_unpaid_order(db, shop_id, second_id)
    assert rejected.value.detail["code"] == "INVALID_ORDER_STATUS"
    await expire_reservations(app.state.sessions)
    assert (await client.get(internal + f"/{first}", headers=buyer_headers(customer_headers))).json()["status"] == "expired"
    assert (await client.get(internal + f"/{second}", headers=buyer_headers(customer_headers))).json()["status"] == "awaiting_payment"
    stock, = (await client.get(path + "/inventory", headers=owner, params={"date": pickup_day()})).json()["items"]
    assert (stock["reserved_quantity"], stock["available_quantity"]) == (1, 1)
    async with app.state.sessions.begin() as db:
        await get_order_for_payment(db, shop_id, second_id, lock=True)
        payment = await get_payment(db, second_id)
        payment.status = PaymentStatus.CANCELED
        payment.external_payment_id = str(uuid4())
        cancelled = await cancel_unpaid_order(db, shop_id, second_id)
        assert cancelled.status == OrderStatus.CANCELLED
        assert (await cancel_unpaid_order(db, shop_id, second_id)).status == OrderStatus.CANCELLED
    assert (await client.get(internal + f"/{second}", headers=buyer_headers(customer_headers))).json()["status"] == "cancelled"
    stock, = (await client.get(path + "/inventory", headers=owner, params={"date": pickup_day()})).json()["items"]
    assert (stock["reserved_quantity"], stock["available_quantity"]) == (0, 2)


async def test_owner_routes_scope_every_resource(api, shop, customer_headers):
    client, _ = api
    (data, owner), (other, outsider) = shop
    path = f"{ROOT}/shops/{data['id']}"
    other_path = f"{ROOT}/shops/{other['id']}"
    product_id = await product(client, path, owner)
    internal = f"{ROOT}/internal/shops/{data['id']}/orders"
    order_id = (await client.post(internal, headers=customer_headers, json=checkout(product_id))).json()["id"]
    product_body = {"sku": "OTHER", "name": "Other", "price": "1.00", "default_daily_limit": 1}

    calls = [
        ("GET", "", {}),
        ("PATCH", "", {"json": {"name": "Private"}}),
        ("GET", "/products", {}),
        ("POST", "/products", {"json": product_body}),
        ("POST", "/products/import", {"files": {"file": ("menu.csv", CATALOG)}}),
        ("GET", f"/products/{product_id}", {}),
        ("PATCH", f"/products/{product_id}", {"json": {"name": "Private"}}),
        ("DELETE", f"/products/{product_id}", {}),
        ("GET", "/inventory", {"params": {"date": pickup_day()}}),
        ("PATCH", f"/inventory/{product_id}", {"json": {"date": pickup_day(), "daily_limit": 10}}),
        ("GET", "/orders", {}),
        ("GET", f"/orders/{order_id}", {}),
        ("PATCH", f"/orders/{order_id}/status", {"json": {"status": "cancelled"}}),
        ("POST", f"/orders/{order_id}/pickup", {"json": {"code": "invalid"}}),
        ("GET", "/stats", {}),
    ]
    for method, suffix, kwargs in calls:
        reply = await client.request(method, path + suffix, headers=outsider, **kwargs)
        assert reply.status_code == 404, (method, suffix, reply.text)
        if suffix.startswith(("/products/" + product_id, "/inventory/", "/orders/")):
            reply = await client.request(method, other_path + suffix, headers=outsider, **kwargs)
            assert reply.status_code == 404, (method, suffix, reply.text)

    wrong_shop = f"{ROOT}/internal/shops/{other['id']}/orders/{order_id}"
    assert (await client.get(wrong_shop, headers=buyer_headers(customer_headers))).status_code == 404
    public = f"{ROOT}/public/shops/{data['slug']}"
    assert (await client.get(public + "/products")).json()["total"] == 1
    assert (await client.patch(path, headers=owner, json={"is_active": False})).status_code == 200
    assert (await client.get(public)).status_code == 404
    assert (await client.get(public + "/products")).status_code == 404


async def test_idempotency_scope_and_normalized_items(api, shop, customer_headers):
    client, _ = api
    (data, owner), (other, outsider) = shop
    first_product = await product(client, f"{ROOT}/shops/{data['id']}", owner, limit=10)
    second_product = await product(client, f"{ROOT}/shops/{other['id']}", outsider)
    internal = f"{ROOT}/internal/shops/{data['id']}/orders"
    payload = checkout(first_product, quantity=2)

    original = await client.post(internal, headers=customer_headers, json=payload)
    assert original.status_code == 201
    split = dict(payload, items=[{"product_id": first_product, "quantity": 1}] * 2)
    replay = await client.post(internal, headers=customer_headers, json=split)
    assert replay.json()["id"] == original.json()["id"]

    alternatives = [
        (internal, dict(payload, source="mcp")),
        (internal, dict(payload, customer_external_id="different-buyer")),
        (f"{ROOT}/internal/shops/{other['id']}/orders", checkout(second_product, key=payload["idempotency_key"])),
    ]
    orders = {original.json()["id"]}
    for path, body in alternatives:
        reply = await client.post(path, headers=customer_headers, json=body)
        assert reply.status_code == 201, reply.text
        orders.add(reply.json()["id"])
    assert len(orders) == 4


async def test_failed_reservation_rolls_back_all_items(api, shop, customer_headers):
    client, app = api
    (data, owner), _ = shop
    path = f"{ROOT}/shops/{data['id']}"
    ids = sorted([await product(client, path, owner), await product(client, path, owner)])
    assert (await client.patch(path + f"/products/{ids[1]}", headers=owner,
                               json={"default_daily_limit": 0})).status_code == 200
    payload = checkout(ids[0])
    payload["items"].append({"product_id": ids[1], "quantity": 1})
    internal = f"{ROOT}/internal/shops/{data['id']}/orders"
    reply = await client.post(internal, headers=customer_headers, json=payload)
    assert reply.json()["detail"]["product_id"] == ids[1]
    async with app.state.sessions() as db:
        assert not (await db.scalars(select(DailyStock).where(DailyStock.product_id.in_([UUID(v) for v in ids])))).all()
    assert (await client.get(path + "/orders", headers=owner)).json()["total"] == 0


async def test_checkout_refreshes_preloaded_stock(api, shop, customer_headers):
    client, app = api
    (data, owner), _ = shop
    path = f"{ROOT}/shops/{data['id']}"
    product_id = await product(client, path, owner, limit=1)
    assert (await client.patch(path + f"/inventory/{product_id}", headers=owner,
                               json={"date": pickup_day(), "daily_limit": 1})).status_code == 200
    async with app.state.sessions() as db:
        preloaded = await db.scalar(select(DailyStock).where(DailyStock.product_id == UUID(product_id)))
        assert preloaded.reserved_quantity == 0
        internal = f"{ROOT}/internal/shops/{data['id']}/orders"
        reply = await client.post(internal, headers=customer_headers, json=checkout(product_id))
        assert reply.status_code == 201
        with pytest.raises(DomainError) as rejected:
            await create_order(db, UUID(data["id"]), Checkout.model_validate(checkout(product_id)), expire_minutes=15)
        assert rejected.value.detail["code"] == "INSUFFICIENT_STOCK"


async def test_sensitive_validation_and_database_errors(api, shop, caplog):
    client, app = api
    (data, owner), _ = shop
    marker = "sensitive-test-marker"
    invalid = await client.post(ROOT + "/auth/login", json={"email": marker, "password": marker, marker: marker})
    assert invalid.status_code == 422 and marker not in invalid.text

    async def failing_dependency():
        raise IntegrityError("statement", None, ValueError(marker))

    app.dependency_overrides[get_session] = failing_dependency
    try:
        reply = await client.get(f"{ROOT}/shops/{data['id']}", headers=owner)
    finally:
        del app.dependency_overrides[get_session]
    assert reply.status_code == 500
    assert reply.json()["detail"]["code"] == "DATABASE_ERROR"
    assert marker not in reply.text and marker not in caplog.text
