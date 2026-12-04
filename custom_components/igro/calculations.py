"""Environmental and lifecycle calculations for iGro."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
import math
from typing import Any

from .const import (
    DEFAULT_LEAF_TEMP_OFFSET_C,
    STAGE_LABELS,
    STAGE_VPD_TARGETS,
    VPD_STATUS_HIGH,
    VPD_STATUS_LOW,
    VPD_STATUS_OPTIMAL,
    VPD_STATUS_UNKNOWN,
)


def to_celsius(value: float, unit: str | None) -> float:
    """Convert a temperature reading to Celsius."""
    if unit and ("f" in unit.lower()):
        return (value - 32.0) * 5.0 / 9.0
    return value


def saturation_vapor_pressure_kpa(temp_c: float) -> float:
    """Calculate saturation vapor pressure (SVP) in kPa using Tetens formula."""
    return 0.61078 * math.exp((17.27 * temp_c) / (temp_c + 237.3))


def calculate_vpd_kpa(
    air_temp_c: float | None,
    humidity_pct: float | None,
    leaf_temp_offset_c: float = DEFAULT_LEAF_TEMP_OFFSET_C,
) -> float | None:
    """Calculate Leaf Vapor Pressure Deficit (VPD) in kPa.

    Uses leaf temperature = air_temp_c + leaf_temp_offset_c.
    Returns None if inputs are missing or out of sane bounds.
    """
    if air_temp_c is None or humidity_pct is None:
        return None
    if not (0.0 <= humidity_pct <= 100.0):
        return None
    if not (-30.0 <= air_temp_c <= 80.0):
        return None

    leaf_temp_c = air_temp_c + leaf_temp_offset_c
    svp_leaf = saturation_vapor_pressure_kpa(leaf_temp_c)
    svp_air = saturation_vapor_pressure_kpa(air_temp_c)
    avp_air = svp_air * (humidity_pct / 100.0)
    vpd = max(0.0, svp_leaf - avp_air)
    return round(vpd, 2)


def calculate_dew_point_c(
    air_temp_c: float | None,
    humidity_pct: float | None,
) -> float | None:
    """Calculate dew point in Celsius using Magnus formula."""
    if air_temp_c is None or humidity_pct is None or humidity_pct <= 0.0:
        return None
    a = 17.27
    b = 237.7
    gamma = ((a * air_temp_c) / (b + air_temp_c)) + math.log(humidity_pct / 100.0)
    dew_point = (b * gamma) / (a - gamma)
    return round(dew_point, 1)


def evaluate_range_status(
    value: float | None,
    target_min: float | None,
    target_max: float | None,
) -> str:
    """Evaluate whether a numeric reading is low, high, optimal, or unknown."""
    if value is None:
        return VPD_STATUS_UNKNOWN
    if target_min is not None and value < target_min:
        return VPD_STATUS_LOW
    if target_max is not None and value > target_max:
        return VPD_STATUS_HIGH
    if target_min is None and target_max is None:
        return VPD_STATUS_UNKNOWN
    return VPD_STATUS_OPTIMAL


def get_effective_vpd_targets(
    env: dict[str, Any],
    plants_in_env: list[dict[str, Any]] | None = None,
) -> tuple[float | None, float | None]:
    """Return target (min_vpd, max_vpd) for an environment.

    Explicit environment overrides take precedence; otherwise falls back
    to the stage-based VPD targets of active plants inside the environment.
    """
    t_min = env.get("target_vpd_min")
    t_max = env.get("target_vpd_max")
    if t_min is not None or t_max is not None:
        return (t_min, t_max)

    if plants_in_env:
        # Prefer the most advanced active stage in the environment (e.g. flowering > veg)
        priority = ["flowering", "vegetative", "seedling", "germination", "drying", "curing"]
        stages_present = {p.get("stage") for p in plants_in_env}
        for stage in priority:
            if stage in stages_present and stage in STAGE_VPD_TARGETS:
                return STAGE_VPD_TARGETS[stage]

    return (0.8, 1.2)


def parse_iso_datetime(value: str | None) -> datetime | None:
    """Parse an ISO-8601 date or datetime string into an aware UTC datetime."""
    if not value:
        return None
    try:
        cleaned = value.strip()
        if cleaned.endswith("Z"):
            cleaned = cleaned[:-1] + "+00:00"
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        return dt.astimezone(UTC)
    except ValueError:
        return None


def days_since(iso_timestamp: str | None, now: datetime | None = None) -> int | None:
    """Compute whole days elapsed since an ISO date/datetime."""
    dt = parse_iso_datetime(iso_timestamp)
    if dt is None:
        return None
    ref = now or datetime.now(UTC)
    delta = ref - dt
    return max(0, delta.days)


def is_timestamp_in_future(
    iso_timestamp: str | None,
    now: datetime | None = None,
    grace_seconds: int = 300,
) -> bool:
    """Return True if an ISO timestamp is strictly in the future beyond grace_seconds."""
    dt = parse_iso_datetime(iso_timestamp)
    if dt is None:
        return False
    ref = now or datetime.now(UTC)
    return (dt - ref).total_seconds() > grace_seconds


def is_timestamp_near_now(
    iso_timestamp: str | None,
    now: datetime | None = None,
    tolerance_minutes: int = 15,
) -> bool:
    """Return True if timestamp is omitted or within tolerance_minutes of now."""
    if not iso_timestamp:
        return True
    dt = parse_iso_datetime(iso_timestamp)
    if dt is None:
        return True
    ref = now or datetime.now(UTC)
    return abs((dt - ref).total_seconds()) <= tolerance_minutes * 60


def compute_plant_day_metrics(
    plant: dict[str, Any],
    now: datetime | None = None,
) -> dict[str, int | None]:
    """Compute total grow days, stage days, and 1-indexed stage week."""
    ref = now or datetime.now(UTC)
    total_days = days_since(plant.get("started_at"), ref)
    stage_days = days_since(plant.get("stage_started_at") or plant.get("started_at"), ref)
    stage_week = ((stage_days // 7) + 1) if stage_days is not None else None
    total_week = ((total_days // 7) + 1) if total_days is not None else None
    return {
        "total_days": total_days,
        "total_week": total_week,
        "stage_days": stage_days,
        "stage_week": stage_week,
    }


ML_PER_US_GALLON = 3785.411784


def scale_nutrients_for_volume(
    nutrients: list[dict[str, Any]],
    water_volume_ml: float | None,
) -> list[dict[str, Any]]:
    """Scale per-liter or per-gallon nutrient dosages to a target water volume.

    Returns a copy of each nutrient dict enriched with `total_amount` and `total_unit`
    when scaling applies (e.g. `mL/L`, `g/L`, `mL/gal`, `g/gal`, `tsp/gal`).
    """
    results: list[dict[str, Any]] = []
    liters = (water_volume_ml / 1000.0) if (water_volume_ml and water_volume_ml > 0) else None
    gallons = (
        (water_volume_ml / ML_PER_US_GALLON)
        if (water_volume_ml and water_volume_ml > 0)
        else None
    )

    for item in nutrients:
        entry = dict(item)
        raw_amount = item.get("amount")
        unit = (item.get("unit") or "").strip()
        unit_lower = unit.lower()

        try:
            qty = float(raw_amount) if raw_amount not in (None, "") else None
        except (ValueError, TypeError):
            qty = None

        if qty is not None and liters is not None and gallons is not None:
            if unit_lower.endswith("/l") or unit_lower.endswith("/liter"):
                base_unit = unit.split("/", 1)[0].strip() or "mL"
                entry["total_amount"] = round(qty * liters, 2)
                entry["total_unit"] = base_unit
            elif unit_lower.endswith("/gal") or unit_lower.endswith("/gallon"):
                base_unit = unit.split("/", 1)[0].strip() or "mL"
                entry["total_amount"] = round(qty * gallons, 2)
                entry["total_unit"] = base_unit
            else:
                entry["total_amount"] = round(qty, 2)
                entry["total_unit"] = unit

        results.append(entry)
    return results


def suggest_presets_for_plant(
    plant: dict[str, Any],
    presets: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Return matching nutrient presets ranked by specificity for a plant's stage & week."""
    plant_stage = plant.get("stage")
    stage_week = plant.get("stage_week")
    scored: list[tuple[int, str, dict[str, Any]]] = []

    for preset in presets:
        p_stage = preset.get("stage")
        w_start = preset.get("week_start")
        w_end = preset.get("week_end")

        if p_stage and p_stage != plant_stage:
            continue

        week_matched = False
        if w_start is not None or w_end is not None:
            if stage_week is None:
                continue
            low = w_start if w_start is not None else 1
            high = w_end if w_end is not None else 999
            if not (low <= stage_week <= high):
                continue
            week_matched = True

        # Lower score = higher priority: exact stage+week (0) > stage-only (1) > any-stage (2)
        if p_stage and week_matched:
            rank = 0
        elif p_stage:
            rank = 1
        else:
            rank = 2
        scored.append((rank, (preset.get("name") or "").lower(), preset))

    scored.sort(key=lambda t: (t[0], t[1]))
    return [item[2] for item in scored]


