"""Activity writer interface smoke test (no database)."""

from __future__ import annotations

import json
from typing import Any
from uuid import uuid4

from app.core.activity import ActivityEntry, SqlActivityWriter


class RecordingSession:
    def __init__(self) -> None:
        self.calls: list[tuple[Any, dict[str, Any]]] = []

    async def execute(self, statement: Any, parameters: dict[str, Any]) -> None:
        self.calls.append((statement, parameters))


async def test_sql_activity_writer_passes_contract_fields() -> None:
    session = RecordingSession()
    writer = SqlActivityWriter(session)  # type: ignore[arg-type]
    entity_id = uuid4()

    await writer.record(
        ActivityEntry(
            actor_id=None,
            actor_name="Retro Chibi Owner",
            action="product.created",
            entity_type="product",
            summary="Created product RC-0001",
            entity_id=entity_id,
            metadata={"sku": "RC-0001"},
        )
    )

    assert len(session.calls) == 1
    _, parameters = session.calls[0]
    assert parameters["actor_name"] == "Retro Chibi Owner"
    assert parameters["action"] == "product.created"
    assert parameters["entity_type"] == "product"
    assert parameters["entity_id"] == entity_id
    assert parameters["summary"] == "Created product RC-0001"
    assert json.loads(str(parameters["metadata"])) == {"sku": "RC-0001"}
