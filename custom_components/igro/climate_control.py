"""Closed-loop environment climate control & ESPHome MIMO setpoint sync (Issues #5 & #6)."""

from __future__ import annotations

from datetime import UTC, datetime
import logging
import time
from typing import TYPE_CHECKING, Any

from .const import (
    CLIMATE_CONTROL_MODES,
    DEFAULT_LEAF_TEMP_OFFSET_C,
    EVENT_CLIMATE_ACTION,
    EVENT_ESPHOME_SYNCED,
    STAGE_CURING,
    STAGE_DRYING,
    STAGE_FLOWERING,
    STAGE_GERMINATION,
    STAGE_SEEDLING,
    STAGE_VEGETATIVE,
)

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .coordinator import IGroCoordinator

_LOGGER = logging.getLogger(__name__)

# Built-in stage-aware Day/Night climate recipes (customizable per environment)
DEFAULT_STAGE_CLIMATE_RECIPES: dict[str, dict[str, float]] = {
    STAGE_GERMINATION: {
        "day_temp_c": 25.0,
        "night_temp_c": 22.0,
        "day_rh": 75.0,
        "night_rh": 72.0,
        "day_vpd": 0.65,
        "night_vpd": 0.60,
        "light_pct": 35.0,
    },
    STAGE_SEEDLING: {
        "day_temp_c": 24.5,
        "night_temp_c": 21.0,
        "day_rh": 70.0,
        "night_rh": 65.0,
        "day_vpd": 0.75,
        "night_vpd": 0.70,
        "light_pct": 50.0,
    },
    STAGE_VEGETATIVE: {
        "day_temp_c": 25.5,
        "night_temp_c": 21.0,
        "day_rh": 62.0,
        "night_rh": 58.0,
        "day_vpd": 1.00,
        "night_vpd": 0.90,
        "light_pct": 75.0,
    },
    STAGE_FLOWERING: {
        "day_temp_c": 24.5,
        "night_temp_c": 19.5,
        "day_rh": 48.0,
        "night_rh": 45.0,
        "day_vpd": 1.35,
        "night_vpd": 1.15,
        "light_pct": 100.0,
    },
    STAGE_DRYING: {
        "day_temp_c": 18.5,
        "night_temp_c": 18.5,
        "day_rh": 58.0,
        "night_rh": 58.0,
        "day_vpd": 0.85,
        "night_vpd": 0.85,
        "light_pct": 0.0,
    },
    STAGE_CURING: {
        "day_temp_c": 19.0,
        "night_temp_c": 19.0,
        "day_rh": 60.0,
        "night_rh": 60.0,
        "day_vpd": 0.80,
        "night_vpd": 0.80,
        "light_pct": 0.0,
    },
}

STAGE_PRIORITY: list[str] = [
    STAGE_FLOWERING,
    STAGE_VEGETATIVE,
    STAGE_SEEDLING,
    STAGE_GERMINATION,
    STAGE_DRYING,
    STAGE_CURING,
]


def detect_dominant_stage(active_plants: list[dict[str, Any]] | None) -> str:
    """Select the highest-priority active grow stage in an environment."""
    if not active_plants:
        return STAGE_VEGETATIVE
    present = {p.get("stage") for p in active_plants if p.get("stage")}
    for st in STAGE_PRIORITY:
        if st in present:
            return st
    return STAGE_VEGETATIVE


def detect_environment_day_phase(
    env: dict[str, Any],
    light_state: str | None = None,
    light_schedule_state: dict[str, Any] | None = None,
) -> str:
    """Auto-detect whether an environment is in 'day' (lights on) or 'night' (lights off)."""
    if light_state in ("on", "off"):
        return "day" if light_state == "on" else "night"
    ls = light_schedule_state or env.get("light_schedule_state") or {}
    if ls.get("enabled"):
        return "day" if ls.get("schedule_expected_on", True) else "night"
    return "day"


