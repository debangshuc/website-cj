"""Opt-in PostgreSQL integration test for the CSV exports (BE-ADM-03).

Skipped unless all destructive-test guards are present (13-testing-strategy §6):

    APP_ENV=test
    TEST_DATABASE_URL=postgresql+asyncpg://postgres@127.0.0.1:55432/retro_chibi
    ALLOW_DESTRUCTIVE_TESTS=true

Migrations must already be applied (`scripts/dev-db.ps1 reset`). The test proves the
real SQL filters, IST date boundaries, line-level rows and the activity entry against
the disposable local PostgreSQL 18 cluster. It cleans up everything it creates.
"""

from __future__ import annotations

import csv
import io
import json
import os
from collections.abc import AsyncIterator, Sequence
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.auth import CurrentUser
from app.modules.catalog.models import ProductInsert
from app.modules.catalog.repository import SqlProductRepository
from app.modules.exports.csv_format import PRODUCT_HEADERS, SALES_HEADERS
from app.modules.exports.service import ExportService, PreparedExport
from app.modules.inventory.repository import SqlInventoryRepository
from app.modules.sales.repository import SqlSalesRepository
from app.modules.sales.schemas import SaleCreate, SaleLineCreate, SaleVoid
from app.modules.sales.service import SalesService, build_sale_filters

DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "")
ALLOW_DESTRUCTIVE = os.environ.get("ALLOW_DESTRUCTIVE_TESTS") == "true"

pytestmark = pytest.mark.skipif(
    not DATABASE_URL or not ALLOW_DESTRUCTIVE,
    reason=(
        "Set TEST_DATABASE_URL and ALLOW_DESTRUCTIVE_TESTS=true after applying migrations "
        "to the disposable local PostgreSQL 18 cluster."
    ),
)


def _user(actor_id: UUID) -> CurrentUser:
    return CurrentUser(
        id=actor_id,
        email=f"dbtest-{str(actor_id)[:8]}@example.invalid",
        full_name="Local Export Test",
        role="owner",
        is_active=True,
    )


def _sales_service(session: AsyncSession) -> SalesService:
    return SalesService(
        SqlSalesRepository(session),
        SqlInventoryRepository(session),
        session,
    )


async def _consume(prepared: PreparedExport) -> tuple[bytes, list[list[str]]]:
    chunks: list[bytes] = []
    async for chunk in prepared.content:
        chunks.append(chunk)
    content = b"".join(chunks)
    assert content.startswith(b"\xef\xbb\xbf")
    assert content.count(b"\n") == content.count(b"\r\n")
    rows = list(csv.reader(io.StringIO(content[3:].decode("utf-8"), newline="")))
    return content, rows


async def _insert_actor(session: AsyncSession, actor_id: UUID, run: str) -> None:
    await session.execute(
        text("insert into auth.users (id, email) values (:id, :email)"),
        {"id": actor_id, "email": f"dbexp-{run}-{str(actor_id)[:6]}@example.invalid"},
    )
    await session.commit()


async def _category_id(session: AsyncSession) -> UUID:
    result = await session.execute(
        text("select id from public.categories where name = 'Uncategorized'")
    )
    return UUID(str(result.scalar_one()))


async def _seed_product(
    session: AsyncSession,
    *,
    actor_id: UUID,
    category_id: UUID,
    run: str,
    suffix: str,
    name: str,
    stock: int,
    purchase_price_paise: int,
    selling_price_paise: int,
    is_active: bool = True,
) -> UUID:
    repository = SqlProductRepository(session)
    record = await repository.insert_product(
        ProductInsert(
            name=name,
            sku=f"DBEXP-{run}-{suffix}",
            description=None,
            category_id=category_id,
            purchase_price_paise=purchase_price_paise,
            selling_price_paise=selling_price_paise,
            stock_quantity=stock,
            low_stock_threshold=5,
            actor_id=actor_id,
        )
    )
    assert record is not None
    if not is_active:
        archived = await repository.set_active(
            record.id,
            is_active=False,
            actor_id=actor_id,
            expected_active=True,
            require_zero_stock=True,
        )
        assert archived is not None
    await session.commit()
    return record.id


async def _payment_method_id(session: AsyncSession, name: str) -> UUID:
    result = await session.execute(
        text("select id from public.payment_methods where name = :name"),
        {"name": name},
    )
    return UUID(str(result.scalar_one()))


async def _sale_code(session: AsyncSession, sale_id: UUID) -> str:
    result = await session.execute(
        text("select sale_code from public.sales where id = :sale_id"),
        {"sale_id": sale_id},
    )
    return str(result.scalar_one())


