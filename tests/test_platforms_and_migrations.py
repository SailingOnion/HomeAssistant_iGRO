"""Smoke tests for all 8 HA entity platforms and legacy SQLite migrations (Issue #45)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path
import sqlite3
from typing import Any

import pytest

from custom_components.igro.binary_sensor import (
    ALERT_SENSORS,
    IGroEnvironmentAlertBinarySensor,
    IGroReservoirSafetyBinarySensor,
)
from custom_components.igro.button import (
    IGroCapturePhotoButton,
    IGroManualPulseFeedButton,
    IGroQuickWaterButton,
    IGroReservoirEmergencyStopButton,
    IGroSyncEsphomeControllerButton,
)
from custom_components.igro.calendar import IGroScheduleCalendar
from custom_components.igro.database import SCHEMA_VERSION, IGroDatabase
from custom_components.igro.number import (
    IGroEnvironmentTargetHumidityNumber,
    IGroEnvironmentTargetTempNumber,
    IGroEnvironmentTargetVpdNumber,
    IGroPlantFeedsPerDayNumber,
    IGroPlantShotDurationNumber,
)
from custom_components.igro.select import (
    IGroEnvironmentClimateModeSelect,
    IGroPlantFertigationModeSelect,
    IGroPlantStageSelect,
)
from custom_components.igro.sensor import (
    ENVIRONMENT_SENSORS,
    PLANT_SENSORS,
    RESERVOIR_SENSORS,
    SUMMARY_SENSORS,
    IGroEnvironmentSensor,
    IGroPlantSensor,
    IGroReservoirSensor,
    IGroSummarySensor,
)
from custom_components.igro.switch import IGroEnvironmentLightScheduleSwitch
from custom_components.igro.todo import IGroTasksTodoList


class _FakeCoordinator:
    """Minimal DataUpdateCoordinator stub for entity platform property smoke tests."""

    def __init__(self, data: dict[str, Any]) -> None:
        self.data = data
        self.last_update_success = True


def _sample_coordinator_data() -> dict[str, Any]:
    now_iso = datetime.now(UTC).replace(microsecond=0).isoformat()
    due_iso = (datetime.now(UTC) + timedelta(days=2)).replace(microsecond=0).isoformat()
    env_id = "env1"
    plant_id = "plant1"
    res_id = "res1"

    return {
        "summary": {
            "active_plants": 1,
            "total_plants": 1,
            "total_environments": 1,
            "alerts_count": 0,
            "total_logs": 4,
            "total_photos": 2,
            "total_timelapses": 1,
            "total_dry_yield_g": 120.5,
            "due_reminders": 1,
            "active_reminders": 1,
        },
        "environments": {
            env_id: {
                "id": env_id,
                "name": "4x4 Flower Tent",
                "env_type": "tent",
                "temperature_c": 25.2,
                "humidity": 58.0,
                "vpd_kpa": 1.15,
                "dew_point_c": 16.3,
                "co2": 820.0,
                "vpd_status": "optimal",
                "temp_status": "optimal",
                "humidity_status": "optimal",
                "vpd_alert": False,
                "temp_alert": False,
                "humidity_alert": False,
                "dli_alert": False,
                "climate_failsafe": False,
                "climate_failsafe_status": "ok",
                "plant_count": 1,
                "total_plant_count": 1,
                "light_schedule": "12/12",
                "light_schedule_enabled": True,
                "light_on_time": "06:00",
                "light_off_time": "18:00",
                "light_state": "on",
                "light_schedule_state": {
                    "enabled": True,
                    "photoperiod": "12/12",
                    "on_hours": 12.0,
                    "is_lights_on": True,
                    "phase": "day",
                    "next_transition_at": due_iso,
                },
                "ppfd": 780.0,
                "dli_today_mol": 28.4,
                "projected_dli_mol": 33.7,
                "effective_dli_min": 40.0,
                "effective_dli_max": 55.0,
                "dli_status": "optimal",
                "power_w": 480.0,
                "cumulative_energy_kwh": 142.6,
                "cumulative_energy_cost": 39.93,
                "today_energy_kwh": 5.76,
                "today_energy_cost": 1.61,
                "currency": "$",
                "climate_control_mode": "auto_vpd",
                "day_vpd_target": 1.2,
                "day_temp_target_c": 25.0,
                "day_humidity_target": 55.0,
                "climate_state": {
                    "mode": "auto_vpd",
                    "phase": "day",
                    "target_vpd": 1.2,
                    "target_temp_c": 25.0,
                    "target_rh": 55.0,
                    "exhaust_target_pct": 55,
                    "failsafe_active": False,
                },
                "esphome_status": {"configured": True, "online": True, "sync_status": "synced"},
            }
        },
        "plants": {
            plant_id: {
                "id": plant_id,
                "name": "Northern Lights #1",
                "strain": "Northern Lights",
                "breeder": "Sensi Seeds",
                "plant_type": "photoperiod",
                "medium": "coco",
                "environment_id": env_id,
                "environment_name": "4x4 Flower Tent",
                "stage": "flowering",
                "started_at": now_iso,
                "stage_started_at": now_iso,
                "total_days": 45,
                "stage_days": 14,
                "days_since_watered": 1,
                "last_ph": 6.1,
                "last_ec": 1.6,
                "soil_moisture": 52.0,
                "latest_height_cm": 78.5,
                "effective_camera_entity_id": "camera.tent_cam",
                "harvest": {"dry_weight_g": 120.5},
                "fertigation": {
                    "mode": "scheduled",
                    "feeds_per_day": 4,
                    "shot_duration_s": 20.0,
                    "daily_volume_ml": 800.0,
                    "next_fertigation_at": due_iso,
                },
            }
        },
        "reservoirs": {
            res_id: {
                "id": res_id,
                "name": "Main Flower Res",
                "environment_id": env_id,
                "ph": 5.9,
                "ec": 1.7,
                "water_temp_c": 20.5,
                "level_pct": 74.0,
                "status": "idle",
                "safety_alert": False,
                "leak_detected": False,
                "low_level": False,
                "probe_ok": True,
                "channels": [],
                "channel_count": 0,
            }
        },
        "reminders": [
            {
                "id": "rem1",
                "title": "Top dress bloom",
                "status": "active",
                "plant_id": plant_id,
                "plant_name": "Northern Lights #1",
                "due_at": due_iso,
                "recurrence_days": 7,
                "notes": "2 tbsp per gal",
            }
        ],
        "scheduled_stage_changes": [],
        "planned_logs": [],
    }


def test_all_eight_entity_platforms_instantiate_and_read_cleanly() -> None:
    """Every entity across all 8 HA platforms evaluates state/attributes without AttributeError."""
    coord: Any = _FakeCoordinator(_sample_coordinator_data())

    # 1. Sensors (summary, environment, plant, reservoir)
    sensors: list[Any] = [
        *[IGroSummarySensor(coord, desc) for desc in SUMMARY_SENSORS],
        *[IGroEnvironmentSensor(coord, "env1", desc) for desc in ENVIRONMENT_SENSORS],
        *[IGroPlantSensor(coord, "plant1", desc) for desc in PLANT_SENSORS],
        *[IGroReservoirSensor(coord, "res1", desc) for desc in RESERVOIR_SENSORS],
    ]
    assert len(sensors) >= 25
    for ent in sensors:
        assert ent.unique_id
        assert ent.device_info
        assert isinstance(ent.available, bool)
        _ = ent.native_value
        _ = ent.extra_state_attributes

    # 2. Binary sensors
    bin_sensors: list[Any] = [
        *[IGroEnvironmentAlertBinarySensor(coord, "env1", desc) for desc in ALERT_SENSORS],
        IGroReservoirSafetyBinarySensor(coord, "res1"),
    ]
    for ent in bin_sensors:
        assert ent.unique_id
        assert ent.device_info
        assert isinstance(ent.is_on, bool)
        _ = ent.extra_state_attributes

    # 3. Switch
    sw = IGroEnvironmentLightScheduleSwitch(coord, "env1")
    assert sw.is_on is True
    assert sw.available is True
    assert sw.device_info
    assert isinstance(sw.extra_state_attributes, dict)

    # 4. Selects
    for sel in (
        IGroPlantStageSelect(coord, "plant1"),
        IGroPlantFertigationModeSelect(coord, "plant1"),
        IGroEnvironmentClimateModeSelect(coord, "env1"),
    ):
        assert sel.available is True
        assert sel.current_option in sel.options
        assert sel.device_info

    # 5. Numbers
    for num in (
        IGroPlantFeedsPerDayNumber(coord, "plant1"),
        IGroPlantShotDurationNumber(coord, "plant1"),
        IGroEnvironmentTargetVpdNumber(coord, "env1"),
        IGroEnvironmentTargetTempNumber(coord, "env1"),
        IGroEnvironmentTargetHumidityNumber(coord, "env1"),
    ):
        assert num.available is True
        assert num.native_value is not None
        assert num.device_info

    # 6. Buttons
    for btn in (
        IGroQuickWaterButton(coord, "plant1"),
        IGroCapturePhotoButton(coord, "plant1"),
        IGroManualPulseFeedButton(coord, "plant1"),
        IGroReservoirEmergencyStopButton(coord, "res1"),
        IGroSyncEsphomeControllerButton(coord, "env1"),
    ):
        assert btn.unique_id
        assert btn.device_info
        assert isinstance(btn.available, bool)

    # 7. Calendar
    cal = IGroScheduleCalendar(coord)
    assert cal.device_info
    ev = cal.event
    assert ev is not None
    assert "Top dress bloom" in ev.summary

    # 8. To-Do List
    todo = IGroTasksTodoList(coord)
    assert todo.device_info
    items = todo.todo_items
    assert len(items) == 1
    assert "Top dress bloom" in items[0].summary


@pytest.mark.asyncio
async def test_legacy_pre_v6_database_migrates_cleanly_to_current_schema(
    tmp_path: Path,
) -> None:
    """Upgrading an older pre-v6 SQLite database preserves existing rows and reaches latest schema."""
    db_path = tmp_path / "legacy_igro.db"
    now = "2025-11-01T12:00:00+00:00"

    # Simulate an old v1/v5 database missing columns added in v6..v13
    with sqlite3.connect(str(db_path)) as conn:
        conn.executescript(
            """
            CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            INSERT INTO meta (key, value) VALUES ('schema_version', '4');

            CREATE TABLE environments (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                env_type TEXT NOT NULL DEFAULT 'tent',
                dimensions TEXT,
                light_schedule TEXT,
                temp_entity_id TEXT,
                humidity_entity_id TEXT,
                co2_entity_id TEXT,
                light_entity_id TEXT,
                exhaust_entity_id TEXT,
                humidifier_entity_id TEXT,
                camera_entity_id TEXT,
                leaf_temp_offset_c REAL NOT NULL DEFAULT -2.0,
                target_temp_min_c REAL,
                target_temp_max_c REAL,
                target_humidity_min REAL,
                target_humidity_max REAL,
                target_vpd_min REAL,
                target_vpd_max REAL,
                notes TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE plants (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                strain TEXT,
                breeder TEXT,
                plant_type TEXT NOT NULL DEFAULT 'photoperiod',
                medium TEXT NOT NULL DEFAULT 'soil',
                pot_size TEXT,
                environment_id TEXT,
                stage TEXT NOT NULL DEFAULT 'germination',
                started_at TEXT NOT NULL,
                stage_started_at TEXT NOT NULL,
                soil_moisture_entity_id TEXT,
                camera_entity_id TEXT,
                cover_photo_id TEXT,
                expected_flower_days INTEGER,
                notes TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE logs (
                id TEXT PRIMARY KEY,
                plant_id TEXT,
                environment_id TEXT,
                log_type TEXT NOT NULL,
                title TEXT,
                notes TEXT,
                logged_at TEXT NOT NULL,
                water_volume_ml REAL,
                ph REAL,
                ec REAL,
                ppm REAL,
                runoff_ph REAL,
                runoff_ec REAL,
                water_temp_c REAL,
                nutrients_json TEXT,
                height_cm REAL,
                training_method TEXT,
                temp_c REAL,
                humidity REAL,
                vpd_kpa REAL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE photos (
                id TEXT PRIMARY KEY,
                plant_id TEXT,
                environment_id TEXT,
                log_id TEXT,
                stage TEXT,
                filename TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                access_token TEXT NOT NULL,
                caption TEXT,
                source TEXT NOT NULL DEFAULT 'upload',
                taken_at TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE seed_batches (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                strain TEXT,
                breeder TEXT,
                seed_type TEXT NOT NULL DEFAULT 'feminized',
                generation TEXT,
                seed_count INTEGER NOT NULL DEFAULT 0,
                lineage TEXT,
                storage_location TEXT,
                notes TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )
        conn.execute(
            "INSERT INTO environments (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)",
            ("legacy_env", "Old 2x2 Tent", now, now),
        )
        conn.execute(
            """
            INSERT INTO plants (id, name, environment_id, stage, started_at, stage_started_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            ("legacy_plant", "Legacy Kush", "legacy_env", "vegetative", now, now, now, now),
        )
        conn.execute(
            """
            INSERT INTO logs (id, plant_id, log_type, title, logged_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            ("legacy_log", "legacy_plant", "water", "Old watering", now, now),
        )
        conn.execute(
            """
            INSERT INTO photos (id, plant_id, filename, mime_type, access_token, taken_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            ("legacy_ph", "legacy_plant", "old.jpg", "image/jpeg", "tok123", now, now),
        )
        conn.execute(
            """
            INSERT INTO seed_batches (id, name, seed_count, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            ("legacy_sb", "Old Seed Pack", 5, now, now),
        )

    # Upgrade via IGroDatabase.async_initialize()
    db = IGroDatabase(db_path)
    await db.async_initialize()

    with sqlite3.connect(str(db_path)) as conn:
        ver = conn.execute(
            "SELECT value FROM meta WHERE key = 'schema_version'"
        ).fetchone()[0]
        assert int(ver) == SCHEMA_VERSION

    snap = await db.async_get_snapshot()
    assert len(snap["environments"]) == 1
    assert snap["environments"][0]["name"] == "Old 2x2 Tent"
    assert snap["environments"][0]["climate_control_mode"] == "off"
    assert snap["environments"][0]["auto_snapshot_enabled"] == 0
    assert len(snap["plants"]) == 1
    assert snap["plants"][0]["name"] == "Legacy Kush"
    assert len(snap["recent_logs"]) == 1
    assert snap["recent_logs"][0]["status"] == "completed"
    assert len(snap["recent_photos"]) == 1
    assert snap["recent_photos"][0]["vpd_kpa"] is None
    assert len(snap["seed_batches"]) == 1
    assert snap["timelapses"] == []
