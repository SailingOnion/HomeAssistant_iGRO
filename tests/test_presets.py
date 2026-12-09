"""Unit tests for nutrient preset recipes, volume scaling, and stage suggestions."""

from __future__ import annotations

import asyncio
from pathlib import Path
import sys
import tempfile
from typing import Any

from homeassistant.components import websocket_api
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from custom_components.igro.calculations import (
    scale_nutrients_for_volume,
    suggest_presets_for_plant,
)
from custom_components.igro.const import DOMAIN
from custom_components.igro.database import IGroDatabase
from custom_components.igro.websocket_api import ws_create_log


def test_scale_nutrients_for_volume() -> None:
    nutrients = [
        {"name": "Cal-Mag", "amount": 2, "unit": "mL/L"},
        {"name": "Bloom A", "amount": "3.5", "unit": "mL/L"},
        {"name": "Dry Booster", "amount": 4, "unit": "g/gal"},
        {"name": "Flat Additive", "amount": 5, "unit": "mL"},
    ]

    # 4000 mL = 4.0 L (~1.0567 US gal)
    scaled = scale_nutrients_for_volume(nutrients, 4000)
    assert scaled[0]["total_amount"] == 8.0
    assert scaled[0]["total_unit"] == "mL"
    assert scaled[1]["total_amount"] == 14.0
    assert scaled[1]["total_unit"] == "mL"
    assert 4.2 <= scaled[2]["total_amount"] <= 4.3
    assert scaled[2]["total_unit"] == "g"
    assert scaled[3]["total_amount"] == 5.0
    assert scaled[3]["total_unit"] == "mL"

    # Without volume, returns entries without total_amount
    unscaled = scale_nutrients_for_volume(nutrients, None)
    assert "total_amount" not in unscaled[0]


def test_suggest_presets_for_plant() -> None:
    presets = [
        {"id": "any", "name": "Universal Cal-Mag", "stage": None, "week_start": None, "week_end": None},
        {"id": "veg_all", "name": "General Veg", "stage": "vegetative", "week_start": None, "week_end": None},
        {"id": "veg_w2_4", "name": "Veg Week 2-4", "stage": "vegetative", "week_start": 2, "week_end": 4},
        {"id": "veg_w5", "name": "Late Veg", "stage": "vegetative", "week_start": 5, "week_end": 8},
        {"id": "flower", "name": "Bloom Base", "stage": "flowering", "week_start": 1, "week_end": 4},
    ]

    plant = {"stage": "vegetative", "stage_week": 3}
    suggested = suggest_presets_for_plant(plant, presets)
    ids = [p["id"] for p in suggested]
    assert ids == ["veg_w2_4", "veg_all", "any"]


def test_database_nutrient_presets_crud() -> None:
    async def _run() -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = IGroDatabase(Path(tmp) / "igro.db")
            await db.async_initialize()

            created = await db.async_create_nutrient_preset(
                {
                    "name": "Veg Week 2-4 Base",
                    "stage": "vegetative",
                    "week_start": 2,
                    "week_end": 4,
                    "target_ph": 6.0,
                    "target_ec": 1.4,
                    "target_ppm": 700,
                    "nutrients": [
                        {"name": "Cal-Mag", "amount": 2, "unit": "mL/L"},
                        {"name": "Grow A", "amount": 3, "unit": "mL/L"},
                    ],
                    "notes": "Mix Cal-Mag first",
                }
            )
            assert created["name"] == "Veg Week 2-4 Base"
            assert len(created["nutrients"]) == 2
            assert created["week_start"] == 2

            # List & snapshot include the preset
            listed = await db.async_list_nutrient_presets(stage="vegetative")
            assert len(listed) == 1
            snap = await db.async_get_snapshot()
            assert len(snap["nutrient_presets"]) == 1

            # Update preset
            updated = await db.async_update_nutrient_preset(
                created["id"],
                {
                    "target_ec": 1.6,
                    "nutrients": [
                        {"name": "Cal-Mag", "amount": 2, "unit": "mL/L"},
                        {"name": "Grow A", "amount": 4, "unit": "mL/L"},
                    ],
                },
            )
            assert updated is not None
            assert updated["target_ec"] == 1.6
            assert updated["nutrients"][1]["amount"] == 4

            # Delete preset
            assert await db.async_delete_nutrient_preset(created["id"]) is True
            assert await db.async_get_nutrient_preset(created["id"]) is None

    asyncio.run(_run())


