import csv
from io import BytesIO, StringIO
from pathlib import PurePath
from uuid import UUID
from zipfile import ZipFile

from openpyxl import load_workbook
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError
from app.modules.catalog.models import Product
from app.modules.catalog.schemas import ImportResult, ProductCreate

MAX_BYTES = 5 * 1024 * 1024
MAX_ROWS = 1000
REQUIRED = {"sku", "name", "price", "daily_limit"}
OPTIONAL = {"description", "category", "people_count"}


def invalid_file(errors: list[dict]) -> DomainError:
    return DomainError(422, "INVALID_CATALOG_FILE", "Catalog file could not be imported", errors=errors)


def file_rows(content: bytes, suffix: str):
    if suffix == ".csv":
        yield from csv.reader(StringIO(content.decode("utf-8-sig"), newline=""), strict=True)
        return
    with ZipFile(BytesIO(content)) as archive:
        members = archive.infolist()
        if len(members) > 1024 or sum(member.file_size for member in members) > 25 * 1024 * 1024:
            raise invalid_file([{"message": "Expanded workbook is too large"}])
    workbook = load_workbook(BytesIO(content), read_only=True, data_only=True, keep_links=False)
    try:
        sheet = workbook.active
        if sheet is None:
            raise invalid_file([{"message": "Workbook has no visible sheet"}])
        sheet.reset_dimensions()
        yield from sheet.iter_rows(values_only=True)
    finally:
        workbook.close()


def parse_catalog(content: bytes, filename: str) -> list[ProductCreate]:
    suffix = PurePath(filename).suffix.lower()
    if suffix not in {".csv", ".xlsx"} or not content or len(content) > MAX_BYTES:
        raise invalid_file([{"message": "Expected a CSV or XLSX file of up to 5 MiB"}])
    rows = file_rows(content, suffix)
    products, errors, seen = [], [], set()
    try:
        columns = [str(cell or "").strip().lower() for cell in next(rows, [])]
        while columns and columns[-1] == "":
            columns.pop()
        if (not REQUIRED.issubset(columns) or len(set(columns)) != len(columns)
                or set(columns) - REQUIRED - OPTIONAL):
            raise invalid_file([{"row": 1, "message": "Invalid catalog headers"}])
        for number, row in enumerate(rows, start=2):
            if number > MAX_ROWS + 1:
                raise invalid_file([{"message": "Catalog exceeds 1000 rows"}])
            if not any(value is not None and value != "" for value in row):
                continue
            if any(value is not None and value != "" for value in row[len(columns):]):
                errors.append({"row": number, "message": "Unexpected extra columns"})
                continue
            values = dict(zip(columns, row))
            values["default_daily_limit"] = values.pop("daily_limit", None)
            for column in OPTIONAL:
                value = values.get(column)
                if value is None or value == "":
                    values.pop(column, None)
            try:
                product = ProductCreate.model_validate(values)
                if product.sku in seen:
                    errors.append({"row": number, "field": "sku", "message": "Duplicate SKU in file"})
                else:
                    products.append(product)
                    seen.add(product.sku)
            except ValidationError as error:
                for issue in error.errors():
                    field = issue["loc"][0] if issue["loc"] else ""
                    errors.append({"row": number, "field": "daily_limit" if field == "default_daily_limit" else field,
                                   "message": issue["msg"]})
    except DomainError:
        raise
    except Exception:
        # The CSV, ZIP and XML parsers can raise different exceptions for malformed input.
        raise invalid_file([{"message": "Unable to parse catalog file"}]) from None
    finally:
        rows.close()
    if errors or not products:
        raise invalid_file(errors or [{"message": "Catalog has no products"}])
    return products


async def import_products(db: AsyncSession, shop_id: UUID, products: list[ProductCreate]) -> ImportResult:
    # Existing products are locked in the same order used by checkout.
    existing = (await db.scalars(
        select(Product).where(Product.shop_id == shop_id, Product.sku.in_([row.sku for row in products]))
        .order_by(Product.id).with_for_update()
    )).all()
    by_sku = {product.sku: product for product in existing}
    created = updated = 0
    for row in sorted(products, key=lambda product: product.sku):
        values = row.model_dump(exclude={"is_active", "image_url"})
        product = by_sku.get(row.sku)
        if product is None:
            stmt = insert(Product).values(shop_id=shop_id, **values).on_conflict_do_nothing(
                constraint="uq_product_shop_sku")
            if await db.scalar(stmt.returning(Product.id)) is not None:
                created += 1
                continue
            product = await db.scalar(select(Product).where(
                Product.shop_id == shop_id, Product.sku == row.sku).with_for_update())
        for field, value in values.items():
            setattr(product, field, value)
        updated += 1
    return ImportResult(created=created, updated=updated)
