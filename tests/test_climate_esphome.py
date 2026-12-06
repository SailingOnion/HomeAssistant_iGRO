"""Unit tests for Closed-Loop Climate Control & ESPHome MIMO Sync (Issues #5 & #6)."""

from __future__ import annotations

from pathlib import Path

import pytest

from custom_components.igro.climate_control import (
    build_esphome_setpoint_payload,
    compute_climate_control_outputs,
    detect_environment_day_phase,
    resolve_active_climate_targets,
)
from custom_components.igro.database import IGroDatabase


def test_day_night_detection_and_stage_recipes() -> None:
    """Day/Night detection and stage recipes resolve priority cleanly."""
    assert detect_environment_day_phase({}, light_state="on") == "day"
    assert detect_environment_day_phase({}, light_state="off") == "night"
    assert (
        detect_environment_day_phase(
            {},
            light_state=None,
            light_schedule_state={"enabled": True, "schedule_expected_on": False},
        )
        == "night"
    )

    # Flowering overrides vegetative in mixed tent; custom env stage recipe overrides default
    env = {
        "leaf_temp_offset_c": -1.5,
        "sunrise_sunset_ramp_min": 20,
        "stage_climate_recipes": {
            "flowering": {"day_vpd": 1.45, "night_temp_c": 18.0, "light_pct": 95.0}
        },
    }
    plants = [{"stage": "vegetative"}, {"stage": "flowering"}]

    day_t = resolve_active_climate_targets(env, phase="day", active_plants=plants)
    assert day_t["active_stage"] == "flowering"
    assert day_t["target_vpd"] == 1.45
    assert day_t["target_light_pct"] == 95.0
    assert day_t["leaf_temp_offset_c"] == -1.5

    night_t = resolve_active_climate_targets(env, phase="night", active_plants=plants)
    assert night_t["target_temp_c"] == 18.0
    assert night_t["target_light_pct"] == 0.0

    # Explicit environment day_vpd_target takes top precedence
    explicit = resolve_active_climate_targets(
        {**env, "day_vpd_target": 1.25}, phase="day", active_plants=plants
    )
    assert explicit["target_vpd"] == 1.25


def test_auto_vpd_anti_fighting_and_exhaust_clamps() -> None:
    """VPD-priority mode prevents actuator fighting and honors exhaust min/max clamps."""
    base_env = {
        "climate_control_mode": "auto_vpd",
        "day_temp_target_c": 25.0,
        "day_humidity_target": 60.0,
        "day_vpd_target": 1.0,
        "exhaust_min_pct": 25,
        "exhaust_max_pct": 90,
        "climate_deadband_temp_c": 0.5,
        "climate_deadband_rh": 3.0,
        "climate_deadband_vpd": 0.08,
    }

    # 1. Air too dry (high VPD=1.55) at normal temp -> humidifier ON, dehumidifier OFF, exhaust held at min
    dry = compute_climate_control_outputs(
        base_env, temp_c=25.0, humidity=42.0, vpd_kpa=1.55, phase="day"
    )
    assert dry["humidifier_target"] == "on"
    assert dry["dehumidifier_target"] == "off"
    assert dry["exhaust_target_pct"] == 25  # does not fight humidifier

    # 2. Air too humid/wet (low VPD=0.55) & warm -> dehumidifier ON, humidifier OFF, exhaust ramps up
    wet_hot = compute_climate_control_outputs(
        base_env, temp_c=28.0, humidity=78.0, vpd_kpa=0.55, phase="day"
    )
    assert wet_hot["humidifier_target"] == "off"
    assert wet_hot["dehumidifier_target"] == "on"
    assert wet_hot["cooler_target"] == "on"
    assert wet_hot["heater_target"] == "off"
    assert wet_hot["exhaust_target_pct"] == 90  # clamped to exhaust_max_pct

    # 3. Cold night -> heater ON, cooler OFF; hysteresis holds heater inside deadband below target
    cold = compute_climate_control_outputs(
        base_env, temp_c=23.5, humidity=55.0, vpd_kpa=1.0, phase="day"
    )
    assert cold["heater_target"] == "on"
    assert cold["cooler_target"] == "off"

    deadband_hold = compute_climate_control_outputs(
        base_env,
        temp_c=24.8,
        humidity=55.0,
        vpd_kpa=1.0,
        phase="day",
        prev_state=cold,
    )
    assert deadband_hold["heater_target"] == "on"