async def _create_sale(
    session: AsyncSession,
    user: CurrentUser,
    *,
    payment_method_id: UUID,
    sold_at: str,
    items: Sequence[tuple[UUID, int]],
    customer_name: str,
) -> UUID:
    payload = SaleCreate(
        client_reference=uuid4(),
        sold_at=datetime.fromisoformat(sold_at),
        payment_method_id=payment_method_id,
        customer_name=customer_name,
        customer_phone="+91 98765 43210",
        note="=DB export note",
        items=[
            SaleLineCreate(product_id=product_id, quantity=quantity)
            for product_id, quantity in items
        ],
    )
    result = await _sales_service(session).create_sale(user, payload)
    return result.sale.id


async def _cleanup(
    session: AsyncSession,
    *,
    actor_id: UUID,
    product_ids: Sequence[UUID],
) -> None:
    await session.execute(
        text("delete from public.activity_log where actor_id = :actor_id"),
        {"actor_id": actor_id},
    )
    if product_ids:
        await session.execute(
            text(
                "delete from public.inventory_movements where product_id in :product_ids"
            ).bindparams(bindparam("product_ids", expanding=True)),
            {"product_ids": list(product_ids)},
        )
    await session.execute(
        text("delete from public.sales where created_by = :actor_id"),
        {"actor_id": actor_id},
    )
    if product_ids:
        await session.execute(
            text("delete from public.products where id in :product_ids").bindparams(
                bindparam("product_ids", expanding=True)
            ),
            {"product_ids": list(product_ids)},
        )
    await session.execute(
        text("delete from auth.users where id = :actor_id"),
        {"actor_id": actor_id},
    )
    await session.commit()


async def _export_activity(session: AsyncSession, actor_id: UUID) -> list[dict[str, Any]]:
    result = await session.execute(
        text(
            """
            select action, entity_type, metadata
            from public.activity_log
            where actor_id = :actor_id and action = 'export.downloaded'
            order by created_at asc, id asc
            """
        ),
        {"actor_id": actor_id},
    )
    return [
        {
            "action": row.action,
            "entity_type": row.entity_type,
            "metadata": row.metadata,
        }
        for row in result.mappings().all()
    ]


def _metadata(entry: dict[str, Any]) -> dict[str, Any]:
    value = entry["metadata"]
    if isinstance(value, str):
        return dict(json.loads(value))
    return dict(value)


@pytest.fixture
async def session() -> AsyncIterator[AsyncSession]:
    assert os.environ.get("APP_ENV") == "test"
    engine = create_async_engine(DATABASE_URL, poolclass=NullPool)
    async with AsyncSession(bind=engine, expire_on_commit=False) as db_session:
        try:
            yield db_session
        finally:
            await db_session.close()
    await engine.dispose()


@pytest.fixture(autouse=True)
def _future_clock(monkeypatch: pytest.MonkeyPatch) -> None:
    fixed = datetime(2026, 12, 12, 12, 0, tzinfo=UTC)
    monkeypatch.setattr("app.modules.sales.service.utcnow", lambda: fixed)


