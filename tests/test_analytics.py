"""Unit tests for Plant Analytics & Environment Optimal-Range Metrics (Issue #8)."""

from __future__ import annotations

from pathlib import Path

import pytest

from custom_components.igro.calculations import (
    build_plant_analytics,
    compute_optimal_range_pct,
)
from custom_components.igro.database import IGroDatabase


def test_build_plant_analytics_series_and_kpis() -> None:
    """build_plant_analytics extracts height, pH, EC, water volume, growth rate & stage markers."""
    logs = [
        {
            "logged_at": "2026-04-01T10:00:00+00:00",
            "log_type": "measurement",
            "height_cm": 20.0,
            "status": "completed",
        },
        {
            "logged_at": "2026-04-02T10:00:00+00:00",
            "log_type": "feed",
            "water_volume_ml": 1500.0,
            "ph": 6.0,
            "runoff_ph": 6.2,
            "ec": 1.2,
            "runoff_ec": 1.4,
            "status": "completed",
        },
        {
            "logged_at": "2026-04-05T10:00:00+00:00",
            "log_type": "feed",
            "water_volume_ml": 2500.0,
            "ph": 6.2,
            "runoff_ph": 6.4,
            "ec": 1.4,
            "runoff_ec": 1.6,
            "height_cm": 30.0,
            "status": "completed",
        },
        # Planned future entry must be excluded from historical trend charts
        {
            "logged_at": "2026-04-10T10:00:00+00:00",
            "log_type": "water",
            "water_volume_ml": 3000.0,
            "height_cm": 99.0,
            "status": "planned",
        },
    ]
    stage_history = [
        {"stage": "vegetative", "started_at": "2026-04-01T00:00:00+00:00"},
        {"stage": "flowering", "started_at": "2026-04-04T00:00:00+00:00"},
    ]

    res = build_plant_analytics(logs, stage_history)
    assert len(res["height"]) == 2
    assert res["height"][0]["cm"] == 20.0
    assert res["height"][1]["in"] == round(30.0 / 2.54, 2)
    assert res["summary"]["growth_rate_cm_day"] == 2.5  # +10cm / 4 days

    assert len(res["ph"]) == 2
    assert res["summary"]["avg_input_ph"] == 6.1
    assert res["summary"]["avg_runoff_ph"] == 6.3

    assert len(res["ec"]) == 2
    assert res["summary"]["avg_input_ec"] == 1.3
    assert res["summary"]["avg_runoff_ec"] == 1.5

    assert len(res["water_volume"]) == 2
    assert res["summary"]["total_water_ml"] == 4000.0
    assert res["summary"]["avg_water_ml"] == 2000.0
    assert res["summary"]["avg_water_interval_days"] == 3.0

    assert len(res["stage_markers"]) == 2
    assert res["stage_markers"][1]["label"] == "Flowering"


def test_compute_optimal_range_pct_time_weighted() -> None:
    """Time-weighted optimal percentage weights longer intervals accurately."""
    # 0s -> 300s at 1.0 kPa (optimal, 300s), 300s -> 400s at 2.0 kPa (high, 100s) -> 75% optimal
    samples = [
        (0.0, 1.0),
        (300.0, 2.0),
        (400.0, 1.1),
    ]
    stats = compute_optimal_range_pct(samples, 0.8, 1.2)
    assert stats["count"] == 3
    assert stats["min"] == 1.0
    assert stats["max"] == 2.0
    assert stats["optimal_pct"] == 75.0

    empty = compute_optimal_range_pct([], 0.8, 1.2)
    assert empty["count"] == 0
    assert empty["optimal_pct"] is None


@pytest.mark.asyncio
async def test_database_plant_analytics_inputs_with_cutoff(tmp_path: Path) -> None:
    """DB analytics query returns completed logs filtered by since_iso and stage history."""
    db = IGroDatabase(tmp_path / "igro_analytics.db")
    await db.async_initialize()

    plant = await db.async_create_plant(
        {"name": "Chart Plant", "stage": "vegetative", "started_at": "2026-03-01"}
    )
    await db.async_create_log(
        {
            "plant_id": plant["id"],
            "log_type": "measurement",
            "height_cm": 15.0,
            "logged_at": "2026-03-05T10:00:00+00:00",
        }
    )
    await db.async_create_log(
        {
            "plant_id": plant["id"],
            "log_type": "feed",
            "water_volume_ml": 1800.0,
            "ph": 6.1,
            "ec": 1.5,
            "height_cm": 35.0,
            "logged_at": "2026-03-20T10:00:00+00:00",
        }
    )

    all_inputs = await db.async_get_plant_analytics_inputs(plant["id"])
    assert len(all_inputs["logs"]) == 2
    assert len(all_inputs["stage_history"]) == 1

    recent_inputs = await db.async_get_plant_analytics_inputs(
        plant["id"], since_iso="2026-03-10T00:00:00+00:00"
    )
    assert len(recent_inputs["logs"]) == 1
    assert recent_inputs["logs"][0]["height_cm"] == 35.0