def test_thermal_light_dimming_and_sensor_failsafe() -> None:
    """Thermal dimming scales light % smoothly; unavailable sensors trigger failsafe."""
    env = {
        "climate_control_mode": "auto_vpd",
        "day_temp_target_c": 25.0,
        "day_humidity_target": 55.0,
        "day_vpd_target": 1.2,
        "day_light_intensity_pct": 100.0,
        "exhaust_min_pct": 20,
        "exhaust_max_pct": 100,
        "exhaust_failsafe_pct": 60,
        "thermal_dim_start_c": 30.0,
        "thermal_dim_min_pct": 30,
        "light_high_temp_cutoff_c": 34.0,
    }

    # 1. Sensor unavailable -> failsafe active, safe exhaust 60%, all heating/hum/dehum OFF
    fail = compute_climate_control_outputs(
        env, temp_c=None, humidity=55.0, vpd_kpa=None, phase="day"
    )
    assert fail["failsafe_active"] is True
    assert fail["exhaust_target_pct"] == 60
    assert fail["heater_target"] == "off"
    assert fail["humidifier_target"] == "off"
    assert fail["dehumidifier_target"] == "off"

    # 2. Midpoint thermal dimming (32.0 °C halfway between 30 and 34) -> 65% light, exhaust 100%
    dim = compute_climate_control_outputs(
        env, temp_c=32.0, humidity=50.0, vpd_kpa=1.5, phase="day"
    )
    assert dim["thermal_dimming_active"] is True
    assert dim["thermal_cutoff_active"] is False
    assert dim["light_target_pct"] == 65.0
    assert dim["exhaust_target_pct"] == 100

    # 3. Emergency thermal cutoff at 34.5 °C -> 0% light, holds cutoff at 32.5 °C (hysteresis)
    cut = compute_climate_control_outputs(
        env, temp_c=34.5, humidity=45.0, vpd_kpa=1.9, phase="day"
    )
    assert cut["thermal_cutoff_active"] is True
    assert cut["light_target_pct"] == 0.0

    still_cut = compute_climate_control_outputs(
        env, temp_c=32.5, humidity=48.0, vpd_kpa=1.6, phase="day", prev_state=cut
    )
    assert still_cut["thermal_cutoff_active"] is True
    assert still_cut["light_target_pct"] == 0.0

    recovered = compute_climate_control_outputs(
        env, temp_c=32.0, humidity=48.0, vpd_kpa=1.5, phase="day", prev_state=cut
    )
    assert recovered["thermal_cutoff_active"] is False
    assert recovered["light_target_pct"] == 65.0


@pytest.mark.asyncio
async def test_esphome_mimo_payload_and_db_persistence(tmp_path: Path) -> None:
    """Database persists climate/ESPHome MIMO config & recipes; payload updates on stage flip."""
    db = IGroDatabase(tmp_path / "climate.db")
    await db.async_initialize()

    env = await db.async_create_environment(
        {
            "name": "MIMO Tent",
            "climate_control_mode": "esphome_mimo",
            "dehumidifier_entity_id": "switch.dehum",
            "heater_entity_id": "switch.heater",
            "exhaust_min_pct": 15,
            "exhaust_max_pct": 95,
            "thermal_dim_start_c": 29.5,
            "esphome_mimo_config": {
                "auto_sync": True,
                "controller_mode": "vpd",
                "target_vpd_entity_id": "number.tent_target_vpd",
                "target_temp_entity_id": "number.tent_target_temp",
                "mode_entity_id": "select.tent_mimo_mode",
            },
            "stage_climate_recipes": {
                "flowering": {"day_vpd": 1.4, "day_temp_c": 24.0, "light_pct": 100.0}
            },
        }
    )
    assert env["climate_control_mode"] == "esphome_mimo"
    assert env["dehumidifier_entity_id"] == "switch.dehum"
    assert env["esphome_mimo_config"]["target_vpd_entity_id"] == "number.tent_target_vpd"
    assert env["stage_climate_recipes"]["flowering"]["day_vpd"] == 1.4

    veg_targets = resolve_active_climate_targets(
        env, phase="day", active_plants=[{"stage": "vegetative"}]
    )
    flower_targets = resolve_active_climate_targets(
        env, phase="day", active_plants=[{"stage": "flowering"}]
    )
    veg_payload = build_esphome_setpoint_payload(env, veg_targets)
    flower_payload = build_esphome_setpoint_payload(env, flower_targets)

    assert veg_payload["active_stage"] == "vegetative"
    assert veg_payload["target_vpd"] == 1.0
    assert flower_payload["active_stage"] == "flowering"
    assert flower_payload["target_vpd"] == 1.4
    assert flower_payload["controller_mode"] == "vpd"

    # Update mode via async_update_environment
    upd = await db.async_update_environment(
        env["id"], {"climate_control_mode": "auto_vpd", "day_vpd_target": 1.15}
    )
    assert upd is not None
    assert upd["climate_control_mode"] == "auto_vpd"
    assert upd["day_vpd_target"] == 1.15