async def test_exports_against_local_postgres(
    session: AsyncSession,
) -> None:
    run = uuid4().hex[:8]
    actor_id = uuid4()
    user = _user(actor_id)
    await _insert_actor(session, actor_id, run)
    category_id = await _category_id(session)

    product_ids: list[UUID] = []
    try:
        pin_id = await _seed_product(
            session,
            actor_id=actor_id,
            category_id=category_id,
            run=run,
            suffix="PIN",
            name=f"DBEXP {run} Pin",
            stock=50,
            purchase_price_paise=18_000,
            selling_price_paise=39_900,
        )
        tee_id = await _seed_product(
            session,
            actor_id=actor_id,
            category_id=category_id,
            run=run,
            suffix="TEE",
            name=f"DBEXP {run} Tee",
            stock=2,
            purchase_price_paise=4_000,
            selling_price_paise=12_900,
        )
        archived_id = await _seed_product(
            session,
            actor_id=actor_id,
            category_id=category_id,
            run=run,
            suffix="OLD",
            name=f"DBEXP {run} Old",
            stock=0,
            purchase_price_paise=1_000,
            selling_price_paise=2_000,
            is_active=False,
        )
        injected_id = await _seed_product(
            session,
            actor_id=actor_id,
            category_id=category_id,
            run=run,
            suffix="INJ",
            name=f"=SUM(1,1) DBEXP {run}",
            stock=10,
            purchase_price_paise=1_000,
            selling_price_paise=2_000,
        )
        product_ids = [pin_id, tee_id, archived_id, injected_id]

        exports = ExportService(
            SqlProductRepository(session),
            SqlSalesRepository(session),
            session,
        )

        prepared = await exports.prepare_products(
            user,
            q=run,
            category_id=None,
            stock="all",
            sort="name_asc",
            include_archived=False,
        )
        _, rows = await _consume(prepared)
        assert rows[0] == list(PRODUCT_HEADERS)
        assert len(rows) == 4  # header + three active products; archived excluded
        by_sku = {row[1]: row for row in rows[1:]}
        assert f"DBEXP-{run}-PIN" in by_sku
        assert f"DBEXP-{run}-TEE" in by_sku
        assert f"DBEXP-{run}-OLD" not in by_sku
        assert by_sku[f"DBEXP-{run}-TEE"][8] == "low"
        assert by_sku[f"DBEXP-{run}-INJ"][0] == f"'=SUM(1,1) DBEXP {run}"

        prepared = await exports.prepare_products(
            user,
            q=run,
            category_id=None,
            stock="all",
            sort="name_asc",
            include_archived=True,
        )
        _, rows = await _consume(prepared)
        assert len(rows) == 5
        assert f"DBEXP-{run}-OLD" in {row[1] for row in rows[1:]}

        prepared = await exports.prepare_products(
            user,
            q=run,
            category_id=None,
            stock="low",
            sort="name_asc",
            include_archived=False,
        )
        _, rows = await _consume(prepared)
        assert [row[1] for row in rows[1:]] == [f"DBEXP-{run}-TEE"]

        activity = await _export_activity(session, actor_id)
        assert [entry["action"] for entry in activity] == ["export.downloaded"] * 3
        assert _metadata(activity[0])["row_count"] == 3

        upi = await _payment_method_id(session, "UPI")
        cash = await _payment_method_id(session, "Cash")
        first_sale = await _create_sale(
            session,
            user,
            payment_method_id=upi,
            sold_at="2026-12-10T10:00:00+05:30",
            items=[(pin_id, 2), (tee_id, 1)],
            customer_name=f"DBEXP {run} First",
        )
        second_sale = await _create_sale(
            session,
            user,
            payment_method_id=cash,
            sold_at="2026-12-11T12:00:00+05:30",
            items=[(pin_id, 1)],
            customer_name=f"DBEXP {run} Second",
        )
        first_code = await _sale_code(session, first_sale)
        second_code = await _sale_code(session, second_sale)

        prepared = await exports.prepare_sales(
            user,
            q=run,
            from_date=datetime(2026, 12, 10).date(),
            to_date=datetime(2026, 12, 11).date(),
            payment_method_id=None,
            status="all",
            product_id=None,
            sort="sold_at_asc",
        )
        _, rows = await _consume(prepared)
        assert rows[0] == list(SALES_HEADERS)
        assert len(rows) == 4  # header + three line rows
        assert [row[0] for row in rows[1:]].count(first_code) == 2
        assert [row[0] for row in rows[1:]].count(second_code) == 1
        pin_row = next(row for row in rows[1:] if row[6] == f"DBEXP {run} Pin" and row[8] == "2")
        assert pin_row[1] == "2026-12-10 10:00:00"
        assert pin_row[3] == "UPI"
        assert pin_row[5] == "'+91 98765 43210"
        assert pin_row[9] == "399.00"
        assert pin_row[10] == "798.00"
        assert pin_row[11] == "180.00"
        assert pin_row[12] == "360.00"
        assert pin_row[13] == "438.00"
        assert pin_row[14] == "927.00"
        assert pin_row[17] == "Local Export Test"
        assert pin_row[18] == "'=DB export note"

        prepared = await exports.prepare_sales(
            user,
            q=run,
            from_date=datetime(2026, 12, 10).date(),
            to_date=datetime(2026, 12, 10).date(),
            payment_method_id=None,
            status="all",
            product_id=None,
            sort="sold_at_asc",
        )
        _, rows = await _consume(prepared)
        assert len(rows) == 3
        assert prepared.filename == "retro-chibi-sales_2026-12-10_2026-12-10.csv"

        prepared = await exports.prepare_sales(
            user,
            q=run,
            from_date=datetime(2026, 12, 10).date(),
            to_date=datetime(2026, 12, 11).date(),
            payment_method_id=cash,
            status="all",
            product_id=None,
            sort="sold_at_asc",
        )
        _, rows = await _consume(prepared)
        assert len(rows) == 2
        assert rows[1][0] == second_code

        prepared = await exports.prepare_sales(
            user,
            q=run,
            from_date=datetime(2026, 12, 10).date(),
            to_date=datetime(2026, 12, 11).date(),
            payment_method_id=None,
            status="all",
            product_id=tee_id,
            sort="sold_at_asc",
        )
        _, rows = await _consume(prepared)
        assert len(rows) == 3  # both lines of the sale containing the tee

        await _sales_service(session).void_sale(
            user,
            first_sale,
            SaleVoid(reason="DB export void test"),
        )
        filters = build_sale_filters(
            user,
            q=run,
            from_date=datetime(2026, 12, 10).date(),
            to_date=datetime(2026, 12, 11).date(),
            payment_method_id=None,
            status="void",
            product_id=None,
            sort="sold_at_asc",
            page=1,
            page_size=25,
        )
        void_lines = [
            line async for line in SqlSalesRepository(session).iter_lines_for_export(filters)
        ]
        assert len(void_lines) == 2
        assert {line.sale_code for line in void_lines} == {first_code}
    finally:
        await _cleanup(session, actor_id=actor_id, product_ids=product_ids)
