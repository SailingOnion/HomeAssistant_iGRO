"""Unit tests for Automated Light On/Off Schedule Control (Issue #30)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from custom_components.igro.calculations import (
    compute_light_off_time_from_hours,
    compute_stage_target_light_hours,
    evaluate_light_schedule,
    format_photoperiod_label,
)
from custom_components.igro.database import IGroDatabase


def test_daytime_and_midnight_crossing_schedules() -> None:
    """evaluate_light_schedule handles daytime, overnight, 24/0, and 0/24 schedules."""
    # Daytime 12/12: 06:00 -> 18:00
    day_env = {
        "light_schedule_enabled": 1,
        "light_entity_id": "switch.flower_light",
        "light_on_time": "06:00",
        "light_off_time": "18:00",
        "light_schedule": "12/12",
    }
    res_on = evaluate_light_schedule(
        day_env,
        datetime(2026, 6, 1, 10, 30, tzinfo=UTC),
        active_plants=[{"stage": "flowering"}],
    )
    assert res_on["photoperiod"] == "12/12"
    assert res_on["target_state"] == "on"
    assert res_on["phase"] == "day"
    assert res_on["next_transition_action"] == "off"
    assert res_on["minutes_to_transition"] == 450
    assert res_on["in_flowering_dark_period"] is False

    res_off = evaluate_light_schedule(
        day_env,
        datetime(2026, 6, 1, 18, 0, tzinfo=UTC),
        active_plants=[{"stage": "flowering"}],
    )
    assert res_off["target_state"] == "off"
    assert res_off["phase"] == "night"
    assert res_off["next_transition_action"] == "on"
    assert res_off["minutes_to_transition"] == 720
    assert res_off["in_flowering_dark_period"] is True

    # Midnight-crossing 18/6: 06:00 -> 00:00
    veg_env = {
        "light_schedule_enabled": 1,
        "light_entity_id": "switch.veg_light",
        "light_on_time": "06:00",
        "light_off_time": "00:00",
        "light_schedule": "18/6",
    }
    assert (
        evaluate_light_schedule(
            veg_env, datetime(2026, 6, 1, 23, 59, tzinfo=UTC)
        )["target_state"]
        == "on"
    )
    mid_off = evaluate_light_schedule(
        veg_env, datetime(2026, 6, 2, 0, 0, tzinfo=UTC)
    )
    assert mid_off["photoperiod"] == "18/6"
    assert mid_off["target_state"] == "off"
    assert mid_off["minutes_to_transition"] == 360

    # Overnight 12/12: 20:00 -> 08:00
    night_env = {
        "light_schedule_enabled": 1,
        "light_entity_id": "switch.tent_light",
        "light_on_time": "20:00",
        "light_off_time": "08:00",
        "light_schedule": "12/12",
    }
    assert (
        evaluate_light_schedule(
            night_env, datetime(2026, 6, 1, 22, 0, tzinfo=UTC)
        )["target_state"]
        == "on"
    )
    assert (
        evaluate_light_schedule(
            night_env, datetime(2026, 6, 2, 3, 0, tzinfo=UTC)
        )["target_state"]
        == "on"
    )
    assert (
        evaluate_light_schedule(
            night_env, datetime(2026, 6, 2, 12, 0, tzinfo=UTC)
        )["target_state"]
        == "off"
    )

    # 24/0 & 0/24 edge cases
    always_on = evaluate_light_schedule(
        {
            "light_schedule_enabled": 1,
            "light_entity_id": "switch.clone_light",
            "light_on_time": "06:00",
            "light_off_time": "06:00",
            "light_schedule": "24/0",
        },
        datetime(2026, 6, 1, 3, 0, tzinfo=UTC),
    )
    assert always_on["photoperiod"] == "24/0"
    assert always_on["target_state"] == "on"
    assert always_on["next_transition_at"] is None

    always_off = evaluate_light_schedule(
        {
            "light_schedule_enabled": 1,
            "light_entity_id": "switch.dry_tent",
            "light_on_time": "06:00",
            "light_off_time": "06:00",
            "light_schedule": "0/24",
        },
        datetime(2026, 6, 1, 12, 0, tzinfo=UTC),
    )
    assert always_off["photoperiod"] == "0/24"
    assert always_off["target_state"] == "off"


def test_overrides_and_thermal_cutoff_hysteresis() -> None:
    """Overrides expire cleanly and thermal safety cutoff enforces 2 °C hysteresis."""
    now = datetime(2026, 6, 1, 12, 0, tzinfo=UTC)
    base_env = {
        "light_schedule_enabled": 1,
        "light_entity_id": "switch.tent_light",
        "light_on_time": "06:00",
        "light_off_time": "18:00",
        "light_schedule": "12/12",
        "light_high_temp_cutoff_c": 32.0,
    }

    # Active force_off override during daytime
    ov_off = evaluate_light_schedule(
        {
            **base_env,
            "light_override_mode": "force_off",
            "light_override_until": (now + timedelta(minutes=30)).isoformat(),
        },
        now,
        temp_c=25.0,
    )
    assert ov_off["override_active"] is True
    assert ov_off["target_state"] == "off"
    assert ov_off["phase"] == "override_off"

    # Pause override leaves target_state as None (does not fight user)
    ov_pause = evaluate_light_schedule(
        {**base_env, "light_override_mode": "pause", "light_override_until": None},
        now,
        temp_c=25.0,
    )
    assert ov_pause["override_active"] is True
    assert ov_pause["target_state"] is None
    assert ov_pause["phase"] == "paused"

    # Expired override falls back to normal schedule & flags override_expired
    ov_exp = evaluate_light_schedule(
        {
            **base_env,
            "light_override_mode": "force_off",
            "light_override_until": (now - timedelta(minutes=1)).isoformat(),
        },
        now,
        temp_c=25.0,
    )
    assert ov_exp["override_expired"] is True
    assert ov_exp["override_active"] is False
    assert ov_exp["target_state"] == "on"

    # High-temp safety cutoff overrides even force_on
    hot = evaluate_light_schedule(
        {**base_env, "light_override_mode": "force_on"},
        now,
        temp_c=32.5,
        prev_thermal_cutoff=False,
    )
    assert hot["thermal_cutoff_active"] is True
    assert hot["target_state"] == "off"
    assert hot["phase"] == "thermal_cutoff"

    # Hysteresis: stays off at 30.5 °C (> 32 - 2), resumes at 30.0 °C
    still_hot = evaluate_light_schedule(
        base_env, now, temp_c=30.5, prev_thermal_cutoff=True
    )
    assert still_hot["thermal_cutoff_active"] is True
    assert still_hot["target_state"] == "off"

    cooled = evaluate_light_schedule(
        base_env, now, temp_c=30.0, prev_thermal_cutoff=True
    )
    assert cooled["thermal_cutoff_active"] is False
    assert cooled["target_state"] == "on"


def test_stage_target_light_hours_and_helpers() -> None:
    """Stage auto-flip returns 12h on flowering, 18h on veg/seedling, None otherwise."""
    assert compute_stage_target_light_hours([{"stage": "vegetative"}]) == 18
    assert (
        compute_stage_target_light_hours(
            [{"stage": "vegetative"}, {"stage": "flowering"}]
        )
        == 12
    )
    assert compute_stage_target_light_hours([{"stage": "drying"}]) is None
    assert compute_stage_target_light_hours([]) is None

    assert compute_light_off_time_from_hours("06:00", 18) == "00:00"
    assert compute_light_off_time_from_hours("20:00", 12) == "08:00"
    assert format_photoperiod_label(1080) == "18/6"
    assert format_photoperiod_label(1050) == "17.5/6.5"


@pytest.mark.asyncio
async def test_database_light_schedule_crud_and_overrides(tmp_path: Path) -> None:
    """Database stores light schedule settings, computes off times, and persists overrides."""
    db = IGroDatabase(tmp_path / "lights.db")
    await db.async_initialize()

    env = await db.async_create_environment(
        {
            "name": "4x4 Tent",
            "light_entity_id": "switch.tent_led",
            "light_schedule_enabled": True,
            "light_on_time": "20:00",
            "light_schedule": "12/12",
            "light_auto_stage_flip": True,
            "light_high_temp_cutoff_c": 31.5,
        }
    )
    assert env["light_schedule_enabled"] == 1
    assert env["light_on_time"] == "20:00"
    assert env["light_off_time"] == "08:00"
    assert env["light_schedule"] == "12/12"
    assert env["light_auto_stage_flip"] == 1
    assert env["light_high_temp_cutoff_c"] == 31.5

    # Update using on_hours helper (18h starting 06:00 -> 00:00)
    updated = await db.async_set_light_schedule(
        env["id"], {"light_on_time": "06:00", "on_hours": 18}
    )
    assert updated is not None
    assert updated["light_on_time"] == "06:00"
    assert updated["light_off_time"] == "00:00"
    assert updated["light_schedule"] == "18/6"

    # Set and clear manual override
    until = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
    ov = await db.async_set_light_override(env["id"], "force_off", until)
    assert ov is not None
    assert ov["light_override_mode"] == "force_off"
    assert ov["light_override_until"] == until

    cleared = await db.async_set_light_override(env["id"], None, None)
    assert cleared is not None
    assert cleared["light_override_mode"] is None
    assert cleared["light_override_until"] is None