def resolve_active_climate_targets(
    env: dict[str, Any],
    *,
    phase: str,
    active_plants: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Resolve active Day/Night Temp, RH, VPD, and Light % targets for an environment."""
    stage = detect_dominant_stage(active_plants)
    custom_recipes = env.get("stage_climate_recipes") or {}
    stage_recipe = {
        **DEFAULT_STAGE_CLIMATE_RECIPES.get(stage, DEFAULT_STAGE_CLIMATE_RECIPES[STAGE_VEGETATIVE]),
        **(custom_recipes.get(stage) or {}),
    }

    is_day = phase != "night"
    prefix = "day_" if is_day else "night_"

    # Priority: explicit Day/Night target on environment > stage recipe > legacy min/max midpoint
    def _pick(env_key: str, recipe_key: str, fallback_min: Any = None, fallback_max: Any = None) -> float:
        raw = env.get(env_key)
        if raw not in (None, ""):
            return float(raw)
        if recipe_key in stage_recipe and stage_recipe[recipe_key] not in (None, ""):
            return float(stage_recipe[recipe_key])
        if fallback_min is not None and fallback_max is not None:
            return round((float(fallback_min) + float(fallback_max)) / 2.0, 2)
        return 0.0

    target_temp_c = _pick(
        f"{prefix}temp_target_c",
        f"{prefix}temp_c",
        env.get("target_temp_min_c"),
        env.get("target_temp_max_c"),
    )
    target_rh = _pick(
        f"{prefix}humidity_target",
        f"{prefix}rh",
        env.get("target_humidity_min"),
        env.get("target_humidity_max"),
    )
    target_vpd = _pick(
        f"{prefix}vpd_target",
        f"{prefix}vpd",
        env.get("effective_vpd_min"),
        env.get("effective_vpd_max"),
    )
    if is_day:
        raw_light = env.get("day_light_intensity_pct")
        target_light_pct = (
            float(raw_light)
            if raw_light not in (None, "")
            else float(stage_recipe.get("light_pct", 100.0))
        )
    else:
        target_light_pct = 0.0

    leaf_offset = env.get("leaf_temp_offset_c")
    if leaf_offset is None:
        leaf_offset = DEFAULT_LEAF_TEMP_OFFSET_C

    return {
        "phase": "day" if is_day else "night",
        "active_stage": stage,
        "target_temp_c": round(target_temp_c, 2),
        "target_rh": round(target_rh, 1),
        "target_vpd": round(target_vpd, 2),
        "target_light_pct": round(max(0.0, min(100.0, target_light_pct)), 1),
        "leaf_temp_offset_c": round(float(leaf_offset), 2),
        "sunrise_sunset_ramp_min": int(env.get("sunrise_sunset_ramp_min") or 0),
    }


def compute_climate_control_outputs(
    env: dict[str, Any],
    *,
    temp_c: float | None,
    humidity: float | None,
    vpd_kpa: float | None,
    phase: str,
    active_plants: list[dict[str, Any]] | None = None,
    prev_state: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Compute closed-loop actuator targets (exhaust %, humidifier, dehumidifier, heater, cooler, light dim %)."""
    mode = env.get("climate_control_mode") or "off"
    if mode not in CLIMATE_CONTROL_MODES:
        mode = "off"

    targets = resolve_active_climate_targets(
        env, phase=phase, active_plants=active_plants
    )
    prev = prev_state or {}

    ex_min = max(0, min(100, int(env.get("exhaust_min_pct") if env.get("exhaust_min_pct") is not None else 20)))
    ex_max = max(ex_min, min(100, int(env.get("exhaust_max_pct") if env.get("exhaust_max_pct") is not None else 100)))
    ex_failsafe = max(0, min(100, int(env.get("exhaust_failsafe_pct") if env.get("exhaust_failsafe_pct") is not None else 50)))

    db_temp = max(0.1, float(env.get("climate_deadband_temp_c") or 0.5))
    db_rh = max(0.5, float(env.get("climate_deadband_rh") or 3.0))
    db_vpd = max(0.02, float(env.get("climate_deadband_vpd") or 0.08))

    base_result: dict[str, Any] = {
        "mode": mode,
        **targets,
        "failsafe_active": False,
        "failsafe_reason": None,
        "thermal_dimming_active": False,
        "thermal_cutoff_active": False,
        "exhaust_target_pct": None,
        "humidifier_target": None,
        "dehumidifier_target": None,
        "heater_target": None,
        "cooler_target": None,
        "circ_fan_target": None,
        "light_target_pct": None,
    }

    if mode in ("off", "manual", "esphome_mimo"):
        return base_result

    # 1. Sensor stale / unavailable failsafe
    if temp_c is None or humidity is None:
        return {
            **base_result,
            "failsafe_active": True,
            "failsafe_reason": "Temperature or humidity sensor unavailable",
            "exhaust_target_pct": ex_failsafe,
            "humidifier_target": "off",
            "dehumidifier_target": "off",
            "heater_target": "off",
            "cooler_target": "off",
            "circ_fan_target": "on",
        }

    t_temp = targets["target_temp_c"]
    t_rh = targets["target_rh"]
    t_vpd = targets["target_vpd"]

    # 2. Heater & Cooler interlock (with hysteresis deadband)
    prev_heater = prev.get("heater_target") == "on"
    prev_cooler = prev.get("cooler_target") == "on"

    if temp_c < (t_temp - db_temp):
        heater_on = True
        cooler_on = False
    elif temp_c > (t_temp + db_temp):
        heater_on = False
        cooler_on = True
    else:
        # Inside deadband: hold hysteresis until crossing midpoint
        heater_on = prev_heater and temp_c < t_temp
        cooler_on = prev_cooler and temp_c > t_temp

    # 3. Humidifier & Dehumidifier interlock (anti-fighting)
    prev_hum = prev.get("humidifier_target") == "on"
    prev_dehum = prev.get("dehumidifier_target") == "on"

    if mode == "auto_vpd" and vpd_kpa is not None:
        # VPD-Priority: high VPD = too dry (humidify); low VPD = too wet (dehumidify + exhaust)
        if vpd_kpa > (t_vpd + db_vpd) or humidity < (t_rh - db_rh * 2.0):
            hum_on = True
            dehum_on = False
        elif vpd_kpa < (t_vpd - db_vpd) or humidity > (t_rh + db_rh * 2.0):
            hum_on = False
            dehum_on = True
        else:
            hum_on = prev_hum and vpd_kpa > t_vpd
            dehum_on = prev_dehum and vpd_kpa < t_vpd
    else:
        # Temp / RH Band Mode
        if humidity < (t_rh - db_rh):
            hum_on = True
            dehum_on = False
        elif humidity > (t_rh + db_rh):
            hum_on = False
            dehum_on = True
        else:
            hum_on = prev_hum and humidity < t_rh
            dehum_on = prev_dehum and humidity > t_rh

    # 4. Proportional Exhaust Fan Speed Scaling (clamped to [ex_min, ex_max])
    # Driven by excess temperature AND excess humidity / low VPD
    temp_err = max(0.0, temp_c - t_temp)
    temp_demand = min(1.0, temp_err / max(1.0, db_temp * 6.0))

    if mode == "auto_vpd" and vpd_kpa is not None:
        wet_err = max(0.0, t_vpd - vpd_kpa)
        moisture_demand = min(1.0, wet_err / max(0.15, db_vpd * 5.0))
    else:
        rh_err = max(0.0, humidity - t_rh)
        moisture_demand = min(1.0, rh_err / max(5.0, db_rh * 4.0))

    # Avoid fighting humidifier by keeping exhaust near min when actively humidifying & temp is fine
    if hum_on and temp_err <= db_temp:
        exhaust_demand = 0.0
    else:
        exhaust_demand = max(temp_demand, moisture_demand)

    exhaust_pct = int(round(ex_min + exhaust_demand * (ex_max - ex_min)))
    exhaust_pct = max(ex_min, min(ex_max, exhaust_pct))

    # 5. Thermal Light Dimming & Emergency Cutoff (during day phase)
    light_pct: float | None = targets["target_light_pct"] if phase == "day" else 0.0
    dim_start_raw = env.get("thermal_dim_start_c")
    cutoff_raw = env.get("light_high_temp_cutoff_c")
    dim_start = float(dim_start_raw) if dim_start_raw not in (None, "") else None
    cutoff_c = float(cutoff_raw) if cutoff_raw not in (None, "") else None
    dim_min = max(5, min(90, int(env.get("thermal_dim_min_pct") or 30)))

    prev_cutoff = bool(prev.get("thermal_cutoff_active"))
    thermal_cutoff = False
    thermal_dimming = False

    if phase == "day":
        if cutoff_c is not None:
            if prev_cutoff:
                thermal_cutoff = temp_c > (cutoff_c - 2.0)
            else:
                thermal_cutoff = temp_c >= cutoff_c

        if thermal_cutoff:
            light_pct = 0.0
            thermal_dimming = True
        elif dim_start is not None and temp_c >= dim_start:
            thermal_dimming = True
            upper = cutoff_c if (cutoff_c is not None and cutoff_c > dim_start) else (dim_start + 4.0)
            frac = min(1.0, max(0.0, (temp_c - dim_start) / max(0.5, upper - dim_start)))
            base_l = max(float(dim_min), targets["target_light_pct"])
            light_pct = round(base_l - frac * (base_l - dim_min), 1)
            # Ramp exhaust to max during thermal dimming
            exhaust_pct = ex_max

    return {
        **base_result,
        "failsafe_active": False,
        "thermal_dimming_active": thermal_dimming,
        "thermal_cutoff_active": thermal_cutoff,
        "exhaust_target_pct": exhaust_pct,
        "humidifier_target": "on" if hum_on else "off",
        "dehumidifier_target": "on" if dehum_on else "off",
        "heater_target": "on" if heater_on else "off",
        "cooler_target": "on" if cooler_on else "off",
        "circ_fan_target": "on",
        "light_target_pct": light_pct,
    }


def build_esphome_setpoint_payload(
    env: dict[str, Any], targets: dict[str, Any]
) -> dict[str, Any]:
    """Build deterministic setpoint payload to push to an ESPHome MIMO controller."""
    cfg = env.get("esphome_mimo_config") or {}
    mode = env.get("climate_control_mode") or "off"
    mimo_mode = cfg.get("controller_mode") or (
        "vpd" if mode in ("auto_vpd", "esphome_mimo") else "manual"
    )
    return {
        "phase": targets["phase"],
        "active_stage": targets["active_stage"],
        "target_vpd": targets["target_vpd"],
        "target_temp_c": targets["target_temp_c"],
        "target_rh": targets["target_rh"],
        "leaf_temp_offset_c": targets["leaf_temp_offset_c"],
        "max_light_pct": targets["target_light_pct"],
        "ramp_minutes": targets["sunrise_sunset_ramp_min"],
        "controller_mode": mimo_mode,
    }


class IGroClimateController:
    """Executes closed-loop HA actuator control & ESPHome MIMO setpoint syncing."""

    def __init__(self, hass: HomeAssistant, coordinator: IGroCoordinator) -> None:
        self.hass = hass
        self.coordinator = coordinator
        self._prev_eval: dict[str, dict[str, Any]] = {}
        self._last_dispatch: dict[str, float] = {}
        self._last_sync_fingerprint: dict[str, tuple[Any, ...]] = {}
        self._sync_meta: dict[str, dict[str, Any]] = {}

    def clear_state(self, env_id: str) -> None:
        """Clear dispatch & sync fingerprints so edits apply immediately."""
        self._last_dispatch.pop(env_id, None)
        self._last_sync_fingerprint.pop(env_id, None)

    def read_esphome_telemetry(self, env: dict[str, Any]) -> dict[str, Any]:
        """Read live telemetry & online status from bound ESPHome MIMO entities."""
        cfg = env.get("esphome_mimo_config") or {}
        if not cfg or not any(
            cfg.get(k)
            for k in (
                "target_vpd_entity_id",
                "target_temp_entity_id",
                "target_rh_entity_id",
                "mode_entity_id",
                "status_entity_id",
            )
        ):
            return {
                "configured": False,
                "online": False,
                "sync_status": "unconfigured",
                "auto_sync": bool(cfg.get("auto_sync", True)),
            }

        # Determine online state from any bound entity being available
        probe_eids = [
            cfg.get(k)
            for k in (
                "status_entity_id",
                "target_vpd_entity_id",
                "target_temp_entity_id",
                "target_rh_entity_id",
                "mode_entity_id",
            )
            if cfg.get(k)
        ]
        online = False
        for eid in probe_eids:
            st = self.hass.states.get(eid)
            if st is not None and st.state not in ("unavailable", "unknown"):
                if eid == cfg.get("status_entity_id") and st.state in ("off", "offline"):
                    continue
                online = True
                break

        def _num(key: str) -> float | None:
            eid = cfg.get(key)
            if not eid:
                return None
            val, _ = self.coordinator._read_float_state(eid)
            return round(val, 1) if val is not None else None

        override_raw = self.coordinator._read_raw_state(cfg.get("override_entity_id"))
        mode_raw = self.coordinator._read_raw_state(cfg.get("mode_entity_id"))
        meta = self._sync_meta.get(env["id"], {})

        sync_status = meta.get("sync_status") or ("idle" if online else "offline")
        if not online:
            sync_status = "offline"

        return {
            "configured": True,
            "online": online,
            "auto_sync": bool(cfg.get("auto_sync", True)),
            "sync_status": sync_status,
            "last_synced_at": meta.get("last_synced_at"),
            "last_sync_error": meta.get("last_sync_error"),
            "active_mode": mode_raw,
            "manual_override": override_raw in ("on", "true", "manual"),
            "fan_duty_pct": _num("fan_duty_entity_id"),
            "humidifier_duty_pct": _num("humidifier_duty_entity_id"),
            "light_duty_pct": _num("light_duty_entity_id"),
        }

    async def async_apply_climate_outputs(
        self, env: dict[str, Any], outputs: dict[str, Any]
    ) -> None:
        """Apply computed closed-loop actuator targets to Home Assistant entities."""
        eid = env["id"]
        self._prev_eval[eid] = outputs
        mode = outputs.get("mode")
        if mode not in ("auto_vpd", "auto_climate"):
            return

        now_mono = time.monotonic()
        if (now_mono - self._last_dispatch.get(eid, 0.0)) < 15.0:
            return
        self._last_dispatch[eid] = now_mono

        actions_taken: list[str] = []

        # 1. Exhaust fan (supports fan.* percentage or switch.* on/off)
        exhaust_eid = env.get("exhaust_entity_id")
        ex_pct = outputs.get("exhaust_target_pct")
        if exhaust_eid and ex_pct is not None:
            dom = exhaust_eid.split(".", 1)[0]
            st = self.hass.states.get(exhaust_eid)
            if dom == "fan":
                cur_pct = st.attributes.get("percentage") if st else None
                if cur_pct is None or abs(float(cur_pct) - float(ex_pct)) >= 3.0:
                    await self._safe_call(
                        "fan",
                        "set_percentage",
                        {"entity_id": exhaust_eid, "percentage": int(ex_pct)},
                    )
                    actions_taken.append(f"exhaust={ex_pct}%")
            else:
                want = "on" if int(ex_pct) > 0 else "off"
                if st is None or st.state != want:
                    await self._turn_entity(exhaust_eid, want)
                    actions_taken.append(f"exhaust={want}")

        # 2. Binary actuators: humidifier, dehumidifier, heater, cooler, circ fan
        for field, target_key in (
            ("humidifier_entity_id", "humidifier_target"),
            ("dehumidifier_entity_id", "dehumidifier_target"),
            ("heater_entity_id", "heater_target"),
            ("cooler_entity_id", "cooler_target"),
            ("circ_fan_entity_id", "circ_fan_target"),
        ):
            ent_id = env.get(field)
            want = outputs.get(target_key)
            if ent_id and want in ("on", "off"):
                st = self.hass.states.get(ent_id)
                if st is None or st.state != want:
                    await self._turn_entity(ent_id, want)
                    actions_taken.append(f"{target_key}={want}")

        # 3. Thermal light dimming / cutoff on dimmable light.* entity
        light_eid = env.get("light_entity_id")
        l_pct = outputs.get("light_target_pct")
        if (
            light_eid
            and l_pct is not None
            and (outputs.get("thermal_dimming_active") or outputs.get("thermal_cutoff_active"))
        ):
            dom = light_eid.split(".", 1)[0]
            if l_pct <= 0:
                await self._turn_entity(light_eid, "off")
                actions_taken.append("light=thermal_cutoff_off")
            elif dom == "light":
                await self._safe_call(
                    "light",
                    "turn_on",
                    {"entity_id": light_eid, "brightness_pct": int(round(l_pct))},
                )
                actions_taken.append(f"light_dim={int(round(l_pct))}%")

        if actions_taken:
            self.hass.bus.async_fire(
                EVENT_CLIMATE_ACTION,
                {
                    "environment_id": eid,
                    "environment_name": env.get("name"),
                    "mode": mode,
                    "phase": outputs.get("phase"),
                    "failsafe_active": outputs.get("failsafe_active", False),
                    "actions": actions_taken,
                },
            )

    async def async_sync_esphome_mimo(
        self,
        env: dict[str, Any],
        targets: dict[str, Any],
        *,
        force: bool = False,
    ) -> dict[str, Any]:
        """Push active stage/day-night climate setpoints to bound ESPHome MIMO entities."""
        eid = env["id"]
        cfg = env.get("esphome_mimo_config") or {}
        if not force and not cfg.get("auto_sync", True):
            return {"synced": False, "reason": "auto_sync_disabled"}

        payload = build_esphome_setpoint_payload(env, targets)
        fp = (
            payload["phase"],
            payload["active_stage"],
            payload["target_vpd"],
            payload["target_temp_c"],
            payload["target_rh"],
            payload["leaf_temp_offset_c"],
            payload["max_light_pct"],
            payload["ramp_minutes"],
            payload["controller_mode"],
        )

        # Check if any mapped entities exist
        number_map = [
            ("target_vpd_entity_id", payload["target_vpd"]),
            ("target_temp_entity_id", payload["target_temp_c"]),
            ("target_rh_entity_id", payload["target_rh"]),
            ("leaf_offset_entity_id", payload["leaf_temp_offset_c"]),
            ("max_light_entity_id", payload["max_light_pct"]),
            ("ramp_minutes_entity_id", float(payload["ramp_minutes"])),
        ]
        bound_numbers = [(cfg[k], v) for k, v in number_map if cfg.get(k)]
        mode_eid = cfg.get("mode_entity_id")

        if not bound_numbers and not mode_eid:
            return {"synced": False, "reason": "unconfigured"}

        if not force and self._last_sync_fingerprint.get(eid) == fp:
            return {"synced": False, "reason": "up_to_date"}

        pushed: list[str] = []
        errors: list[str] = []

        for ent_id, val in bound_numbers:
            st = self.hass.states.get(ent_id)
            if st is None or st.state in ("unavailable", "unknown"):
                errors.append(f"{ent_id} unavailable")
                continue
            dom = ent_id.split(".", 1)[0]
            svc_dom = dom if dom in ("number", "input_number") else "number"
            try:
                await self.hass.services.async_call(
                    svc_dom,
                    "set_value",
                    {"entity_id": ent_id, "value": float(val)},
                    blocking=False,
                )
                pushed.append(f"{ent_id}={val}")
            except Exception as err:  # noqa: BLE001
                errors.append(f"{ent_id}: {err}")

        if mode_eid and payload.get("controller_mode"):
            st = self.hass.states.get(mode_eid)
            if st is None or st.state in ("unavailable", "unknown"):
                errors.append(f"{mode_eid} unavailable")
            else:
                dom = mode_eid.split(".", 1)[0]
                svc_dom = dom if dom in ("select", "input_select") else "select"
                try:
                    await self.hass.services.async_call(
                        svc_dom,
                        "select_option",
                        {"entity_id": mode_eid, "option": str(payload["controller_mode"])},
                        blocking=False,
                    )
                    pushed.append(f"{mode_eid}={payload['controller_mode']}")
                except Exception as err:  # noqa: BLE001
                    errors.append(f"{mode_eid}: {err}")

        now_iso = datetime.now(UTC).replace(microsecond=0).isoformat()
        if pushed and not errors:
            self._last_sync_fingerprint[eid] = fp
            self._sync_meta[eid] = {
                "sync_status": "synced",
                "last_synced_at": now_iso,
                "last_sync_error": None,
            }
            self.hass.bus.async_fire(
                EVENT_ESPHOME_SYNCED,
                {
                    "environment_id": eid,
                    "environment_name": env.get("name"),
                    "payload": payload,
                    "pushed": pushed,
                },
            )
            return {"synced": True, "pushed": pushed, "payload": payload}

        status = "partial" if pushed else "error"
        err_msg = "; ".join(errors) if errors else "No reachable entities"
        self._sync_meta[eid] = {
            "sync_status": status,
            "last_synced_at": now_iso if pushed else self._sync_meta.get(eid, {}).get("last_synced_at"),
            "last_sync_error": err_msg,
        }
        return {"synced": bool(pushed), "pushed": pushed, "error": err_msg, "payload": payload}

    async def _turn_entity(self, entity_id: str, state: str) -> None:
        dom = entity_id.split(".", 1)[0] if "." in entity_id else "homeassistant"
        svc_dom = (
            dom
            if dom in ("switch", "light", "fan", "humidifier", "climate", "input_boolean")
            else "homeassistant"
        )
        await self._safe_call(svc_dom, f"turn_{state}", {"entity_id": entity_id})

    async def _safe_call(
        self, domain: str, service: str, data: dict[str, Any]
    ) -> None:
        try:
            await self.hass.services.async_call(domain, service, data, blocking=False)
        except Exception as err:  # noqa: BLE001
            _LOGGER.warning("iGro climate call %s.%s failed: %s", domain, service, err)
