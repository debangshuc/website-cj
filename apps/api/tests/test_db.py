from __future__ import annotations

from typing import cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import transaction


class _FakeTransaction:
    def __init__(self) -> None:
        self.exited = False

    async def __aenter__(self) -> None:
        return None

    async def __aexit__(self, *_: object) -> bool:
        self.exited = True
        return False


class _FakeSession:
    def __init__(self, already_in_transaction: bool) -> None:
        self._already_in_transaction = already_in_transaction
        self.opened = _FakeTransaction()

    def in_transaction(self) -> bool:
        return self._already_in_transaction

    def begin(self) -> _FakeTransaction:
        return self.opened


async def test_transaction_reuses_an_open_transaction() -> None:
    session = _FakeSession(already_in_transaction=True)

    async with transaction(cast(AsyncSession, session)) as active:
        assert active is session

    assert session.opened.exited is False


async def test_transaction_wraps_a_fresh_session() -> None:
    session = _FakeSession(already_in_transaction=False)

    async with transaction(cast(AsyncSession, session)) as active:
        assert active is session

    assert session.opened.exited is True


async def test_transaction_propagates_exceptions() -> None:
    session = _FakeSession(already_in_transaction=False)

    with pytest.raises(RuntimeError, match="rollback"):
        async with transaction(cast(AsyncSession, session)):
            raise RuntimeError("rollback me")

    assert session.opened.exited is True
