import asyncio
from contextlib import asynccontextmanager, suppress
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app import models
from app.core.config import Settings
from app.core.errors import DomainError
from app.modules.analytics import router as analytics
from app.modules.auth import router as auth
from app.modules.catalog import router as catalog
from app.modules.inventory import router as inventory
from app.modules.orders import router as orders
from app.modules.orders.service import expire_reservations
from app.modules.shops import router as shops

logger = logging.getLogger(__name__)


async def expiry_loop(sessions):
    while True:
        try:
            await expire_reservations(sessions)
        except Exception as error:
            logger.error("Reservation cleanup failed (%s)", type(error).__name__)
        await asyncio.sleep(30)


def create_app(settings: Settings | None = None, *, run_expiry: bool = True) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        engine = create_async_engine(settings.database_url, pool_pre_ping=True, hide_parameters=True)
        app.state.sessions = async_sessionmaker(engine, expire_on_commit=False)
        task = asyncio.create_task(expiry_loop(app.state.sessions)) if run_expiry else None
        try:
            yield
        finally:
            if task is not None:
                task.cancel()
                with suppress(asyncio.CancelledError):
                    await task
            await engine.dispose()

    app = FastAPI(title=settings.app_name, version="1.0", lifespan=lifespan)
    app.state.settings = settings
    app.add_middleware(
        CORSMiddleware, allow_origins=[settings.frontend_url.rstrip("/")],
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @app.exception_handler(DomainError)
    async def domain_error(_: Request, error: DomainError):
        return JSONResponse(status_code=error.status, content={"detail": error.detail})

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, error: RequestValidationError):
        # Omit inputs and validation context because they can contain credentials.
        return JSONResponse(status_code=422, content={"detail": [
            {
                "loc": item["loc"][:-1] if item["type"] == "extra_forbidden" else item["loc"],
                "type": item["type"],
                "msg": item["msg"],
            }
            for item in error.errors()
        ]})

    @app.exception_handler(SQLAlchemyError)
    async def database_error(_: Request, error: SQLAlchemyError):
        # PostgreSQL error detail can contain row values even when hide_parameters is enabled.
        logger.error("Database request failed (%s)", type(error).__name__)
        return JSONResponse(status_code=500, content={"detail": {
            "code": "DATABASE_ERROR", "message": "Database operation failed",
        }})

    @app.get("/health", tags=["health"])
    async def health(request: Request):
        try:
            async with asyncio.timeout(3), request.app.state.sessions() as db:
                await db.execute(text("SELECT 1 FROM shops LIMIT 1"))
        except (SQLAlchemyError, OSError, TimeoutError):
            return JSONResponse(status_code=503, content={"status": "unavailable"})
        return {"status": "ok"}

    for router in (auth.router, shops.router, catalog.router, inventory.router, orders.router,
                   orders.internal, analytics.router):
        app.include_router(router, prefix="/api/v1")
    return app
