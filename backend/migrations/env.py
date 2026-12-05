import asyncio
import os

from alembic import context
from dotenv import dotenv_values
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from app import models
from app.core.db import Base

url = os.environ.get("DATABASE_URL") or dotenv_values(".env").get("DATABASE_URL")
if not url:
    raise RuntimeError("Set DATABASE_URL before running Alembic")


def migrate(connection):
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()


async def online():
    engine = create_async_engine(url, poolclass=NullPool, hide_parameters=True)
    try:
        # Serialize startup migrations if multiple backend instances start together.
        async with engine.begin() as connection:
            await connection.exec_driver_sql("SELECT pg_advisory_xact_lock(79720261205001)")
            await connection.run_sync(migrate)
    finally:
        await engine.dispose()


if context.is_offline_mode():
    context.configure(url=url, target_metadata=Base.metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    asyncio.run(online())
