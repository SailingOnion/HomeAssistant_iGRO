"""Unit tests for Lighting & DLI / PPFD Tracking (Issue #4)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from custom_components.igro.calculations import (
    compute_dli_step,
    convert_to_ppfd,
    estimate_projected_dli,
    evaluate_dli_status,
    get_effective_dli_targets,
)
from custom_components.igro.database import IGroDatabase


def test_ppfd_lux_conversion_and_dli_integration() -> None:
    """Lux/kLux convert accurately to PPFD, and DLI integrates µmol/m²/s into mol/m²."""
    assert convert_to_ppfd(40000.0, "lx", 0.015) == 600.0
    assert convert_to_ppfd(40.0, "klx", 0.015) == 600.0
    assert convert_to_ppfd(850.0, "µmol/m²/s", 0.015) == 850.0
    assert convert_to_ppfd(50000.0, "lux", 0.012) == 600.0  # HPS factor

    now = datetime(2026, 6, 1, 12, 0, 0, tzinfo=UTC)
    # 1000 µmol/m²/s for 1000 seconds = 1.0 mol/m²
    assert (
        compute_dli_step(1000.0, (now - timedelta(seconds=1000)).isoformat(), now)
        == 1.0
    )
    # Outage guard (> 1 hour gap ignored)
    assert (
        compute_dli_step(1000.0, (now - timedelta(hours=2)).isoformat(), now) == 0.0
    )

    # Projected full-day DLI
    assert estimate_projected_dli(600.0, 18.0) == 38.88
    assert estimate_projected_dli(1000.0, 12.0) == 43.2


def test_stage_aware_dli_targets_and_alert_evaluation() -> None:
    """DLI targets adapt to stage and avoid false low-DLI alerts early in the day."""
    assert get_effective_dli_targets({}, [{"stage": "seedling"}]) == (12.0, 18.0)
    assert get_effective_dli_targets({}, [{"stage": "vegetative"}]) == (25.0, 40.0)
    assert get_effective_dli_targets(
        {}, [{"stage": "vegetative"}, {"stage": "flowering"}]
    ) == (40.0, 55.0)
    assert get_effective_dli_targets(
        {"target_dli_min": 30.0, "target_dli_max": 45.0}, [{"stage": "flowering"}]
    ) == (30.0, 45.0)

    # Morning: actual DLI is 2.0, projected is 38.88 (inside 25–40) -> optimal
    assert (
        evaluate_dli_status(2.0, 38.88, 25.0, 40.0, is_lights_on=True) == "optimal"
    )
    # Daytime under-lit: projected 18.0 < 25.0 -> low
    assert evaluate_dli_status(4.0, 18.0, 25.0, 40.0, is_lights_on=True) == "low"
    # Over-lit: actual DLI already exceeds 55.0 -> high
    assert evaluate_dli_status(58.0, 62.0, 40.0, 55.0, is_lights_on=True) == "high"
    # Lights off end-of-day: actual 20.0 < 25.0 -> low
    assert evaluate_dli_status(20.0, 0.0, 25.0, 40.0, is_lights_on=False) == "low"
    assert evaluate_dli_status(32.0, 0.0, 25.0, 40.0, is_lights_on=False) == "optimal"


@pytest.mark.asyncio
async def test_database_dli_persistence_and_midnight_rollover(tmp_path: Path) -> None:
    """DLI persists across restarts, tracks avg/peak PPFD, and resets on midnight rollover."""
    db = IGroDatabase(tmp_path / "dli.db")
    await db.async_initialize()

    env = await db.async_create_environment(
        {
            "name": "Flower Tent",
            "light_sensor_entity_id": "sensor.tent_lux",
            "lux_to_ppfd_factor": 0.015,
            "light_power_entity_id": "sensor.led_power",
            "target_dli_min": 40.0,
            "target_dli_max": 55.0,
        }
    )
    assert env["light_sensor_entity_id"] == "sensor.tent_lux"
    assert env["lux_to_ppfd_factor"] == 0.015

    # Two samples on June 1
    e1 = await db.async_record_dli_step(
        env["id"],
        delta_dli=10.5,
        ppfd=700.0,
        sample_at_iso="2026-06-01T10:00:00+00:00",
        snapshot_date="2026-06-01",
    )
    e2 = await db.async_record_dli_step(
        env["id"],
        delta_dli=15.0,
        ppfd=900.0,
        sample_at_iso="2026-06-01T14:00:00+00:00",
        snapshot_date="2026-06-01",
    )
    assert e1 is not None and e2 is not None
    assert e2["dli_today_mol"] == 25.5
    assert e2["dli_today_date"] == "2026-06-01"

    # Midnight rollover to June 2 resets dli_today_mol while keeping June 1 snapshot
    e3 = await db.async_record_dli_step(
        env["id"],
        delta_dli=1.2,
        ppfd=650.0,
        sample_at_iso="2026-06-02T06:30:00+00:00",
        snapshot_date="2026-06-02",
    )
    assert e3 is not None
    assert e3["dli_today_mol"] == 1.2
    assert e3["dli_today_date"] == "2026-06-02"

    snap = await db.async_get_snapshot()
    dli_snaps = {s["snapshot_date"]: s for s in snap["dli_snapshots"]}
    assert dli_snaps["2026-06-01"]["dli_mol"] == 25.5
    assert dli_snaps["2026-06-01"]["avg_ppfd"] == 800.0
    assert dli_snaps["2026-06-01"]["peak_ppfd"] == 900.0
    assert dli_snaps["2026-06-02"]["dli_mol"] == 1.2

    reset = await db.async_reset_environment_dli(env["id"])
    assert reset is not None
    assert reset["dli_today_mol"] == 0.0