@pytest.mark.asyncio
async def test_ws_create_log_inline_save_as_recipe(tmp_path: Path) -> None:
    """Logging a feed with save_as_recipe creates both journal log(s) and a Feed Recipe (#42)."""
    db = IGroDatabase(tmp_path / "igro.db")
    await db.async_initialize()
    p1 = await db.async_create_plant({"name": "Northern Lights #1", "stage": "flowering"})
    p2 = await db.async_create_plant({"name": "Northern Lights #2", "stage": "flowering"})

    class _FakeBus:
        def __init__(self) -> None:
            self.events: list[tuple[str, dict[str, Any]]] = []

        def async_fire(self, event_type: str, event_data: dict[str, Any]) -> None:
            self.events.append((event_type, event_data))

    class _FakeCoordinator:
        def __init__(self) -> None:
            self.db = db
            self.data: dict[str, Any] = {"plants": {p1["id"]: p1, p2["id"]: p2}}
            self.refreshes = 0

        async def async_refresh(self) -> None:
            self.refreshes += 1

        def get_environment_readings_for_plant(self, plant_id: str | None) -> dict[str, Any]:
            return {"temp_c": 24.5, "humidity": 50.0, "vpd_kpa": 1.25}

    class _FakeConnection:
        def __init__(self) -> None:
            self.results: list[tuple[int, dict[str, Any]]] = []
            self.errors: list[tuple[int, str, str]] = []

        def send_result(self, msg_id: int, payload: dict[str, Any]) -> None:
            self.results.append((msg_id, payload))

        def send_error(self, msg_id: int, code: str, message: str) -> None:
            self.errors.append((msg_id, code, message))

    class _FakeHass:
        def __init__(self, coord: _FakeCoordinator) -> None:
            self.data = {DOMAIN: {"coordinator": coord}}
            self.bus = _FakeBus()

    coord = _FakeCoordinator()
    hass = _FakeHass(coord)
    conn = _FakeConnection()

    handler = ws_create_log
    while hasattr(handler, "__wrapped__"):
        handler = handler.__wrapped__

    # Validate voluptuous WS schema accepts save_as_recipe
    ws_schema_def = getattr(ws_create_log, "_ws_schema", None)
    validator = (
        websocket_api.BASE_COMMAND_MESSAGE_SCHEMA.extend(ws_schema_def)
        if isinstance(ws_schema_def, dict)
        else (ws_schema_def or (lambda m: m))
    )

    raw_nutrients = [
        {"name": "Bloom A", "amount": "3", "unit": "mL/L"},
        {"name": "Cal-Mag", "amount": "1.5", "unit": "mL/L"},
    ]
    scaled_nutrients = scale_nutrients_for_volume(raw_nutrients, 4000)

    msg = validator(
        {
            "id": 1,
            "type": f"{DOMAIN}/logs/create",
            "data": {
                "plant_id": p1["id"],
                "log_type": "feed",
                "title": "Week 4 Bloom Feed",
                "water_volume_ml": 4000,
                "ph": 6.0,
                "ec": 1.8,
                "nutrients": scaled_nutrients,
                "notes": "Mix Cal-Mag first",
            },
            "save_as_recipe": {
                "name": "Flower Wk 4 Recipe",
                "stage": "flowering",
                "week_start": 4,
                "week_end": 5,
                "nutrients": raw_nutrients,
            },
        }
    )
    await handler(hass, conn, msg)
    assert not conn.errors
    assert coord.refreshes == 1

    _, result = conn.results[-1]
    assert result["count"] == 1
    assert result["log"]["nutrients"][0]["total_amount"] == 12.0
    saved = result["saved_preset"]
    assert saved is not None
    assert saved["name"] == "Flower Wk 4 Recipe"
    assert saved["stage"] == "flowering"
    assert saved["target_ph"] == 6.0
    assert saved["target_ec"] == 1.8
    # Saved recipe must preserve unscaled per-liter dosages
    assert saved["nutrients"][0]["amount"] == "3"
    assert saved["nutrients"][0]["unit"] == "mL/L"
    assert "total_amount" not in saved["nutrients"][0]

    # Batch feed log with save_as_recipe also saves one recipe and logs all targeted plants
    batch_msg = validator(
        {
            "id": 2,
            "type": f"{DOMAIN}/logs/create",
            "plant_ids": [p1["id"], p2["id"]],
            "split_water_volume": True,
            "data": {
                "log_type": "feed",
                "title": "Batch Flush",
                "water_volume_ml": 4000,
                "nutrients": scaled_nutrients,
            },
            "save_as_recipe": {
                "name": "Batch Bloom Recipe",
                "nutrients": raw_nutrients,
            },
        }
    )
    await handler(hass, conn, batch_msg)
    _, batch_result = conn.results[-1]
    assert batch_result["count"] == 2
    assert batch_result["saved_preset"]["name"] == "Batch Bloom Recipe"
    all_presets = await db.async_list_nutrient_presets()
    assert len(all_presets) == 2
