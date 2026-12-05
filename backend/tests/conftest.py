import os
from uuid import uuid4

from cryptography.fernet import Fernet
from httpx import ASGITransport, AsyncClient
import pytest
import pytest_asyncio
from sqlalchemy.engine import make_url

from app.core.config import Settings
from app.main import create_app


@pytest.fixture(scope="session")
def settings():
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to a migrated PostgreSQL test database")
    if not (make_url(url).database or "").endswith("_test"):
        pytest.fail("Test database name must end with _test")
    return Settings(
        app_env="test", database_url=url, jwt_secret_key=uuid4().hex,
        internal_api_key=uuid4().hex,
        payment_config_encryption_key=Fernet.generate_key().decode(),
    )


@pytest_asyncio.fixture(scope="session")
async def api(settings):
    app = create_app(settings, run_expiry=False)
    async with app.router.lifespan_context(app):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            yield client, app


@pytest.fixture
def customer_headers(settings):
    return {"X-Internal-API-Key": settings.internal_api_key.get_secret_value()}


@pytest_asyncio.fixture
async def shop(api):
    client, _ = api
    accounts = []
    for name in ("Main", "Other"):
        credentials = {"email": f"owner-{uuid4().hex}@example.com", "password": "a-test-password"}
        reply = await client.post("/api/v1/auth/register", json={**credentials, "full_name": name})
        assert reply.status_code == 201, reply.text
        headers = {"Authorization": f"Bearer {reply.json()['access_token']}"}
        reply = await client.post("/api/v1/shops", headers=headers,
                                  json={"name": name, "pickup_address": "Demo address"})
        assert reply.status_code == 201, reply.text
        accounts.append((reply.json(), headers))
    return accounts