GRAMS_PER_OUNCE = 28.349523125


def compute_harvest_metrics(
    harvest: dict[str, Any],
    env_light_wattage: float | None = None,
    env_plant_count: int = 1,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Compute derived harvest yield metrics (retention %, oz, g/W, curing days)."""
    wet_g = harvest.get("wet_weight_g")
    dry_g = harvest.get("dry_weight_g")
    trim_g = harvest.get("trim_weight_g")

    retention_pct: float | None = None
    if wet_g is not None and dry_g is not None and wet_g > 0:
        retention_pct = round((dry_g / wet_g) * 100.0, 1)

    dry_oz: float | None = (
        round(dry_g / GRAMS_PER_OUNCE, 2) if dry_g is not None else None
    )

    total_dry_output_g: float | None = None
    if dry_g is not None or trim_g is not None:
        total_dry_output_g = round((dry_g or 0.0) + (trim_g or 0.0), 1)

    wattage = harvest.get("light_wattage_override")
    if wattage is None and env_light_wattage is not None and env_light_wattage > 0:
        divisor = max(1, env_plant_count)
        wattage = env_light_wattage / divisor

    grams_per_watt: float | None = None
    if dry_g is not None and wattage is not None and wattage > 0:
        grams_per_watt = round(dry_g / wattage, 2)

    curing_days = days_since(harvest.get("cure_start_at"), now)

    return {
        "retention_pct": retention_pct,
        "dry_weight_oz": dry_oz,
        "total_dry_output_g": total_dry_output_g,
        "effective_wattage": round(wattage, 1) if wattage is not None else None,
        "grams_per_watt": grams_per_watt,
        "curing_days": curing_days,
    }


def calculate_seed_maturity_date(
    pollination_date: str | None, weeks: int = 6
) -> str | None:
    """Estimate seed maturity date (~5-6 weeks after pollination)."""
    dt = parse_iso_datetime(pollination_date)
    if dt is None:
        return None
    return (dt + timedelta(days=weeks * 7)).date().isoformat()


def compute_pheno_overall_score(score: dict[str, Any]) -> float | None:
    """Compute average 1-5 trait score across populated rating dimensions."""
    vals: list[float] = []
    for key in ("vigor", "resin_density", "pest_mold_resistance", "aroma_score"):
        raw = score.get(key)
        if raw is not None:
            try:
                vals.append(float(raw))
            except (ValueError, TypeError):
                continue
    if not vals:
        return None
    return round(sum(vals) / len(vals), 2)


def build_pedigree_tree(
    cross_id: str,
    crosses_by_id: dict[str, dict[str, Any]],
    plants_by_id: dict[str, dict[str, Any]],
    pollen_by_id: dict[str, dict[str, Any]] | None = None,
    max_depth: int = 5,
    _visited: frozenset[str] | None = None,
) -> dict[str, Any] | None:
    """Build a cycle-safe multi-generation ancestor pedigree tree for a cross."""
    cross = crosses_by_id.get(cross_id)
    if not cross:
        return None

    visited = _visited or frozenset()
    if cross_id in visited or max_depth <= 0:
        return {
            "id": cross["id"],
            "name": cross["name"],
            "generation": cross.get("generation"),
            "node_type": "cross",
            "mother": None,
            "father": None,
        }

    next_visited = visited | {cross_id}
    pollen_map = pollen_by_id or {}

    def _resolve_parent(
        parent_cross_id: str | None,
        plant_id: str | None,
        fallback_name: str | None,
        pollen_batch_id: str | None = None,
    ) -> dict[str, Any] | None:
        if parent_cross_id and parent_cross_id in crosses_by_id:
            return build_pedigree_tree(
                parent_cross_id,
                crosses_by_id,
                plants_by_id,
                pollen_map,
                max_depth=max_depth - 1,
                _visited=next_visited,
            )
        plant = plants_by_id.get(plant_id or "")
        if plant:
            plant_cross_id = plant.get("breeding_cross_id")
            if plant_cross_id and plant_cross_id in crosses_by_id:
                sub = build_pedigree_tree(
                    plant_cross_id,
                    crosses_by_id,
                    plants_by_id,
                    pollen_map,
                    max_depth=max_depth - 1,
                    _visited=next_visited,
                )
                if sub:
                    sub = {**sub, "plant_name": plant["name"]}
                    return sub
            return {
                "id": plant["id"],
                "name": plant["name"],
                "strain": plant.get("strain"),
                "node_type": "plant",
                "mother": None,
                "father": None,
            }
        pollen = pollen_map.get(pollen_batch_id or "")
        if pollen:
            donor_plant = plants_by_id.get(pollen.get("donor_plant_id") or "")
            return {
                "id": pollen["id"],
                "name": donor_plant["name"] if donor_plant else pollen["name"],
                "strain": pollen.get("donor_strain")
                or (donor_plant.get("strain") if donor_plant else None),
                "donor_type": pollen.get("donor_type"),
                "node_type": "pollen",
                "mother": None,
                "father": None,
            }
        if fallback_name:
            return {
                "id": None,
                "name": fallback_name,
                "node_type": "external",
                "mother": None,
                "father": None,
            }
        return None

    return {
        "id": cross["id"],
        "name": cross["name"],
        "generation": cross.get("generation"),
        "status": cross.get("status"),
        "node_type": "cross",
        "mother": _resolve_parent(
            cross.get("mother_cross_id"),
            cross.get("mother_plant_id"),
            cross.get("mother_name"),
        ),
        "father": _resolve_parent(
            cross.get("father_cross_id"),
            cross.get("father_plant_id"),
            cross.get("father_name"),
            pollen_batch_id=cross.get("pollen_batch_id"),
        ),
    }


CM_PER_INCH = 2.54


def build_plant_analytics(
    logs: list[dict[str, Any]],
    stage_history: list[dict[str, Any]],
) -> dict[str, Any]:
    """Build chronological chart series & summary metrics for a plant."""
    ordered_logs = sorted(logs, key=lambda item: item.get("logged_at") or "")
    ordered_stages = sorted(
        stage_history, key=lambda item: item.get("started_at") or ""
    )

    height_series: list[dict[str, Any]] = []
    ph_series: list[dict[str, Any]] = []
    ec_series: list[dict[str, Any]] = []
    water_series: list[dict[str, Any]] = []

    for lg in ordered_logs:
        if lg.get("status") == "planned":
            continue
        ts = lg.get("logged_at")
        if not ts:
            continue
        if lg.get("height_cm") is not None:
            h_cm = float(lg["height_cm"])
            height_series.append(
                {
                    "ts": ts,
                    "cm": round(h_cm, 2),
                    "in": round(h_cm / CM_PER_INCH, 2),
                }
            )
        if lg.get("ph") is not None or lg.get("runoff_ph") is not None:
            ph_series.append(
                {
                    "ts": ts,
                    "input_ph": (
                        round(float(lg["ph"]), 2) if lg.get("ph") is not None else None
                    ),
                    "runoff_ph": (
                        round(float(lg["runoff_ph"]), 2)
                        if lg.get("runoff_ph") is not None
                        else None
                    ),
                }
            )
        if (
            lg.get("ec") is not None
            or lg.get("runoff_ec") is not None
            or lg.get("ppm") is not None
        ):
            ec_series.append(
                {
                    "ts": ts,
                    "input_ec": (
                        round(float(lg["ec"]), 2) if lg.get("ec") is not None else None
                    ),
                    "runoff_ec": (
                        round(float(lg["runoff_ec"]), 2)
                        if lg.get("runoff_ec") is not None
                        else None
                    ),
                    "ppm": (
                        round(float(lg["ppm"]), 1)
                        if lg.get("ppm") is not None
                        else None
                    ),
                }
            )
        if lg.get("water_volume_ml") is not None and float(lg["water_volume_ml"]) > 0:
            water_series.append(
                {
                    "ts": ts,
                    "volume_ml": round(float(lg["water_volume_ml"]), 1),
                    "log_type": lg.get("log_type") or "water",
                }
            )

    stage_markers = [
        {
            "ts": st["started_at"],
            "stage": st["stage"],
            "label": STAGE_LABELS.get(st["stage"], st["stage"].title()),
        }
        for st in ordered_stages
        if st.get("started_at")
    ]

    # Summary KPIs
    growth_rate_cm_day: float | None = None
    if len(height_series) >= 2:
        first_dt = parse_iso_datetime(height_series[0]["ts"])
        last_dt = parse_iso_datetime(height_series[-1]["ts"])
        if first_dt and last_dt:
            span_days = (last_dt - first_dt).total_seconds() / 86400.0
            if span_days >= 0.25:
                growth_rate_cm_day = round(
                    (height_series[-1]["cm"] - height_series[0]["cm"]) / span_days, 2
                )

    in_ph_vals = [p["input_ph"] for p in ph_series if p["input_ph"] is not None]
    out_ph_vals = [p["runoff_ph"] for p in ph_series if p["runoff_ph"] is not None]
    in_ec_vals = [p["input_ec"] for p in ec_series if p["input_ec"] is not None]
    out_ec_vals = [p["runoff_ec"] for p in ec_series if p["runoff_ec"] is not None]

    total_water_ml = round(sum(w["volume_ml"] for w in water_series), 1)
    avg_water_ml = (
        round(total_water_ml / len(water_series), 1) if water_series else None
    )
    avg_water_interval_days: float | None = None
    if len(water_series) >= 2:
        dts = [parse_iso_datetime(w["ts"]) for w in water_series]
        valid_dts = [d for d in dts if d is not None]
        if len(valid_dts) >= 2:
            gaps = [
                (valid_dts[i + 1] - valid_dts[i]).total_seconds() / 86400.0
                for i in range(len(valid_dts) - 1)
                if valid_dts[i + 1] >= valid_dts[i]
            ]
            if gaps:
                avg_water_interval_days = round(sum(gaps) / len(gaps), 1)

    return {
        "height": height_series,
        "ph": ph_series,
        "ec": ec_series,
        "water_volume": water_series,
        "stage_markers": stage_markers,
        "summary": {
            "latest_height_cm": height_series[-1]["cm"] if height_series else None,
            "growth_rate_cm_day": growth_rate_cm_day,
            "avg_input_ph": (
                round(sum(in_ph_vals) / len(in_ph_vals), 2) if in_ph_vals else None
            ),
            "avg_runoff_ph": (
                round(sum(out_ph_vals) / len(out_ph_vals), 2) if out_ph_vals else None
            ),
            "avg_input_ec": (
                round(sum(in_ec_vals) / len(in_ec_vals), 2) if in_ec_vals else None
            ),
            "avg_runoff_ec": (
                round(sum(out_ec_vals) / len(out_ec_vals), 2) if out_ec_vals else None
            ),
            "total_water_ml": total_water_ml,
            "avg_water_ml": avg_water_ml,
            "watering_count": len(water_series),
            "avg_water_interval_days": avg_water_interval_days,
        },
    }


def compute_optimal_range_pct(
    samples: list[tuple[float, float]],
    target_min: float | None,
    target_max: float | None,
) -> dict[str, Any]:
    """Compute time-weighted % of samples within [target_min, target_max] plus stats.

    `samples` is a list of `(epoch_seconds, value)` tuples.
    """
    valid = sorted(
        [(float(ts), float(val)) for ts, val in samples if val is not None],
        key=lambda item: item[0],
    )
    if not valid:
        return {
            "count": 0,
            "min": None,
            "max": None,
            "avg": None,
            "optimal_pct": None,
        }

    vals = [v for _, v in valid]

    def in_range(v: float) -> bool:
        return (target_min is None or v >= target_min) and (
            target_max is None or v <= target_max
        )

    optimal_pct: float | None = None
    if target_min is not None or target_max is not None:
        if len(valid) == 1:
            optimal_pct = 100.0 if in_range(valid[0][1]) else 0.0
        else:
            total_dt = 0.0
            opt_dt = 0.0
            for i in range(len(valid) - 1):
                dt = max(0.0, valid[i + 1][0] - valid[i][0])
                total_dt += dt
                if in_range(valid[i][1]):
                    opt_dt += dt
            if total_dt > 0:
                optimal_pct = round((opt_dt / total_dt) * 100.0, 1)
            else:
                hits = sum(1 for v in vals if in_range(v))
                optimal_pct = round((hits / len(vals)) * 100.0, 1)

    return {
        "count": len(valid),
        "min": round(min(vals), 2),
        "max": round(max(vals), 2),
        "avg": round(sum(vals) / len(vals), 2),
        "optimal_pct": optimal_pct,
    }


def compute_germination_rate_pct(
    attempted: int | None, succeeded: int | None
) -> float | None:
    """Compute germination success rate percentage (0–100)."""
    if not attempted or attempted <= 0:
        return None
    succ = max(0, min(int(succeeded or 0), int(attempted)))
    return round((succ / int(attempted)) * 100.0, 1)


def compute_clone_stats(
    mother_plant_id: str, plants: list[dict[str, Any]]
) -> dict[str, Any]:
    """Compute direct clone count, rooting strike rate %, and avg rooting days."""
    clones = [p for p in plants if p.get("mother_plant_id") == mother_plant_id]
    if not clones:
        return {
            "clone_count": 0,
            "clone_strike_rate_pct": None,
            "avg_rooting_days": None,
        }
    evaluated = [c for c in clones if c.get("clone_rooted") is not None]
    strike_pct: float | None = None
    if evaluated:
        rooted_cnt = sum(1 for c in evaluated if bool(c.get("clone_rooted")))
        strike_pct = round((rooted_cnt / len(evaluated)) * 100.0, 1)

    root_days = [
        int(c["rooting_days"])
        for c in clones
        if c.get("rooting_days") is not None and int(c["rooting_days"]) >= 0
    ]
    avg_root = round(sum(root_days) / len(root_days), 1) if root_days else None
    return {
        "clone_count": len(clones),
        "clone_strike_rate_pct": strike_pct,
        "avg_rooting_days": avg_root,
    }


def build_clone_lineage_trees(
    seed_batches: list[dict[str, Any]],
    plants: list[dict[str, Any]],
    max_depth: int = 8,
) -> list[dict[str, Any]]:
    """Build cycle-safe visual lineage trees: Seed Pack -> Mother -> G1 -> G2 Clones."""
    children_by_mother: dict[str, list[dict[str, Any]]] = {}
    plants_by_seed: dict[str, list[dict[str, Any]]] = {}
    plant_ids = {p["id"] for p in plants}

    for p in plants:
        mid = p.get("mother_plant_id")
        if mid and mid in plant_ids:
            children_by_mother.setdefault(mid, []).append(p)
        elif p.get("seed_batch_id"):
            plants_by_seed.setdefault(p["seed_batch_id"], []).append(p)

    def _build_plant_node(
        plant: dict[str, Any], depth: int, visited: frozenset[str]
    ) -> dict[str, Any]:
        pid = plant["id"]
        next_visited = visited | {pid}
        kids = []
        if depth < max_depth:
            for ch in children_by_mother.get(pid, []):
                if ch["id"] not in next_visited:
                    kids.append(_build_plant_node(ch, depth + 1, next_visited))
        stats = compute_clone_stats(pid, plants)
        harvest = plant.get("harvest") or {}
        return {
            "id": pid,
            "node_type": "plant",
            "name": plant["name"],
            "strain": plant.get("strain"),
            "stage": plant.get("stage"),
            "is_mother": bool(plant.get("is_mother")),
            "clone_generation": plant.get("clone_generation"),
            "clone_rooted": plant.get("clone_rooted"),
            "rooting_days": plant.get("rooting_days"),
            "dry_weight_g": harvest.get("dry_weight_g"),
            "is_keeper": bool(harvest.get("is_keeper")),
            "clone_count": stats["clone_count"],
            "clone_strike_rate_pct": stats["clone_strike_rate_pct"],
            "avg_rooting_days": stats["avg_rooting_days"],
            "children": kids,
        }

    trees: list[dict[str, Any]] = []
    placed_plant_ids: set[str] = set()

    def _mark_placed(node: dict[str, Any]) -> None:
        if node.get("node_type") == "plant":
            placed_plant_ids.add(node["id"])
        for ch in node.get("children", []):
            _mark_placed(ch)

    # 1. Seed Pack rooted trees (that have at least 1 popped plant)
    for sb in seed_batches:
        root_plants = plants_by_seed.get(sb["id"], [])
        if not root_plants:
            continue
        p_nodes = [_build_plant_node(p, 1, frozenset()) for p in root_plants]
        for pn in p_nodes:
            _mark_placed(pn)
        trees.append(
            {
                "id": sb["id"],
                "node_type": "seed_batch",
                "name": sb["name"],
                "breeder": sb.get("breeder"),
                "generation": sb.get("generation"),
                "seed_type": sb.get("seed_type"),
                "seed_count": sb.get("seed_count"),
                "pack_size": sb.get("pack_size"),
                "germination_rate_pct": compute_germination_rate_pct(
                    sb.get("germinated_attempted"), sb.get("germinated_succeeded")
                ),
                "children": p_nodes,
            }
        )

    # 2. Standalone Mother plants (not linked to a seed pack) that have clones or is_mother=True
    for p in plants:
        if p["id"] in placed_plant_ids:
            continue
        has_valid_mother = bool(
            p.get("mother_plant_id") and p["mother_plant_id"] in plant_ids
        )
        if has_valid_mother:
            continue
        if bool(p.get("is_mother")) or children_by_mother.get(p["id"]):
            node = _build_plant_node(p, 0, frozenset())
            _mark_placed(node)
            trees.append(node)

    return trees


def parse_hhmm(
    raw: str | None, default: tuple[int, int] = (6, 0)
) -> tuple[int, int]:
    """Parse an HH:MM clock string into (hour, minute), falling back to default."""
    if not raw or not isinstance(raw, str):
        return default
    parts = raw.strip().split(":")
    if len(parts) < 2:
        return default
    try:
        h = int(parts[0])
        m = int(parts[1])
    except (ValueError, TypeError):
        return default
    if not (0 <= h <= 23 and 0 <= m <= 59):
        return default
    return (h, m)


def format_hhmm(hour: int, minute: int) -> str:
    """Format (hour, minute) as zero-padded HH:MM."""
    return f"{int(hour) % 24:02d}:{int(minute) % 60:02d}"


def compute_light_off_time_from_hours(on_time: str, on_hours: float) -> str:
    """Return HH:MM lights-off time given an HH:MM on-time and duration in hours."""
    on_h, on_m = parse_hhmm(on_time, (6, 0))
    total_min = (on_h * 60 + on_m + int(round(on_hours * 60))) % 1440
    return format_hhmm(total_min // 60, total_min % 60)


def format_photoperiod_label(on_minutes: int) -> str:
    """Format daily on/off photoperiod string like '18/6', '12/12', or '17.5/6.5'."""
    clamped = max(0, min(1440, int(on_minutes)))
    off_minutes = 1440 - clamped
    if clamped % 60 == 0 and off_minutes % 60 == 0:
        return f"{clamped // 60}/{off_minutes // 60}"
    on_h = round(clamped / 60.0, 1)
    off_h = round(off_minutes / 60.0, 1)
    return f"{on_h:g}/{off_h:g}"


def compute_stage_target_light_hours(
    active_plants: list[dict[str, Any]] | None,
) -> int | None:
    """Return recommended photoperiod hours for stage-aware auto-flip (12 or 18)."""
    if not active_plants:
        return None
    stages = {p.get("stage") for p in active_plants if p.get("stage")}
    if "flowering" in stages:
        return 12
    veg_stages = {"germination", "seedling", "vegetative"}
    if stages and stages.issubset(veg_stages):
        return 18
    return None


def evaluate_light_schedule(
    env: dict[str, Any],
    now_local: datetime | None = None,
    *,
    temp_c: float | None = None,
    prev_thermal_cutoff: bool = False,
    active_plants: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Evaluate an environment's automated light schedule, overrides & thermal safety."""
    if now_local is None:
        now_local = datetime.now().astimezone()
    elif now_local.tzinfo is None:
        now_local = now_local.replace(tzinfo=UTC)
    now_utc = now_local.astimezone(UTC)

    enabled = bool(env.get("light_schedule_enabled"))
    has_entity = bool(env.get("light_entity_id"))
    raw_sched = (env.get("light_schedule") or "").strip()

    on_h, on_m = parse_hhmm(env.get("light_on_time"), (6, 0))
    off_h, off_m = parse_hhmm(env.get("light_off_time"), (0, 0))
    on_time_str = format_hhmm(on_h, on_m)
    off_time_str = format_hhmm(off_h, off_m)

    on_min = on_h * 60 + on_m
    off_min = off_h * 60 + off_m
    cur_min = now_local.hour * 60 + now_local.minute

    next_dt: datetime | None = None
    next_action: str | None = None

    if raw_sched == "24/0" or (on_min == off_min and raw_sched != "0/24"):
        on_minutes = 1440
        schedule_expected_on = True
    elif raw_sched == "0/24":
        on_minutes = 0
        schedule_expected_on = False
    elif on_min < off_min:
        # Daytime window (e.g. 06:00 -> 18:00)
        on_minutes = off_min - on_min
        schedule_expected_on = on_min <= cur_min < off_min
        if schedule_expected_on:
            next_dt = now_local.replace(
                hour=off_h, minute=off_m, second=0, microsecond=0
            )
            next_action = "off"
        elif cur_min < on_min:
            next_dt = now_local.replace(
                hour=on_h, minute=on_m, second=0, microsecond=0
            )
            next_action = "on"
        else:
            next_dt = (now_local + timedelta(days=1)).replace(
                hour=on_h, minute=on_m, second=0, microsecond=0
            )
            next_action = "on"
    else:
        # Midnight-crossing window (e.g. 06:00 -> 00:00 or 20:00 -> 08:00)
        on_minutes = (1440 - on_min) + off_min
        schedule_expected_on = cur_min >= on_min or cur_min < off_min
        if schedule_expected_on:
            if cur_min >= on_min:
                next_dt = (now_local + timedelta(days=1)).replace(
                    hour=off_h, minute=off_m, second=0, microsecond=0
                )
            else:
                next_dt = now_local.replace(
                    hour=off_h, minute=off_m, second=0, microsecond=0
                )
            next_action = "off"
        else:
            next_dt = now_local.replace(
                hour=on_h, minute=on_m, second=0, microsecond=0
            )
            next_action = "on"

    photoperiod = format_photoperiod_label(on_minutes)
    on_hours = round(on_minutes / 60.0, 2)
    off_hours = round((1440 - on_minutes) / 60.0, 2)

    minutes_to_transition: int | None = None
    next_transition_at: str | None = None
    if next_dt is not None:
        next_transition_at = next_dt.isoformat()
        diff_min = int((next_dt - now_local).total_seconds() // 60)
        minutes_to_transition = max(0, diff_min)

    # Manual override state
    override_mode = env.get("light_override_mode") or None
    override_until_raw = env.get("light_override_until") or None
    override_active = False
    override_expired = False
    if override_mode in ("force_on", "force_off", "pause"):
        if override_until_raw:
            until_dt = parse_iso_datetime(override_until_raw)
            if until_dt is not None and now_utc >= until_dt:
                override_expired = True
                override_mode = None
                override_until_raw = None
            else:
                override_active = True
        else:
            override_active = True

    # Thermal safety cutoff with 2.0 °C hysteresis
    cutoff_raw = env.get("light_high_temp_cutoff_c")
    cutoff_c = float(cutoff_raw) if cutoff_raw not in (None, "") else None
    thermal_cutoff_active = False
    if enabled and cutoff_c is not None and temp_c is not None:
        if prev_thermal_cutoff:
            thermal_cutoff_active = temp_c > (cutoff_c - 2.0)
        else:
            thermal_cutoff_active = temp_c >= cutoff_c

    # Determine effective target state & phase
    target_state: str | None = None
    phase = "disabled"
    if enabled:
        if thermal_cutoff_active:
            target_state = "off"
            phase = "thermal_cutoff"
        elif override_active:
            if override_mode == "force_on":
                target_state = "on"
                phase = "override_on"
            elif override_mode == "force_off":
                target_state = "off"
                phase = "override_off"
            else:
                target_state = None
                phase = "paused"
        else:
            target_state = "on" if schedule_expected_on else "off"
            phase = "day" if schedule_expected_on else "night"

    has_flowering = any(
        p.get("stage") == "flowering" for p in (active_plants or [])
    )
    in_flowering_dark_period = bool(
        enabled and has_flowering and not schedule_expected_on
    )

    return {
        "enabled": enabled,
        "has_entity": has_entity,
        "photoperiod": photoperiod,
        "on_time": on_time_str,
        "off_time": off_time_str,
        "on_hours": on_hours,
        "off_hours": off_hours,
        "schedule_expected_on": schedule_expected_on,
        "target_state": target_state,
        "phase": phase,
        "override_active": override_active,
        "override_mode": override_mode,
        "override_until": override_until_raw,
        "override_expired": override_expired,
        "thermal_cutoff_active": thermal_cutoff_active,
        "high_temp_cutoff_c": cutoff_c,
        "auto_stage_flip": bool(env.get("light_auto_stage_flip")),
        "next_transition_at": next_transition_at,
        "next_transition_action": next_action,
        "minutes_to_transition": minutes_to_transition,
        "in_flowering_dark_period": in_flowering_dark_period,
    }
