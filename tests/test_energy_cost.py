"""Unit tests for Grow Energy & Cost-Per-Gram Tracking (Issue #12)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from custom_components.igro.calculations import (
    allocate_energy_and_costs,
    compute_energy_step_delta,
    normalize_tariff_rate,
    to_kwh,
    to_watts,
)
from custom_components.igro.database import IGroDatabase


def test_unit_conversions_and_tariff_normalization() -> None:
    """Power, energy, and time-of-use tariff units normalize cleanly."""
    assert to_watts(480.0, "W") == 480.0
    assert to_watts(0.5, "kW") == 500.0
    assert to_watts(1500.0, "mW") == 1.5

    assert to_kwh(1.25, "kWh") == 1.25
    assert to_kwh(500.0, "Wh") == 0.5
    assert to_kwh(0.01, "MWh") == 10.0

    assert normalize_tariff_rate(0.28, "£/kWh") == 0.28
    assert normalize_tariff_rate(28.0, "p/kWh") == 0.28
    assert normalize_tariff_rate(15.5, "c/kWh") == 0.155
    assert normalize_tariff_rate(0.18, "$/kWh") == 0.18


def test_energy_step_delta_kwh_and_riemann_fallback() -> None:
    """Energy integration uses kWh sensor deltas when present, else Riemann W fallback."""
    now = datetime(2026, 6, 1, 12, 30, tzinfo=UTC)

    # 1. Cumulative kWh delta across two plugs
    step = compute_energy_step_delta(
        energy_readings_kwh={"sensor.light_kwh": 12.5, "sensor.fan_kwh": 3.2},
        prev_energy_readings_kwh={"sensor.light_kwh": 12.0, "sensor.fan_kwh": 3.0},
        power_w=500.0,
        last_sample_at=(now - timedelta(minutes=30)).isoformat(),
        now_utc=now,
        tariff_rate=0.30,
    )
    assert step["delta_kwh"] == 0.7
    assert step["delta_cost"] == 0.21
    assert step["updated_readings"]["sensor.light_kwh"] == 12.5

    # 2. Smart plug reset to 0 and accumulated 0.2 kWh
    reset_step = compute_energy_step_delta(
        energy_readings_kwh={"sensor.light_kwh": 0.2},
        prev_energy_readings_kwh={"sensor.light_kwh": 12.5},
        power_w=None,
        last_sample_at=None,
        now_utc=now,
        tariff_rate=0.25,
    )
    assert reset_step["delta_kwh"] == 0.2
    assert reset_step["delta_cost"] == 0.05

    # 3. Riemann fallback when only power (W) sensor is bound: 500W for 30 min = 0.25 kWh
    riemann = compute_energy_step_delta(
        energy_readings_kwh={},
        prev_energy_readings_kwh={},
        power_w=500.0,
        last_sample_at=(now - timedelta(minutes=30)).isoformat(),
        now_utc=now,
        tariff_rate=0.40,
    )
    assert riemann["delta_kwh"] == 0.25
    assert riemann["delta_cost"] == 0.10

    # 4. Long outage guard (> 1 hour gap does not phantom-integrate)
    outage = compute_energy_step_delta(
        energy_readings_kwh={},
        prev_energy_readings_kwh={},
        power_w=500.0,
        last_sample_at=(now - timedelta(hours=3)).isoformat(),
        now_utc=now,
        tariff_rate=0.40,
    )
    assert outage["delta_kwh"] == 0.0
    assert outage["delta_cost"] == 0.0


def test_allocate_energy_and_cost_per_gram() -> None:
    """Environment energy splits by active plant days and combines with consumables."""
    envs = {
        "e1": {
            "id": "e1",
            "currency": "£",
            "power_w": 400.0,
            "cumulative_energy_kwh": 30.0,
            "cumulative_energy_cost": 9.0,
        }
    }
    plants = {
        "p1": {
            "id": "p1",
            "environment_id": "e1",
            "grow_cycle_id": "c1",
            "started_at": "2026-05-01",
            "stage": "harvested",
            "harvest": {"harvested_at": "2026-05-10", "dry_weight_g": 100.0},
        },
        "p2": {
            "id": "p2",
            "environment_id": "e1",
            "grow_cycle_id": "c1",
            "started_at": "2026-05-05",
            "stage": "harvested",
            "harvest": {"harvested_at": "2026-05-10", "dry_weight_g": 50.0},
        },
    }
    # Day 1 (May 2): only p1 active -> 10 kWh (£3.00) 100% to p1
    # Day 2 (May 6): p1 & p2 active -> 20 kWh (£6.00) split 50/50 -> 10 kWh (£3.00) each
    snapshots = [
        {"environment_id": "e1", "snapshot_date": "2026-05-02", "kwh_total": 10.0, "cost_total": 3.0},
        {"environment_id": "e1", "snapshot_date": "2026-05-06", "kwh_total": 20.0, "cost_total": 6.0},
    ]
    expenses = [
        {"id": "x1", "title": "Nutrients", "amount": 20.0, "grow_cycle_id": "c1"},  # £10 each
        {"id": "x2", "title": "Seed", "amount": 14.0, "plant_id": "p1"},  # £14 to p1
    ]

    alloc = allocate_energy_and_costs(envs, plants, snapshots, expenses, today_iso="2026-05-10")
    p1 = alloc["per_plant"]["p1"]
    p2 = alloc["per_plant"]["p2"]

    assert p1["allocated_kwh"] == 20.0
    assert p1["electricity_cost"] == 6.0
    assert p1["consumables_cost"] == 24.0
    assert p1["total_cost"] == 30.0
    assert p1["cost_per_gram"] == 0.30
    assert p1["grams_per_kwh"] == 5.0

    assert p2["allocated_kwh"] == 10.0
    assert p2["electricity_cost"] == 3.0
    assert p2["consumables_cost"] == 10.0
    assert p2["total_cost"] == 13.0
    assert p2["cost_per_gram"] == 0.26
    assert p2["grams_per_kwh"] == 5.0

    cyc = alloc["per_cycle"]["c1"]
    assert cyc["total_kwh"] == 30.0
    assert cyc["total_cost"] == 43.0
    assert cyc["grams_per_kwh"] == 5.0
    assert alloc["summary"]["total_grow_cost"] == 43.0
    assert alloc["summary"]["avg_cost_per_gram"] == 0.28


@pytest.mark.asyncio
async def test_database_energy_snapshots_reset_and_expenses_crud(tmp_path: Path) -> None:
    """Database persists energy bindings, daily rollups, resets, and grow expenses."""
    db = IGroDatabase(tmp_path / "energy.db")
    await db.async_initialize()

    env = await db.async_create_environment(
        {
            "name": "4x4 Tent",
            "power_entity_ids": ["sensor.light_power", "sensor.fan_power"],
            "energy_entity_ids": ["sensor.tent_energy"],
            "tariff_entity_id": "sensor.octopus_agile_rate",
            "electricity_rate": 0.28,
            "currency": "£",
        }
    )
    assert env["power_entity_ids"] == ["sensor.light_power", "sensor.fan_power"]
    assert env["energy_entity_ids"] == ["sensor.tent_energy"]
    assert env["currency"] == "£"

    # Record two energy steps on same day
    r1 = await db.async_record_energy_step(
        env["id"],
        delta_kwh=1.5,
        delta_cost=0.45,
        power_w=400.0,
        sample_at_iso="2026-06-01T10:00:00+00:00",
        snapshot_date="2026-06-01",
        updated_readings={"sensor.tent_energy": 101.5},
    )
    r2 = await db.async_record_energy_step(
        env["id"],
        delta_kwh=2.5,
        delta_cost=0.55,
        power_w=600.0,
        sample_at_iso="2026-06-01T11:00:00+00:00",
        snapshot_date="2026-06-01",
        updated_readings={"sensor.tent_energy": 104.0},
    )
    assert r1 is not None and r2 is not None
    assert r2["cumulative_energy_kwh"] == 4.0
    assert r2["cumulative_energy_cost"] == 1.0
    assert r2["last_energy_readings"] == {"sensor.tent_energy": 104.0}

    snap = await db.async_get_snapshot()
    assert len(snap["energy_snapshots"]) == 1
    day_snap = snap["energy_snapshots"][0]
    assert day_snap["kwh_total"] == 4.0
    assert day_snap["cost_total"] == 1.0
    assert day_snap["avg_power_w"] == 500.0
    assert day_snap["peak_power_w"] == 600.0

    # Reset counters
    reset = await db.async_reset_environment_energy(env["id"])
    assert reset is not None
    assert reset["cumulative_energy_kwh"] == 0.0
    assert reset["cumulative_energy_cost"] == 0.0
    assert (await db.async_get_snapshot())["energy_snapshots"] == []

    # Expenses CRUD
    exp = await db.async_create_expense(
        {
            "title": "Coco Coir + Perlite",
            "category": "substrate",
            "amount": 24.5,
            "currency": "£",
            "environment_id": env["id"],
            "incurred_at": "2026-06-01",
        }
    )
    assert exp["amount"] == 24.5
    upd = await db.async_update_expense(exp["id"], {"amount": 29.99, "notes": "2 bags"})
    assert upd is not None
    assert upd["amount"] == 29.99
    assert len(await db.async_list_expenses()) == 1
    assert await db.async_delete_expense(exp["id"]) is True
    assert await db.async_list_expenses() == []
