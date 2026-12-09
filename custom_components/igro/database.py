"""SQLite database layer for iGro.

Uses Python's built-in sqlite3 in WAL mode inside Home Assistant's executor pool
so there are zero external dependencies and zero event-loop blocking.
Stored as a dedicated `igro.db` alongside Home Assistant's `home-assistant_v2.db`
to avoid recorder lock contention or schema conflicts.
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
import json
from pathlib import Path
import secrets
import sqlite3
from typing import Any
import uuid

from .calculations import (
    calculate_seed_maturity_date,
    compute_batch_plant_names,
    compute_light_off_time_from_hours,
    compute_next_plant_name,
    format_hhmm,
    format_photoperiod_label,
    is_timestamp_in_future,
    parse_hhmm,
    parse_iso_datetime,
    scale_nutrients_for_volume,
)
from .const import (
    DEFAULT_LEAF_TEMP_OFFSET_C,
    DEFAULT_LUX_TO_PPFD_FACTOR,
    GROW_STAGES,
    LIGHT_SCHEDULE_PRESETS,
    LOG_TYPE_STAGE_CHANGE,
    LOG_TYPES,
    STAGE_GERMINATION,
    STARTER_BREEDERS,
    STARTER_STRAINS,
)

SCHEMA_VERSION = 15


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format."""
    return datetime.now(UTC).replace(microsecond=0).isoformat()


def _row_to_dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    if row is None:
        return None
    return dict(row)


def _deserialize_log(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    raw = data.pop("nutrients_json", None)
    if raw:
        try:
            data["nutrients"] = json.loads(raw)
        except (ValueError, TypeError):
            data["nutrients"] = []
    else:
        data["nutrients"] = []
    return data


def _deserialize_preset(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    raw = data.pop("nutrients_json", None)
    if raw:
        try:
            data["nutrients"] = json.loads(raw)
        except (ValueError, TypeError):
            data["nutrients"] = []
    else:
        data["nutrients"] = []
    return data


def _deserialize_environment(row: sqlite3.Row | None) -> dict[str, Any] | None:
    if row is None:
        return None
    data = dict(row)
    for col, out_key, default_val in (
        ("power_entity_ids_json", "power_entity_ids", []),
        ("energy_entity_ids_json", "energy_entity_ids", []),
        ("last_energy_readings_json", "last_energy_readings", {}),
        ("esphome_mimo_config_json", "esphome_mimo_config", {}),
        ("stage_climate_recipes_json", "stage_climate_recipes", {}),
    ):
        raw = data.pop(col, None)
        if raw:
            try:
                parsed = json.loads(raw)
                data[out_key] = (
                    parsed if isinstance(parsed, type(default_val)) else default_val
                )
            except (ValueError, TypeError):
                data[out_key] = default_val
        else:
            data[out_key] = default_val
    return data


class IGroDatabase:
    """Async wrapper around a dedicated SQLite database for iGro."""

    def __init__(self, db_path: str | Path) -> None:
        """Initialize database manager."""
        self.db_path = Path(db_path)
        self._lock = asyncio.Lock()

    def _connect(self) -> sqlite3.Connection:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA synchronous = NORMAL;")
        return conn

    async def _run(self, func: Any, *args: Any, **kwargs: Any) -> Any:
        """Execute a synchronous DB function inside an async lock & thread."""
        async with self._lock:
            return await asyncio.to_thread(func, *args, **kwargs)

    # ------------------------------------------------------------------
    # Schema initialization & migrations
    # ------------------------------------------------------------------
    async def async_initialize(self) -> None:
        """Initialize database tables and pragmas."""
        await self._run(self._initialize_sync)

    def _initialize_sync(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS meta (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS environments (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    env_type TEXT NOT NULL DEFAULT 'tent',
                    dimensions TEXT,
                    light_schedule TEXT,
                    light_schedule_enabled INTEGER NOT NULL DEFAULT 0,
                    light_on_time TEXT NOT NULL DEFAULT '06:00',
                    light_off_time TEXT NOT NULL DEFAULT '00:00',
                    light_auto_stage_flip INTEGER NOT NULL DEFAULT 0,
                    light_override_mode TEXT,
                    light_override_until TEXT,
                    light_high_temp_cutoff_c REAL,
                    light_wattage REAL,
                    power_entity_ids_json TEXT,
                    energy_entity_ids_json TEXT,
                    tariff_entity_id TEXT,
                    electricity_rate REAL,
                    currency TEXT NOT NULL DEFAULT '$',
                    cumulative_energy_kwh REAL NOT NULL DEFAULT 0.0,
                    cumulative_energy_cost REAL NOT NULL DEFAULT 0.0,
                    last_energy_sample_at TEXT,
                    last_energy_readings_json TEXT,
                    climate_control_mode TEXT NOT NULL DEFAULT 'off',
                    day_temp_target_c REAL,
                    night_temp_target_c REAL,
                    day_humidity_target REAL,
                    night_humidity_target REAL,
                    day_vpd_target REAL,
                    night_vpd_target REAL,
                    day_light_intensity_pct REAL,
                    sunrise_sunset_ramp_min INTEGER NOT NULL DEFAULT 15,
                    climate_deadband_temp_c REAL NOT NULL DEFAULT 0.5,
                    climate_deadband_rh REAL NOT NULL DEFAULT 3.0,
                    climate_deadband_vpd REAL NOT NULL DEFAULT 0.08,
                    dehumidifier_entity_id TEXT,
                    heater_entity_id TEXT,
                    cooler_entity_id TEXT,
                    circ_fan_entity_id TEXT,
                    exhaust_min_pct INTEGER NOT NULL DEFAULT 20,
                    exhaust_max_pct INTEGER NOT NULL DEFAULT 100,
                    exhaust_failsafe_pct INTEGER NOT NULL DEFAULT 50,
                    thermal_dim_start_c REAL,
                    thermal_dim_min_pct INTEGER NOT NULL DEFAULT 30,
                    esphome_mimo_config_json TEXT,
                    stage_climate_recipes_json TEXT,
                    light_sensor_entity_id TEXT,
                    lux_to_ppfd_factor REAL NOT NULL DEFAULT 0.015,
                    light_power_entity_id TEXT,
                    target_dli_min REAL,
                    target_dli_max REAL,
                    dli_today_mol REAL NOT NULL DEFAULT 0.0,
                    dli_today_date TEXT,
                    last_ppfd_sample_at TEXT,
                    temp_entity_id TEXT,
                    humidity_entity_id TEXT,
                    co2_entity_id TEXT,
                    light_entity_id TEXT,
                    exhaust_entity_id TEXT,
                    humidifier_entity_id TEXT,
                    camera_entity_id TEXT,
                    auto_snapshot_enabled INTEGER NOT NULL DEFAULT 0,
                    auto_snapshot_mode TEXT NOT NULL DEFAULT 'lights_on_offset',
                    auto_snapshot_offset_min INTEGER NOT NULL DEFAULT 30,
                    auto_snapshot_time TEXT NOT NULL DEFAULT '12:00',
                    auto_snapshot_only_lights_on INTEGER NOT NULL DEFAULT 1,
                    last_auto_snapshot_date TEXT,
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

                CREATE TABLE IF NOT EXISTS plants (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    strain TEXT,
                    breeder TEXT,
                    plant_type TEXT NOT NULL DEFAULT 'photoperiod',
                    medium TEXT NOT NULL DEFAULT 'soil',
                    pot_size TEXT,
                    environment_id TEXT,
                    grow_cycle_id TEXT,
                    stage TEXT NOT NULL DEFAULT 'germination',
                    started_at TEXT NOT NULL,
                    stage_started_at TEXT NOT NULL,
                    soil_moisture_entity_id TEXT,
                    camera_entity_id TEXT,
                    auto_snapshot_enabled INTEGER NOT NULL DEFAULT 0,
                    auto_snapshot_time TEXT NOT NULL DEFAULT '12:00',
                    auto_snapshot_only_lights_on INTEGER NOT NULL DEFAULT 1,
                    last_auto_snapshot_date TEXT,
                    cover_photo_id TEXT,
                    expected_flower_days INTEGER,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS stage_history (
                    id TEXT PRIMARY KEY,
                    plant_id TEXT NOT NULL,
                    stage TEXT NOT NULL,
                    started_at TEXT NOT NULL,
                    ended_at TEXT,
                    notes TEXT,
                    FOREIGN KEY (plant_id) REFERENCES plants(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS logs (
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
                    status TEXT NOT NULL DEFAULT 'completed',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (plant_id) REFERENCES plants(id) ON DELETE CASCADE,
                    FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS scheduled_stage_changes (
                    id TEXT PRIMARY KEY,
                    plant_id TEXT NOT NULL,
                    target_stage TEXT NOT NULL,
                    scheduled_for TEXT NOT NULL,
                    auto_apply INTEGER NOT NULL DEFAULT 1,
                    notes TEXT,
                    status TEXT NOT NULL DEFAULT 'pending',
                    created_at TEXT NOT NULL,
                    applied_at TEXT,
                    FOREIGN KEY (plant_id) REFERENCES plants(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS photos (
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
                    temp_c REAL,
                    humidity REAL,
                    vpd_kpa REAL,
                    taken_at TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (plant_id) REFERENCES plants(id) ON DELETE CASCADE,
                    FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE SET NULL,
                    FOREIGN KEY (log_id) REFERENCES logs(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS nutrient_presets (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    stage TEXT,
                    week_start INTEGER,
                    week_end INTEGER,
                    target_ph REAL,
                    target_ec REAL,
                    target_ppm REAL,
                    nutrients_json TEXT NOT NULL DEFAULT '[]',
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS grow_cycles (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    started_at TEXT NOT NULL,
                    ended_at TEXT,
                    status TEXT NOT NULL DEFAULT 'active',
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS harvests (
                    id TEXT PRIMARY KEY,
                    plant_id TEXT NOT NULL UNIQUE,
                    grow_cycle_id TEXT,
                    harvested_at TEXT NOT NULL,
                    wet_weight_g REAL,
                    dry_weight_g REAL,
                    trim_weight_g REAL,
                    dry_days INTEGER,
                    cure_start_at TEXT,
                    cure_rh_pct REAL,
                    light_wattage_override REAL,
                    aroma_notes TEXT,
                    effect_notes TEXT,
                    rating INTEGER,
                    is_keeper INTEGER NOT NULL DEFAULT 0,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (plant_id) REFERENCES plants(id) ON DELETE CASCADE,
                    FOREIGN KEY (grow_cycle_id) REFERENCES grow_cycles(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS curing_logs (
                    id TEXT PRIMARY KEY,
                    harvest_id TEXT NOT NULL,
                    logged_at TEXT NOT NULL,
                    jar_rh_pct REAL,
                    jar_temp_c REAL,
                    burped INTEGER NOT NULL DEFAULT 1,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (harvest_id) REFERENCES harvests(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS reminders (
                    id TEXT PRIMARY KEY,
                    plant_id TEXT,
                    environment_id TEXT,
                    title TEXT NOT NULL,
                    action_type TEXT NOT NULL DEFAULT 'water',
                    due_at TEXT NOT NULL,
                    recurrence_days INTEGER,
                    moisture_threshold REAL,
                    auto_log_on_complete INTEGER NOT NULL DEFAULT 1,
                    preset_id TEXT,
                    notes TEXT,
                    status TEXT NOT NULL DEFAULT 'active',
                    last_completed_at TEXT,
                    last_notified_at TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (plant_id) REFERENCES plants(id) ON DELETE CASCADE,
                    FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE SET NULL,
                    FOREIGN KEY (preset_id) REFERENCES nutrient_presets(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS pollen_batches (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    donor_plant_id TEXT,
                    donor_strain TEXT,
                    donor_type TEXT NOT NULL DEFAULT 'male',
                    collected_at TEXT NOT NULL,
                    storage_method TEXT,
                    storage_location TEXT,
                    viability TEXT NOT NULL DEFAULT 'high',
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (donor_plant_id) REFERENCES plants(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS seed_batches (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    breeder TEXT,
                    generation TEXT,
                    seed_type TEXT NOT NULL DEFAULT 'regular',
                    pack_size INTEGER,
                    seed_count INTEGER NOT NULL DEFAULT 0,
                    expected_flower_days INTEGER,
                    germinated_attempted INTEGER NOT NULL DEFAULT 0,
                    germinated_succeeded INTEGER NOT NULL DEFAULT 0,
                    purchased_at TEXT,
                    breeding_cross_id TEXT,
                    mother_name TEXT,
                    father_name TEXT,
                    lineage_summary TEXT,
                    harvested_at TEXT,
                    storage_location TEXT,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS breeding_crosses (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    mother_plant_id TEXT,
                    mother_name TEXT,
                    mother_cross_id TEXT,
                    father_plant_id TEXT,
                    father_name TEXT,
                    father_cross_id TEXT,
                    pollen_batch_id TEXT,
                    generation TEXT NOT NULL DEFAULT 'F1',
                    pollination_date TEXT NOT NULL,
                    pollination_scope TEXT NOT NULL DEFAULT 'branch',
                    branch_tag TEXT,
                    expected_maturity_date TEXT,
                    seed_harvested_at TEXT,
                    seed_count INTEGER,
                    minted_seed_batch_id TEXT,
                    status TEXT NOT NULL DEFAULT 'pollinated',
                    goals TEXT,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (mother_plant_id) REFERENCES plants(id) ON DELETE SET NULL,
                    FOREIGN KEY (father_plant_id) REFERENCES plants(id) ON DELETE SET NULL,
                    FOREIGN KEY (pollen_batch_id) REFERENCES pollen_batches(id) ON DELETE SET NULL,
                    FOREIGN KEY (minted_seed_batch_id) REFERENCES seed_batches(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS pheno_hunts (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    breeding_cross_id TEXT,
                    seed_batch_id TEXT,
                    strain TEXT,
                    breeder TEXT,
                    started_at TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'active',
                    selection_goals TEXT,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (breeding_cross_id) REFERENCES breeding_crosses(id) ON DELETE SET NULL,
                    FOREIGN KEY (seed_batch_id) REFERENCES seed_batches(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS pheno_scores (
                    id TEXT PRIMARY KEY,
                    pheno_hunt_id TEXT NOT NULL,
                    plant_id TEXT NOT NULL,
                    pheno_code TEXT,
                    status TEXT NOT NULL DEFAULT 'evaluating',
                    vigor INTEGER,
                    stretch_factor REAL,
                    internode_spacing TEXT,
                    resin_density INTEGER,
                    pest_mold_resistance INTEGER,
                    aroma_score INTEGER,
                    terpene_notes TEXT,
                    flower_days INTEGER,
                    yield_g REAL,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    UNIQUE (pheno_hunt_id, plant_id),
                    FOREIGN KEY (pheno_hunt_id) REFERENCES pheno_hunts(id) ON DELETE CASCADE,
                    FOREIGN KEY (plant_id) REFERENCES plants(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS reservoirs (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    environment_id TEXT,
                    capacity_l REAL NOT NULL DEFAULT 40.0,
                    current_volume_l REAL,
                    ec_entity_id TEXT,
                    ph_entity_id TEXT,
                    water_temp_entity_id TEXT,
                    level_entity_id TEXT,
                    low_level_entity_id TEXT,
                    leak_entity_id TEXT,
                    ro_fill_entity_id TEXT,
                    circ_pump_entity_id TEXT,
                    master_feed_pump_entity_id TEXT,
                    target_ec REAL,
                    target_ph REAL,
                    ec_tolerance REAL NOT NULL DEFAULT 0.1,
                    ph_tolerance REAL NOT NULL DEFAULT 0.15,
                    auto_trim_enabled INTEGER NOT NULL DEFAULT 0,
                    auto_ro_topoff INTEGER NOT NULL DEFAULT 0,
                    settle_delay_s INTEGER NOT NULL DEFAULT 180,
                    ph_min_bound REAL NOT NULL DEFAULT 3.5,
                    ph_max_bound REAL NOT NULL DEFAULT 9.5,
                    ec_max_bound REAL NOT NULL DEFAULT 5.0,
                    status TEXT NOT NULL DEFAULT 'idle',
                    last_error TEXT,
                    last_mixed_at TEXT,
                    last_preset_id TEXT,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE SET NULL,
                    FOREIGN KEY (last_preset_id) REFERENCES nutrient_presets(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS dosing_channels (
                    id TEXT PRIMARY KEY,
                    reservoir_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    role TEXT NOT NULL DEFAULT 'additive',
                    nutrient_name TEXT,
                    entity_id TEXT,
                    control_type TEXT NOT NULL DEFAULT 'switch',
                    esphome_service TEXT,
                    flow_rate_ml_s REAL NOT NULL DEFAULT 1.0,
                    mix_order INTEGER NOT NULL DEFAULT 60,
                    stir_delay_s INTEGER NOT NULL DEFAULT 30,
                    bottle_capacity_ml REAL NOT NULL DEFAULT 1000.0,
                    bottle_remaining_ml REAL NOT NULL DEFAULT 1000.0,
                    low_bottle_alert_ml REAL NOT NULL DEFAULT 100.0,
                    max_dose_per_cycle_ml REAL NOT NULL DEFAULT 50.0,
                    max_daily_dose_ml REAL NOT NULL DEFAULT 200.0,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (reservoir_id) REFERENCES reservoirs(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS dosing_runs (
                    id TEXT PRIMARY KEY,
                    reservoir_id TEXT NOT NULL,
                    channel_id TEXT,
                    preset_id TEXT,
                    run_type TEXT NOT NULL DEFAULT 'batch_mix',
                    status TEXT NOT NULL DEFAULT 'completed',
                    target_volume_l REAL,
                    dosed_ml REAL NOT NULL DEFAULT 0.0,
                    steps_json TEXT NOT NULL DEFAULT '[]',
                    start_ph REAL,
                    start_ec REAL,
                    end_ph REAL,
                    end_ec REAL,
                    abort_reason TEXT,
                    started_at TEXT NOT NULL,
                    completed_at TEXT NOT NULL,
                    FOREIGN KEY (reservoir_id) REFERENCES reservoirs(id) ON DELETE CASCADE,
                    FOREIGN KEY (channel_id) REFERENCES dosing_channels(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS fertigation_schedules (
                    id TEXT PRIMARY KEY,
                    plant_id TEXT NOT NULL UNIQUE,
                    reservoir_id TEXT,
                    mode TEXT NOT NULL DEFAULT 'off',
                    schedule_type TEXT NOT NULL DEFAULT 'high_frequency',
                    pump_entity_id TEXT,
                    valve_entity_id TEXT,
                    use_shared_pump INTEGER NOT NULL DEFAULT 0,
                    esphome_watchdog_entity_id TEXT,
                    flow_rate_ml_s REAL NOT NULL DEFAULT 10.0,
                    feeds_per_day INTEGER NOT NULL DEFAULT 4,
                    shot_duration_s REAL NOT NULL DEFAULT 15.0,
                    target_shot_ml REAL,
                    window_start TEXT NOT NULL DEFAULT '08:00',
                    window_end TEXT NOT NULL DEFAULT '20:00',
                    p1_ramp_shots INTEGER NOT NULL DEFAULT 2,
                    p1_interval_min INTEGER NOT NULL DEFAULT 30,
                    p3_dryback_cutoff_min INTEGER NOT NULL DEFAULT 120,
                    interval_hours REAL NOT NULL DEFAULT 6.0,
                    fixed_times_json TEXT NOT NULL DEFAULT '[]',
                    moisture_threshold_pct REAL NOT NULL DEFAULT 35.0,
                    moisture_cooldown_min INTEGER NOT NULL DEFAULT 90,
                    max_shot_duration_s REAL NOT NULL DEFAULT 60.0,
                    max_daily_volume_ml REAL NOT NULL DEFAULT 4000.0,
                    leak_entity_id TEXT,
                    auto_log_action TEXT NOT NULL DEFAULT 'feed',
                    last_fed_at TEXT,
                    last_error TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (plant_id) REFERENCES plants(id) ON DELETE CASCADE,
                    FOREIGN KEY (reservoir_id) REFERENCES reservoirs(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS fertigation_events (
                    id TEXT PRIMARY KEY,
                    plant_id TEXT NOT NULL,
                    schedule_id TEXT,
                    reservoir_id TEXT,
                    trigger_type TEXT NOT NULL DEFAULT 'manual',
                    duration_s REAL NOT NULL DEFAULT 0.0,
                    volume_ml REAL NOT NULL DEFAULT 0.0,
                    status TEXT NOT NULL DEFAULT 'completed',
                    block_reason TEXT,
                    reservoir_ph REAL,
                    reservoir_ec REAL,
                    logged_at TEXT NOT NULL,
                    FOREIGN KEY (plant_id) REFERENCES plants(id) ON DELETE CASCADE,
                    FOREIGN KEY (schedule_id) REFERENCES fertigation_schedules(id) ON DELETE SET NULL
                );

                CREATE INDEX IF NOT EXISTS idx_plants_env ON plants(environment_id);
                CREATE INDEX IF NOT EXISTS idx_stage_history_plant ON stage_history(plant_id, started_at);
                CREATE INDEX IF NOT EXISTS idx_logs_plant_logged ON logs(plant_id, logged_at DESC);
                CREATE INDEX IF NOT EXISTS idx_logs_env_logged ON logs(environment_id, logged_at DESC);
                CREATE INDEX IF NOT EXISTS idx_logs_logged ON logs(logged_at DESC);
                CREATE INDEX IF NOT EXISTS idx_photos_plant_taken ON photos(plant_id, taken_at DESC);
                CREATE INDEX IF NOT EXISTS idx_photos_taken ON photos(taken_at DESC);
                CREATE INDEX IF NOT EXISTS idx_presets_stage ON nutrient_presets(stage, week_start);
                CREATE INDEX IF NOT EXISTS idx_sched_stage_pending ON scheduled_stage_changes(status, scheduled_for);
                CREATE INDEX IF NOT EXISTS idx_harvests_date ON harvests(harvested_at DESC);
                CREATE INDEX IF NOT EXISTS idx_curing_harvest ON curing_logs(harvest_id, logged_at DESC);
                CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(status, due_at ASC);
                CREATE INDEX IF NOT EXISTS idx_pollen_collected ON pollen_batches(collected_at DESC);
                CREATE INDEX IF NOT EXISTS idx_crosses_date ON breeding_crosses(pollination_date DESC);
                CREATE INDEX IF NOT EXISTS idx_pheno_scores_hunt ON pheno_scores(pheno_hunt_id);
                CREATE INDEX IF NOT EXISTS idx_dosing_channels_res ON dosing_channels(reservoir_id, mix_order ASC);
                CREATE INDEX IF NOT EXISTS idx_dosing_runs_res ON dosing_runs(reservoir_id, started_at DESC);
                CREATE INDEX IF NOT EXISTS idx_fert_events_plant ON fertigation_events(plant_id, logged_at DESC);

                CREATE TABLE IF NOT EXISTS energy_snapshots (
                    id TEXT PRIMARY KEY,
                    environment_id TEXT NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
                    snapshot_date TEXT NOT NULL,
                    kwh_total REAL NOT NULL DEFAULT 0.0,
                    cost_total REAL NOT NULL DEFAULT 0.0,
                    avg_power_w REAL,
                    peak_power_w REAL,
                    sample_count INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    UNIQUE(environment_id, snapshot_date)
                );

                CREATE TABLE IF NOT EXISTS grow_expenses (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    category TEXT NOT NULL DEFAULT 'nutrients',
                    amount REAL NOT NULL DEFAULT 0.0,
                    currency TEXT NOT NULL DEFAULT '$',
                    grow_cycle_id TEXT REFERENCES grow_cycles(id) ON DELETE SET NULL,
                    environment_id TEXT REFERENCES environments(id) ON DELETE SET NULL,
                    plant_id TEXT REFERENCES plants(id) ON DELETE SET NULL,
                    incurred_at TEXT NOT NULL,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_energy_snaps_env_date ON energy_snapshots(environment_id, snapshot_date DESC);
                CREATE INDEX IF NOT EXISTS idx_grow_expenses_date ON grow_expenses(incurred_at DESC);

                CREATE TABLE IF NOT EXISTS dli_snapshots (
                    id TEXT PRIMARY KEY,
                    environment_id TEXT NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
                    snapshot_date TEXT NOT NULL,
                    dli_mol REAL NOT NULL DEFAULT 0.0,
                    avg_ppfd REAL,
                    peak_ppfd REAL,
                    sample_count INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    UNIQUE(environment_id, snapshot_date)
                );

                CREATE INDEX IF NOT EXISTS idx_dli_snaps_env_date ON dli_snapshots(environment_id, snapshot_date DESC);

                CREATE TABLE IF NOT EXISTS timelapses (
                    id TEXT PRIMARY KEY,
                    plant_id TEXT REFERENCES plants(id) ON DELETE CASCADE,
                    environment_id TEXT REFERENCES environments(id) ON DELETE SET NULL,
                    title TEXT NOT NULL,
                    filename TEXT NOT NULL,
                    mime_type TEXT NOT NULL,
                    output_format TEXT NOT NULL,
                    access_token TEXT NOT NULL,
                    frame_count INTEGER NOT NULL DEFAULT 0,
                    fps REAL NOT NULL DEFAULT 4.0,
                    width INTEGER,
                    height INTEGER,
                    file_size_bytes INTEGER NOT NULL DEFAULT 0,
                    stage_filter TEXT,
                    start_date TEXT,
                    end_date TEXT,
                    show_overlay INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_timelapses_created ON timelapses(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_timelapses_plant ON timelapses(plant_id, created_at DESC);

                CREATE TABLE IF NOT EXISTS breeders (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    website TEXT,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS strains (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    breeder_id TEXT REFERENCES breeders(id) ON DELETE SET NULL,
                    plant_type TEXT NOT NULL DEFAULT 'photoperiod',
                    expected_flower_days INTEGER,
                    lineage TEXT,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_breeders_name ON breeders(name COLLATE NOCASE);
                CREATE INDEX IF NOT EXISTS idx_strains_name ON strains(name COLLATE NOCASE);
                CREATE INDEX IF NOT EXISTS idx_strains_breeder ON strains(breeder_id);
                """
            )
            # Safe additive migrations for pre-v6 databases
            log_cols = {
                r["name"] for r in conn.execute("PRAGMA table_info(logs)").fetchall()
            }
            if "status" not in log_cols:
                conn.execute(
                    "ALTER TABLE logs ADD COLUMN status TEXT NOT NULL DEFAULT 'completed'"
                )
            env_cols = {
                r["name"]
                for r in conn.execute("PRAGMA table_info(environments)").fetchall()
            }
            if "light_wattage" not in env_cols:
                conn.execute("ALTER TABLE environments ADD COLUMN light_wattage REAL")
            if "light_schedule_enabled" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN light_schedule_enabled INTEGER NOT NULL DEFAULT 0"
                )
            if "light_on_time" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN light_on_time TEXT NOT NULL DEFAULT '06:00'"
                )
            if "light_off_time" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN light_off_time TEXT NOT NULL DEFAULT '00:00'"
                )
            if "light_auto_stage_flip" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN light_auto_stage_flip INTEGER NOT NULL DEFAULT 0"
                )
            if "light_override_mode" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN light_override_mode TEXT"
                )
            if "light_override_until" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN light_override_until TEXT"
                )
            if "light_high_temp_cutoff_c" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN light_high_temp_cutoff_c REAL"
                )
            if "power_entity_ids_json" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN power_entity_ids_json TEXT"
                )
            if "energy_entity_ids_json" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN energy_entity_ids_json TEXT"
                )
            if "tariff_entity_id" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN tariff_entity_id TEXT"
                )
            if "electricity_rate" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN electricity_rate REAL"
                )
            if "currency" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN currency TEXT NOT NULL DEFAULT '$'"
                )
            if "cumulative_energy_kwh" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN cumulative_energy_kwh REAL NOT NULL DEFAULT 0.0"
                )
            if "cumulative_energy_cost" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN cumulative_energy_cost REAL NOT NULL DEFAULT 0.0"
                )
            if "last_energy_sample_at" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN last_energy_sample_at TEXT"
                )
            if "last_energy_readings_json" not in env_cols:
                conn.execute(
                    "ALTER TABLE environments ADD COLUMN last_energy_readings_json TEXT"
                )
            for col_name, col_def in (
                ("climate_control_mode", "TEXT NOT NULL DEFAULT 'off'"),
                ("day_temp_target_c", "REAL"),
                ("night_temp_target_c", "REAL"),
                ("day_humidity_target", "REAL"),
                ("night_humidity_target", "REAL"),
                ("day_vpd_target", "REAL"),
                ("night_vpd_target", "REAL"),
                ("day_light_intensity_pct", "REAL"),
                ("sunrise_sunset_ramp_min", "INTEGER NOT NULL DEFAULT 15"),
                ("climate_deadband_temp_c", "REAL NOT NULL DEFAULT 0.5"),
                ("climate_deadband_rh", "REAL NOT NULL DEFAULT 3.0"),
                ("climate_deadband_vpd", "REAL NOT NULL DEFAULT 0.08"),
                ("dehumidifier_entity_id", "TEXT"),
                ("heater_entity_id", "TEXT"),
                ("cooler_entity_id", "TEXT"),
                ("circ_fan_entity_id", "TEXT"),
                ("exhaust_min_pct", "INTEGER NOT NULL DEFAULT 20"),
                ("exhaust_max_pct", "INTEGER NOT NULL DEFAULT 100"),
                ("exhaust_failsafe_pct", "INTEGER NOT NULL DEFAULT 50"),
                ("thermal_dim_start_c", "REAL"),
                ("thermal_dim_min_pct", "INTEGER NOT NULL DEFAULT 30"),
                ("esphome_mimo_config_json", "TEXT"),
                ("stage_climate_recipes_json", "TEXT"),
                ("light_sensor_entity_id", "TEXT"),
                ("lux_to_ppfd_factor", "REAL NOT NULL DEFAULT 0.015"),
                ("light_power_entity_id", "TEXT"),
                ("target_dli_min", "REAL"),
                ("target_dli_max", "REAL"),
                ("dli_today_mol", "REAL NOT NULL DEFAULT 0.0"),
                ("dli_today_date", "TEXT"),
                ("last_ppfd_sample_at", "TEXT"),
                ("auto_snapshot_enabled", "INTEGER NOT NULL DEFAULT 0"),
                ("auto_snapshot_mode", "TEXT NOT NULL DEFAULT 'lights_on_offset'"),
                ("auto_snapshot_offset_min", "INTEGER NOT NULL DEFAULT 30"),
                ("auto_snapshot_time", "TEXT NOT NULL DEFAULT '12:00'"),
                ("auto_snapshot_only_lights_on", "INTEGER NOT NULL DEFAULT 1"),
                ("last_auto_snapshot_date", "TEXT"),
            ):
                if col_name not in env_cols:
                    conn.execute(
                        f"ALTER TABLE environments ADD COLUMN {col_name} {col_def}"
                    )
            plant_cols = {
                r["name"] for r in conn.execute("PRAGMA table_info(plants)").fetchall()
            }
            if "grow_cycle_id" not in plant_cols:
                conn.execute("ALTER TABLE plants ADD COLUMN grow_cycle_id TEXT")
            if "breeding_cross_id" not in plant_cols:
                conn.execute("ALTER TABLE plants ADD COLUMN breeding_cross_id TEXT")
            if "seed_batch_id" not in plant_cols:
                conn.execute("ALTER TABLE plants ADD COLUMN seed_batch_id TEXT")
            if "mother_plant_id" not in plant_cols:
                conn.execute("ALTER TABLE plants ADD COLUMN mother_plant_id TEXT")
            if "is_mother" not in plant_cols:
                conn.execute(
                    "ALTER TABLE plants ADD COLUMN is_mother INTEGER NOT NULL DEFAULT 0"
                )
            if "clone_generation" not in plant_cols:
                conn.execute("ALTER TABLE plants ADD COLUMN clone_generation INTEGER")
            if "rooting_days" not in plant_cols:
                conn.execute("ALTER TABLE plants ADD COLUMN rooting_days INTEGER")
            if "clone_rooted" not in plant_cols:
                conn.execute("ALTER TABLE plants ADD COLUMN clone_rooted INTEGER")
            for p_col, p_def in (
                ("auto_snapshot_enabled", "INTEGER NOT NULL DEFAULT 0"),
                ("auto_snapshot_time", "TEXT NOT NULL DEFAULT '12:00'"),
                ("auto_snapshot_only_lights_on", "INTEGER NOT NULL DEFAULT 1"),
                ("last_auto_snapshot_date", "TEXT"),
            ):
                if p_col not in plant_cols:
                    conn.execute(f"ALTER TABLE plants ADD COLUMN {p_col} {p_def}")

            photo_cols = {
                r["name"] for r in conn.execute("PRAGMA table_info(photos)").fetchall()
            }
            for ph_col, ph_def in (
                ("temp_c", "REAL"),
                ("humidity", "REAL"),
                ("vpd_kpa", "REAL"),
            ):
                if ph_col not in photo_cols:
                    conn.execute(f"ALTER TABLE photos ADD COLUMN {ph_col} {ph_def}")

            seed_cols = {
                r["name"]
                for r in conn.execute("PRAGMA table_info(seed_batches)").fetchall()
            }
            if "pack_size" not in seed_cols:
                conn.execute("ALTER TABLE seed_batches ADD COLUMN pack_size INTEGER")
            if "expected_flower_days" not in seed_cols:
                conn.execute(
                    "ALTER TABLE seed_batches ADD COLUMN expected_flower_days INTEGER"
                )
            if "germinated_attempted" not in seed_cols:
                conn.execute(
                    "ALTER TABLE seed_batches ADD COLUMN germinated_attempted INTEGER NOT NULL DEFAULT 0"
                )
            if "germinated_succeeded" not in seed_cols:
                conn.execute(
                    "ALTER TABLE seed_batches ADD COLUMN germinated_succeeded INTEGER NOT NULL DEFAULT 0"
                )
            if "purchased_at" not in seed_cols:
                conn.execute("ALTER TABLE seed_batches ADD COLUMN purchased_at TEXT")

            res_cols = {
                r["name"]
                for r in conn.execute("PRAGMA table_info(reservoirs)").fetchall()
            }
            if "last_preset_id" not in res_cols:
                conn.execute("ALTER TABLE reservoirs ADD COLUMN last_preset_id TEXT")

            conn.execute(
                "INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)",
                (str(SCHEMA_VERSION),),
            )

            # Seed starter Breeders & Strains catalogue once and import any existing user entries
            seeded_row = conn.execute(
                "SELECT value FROM meta WHERE key = 'catalogue_seeded'"
            ).fetchone()
            if not seeded_row:
                for b_name in STARTER_BREEDERS:
                    self._ensure_breeder_in_conn(conn, b_name)
                for s_name, b_name, p_type, f_days, lin in STARTER_STRAINS:
                    self._ensure_strain_in_conn(
                        conn,
                        s_name,
                        breeder_name=b_name,
                        plant_type=p_type,
                        expected_flower_days=f_days,
                        lineage=lin,
                    )
                # Auto-import distinct breeders & strains from existing user data
                for tbl in ("plants", "seed_batches", "pheno_hunts"):
                    t_cols = {
                        r["name"]
                        for r in conn.execute(f"PRAGMA table_info({tbl})").fetchall()
                    }
                    if "strain" in t_cols and "breeder" in t_cols:
                        extra_cols = []
                        if "plant_type" in t_cols:
                            extra_cols.append("plant_type")
                        if "expected_flower_days" in t_cols:
                            extra_cols.append("expected_flower_days")
                        sel_cols = ", ".join(["strain", "breeder", *extra_cols])
                        for row in conn.execute(f"SELECT {sel_cols} FROM {tbl}").fetchall():
                            b_val = (row["breeder"] or "").strip() if row["breeder"] else ""
                            s_val = (row["strain"] or "").strip() if row["strain"] else ""
                            if b_val:
                                self._ensure_breeder_in_conn(conn, b_val)
                            if s_val:
                                self._ensure_strain_in_conn(
                                    conn,
                                    s_val,
                                    breeder_name=b_val or None,
                                    plant_type=(
                                        row["plant_type"]
                                        if "plant_type" in extra_cols and row["plant_type"]
                                        else "photoperiod"
                                    ),
                                    expected_flower_days=(
                                        row["expected_flower_days"]
                                        if "expected_flower_days" in extra_cols
                                        else None
                                    ),
                                )
                pollen_cols = {
                    r["name"]
                    for r in conn.execute("PRAGMA table_info(pollen_batches)").fetchall()
                }
                if "strain" in pollen_cols:
                    for row in conn.execute(
                        "SELECT DISTINCT strain FROM pollen_batches WHERE strain IS NOT NULL AND strain != ''"
                    ).fetchall():
                        self._ensure_strain_in_conn(conn, row["strain"])
                conn.execute(
                    "INSERT OR REPLACE INTO meta (key, value) VALUES ('catalogue_seeded', '1')"
                )

    # ------------------------------------------------------------------
    # Full snapshot query (fast single-connection read for coordinator)
    # ------------------------------------------------------------------
    async def async_get_snapshot(self) -> dict[str, Any]:
        """Fetch environments, plants, per-plant metrics, recent logs, and photos."""
        return await self._run(self._get_snapshot_sync)

    def _get_snapshot_sync(self) -> dict[str, Any]:
        with self._connect() as conn:
            environments = [
                _deserialize_environment(r)
                for r in conn.execute(
                    "SELECT * FROM environments ORDER BY created_at ASC"
                ).fetchall()
            ]
            energy_snapshots = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM energy_snapshots ORDER BY snapshot_date DESC"
                ).fetchall()
            ]
            grow_expenses = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM grow_expenses ORDER BY incurred_at DESC, created_at DESC"
                ).fetchall()
            ]
            dli_snapshots = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM dli_snapshots ORDER BY snapshot_date DESC LIMIT 180"
                ).fetchall()
            ]
            timelapses = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM timelapses ORDER BY created_at DESC LIMIT 100"
                ).fetchall()
            ]
            breeders = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM breeders ORDER BY name COLLATE NOCASE ASC"
                ).fetchall()
            ]
            strains = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM strains ORDER BY name COLLATE NOCASE ASC"
                ).fetchall()
            ]
            plants = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM plants ORDER BY created_at ASC"
                ).fetchall()
            ]
            stage_rows = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM stage_history ORDER BY started_at ASC"
                ).fetchall()
            ]
            recent_logs = [
                _deserialize_log(r)
                for r in conn.execute(
                    """
                    SELECT * FROM logs
                    WHERE status = 'completed'
                    ORDER BY logged_at DESC, created_at DESC LIMIT 60
                    """
                ).fetchall()
            ]
            planned_logs = [
                _deserialize_log(r)
                for r in conn.execute(
                    """
                    SELECT * FROM logs
                    WHERE status = 'planned'
                    ORDER BY logged_at ASC, created_at ASC LIMIT 60
                    """
                ).fetchall()
            ]
            scheduled_stage_changes = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT * FROM scheduled_stage_changes
                    WHERE status = 'pending'
                    ORDER BY scheduled_for ASC
                    """
                ).fetchall()
            ]
            recent_photos = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM photos ORDER BY taken_at DESC, created_at DESC LIMIT 60"
                ).fetchall()
            ]
            nutrient_presets = [
                _deserialize_preset(r)
                for r in conn.execute(
                    """
                    SELECT * FROM nutrient_presets
                    ORDER BY stage IS NULL ASC, stage ASC, week_start IS NULL ASC, week_start ASC, name ASC
                    """
                ).fetchall()
            ]
            grow_cycles = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM grow_cycles ORDER BY started_at DESC, created_at DESC"
                ).fetchall()
            ]
            harvests = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM harvests ORDER BY harvested_at DESC, created_at DESC"
                ).fetchall()
            ]
            curing_logs = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM curing_logs ORDER BY logged_at DESC, created_at DESC"
                ).fetchall()
            ]
            reminders = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM reminders ORDER BY status ASC, due_at ASC, created_at ASC"
                ).fetchall()
            ]
            pollen_batches = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM pollen_batches ORDER BY collected_at DESC, created_at DESC"
                ).fetchall()
            ]
            seed_batches = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM seed_batches ORDER BY created_at DESC"
                ).fetchall()
            ]
            breeding_crosses = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM breeding_crosses ORDER BY pollination_date DESC, created_at DESC"
                ).fetchall()
            ]
            pheno_hunts = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM pheno_hunts ORDER BY started_at DESC, created_at DESC"
                ).fetchall()
            ]
            pheno_scores = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM pheno_scores ORDER BY pheno_code ASC, created_at ASC"
                ).fetchall()
            ]
            reservoirs = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM reservoirs ORDER BY created_at ASC"
                ).fetchall()
            ]
            dosing_channels = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM dosing_channels ORDER BY reservoir_id ASC, mix_order ASC, name ASC"
                ).fetchall()
            ]
            dosing_runs = []
            for r in conn.execute(
                "SELECT * FROM dosing_runs ORDER BY started_at DESC LIMIT 60"
            ).fetchall():
                item = dict(r)
                raw_steps = item.pop("steps_json", "[]")
                try:
                    item["steps"] = json.loads(raw_steps) if raw_steps else []
                except (ValueError, TypeError):
                    item["steps"] = []
                dosing_runs.append(item)

            fertigation_schedules = []
            for r in conn.execute(
                "SELECT * FROM fertigation_schedules ORDER BY created_at ASC"
            ).fetchall():
                item = dict(r)
                raw_times = item.pop("fixed_times_json", "[]")
                try:
                    item["fixed_times"] = json.loads(raw_times) if raw_times else []
                except (ValueError, TypeError):
                    item["fixed_times"] = []
                fertigation_schedules.append(item)

            fertigation_events = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM fertigation_events ORDER BY logged_at DESC LIMIT 80"
                ).fetchall()
            ]

            today_prefix = utc_now_iso()[:10]
            daily_fert_vol: dict[str, float] = {}
            for r in conn.execute(
                """
                SELECT plant_id, COALESCE(SUM(volume_ml), 0) AS total_ml
                FROM fertigation_events
                WHERE status = 'completed' AND logged_at >= ?
                GROUP BY plant_id
                """,
                (today_prefix,),
            ).fetchall():
                daily_fert_vol[r["plant_id"]] = round(float(r["total_ml"]), 1)

            daily_channel_dose: dict[str, float] = {}
            for r in conn.execute(
                """
                SELECT steps_json FROM dosing_runs
                WHERE status = 'completed' AND started_at >= ?
                """,
                (today_prefix,),
            ).fetchall():
                try:
                    steps = json.loads(r["steps_json"] or "[]")
                except (ValueError, TypeError):
                    steps = []
                for st in steps:
                    cid = st.get("channel_id")
                    if cid:
                        daily_channel_dose[cid] = round(
                            daily_channel_dose.get(cid, 0.0)
                            + float(st.get("dose_ml") or 0.0),
                            2,
                        )

            # Per-plant aggregates (completed logs only — planned future entries excluded)
            plant_stats: dict[str, dict[str, Any]] = {}
            for p in plants:
                pid = p["id"]
                last_water = conn.execute(
                    """
                    SELECT logged_at, water_volume_ml, ph, ec
                    FROM logs
                    WHERE plant_id = ? AND status = 'completed'
                      AND log_type IN ('water', 'feed', 'flush')
                    ORDER BY logged_at DESC LIMIT 1
                    """,
                    (pid,),
                ).fetchone()
                last_feed = conn.execute(
                    """
                    SELECT logged_at, ph, ec, ppm
                    FROM logs
                    WHERE plant_id = ? AND status = 'completed' AND log_type = 'feed'
                    ORDER BY logged_at DESC LIMIT 1
                    """,
                    (pid,),
                ).fetchone()
                last_ph_ec = conn.execute(
                    """
                    SELECT ph, ec, ppm, logged_at
                    FROM logs
                    WHERE plant_id = ? AND status = 'completed'
                      AND (ph IS NOT NULL OR ec IS NOT NULL)
                    ORDER BY logged_at DESC LIMIT 1
                    """,
                    (pid,),
                ).fetchone()
                last_height = conn.execute(
                    """
                    SELECT height_cm, logged_at
                    FROM logs
                    WHERE plant_id = ? AND status = 'completed'
                      AND height_cm IS NOT NULL
                    ORDER BY logged_at DESC LIMIT 1
                    """,
                    (pid,),
                ).fetchone()
                log_count = conn.execute(
                    "SELECT COUNT(*) FROM logs WHERE plant_id = ? AND status = 'completed'",
                    (pid,),
                ).fetchone()[0]
                planned_log_count = conn.execute(
                    "SELECT COUNT(*) FROM logs WHERE plant_id = ? AND status = 'planned'",
                    (pid,),
                ).fetchone()[0]
                photo_count = conn.execute(
                    "SELECT COUNT(*) FROM photos WHERE plant_id = ?", (pid,)
                ).fetchone()[0]

                cover_photo = None
                if p.get("cover_photo_id"):
                    cover_photo = _row_to_dict(
                        conn.execute(
                            "SELECT id, access_token FROM photos WHERE id = ?",
                            (p["cover_photo_id"],),
                        ).fetchone()
                    )
                if cover_photo is None:
                    cover_photo = _row_to_dict(
                        conn.execute(
                            """
                            SELECT id, access_token FROM photos
                            WHERE plant_id = ?
                            ORDER BY taken_at DESC, created_at DESC LIMIT 1
                            """,
                            (pid,),
                        ).fetchone()
                    )

                plant_stats[pid] = {
                    "last_watered_at": last_water["logged_at"] if last_water else None,
                    "last_water_volume_ml": (
                        last_water["water_volume_ml"] if last_water else None
                    ),
                    "last_fed_at": last_feed["logged_at"] if last_feed else None,
                    "last_ph": last_ph_ec["ph"] if last_ph_ec else None,
                    "last_ec": last_ph_ec["ec"] if last_ph_ec else None,
                    "last_ppm": last_ph_ec["ppm"] if last_ph_ec else None,
                    "latest_height_cm": (
                        last_height["height_cm"] if last_height else None
                    ),
                    "log_count": log_count,
                    "planned_log_count": planned_log_count,
                    "photo_count": photo_count,
                    "cover_photo": cover_photo,
                }

            total_logs = conn.execute(
                "SELECT COUNT(*) FROM logs WHERE status = 'completed'"
            ).fetchone()[0]
            total_photos = conn.execute("SELECT COUNT(*) FROM photos").fetchone()[0]

            return {
                "environments": environments,
                "plants": plants,
                "stage_history": stage_rows,
                "plant_stats": plant_stats,
                "recent_logs": recent_logs,
                "planned_logs": planned_logs,
                "scheduled_stage_changes": scheduled_stage_changes,
                "recent_photos": recent_photos,
                "nutrient_presets": nutrient_presets,
                "grow_cycles": grow_cycles,
                "harvests": harvests,
                "curing_logs": curing_logs,
                "reminders": reminders,
                "pollen_batches": pollen_batches,
                "seed_batches": seed_batches,
                "breeding_crosses": breeding_crosses,
                "pheno_hunts": pheno_hunts,
                "pheno_scores": pheno_scores,
                "reservoirs": reservoirs,
                "dosing_channels": dosing_channels,
                "dosing_runs": dosing_runs,
                "fertigation_schedules": fertigation_schedules,
                "fertigation_events": fertigation_events,
                "daily_fert_vol": daily_fert_vol,
                "daily_channel_dose": daily_channel_dose,
                "energy_snapshots": energy_snapshots,
                "grow_expenses": grow_expenses,
                "dli_snapshots": dli_snapshots,
                "timelapses": timelapses,
                "breeders": breeders,
                "strains": strains,
                "totals": {
                    "logs": total_logs,
                    "photos": total_photos,
                },
            }

    # ------------------------------------------------------------------
    # Environments CRUD
    # ------------------------------------------------------------------
    async def async_create_environment(self, data: dict[str, Any]) -> dict[str, Any]:
        """Create a new grow environment (tent/room)."""
        return await self._run(self._create_environment_sync, data)

    def _create_environment_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        env_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        on_h, on_m = parse_hhmm(data.get("light_on_time"), (6, 0))
        light_on_time = format_hhmm(on_h, on_m)
        raw_sched = (data.get("light_schedule") or "18/6").strip()
        if data.get("light_off_time"):
            off_h, off_m = parse_hhmm(data.get("light_off_time"), (0, 0))
            light_off_time = format_hhmm(off_h, off_m)
            if raw_sched not in ("24/0", "0/24"):
                on_min = on_h * 60 + on_m
                off_min = off_h * 60 + off_m
                dur = (
                    (off_min - on_min)
                    if on_min < off_min
                    else (1440 - on_min + off_min)
                )
                raw_sched = format_photoperiod_label(dur)
        elif raw_sched in LIGHT_SCHEDULE_PRESETS:
            hrs = LIGHT_SCHEDULE_PRESETS[raw_sched]
            light_off_time = (
                light_on_time
                if hrs in (0, 24)
                else compute_light_off_time_from_hours(light_on_time, hrs)
            )
        else:
            light_off_time = "00:00"

        cutoff_raw = data.get("light_high_temp_cutoff_c")
        rate_raw = data.get("electricity_rate")
        power_ids = [
            str(x).strip()
            for x in (data.get("power_entity_ids") or [])
            if str(x).strip()
        ]
        energy_ids = [
            str(x).strip()
            for x in (data.get("energy_entity_ids") or [])
            if str(x).strip()
        ]
        record = {
            "id": env_id,
            "name": (data.get("name") or "Grow Tent").strip(),
            "env_type": data.get("env_type") or "tent",
            "dimensions": data.get("dimensions"),
            "light_schedule": raw_sched,
            "light_schedule_enabled": 1 if data.get("light_schedule_enabled") else 0,
            "light_on_time": light_on_time,
            "light_off_time": light_off_time,
            "light_auto_stage_flip": 1 if data.get("light_auto_stage_flip") else 0,
            "light_override_mode": data.get("light_override_mode") or None,
            "light_override_until": data.get("light_override_until") or None,
            "light_high_temp_cutoff_c": (
                float(cutoff_raw) if cutoff_raw not in (None, "") else None
            ),
            "light_wattage": data.get("light_wattage"),
            "power_entity_ids_json": json.dumps(power_ids) if power_ids else None,
            "energy_entity_ids_json": json.dumps(energy_ids) if energy_ids else None,
            "tariff_entity_id": data.get("tariff_entity_id") or None,
            "electricity_rate": (
                float(rate_raw) if rate_raw not in (None, "") else None
            ),
            "currency": (data.get("currency") or "$").strip() or "$",
            "cumulative_energy_kwh": 0.0,
            "cumulative_energy_cost": 0.0,
            "last_energy_sample_at": None,
            "last_energy_readings_json": None,
            "climate_control_mode": data.get("climate_control_mode") or "off",
            "day_temp_target_c": data.get("day_temp_target_c"),
            "night_temp_target_c": data.get("night_temp_target_c"),
            "day_humidity_target": data.get("day_humidity_target"),
            "night_humidity_target": data.get("night_humidity_target"),
            "day_vpd_target": data.get("day_vpd_target"),
            "night_vpd_target": data.get("night_vpd_target"),
            "day_light_intensity_pct": data.get("day_light_intensity_pct"),
            "sunrise_sunset_ramp_min": int(
                data.get("sunrise_sunset_ramp_min")
                if data.get("sunrise_sunset_ramp_min") not in (None, "")
                else 15
            ),
            "climate_deadband_temp_c": float(
                data.get("climate_deadband_temp_c")
                if data.get("climate_deadband_temp_c") not in (None, "")
                else 0.5
            ),
            "climate_deadband_rh": float(
                data.get("climate_deadband_rh")
                if data.get("climate_deadband_rh") not in (None, "")
                else 3.0
            ),
            "climate_deadband_vpd": float(
                data.get("climate_deadband_vpd")
                if data.get("climate_deadband_vpd") not in (None, "")
                else 0.08
            ),
            "dehumidifier_entity_id": data.get("dehumidifier_entity_id") or None,
            "heater_entity_id": data.get("heater_entity_id") or None,
            "cooler_entity_id": data.get("cooler_entity_id") or None,
            "circ_fan_entity_id": data.get("circ_fan_entity_id") or None,
            "exhaust_min_pct": int(
                data.get("exhaust_min_pct")
                if data.get("exhaust_min_pct") not in (None, "")
                else 20
            ),
            "exhaust_max_pct": int(
                data.get("exhaust_max_pct")
                if data.get("exhaust_max_pct") not in (None, "")
                else 100
            ),
            "exhaust_failsafe_pct": int(
                data.get("exhaust_failsafe_pct")
                if data.get("exhaust_failsafe_pct") not in (None, "")
                else 50
            ),
            "thermal_dim_start_c": data.get("thermal_dim_start_c"),
            "thermal_dim_min_pct": int(
                data.get("thermal_dim_min_pct")
                if data.get("thermal_dim_min_pct") not in (None, "")
                else 30
            ),
            "esphome_mimo_config_json": (
                json.dumps(data["esphome_mimo_config"])
                if data.get("esphome_mimo_config")
                else None
            ),
            "stage_climate_recipes_json": (
                json.dumps(data["stage_climate_recipes"])
                if data.get("stage_climate_recipes")
                else None
            ),
            "light_sensor_entity_id": data.get("light_sensor_entity_id") or None,
            "lux_to_ppfd_factor": (
                float(data["lux_to_ppfd_factor"])
                if data.get("lux_to_ppfd_factor") not in (None, "")
                else DEFAULT_LUX_TO_PPFD_FACTOR
            ),
            "light_power_entity_id": data.get("light_power_entity_id") or None,
            "target_dli_min": (
                float(data["target_dli_min"])
                if data.get("target_dli_min") not in (None, "")
                else None
            ),
            "target_dli_max": (
                float(data["target_dli_max"])
                if data.get("target_dli_max") not in (None, "")
                else None
            ),
            "dli_today_mol": 0.0,
            "dli_today_date": None,
            "last_ppfd_sample_at": None,
            "temp_entity_id": data.get("temp_entity_id") or None,
            "humidity_entity_id": data.get("humidity_entity_id") or None,
            "co2_entity_id": data.get("co2_entity_id") or None,
            "light_entity_id": data.get("light_entity_id") or None,
            "exhaust_entity_id": data.get("exhaust_entity_id") or None,
            "humidifier_entity_id": data.get("humidifier_entity_id") or None,
            "camera_entity_id": data.get("camera_entity_id") or None,
            "auto_snapshot_enabled": 1 if data.get("auto_snapshot_enabled") else 0,
            "auto_snapshot_mode": (
                data.get("auto_snapshot_mode")
                if data.get("auto_snapshot_mode") in ("lights_on_offset", "fixed_time")
                else "lights_on_offset"
            ),
            "auto_snapshot_offset_min": max(
                0,
                min(
                    720,
                    int(
                        data.get("auto_snapshot_offset_min")
                        if data.get("auto_snapshot_offset_min") not in (None, "")
                        else 30
                    ),
                ),
            ),
            "auto_snapshot_time": format_hhmm(
                *parse_hhmm(data.get("auto_snapshot_time"), (12, 0))
            ),
            "auto_snapshot_only_lights_on": (
                1
                if data.get("auto_snapshot_only_lights_on") is None
                or data.get("auto_snapshot_only_lights_on")
                else 0
            ),
            "last_auto_snapshot_date": data.get("last_auto_snapshot_date") or None,
            "leaf_temp_offset_c": (
                float(data["leaf_temp_offset_c"])
                if data.get("leaf_temp_offset_c") is not None
                else DEFAULT_LEAF_TEMP_OFFSET_C
            ),
            "target_temp_min_c": data.get("target_temp_min_c"),
            "target_temp_max_c": data.get("target_temp_max_c"),
            "target_humidity_min": data.get("target_humidity_min"),
            "target_humidity_max": data.get("target_humidity_max"),
            "target_vpd_min": data.get("target_vpd_min"),
            "target_vpd_max": data.get("target_vpd_max"),
            "notes": data.get("notes"),
            "created_at": now,
            "updated_at": now,
        }
        cols = ", ".join(record.keys())
        placeholders = ", ".join(["?"] * len(record))
        with self._connect() as conn:
            conn.execute(
                f"INSERT INTO environments ({cols}) VALUES ({placeholders})",
                list(record.values()),
            )
            row = conn.execute(
                "SELECT * FROM environments WHERE id = ?", (env_id,)
            ).fetchone()
        return _deserialize_environment(row) or record

    async def async_update_environment(
        self, env_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update an existing environment."""
        return await self._run(self._update_environment_sync, env_id, data)

    def _update_environment_sync(
        self, env_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {
            "name",
            "env_type",
            "dimensions",
            "light_schedule",
            "light_schedule_enabled",
            "light_on_time",
            "light_off_time",
            "light_auto_stage_flip",
            "light_override_mode",
            "light_override_until",
            "light_high_temp_cutoff_c",
            "light_wattage",
            "tariff_entity_id",
            "electricity_rate",
            "currency",
            "climate_control_mode",
            "day_temp_target_c",
            "night_temp_target_c",
            "day_humidity_target",
            "night_humidity_target",
            "day_vpd_target",
            "night_vpd_target",
            "day_light_intensity_pct",
            "sunrise_sunset_ramp_min",
            "climate_deadband_temp_c",
            "climate_deadband_rh",
            "climate_deadband_vpd",
            "dehumidifier_entity_id",
            "heater_entity_id",
            "cooler_entity_id",
            "circ_fan_entity_id",
            "exhaust_min_pct",
            "exhaust_max_pct",
            "exhaust_failsafe_pct",
            "thermal_dim_start_c",
            "thermal_dim_min_pct",
            "light_sensor_entity_id",
            "lux_to_ppfd_factor",
            "light_power_entity_id",
            "target_dli_min",
            "target_dli_max",
            "temp_entity_id",
            "humidity_entity_id",
            "co2_entity_id",
            "light_entity_id",
            "exhaust_entity_id",
            "humidifier_entity_id",
            "camera_entity_id",
            "auto_snapshot_enabled",
            "auto_snapshot_mode",
            "auto_snapshot_offset_min",
            "auto_snapshot_time",
            "auto_snapshot_only_lights_on",
            "last_auto_snapshot_date",
            "leaf_temp_offset_c",
            "target_temp_min_c",
            "target_temp_max_c",
            "target_humidity_min",
            "target_humidity_max",
            "target_vpd_min",
            "target_vpd_max",
            "notes",
        }
        with self._connect() as conn:
            existing_row = conn.execute(
                "SELECT * FROM environments WHERE id = ?", (env_id,)
            ).fetchone()
            if not existing_row:
                return None
            existing = _deserialize_environment(existing_row) or {}

            updates = {k: v for k, v in data.items() if k in allowed}
            if "name" in updates and not updates["name"]:
                updates.pop("name")
            if "env_type" in updates and not updates["env_type"]:
                updates.pop("env_type")
            if "leaf_temp_offset_c" in updates and updates["leaf_temp_offset_c"] is None:
                updates["leaf_temp_offset_c"] = DEFAULT_LEAF_TEMP_OFFSET_C
            for boolf in (
                "light_schedule_enabled",
                "light_auto_stage_flip",
                "auto_snapshot_enabled",
                "auto_snapshot_only_lights_on",
            ):
                if boolf in updates:
                    updates[boolf] = 1 if updates[boolf] else 0
            if "auto_snapshot_mode" in updates:
                if updates["auto_snapshot_mode"] not in ("lights_on_offset", "fixed_time"):
                    updates["auto_snapshot_mode"] = "lights_on_offset"
            if "auto_snapshot_offset_min" in updates:
                v = updates["auto_snapshot_offset_min"]
                updates["auto_snapshot_offset_min"] = max(
                    0, min(720, int(v) if v not in (None, "") else 30)
                )
            if "auto_snapshot_time" in updates:
                if updates["auto_snapshot_time"]:
                    updates["auto_snapshot_time"] = format_hhmm(
                        *parse_hhmm(updates["auto_snapshot_time"], (12, 0))
                    )
                else:
                    updates["auto_snapshot_time"] = "12:00"
            if "light_high_temp_cutoff_c" in updates:
                val = updates["light_high_temp_cutoff_c"]
                updates["light_high_temp_cutoff_c"] = (
                    float(val) if val not in (None, "") else None
                )
            if "electricity_rate" in updates:
                val = updates["electricity_rate"]
                updates["electricity_rate"] = (
                    float(val) if val not in (None, "") else None
                )
            if "currency" in updates:
                cur = (updates["currency"] or "").strip()
                updates["currency"] = cur or "$"
            if "power_entity_ids" in data:
                p_ids = [
                    str(x).strip()
                    for x in (data.get("power_entity_ids") or [])
                    if str(x).strip()
                ]
                updates["power_entity_ids_json"] = (
                    json.dumps(p_ids) if p_ids else None
                )
            if "energy_entity_ids" in data:
                e_ids = [
                    str(x).strip()
                    for x in (data.get("energy_entity_ids") or [])
                    if str(x).strip()
                ]
                updates["energy_entity_ids_json"] = (
                    json.dumps(e_ids) if e_ids else None
                )
            if "esphome_mimo_config" in data:
                mimo_cfg = data.get("esphome_mimo_config")
                updates["esphome_mimo_config_json"] = (
                    json.dumps(mimo_cfg) if isinstance(mimo_cfg, dict) and mimo_cfg else None
                )
            if "stage_climate_recipes" in data:
                recipes = data.get("stage_climate_recipes")
                updates["stage_climate_recipes_json"] = (
                    json.dumps(recipes) if isinstance(recipes, dict) and recipes else None
                )
            for opt_float in (
                "day_temp_target_c",
                "night_temp_target_c",
                "day_humidity_target",
                "night_humidity_target",
                "day_vpd_target",
                "night_vpd_target",
                "day_light_intensity_pct",
                "thermal_dim_start_c",
                "target_dli_min",
                "target_dli_max",
            ):
                if opt_float in updates:
                    v = updates[opt_float]
                    updates[opt_float] = float(v) if v not in (None, "") else None
            if "lux_to_ppfd_factor" in updates:
                v = updates["lux_to_ppfd_factor"]
                updates["lux_to_ppfd_factor"] = (
                    float(v) if v not in (None, "") else DEFAULT_LUX_TO_PPFD_FACTOR
                )
            for nullable_light_ent in (
                "light_sensor_entity_id",
                "light_power_entity_id",
            ):
                if nullable_light_ent in updates and updates[nullable_light_ent] == "":
                    updates[nullable_light_ent] = None
            for req_float, f_def in (
                ("climate_deadband_temp_c", 0.5),
                ("climate_deadband_rh", 3.0),
                ("climate_deadband_vpd", 0.08),
            ):
                if req_float in updates:
                    v = updates[req_float]
                    updates[req_float] = float(v) if v not in (None, "") else f_def
            for req_int, i_def in (
                ("sunrise_sunset_ramp_min", 15),
                ("exhaust_min_pct", 20),
                ("exhaust_max_pct", 100),
                ("exhaust_failsafe_pct", 50),
                ("thermal_dim_min_pct", 30),
            ):
                if req_int in updates:
                    v = updates[req_int]
                    updates[req_int] = int(v) if v not in (None, "") else i_def
            for nullable_ent in (
                "dehumidifier_entity_id",
                "heater_entity_id",
                "cooler_entity_id",
                "circ_fan_entity_id",
            ):
                if nullable_ent in updates and updates[nullable_ent] == "":
                    updates[nullable_ent] = None
            if "light_override_mode" in updates:
                mode_val = updates["light_override_mode"]
                if mode_val not in ("force_on", "force_off", "pause"):
                    updates["light_override_mode"] = None
                    updates["light_override_until"] = None
            if "light_override_until" in updates and updates["light_override_until"] == "":
                updates["light_override_until"] = None

            # Normalize light_on_time / light_off_time / light_schedule consistency
            if "light_on_time" in updates and updates["light_on_time"]:
                h, m = parse_hhmm(updates["light_on_time"], (6, 0))
                updates["light_on_time"] = format_hhmm(h, m)
            elif "light_on_time" in updates:
                updates.pop("light_on_time")

            if "light_off_time" in updates and updates["light_off_time"]:
                h, m = parse_hhmm(updates["light_off_time"], (0, 0))
                updates["light_off_time"] = format_hhmm(h, m)
            elif "light_off_time" in updates:
                updates.pop("light_off_time")

            eff_on = updates.get("light_on_time") or existing.get("light_on_time") or "06:00"
            if (
                "light_schedule" in updates
                and updates["light_schedule"] in LIGHT_SCHEDULE_PRESETS
                and "light_off_time" not in updates
            ):
                hrs = LIGHT_SCHEDULE_PRESETS[updates["light_schedule"]]
                updates["light_off_time"] = (
                    eff_on
                    if hrs in (0, 24)
                    else compute_light_off_time_from_hours(eff_on, hrs)
                )
            elif "light_on_time" in updates or "light_off_time" in updates:
                eff_off = updates.get("light_off_time") or existing.get("light_off_time") or "00:00"
                eff_sched = (
                    updates.get("light_schedule")
                    if "light_schedule" in updates
                    else existing.get("light_schedule")
                )
                if eff_sched not in ("24/0", "0/24") or eff_on != eff_off:
                    oh, om = parse_hhmm(eff_on, (6, 0))
                    fh, fm = parse_hhmm(eff_off, (0, 0))
                    on_min = oh * 60 + om
                    off_min = fh * 60 + fm
                    if on_min == off_min:
                        updates["light_schedule"] = "24/0" if eff_sched != "0/24" else "0/24"
                    else:
                        dur = (
                            (off_min - on_min)
                            if on_min < off_min
                            else (1440 - on_min + off_min)
                        )
                        updates["light_schedule"] = format_photoperiod_label(dur)

            if not updates:
                return existing
            updates["updated_at"] = utc_now_iso()
            set_clause = ", ".join(f"{k} = ?" for k in updates)
            conn.execute(
                f"UPDATE environments SET {set_clause} WHERE id = ?",
                [*updates.values(), env_id],
            )
            row = conn.execute(
                "SELECT * FROM environments WHERE id = ?", (env_id,)
            ).fetchone()
            return _deserialize_environment(row)

    async def async_set_light_schedule(
        self, env_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update an environment's automated light schedule settings."""
        allowed_keys = {
            "light_entity_id",
            "light_schedule",
            "light_schedule_enabled",
            "light_on_time",
            "light_off_time",
            "light_auto_stage_flip",
            "light_high_temp_cutoff_c",
        }
        payload = {k: v for k, v in data.items() if k in allowed_keys}
        if "on_hours" in data and data["on_hours"] not in (None, ""):
            existing = await self.async_get_environment(env_id)
            if existing is None:
                return None
            on_time = payload.get("light_on_time") or existing.get("light_on_time") or "06:00"
            hrs = max(0.0, min(24.0, float(data["on_hours"])))
            if hrs == 24.0:
                payload["light_schedule"] = "24/0"
                payload["light_off_time"] = on_time
            elif hrs == 0.0:
                payload["light_schedule"] = "0/24"
                payload["light_off_time"] = on_time
            else:
                payload["light_off_time"] = compute_light_off_time_from_hours(on_time, hrs)
                payload["light_schedule"] = format_photoperiod_label(int(round(hrs * 60)))
        return await self.async_update_environment(env_id, payload)

    async def async_get_environment(self, env_id: str) -> dict[str, Any] | None:
        """Fetch a single environment by ID."""
        return await self._run(self._get_environment_sync, env_id)

    async def async_set_light_override(
        self,
        env_id: str,
        mode: str | None,
        until_iso: str | None = None,
    ) -> dict[str, Any] | None:
        """Set or clear a temporary/manual light schedule override."""
        if mode not in ("force_on", "force_off", "pause"):
            return await self.async_update_environment(
                env_id, {"light_override_mode": None, "light_override_until": None}
            )
        return await self.async_update_environment(
            env_id, {"light_override_mode": mode, "light_override_until": until_iso}
        )

    def _get_environment_sync(self, env_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM environments WHERE id = ?", (env_id,)
            ).fetchone()
            return _deserialize_environment(row)

    async def async_delete_environment(self, env_id: str) -> bool:
        """Delete an environment (plants keep existing with environment_id=NULL)."""
        return await self._run(self._delete_environment_sync, env_id)

    def _delete_environment_sync(self, env_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM environments WHERE id = ?", (env_id,))
            return cur.rowcount > 0

    # ------------------------------------------------------------------
    # Plants CRUD & Stage Management
    # ------------------------------------------------------------------
    async def async_create_plant(self, data: dict[str, Any]) -> dict[str, Any]:
        """Create a new plant and initial stage_history record."""
        return await self._run(self._create_plant_sync, data)

    async def async_create_plants_batch(
        self,
        data: dict[str, Any],
        quantity: int = 1,
        *,
        start_index: int | None = None,
    ) -> list[dict[str, Any]]:
        """Atomically create 1..100 plants with sequential numbering (Issue #38)."""
        return await self._run(
            self._create_plants_batch_sync, data, quantity, start_index
        )

    def _create_plants_batch_sync(
        self,
        data: dict[str, Any],
        quantity: int,
        start_index: int | None,
    ) -> list[dict[str, Any]]:
        qty = max(1, min(100, int(quantity or 1)))
        if qty == 1 and start_index is None:
            return [self._create_plant_sync(data)]

        now = utc_now_iso()
        started_at = data.get("started_at") or now
        stage = data.get("stage") or STAGE_GERMINATION
        if stage not in GROW_STAGES:
            stage = STAGE_GERMINATION
        stage_started_at = data.get("stage_started_at") or started_at
        raw_name = (data.get("name") or "").strip()
        strain_val = (data.get("strain") or "").strip() or None
        breeder_val = (data.get("breeder") or "").strip() or None

        with self._connect() as conn:
            existing_names = [
                r["name"] for r in conn.execute("SELECT name FROM plants").fetchall()
            ]
            if qty == 1 and raw_name and start_index is None:
                names = [raw_name]
            else:
                names = compute_batch_plant_names(
                    raw_name or strain_val or "Plant",
                    qty,
                    existing_names=existing_names,
                    start_index=start_index,
                )

            if breeder_val:
                self._ensure_breeder_in_conn(conn, breeder_val)
            if strain_val:
                self._ensure_strain_in_conn(
                    conn,
                    strain_val,
                    breeder_name=breeder_val,
                    plant_type=data.get("plant_type") or "photoperiod",
                    expected_flower_days=(
                        int(data["expected_flower_days"])
                        if data.get("expected_flower_days") not in (None, "")
                        else None
                    ),
                )

            created: list[dict[str, Any]] = []
            for p_name in names:
                plant_id = uuid.uuid4().hex[:12]
                record = {
                    "id": plant_id,
                    "name": p_name,
                    "strain": strain_val,
                    "breeder": breeder_val,
                    "plant_type": data.get("plant_type") or "photoperiod",
                    "medium": data.get("medium") or "soil",
                    "pot_size": data.get("pot_size") or None,
                    "environment_id": data.get("environment_id") or None,
                    "grow_cycle_id": data.get("grow_cycle_id") or None,
                    "breeding_cross_id": data.get("breeding_cross_id") or None,
                    "seed_batch_id": data.get("seed_batch_id") or None,
                    "mother_plant_id": data.get("mother_plant_id") or None,
                    "is_mother": 1 if data.get("is_mother") else 0,
                    "clone_generation": (
                        int(data["clone_generation"])
                        if data.get("clone_generation") not in (None, "")
                        else None
                    ),
                    "rooting_days": (
                        int(data["rooting_days"])
                        if data.get("rooting_days") not in (None, "")
                        else None
                    ),
                    "clone_rooted": (
                        (1 if data["clone_rooted"] else 0)
                        if data.get("clone_rooted") not in (None, "")
                        else None
                    ),
                    "stage": stage,
                    "started_at": started_at,
                    "stage_started_at": stage_started_at,
                    "soil_moisture_entity_id": data.get("soil_moisture_entity_id") or None,
                    "camera_entity_id": data.get("camera_entity_id") or None,
                    "auto_snapshot_enabled": 1 if data.get("auto_snapshot_enabled") else 0,
                    "auto_snapshot_time": format_hhmm(
                        *parse_hhmm(data.get("auto_snapshot_time"), (12, 0))
                    ),
                    "auto_snapshot_only_lights_on": (
                        1
                        if data.get("auto_snapshot_only_lights_on") is None
                        or data.get("auto_snapshot_only_lights_on")
                        else 0
                    ),
                    "last_auto_snapshot_date": data.get("last_auto_snapshot_date") or None,
                    "cover_photo_id": data.get("cover_photo_id") or None,
                    "expected_flower_days": data.get("expected_flower_days"),
                    "notes": data.get("notes") or None,
                    "created_at": now,
                    "updated_at": now,
                }
                cols = ", ".join(record.keys())
                placeholders = ", ".join(["?"] * len(record))
                conn.execute(
                    f"INSERT INTO plants ({cols}) VALUES ({placeholders})",
                    list(record.values()),
                )
                conn.execute(
                    """
                    INSERT INTO stage_history (id, plant_id, stage, started_at, notes)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (
                        uuid.uuid4().hex[:12],
                        plant_id,
                        stage,
                        stage_started_at,
                        "Initial stage",
                    ),
                )
                created.append(record)
        return created

    def _create_plant_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        plant_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        started_at = data.get("started_at") or now
        stage = data.get("stage") or STAGE_GERMINATION
        if stage not in GROW_STAGES:
            stage = STAGE_GERMINATION
        stage_started_at = data.get("stage_started_at") or started_at
        raw_name = (data.get("name") or "").strip()
        strain_val = (data.get("strain") or "").strip() or None
        breeder_val = (data.get("breeder") or "").strip() or None

        with self._connect() as conn:
            if not raw_name:
                existing_names = [
                    r["name"]
                    for r in conn.execute("SELECT name FROM plants").fetchall()
                ]
                raw_name = compute_next_plant_name(strain_val or "Plant", existing_names)

            if breeder_val:
                self._ensure_breeder_in_conn(conn, breeder_val)
            if strain_val:
                self._ensure_strain_in_conn(
                    conn,
                    strain_val,
                    breeder_name=breeder_val,
                    plant_type=data.get("plant_type") or "photoperiod",
                    expected_flower_days=(
                        int(data["expected_flower_days"])
                        if data.get("expected_flower_days") not in (None, "")
                        else None
                    ),
                )

            record = {
                "id": plant_id,
                "name": raw_name,
                "strain": strain_val,
                "breeder": breeder_val,
                "plant_type": data.get("plant_type") or "photoperiod",
                "medium": data.get("medium") or "soil",
                "pot_size": data.get("pot_size") or None,
                "environment_id": data.get("environment_id") or None,
                "grow_cycle_id": data.get("grow_cycle_id") or None,
                "breeding_cross_id": data.get("breeding_cross_id") or None,
                "seed_batch_id": data.get("seed_batch_id") or None,
                "mother_plant_id": data.get("mother_plant_id") or None,
                "is_mother": 1 if data.get("is_mother") else 0,
                "clone_generation": (
                    int(data["clone_generation"])
                    if data.get("clone_generation") not in (None, "")
                    else None
                ),
                "rooting_days": (
                    int(data["rooting_days"])
                    if data.get("rooting_days") not in (None, "")
                    else None
                ),
                "clone_rooted": (
                    (1 if data["clone_rooted"] else 0)
                    if data.get("clone_rooted") not in (None, "")
                    else None
                ),
                "stage": stage,
                "started_at": started_at,
                "stage_started_at": stage_started_at,
                "soil_moisture_entity_id": data.get("soil_moisture_entity_id") or None,
                "camera_entity_id": data.get("camera_entity_id") or None,
                "auto_snapshot_enabled": 1 if data.get("auto_snapshot_enabled") else 0,
                "auto_snapshot_time": format_hhmm(
                    *parse_hhmm(data.get("auto_snapshot_time"), (12, 0))
                ),
                "auto_snapshot_only_lights_on": (
                    1
                    if data.get("auto_snapshot_only_lights_on") is None
                    or data.get("auto_snapshot_only_lights_on")
                    else 0
                ),
                "last_auto_snapshot_date": data.get("last_auto_snapshot_date") or None,
                "cover_photo_id": data.get("cover_photo_id") or None,
                "expected_flower_days": data.get("expected_flower_days"),
                "notes": data.get("notes") or None,
                "created_at": now,
                "updated_at": now,
            }
            cols = ", ".join(record.keys())
            placeholders = ", ".join(["?"] * len(record))
            conn.execute(
                f"INSERT INTO plants ({cols}) VALUES ({placeholders})",
                list(record.values()),
            )
            conn.execute(
                """
                INSERT INTO stage_history (id, plant_id, stage, started_at, notes)
                VALUES (?, ?, ?, ?, ?)
                """,
                (uuid.uuid4().hex[:12], plant_id, stage, stage_started_at, "Initial stage"),
            )
        return record

    async def async_get_plant(self, plant_id: str) -> dict[str, Any] | None:
        """Fetch a single plant by ID."""
        return await self._run(self._get_plant_sync, plant_id)

    def _get_plant_sync(self, plant_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM plants WHERE id = ?", (plant_id,)
            ).fetchone()
            return _row_to_dict(row)

    async def async_update_plant(
        self, plant_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update plant metadata (if stage changes, records stage_history too)."""
        return await self._run(self._update_plant_sync, plant_id, data)

    def _update_plant_sync(
        self, plant_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {
            "name",
            "strain",
            "breeder",
            "plant_type",
            "medium",
            "pot_size",
            "environment_id",
            "grow_cycle_id",
            "breeding_cross_id",
            "seed_batch_id",
            "mother_plant_id",
            "is_mother",
            "clone_generation",
            "rooting_days",
            "clone_rooted",
            "started_at",
            "stage_started_at",
            "soil_moisture_entity_id",
            "camera_entity_id",
            "auto_snapshot_enabled",
            "auto_snapshot_time",
            "auto_snapshot_only_lights_on",
            "last_auto_snapshot_date",
            "cover_photo_id",
            "expected_flower_days",
            "notes",
        }
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM plants WHERE id = ?", (plant_id,)
            ).fetchone()
            if not existing:
                return None

            new_stage = data.get("stage")
            if new_stage and new_stage in GROW_STAGES and new_stage != existing["stage"]:
                self._set_stage_in_conn(
                    conn,
                    plant_id,
                    new_stage,
                    notes=data.get("stage_notes"),
                    changed_at=data.get("stage_started_at"),
                )

            updates = {k: v for k, v in data.items() if k in allowed}
            for non_null in ("name", "plant_type", "medium", "started_at", "stage_started_at"):
                if non_null in updates and not updates[non_null]:
                    updates.pop(non_null)
            if "is_mother" in updates:
                updates["is_mother"] = 1 if updates["is_mother"] else 0
            for p_boolf in ("auto_snapshot_enabled", "auto_snapshot_only_lights_on"):
                if p_boolf in updates:
                    updates[p_boolf] = 1 if updates[p_boolf] else 0
            if "auto_snapshot_time" in updates:
                if updates["auto_snapshot_time"]:
                    updates["auto_snapshot_time"] = format_hhmm(
                        *parse_hhmm(updates["auto_snapshot_time"], (12, 0))
                    )
                else:
                    updates["auto_snapshot_time"] = "12:00"
            if "clone_rooted" in updates:
                updates["clone_rooted"] = (
                    (1 if updates["clone_rooted"] else 0)
                    if updates["clone_rooted"] not in (None, "")
                    else None
                )
            for intf in ("clone_generation", "rooting_days", "expected_flower_days"):
                if intf in updates:
                    updates[intf] = (
                        int(updates[intf]) if updates[intf] not in (None, "") else None
                    )
            for nullable_str in ("breeding_cross_id", "seed_batch_id", "mother_plant_id"):
                if nullable_str in updates and updates[nullable_str] == "":
                    updates[nullable_str] = None
            if updates:
                if updates.get("breeder"):
                    self._ensure_breeder_in_conn(conn, str(updates["breeder"]))
                if updates.get("strain"):
                    self._ensure_strain_in_conn(
                        conn,
                        str(updates["strain"]),
                        breeder_name=(
                            str(updates.get("breeder") or existing["breeder"])
                            if (updates.get("breeder") or existing["breeder"])
                            else None
                        ),
                        plant_type=str(
                            updates.get("plant_type") or existing["plant_type"] or "photoperiod"
                        ),
                        expected_flower_days=(
                            updates.get("expected_flower_days")
                            if "expected_flower_days" in updates
                            else existing["expected_flower_days"]
                        ),
                    )
                updates["updated_at"] = utc_now_iso()
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE plants SET {set_clause} WHERE id = ?",
                    [*updates.values(), plant_id],
                )

            row = conn.execute(
                "SELECT * FROM plants WHERE id = ?", (plant_id,)
            ).fetchone()
            return _row_to_dict(row)

    async def async_set_plant_stage(
        self,
        plant_id: str,
        stage: str,
        notes: str | None = None,
        changed_at: str | None = None,
    ) -> dict[str, Any] | None:
        """Transition a plant to a new grow stage and log the stage change."""
        if stage not in GROW_STAGES:
            raise ValueError(f"Invalid grow stage: {stage}")
        return await self._run(
            self._set_plant_stage_sync, plant_id, stage, notes, changed_at
        )

    def _recalculate_plant_stage_from_history(
        self, conn: sqlite3.Connection, plant_id: str
    ) -> dict[str, Any] | None:
        """Sort stage_history chronologically, chain ended_at, and sync plant.stage."""
        rows = conn.execute(
            "SELECT rowid, * FROM stage_history WHERE plant_id = ?", (plant_id,)
        ).fetchall()
        if not rows:
            row = conn.execute("SELECT * FROM plants WHERE id = ?", (plant_id,)).fetchone()
            return _row_to_dict(row)

        def _sort_key(r: sqlite3.Row) -> tuple[float, int]:
            dt = parse_iso_datetime(r["started_at"])
            return (dt.timestamp() if dt else 0.0, int(r["rowid"]))

        ordered = sorted(rows, key=_sort_key)
        for idx, item in enumerate(ordered):
            next_start = ordered[idx + 1]["started_at"] if idx + 1 < len(ordered) else None
            if item["ended_at"] != next_start:
                conn.execute(
                    "UPDATE stage_history SET ended_at = ? WHERE id = ?",
                    (next_start, item["id"]),
                )

        latest = ordered[-1]
        earliest = ordered[0]
        plant_row = conn.execute(
            "SELECT started_at FROM plants WHERE id = ?", (plant_id,)
        ).fetchone()
        new_started_at = plant_row["started_at"] if plant_row else earliest["started_at"]
        earliest_dt = parse_iso_datetime(earliest["started_at"])
        plant_start_dt = parse_iso_datetime(new_started_at)
        if (
            earliest_dt is not None
            and (plant_start_dt is None or earliest_dt < plant_start_dt)
        ):
            new_started_at = earliest["started_at"]

        conn.execute(
            """
            UPDATE plants
            SET stage = ?, stage_started_at = ?, started_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                latest["stage"],
                latest["started_at"],
                new_started_at,
                utc_now_iso(),
                plant_id,
            ),
        )
        row = conn.execute("SELECT * FROM plants WHERE id = ?", (plant_id,)).fetchone()
        return _row_to_dict(row)

    def _set_stage_in_conn(
        self,
        conn: sqlite3.Connection,
        plant_id: str,
        stage: str,
        notes: str | None = None,
        changed_at: str | None = None,
    ) -> dict[str, Any] | None:
        existing = conn.execute(
            "SELECT * FROM plants WHERE id = ?", (plant_id,)
        ).fetchone()
        if not existing:
            return None

        when = changed_at or utc_now_iso()
        old_stage = existing["stage"]
        if old_stage == stage and not changed_at:
            return dict(existing)

        # When backdating a stage change (or supplying a date-only timestamp earlier than
        # the auto-created initial stage row), remove conflicting later-dated entries for
        # the initial placeholder or earlier/same lifecycle stages so the newly selected
        # stage becomes the plant's active stage cleanly (Issue #41).
        when_dt = parse_iso_datetime(when)
        if when_dt is not None:
            target_idx = GROW_STAGES.index(stage) if stage in GROW_STAGES else -1
            existing_hist = conn.execute(
                "SELECT id, stage, started_at, notes FROM stage_history WHERE plant_id = ?",
                (plant_id,),
            ).fetchall()
            for hrow in existing_hist:
                h_dt = parse_iso_datetime(hrow["started_at"])
                if h_dt is None or h_dt < when_dt:
                    continue
                h_stage = hrow["stage"]
                h_idx = GROW_STAGES.index(h_stage) if h_stage in GROW_STAGES else -1
                is_initial_placeholder = hrow["notes"] == "Initial stage"
                if is_initial_placeholder or (target_idx >= 0 and h_idx <= target_idx):
                    conn.execute(
                        "DELETE FROM stage_history WHERE id = ?", (hrow["id"],)
                    )

        # Insert stage_history entry and chronologically recalculate chain
        conn.execute(
            """
            INSERT INTO stage_history (id, plant_id, stage, started_at, notes)
            VALUES (?, ?, ?, ?, ?)
            """,
            (uuid.uuid4().hex[:12], plant_id, stage, when, notes),
        )
        updated = self._recalculate_plant_stage_from_history(conn, plant_id)

        # Automatically add a journal entry for the stage transition
        conn.execute(
            """
            INSERT INTO logs (
                id, plant_id, environment_id, log_type, title, notes, logged_at, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?)
            """,
            (
                uuid.uuid4().hex[:12],
                plant_id,
                existing["environment_id"],
                LOG_TYPE_STAGE_CHANGE,
                f"Stage changed: {old_stage.title()} → {stage.title()}",
                notes,
                when,
                utc_now_iso(),
            ),
        )
        return updated

    # ------------------------------------------------------------------
    # Retrospective Stage History CRUD
    # ------------------------------------------------------------------
    async def async_add_stage_history(
        self,
        plant_id: str,
        stage: str,
        started_at: str,
        notes: str | None = None,
    ) -> dict[str, Any] | None:
        """Insert a retrospective stage history entry and recalculate timeline."""
        if stage not in GROW_STAGES:
            raise ValueError(f"Invalid grow stage: {stage}")
        return await self._run(
            self._add_stage_history_sync, plant_id, stage, started_at, notes
        )

    def _add_stage_history_sync(
        self, plant_id: str, stage: str, started_at: str, notes: str | None
    ) -> dict[str, Any] | None:
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM plants WHERE id = ?", (plant_id,)
            ).fetchone()
            if not existing:
                return None
            hist_id = uuid.uuid4().hex[:12]
            conn.execute(
                """
                INSERT INTO stage_history (id, plant_id, stage, started_at, notes)
                VALUES (?, ?, ?, ?, ?)
                """,
                (hist_id, plant_id, stage, started_at, notes),
            )
            self._recalculate_plant_stage_from_history(conn, plant_id)
            row = conn.execute(
                "SELECT * FROM stage_history WHERE id = ?", (hist_id,)
            ).fetchone()
            return _row_to_dict(row)

    async def async_update_stage_history(
        self, history_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update a stage history entry and recalculate the plant's stage chain."""
        return await self._run(self._update_stage_history_sync, history_id, data)

    def _update_stage_history_sync(
        self, history_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM stage_history WHERE id = ?", (history_id,)
            ).fetchone()
            if not existing:
                return None

            updates: dict[str, Any] = {}
            if "stage" in data and data["stage"] in GROW_STAGES:
                updates["stage"] = data["stage"]
            if "started_at" in data and data["started_at"]:
                updates["started_at"] = data["started_at"]
            if "notes" in data:
                updates["notes"] = data["notes"] or None

            if updates:
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE stage_history SET {set_clause} WHERE id = ?",
                    [*updates.values(), history_id],
                )
                self._recalculate_plant_stage_from_history(conn, existing["plant_id"])

            row = conn.execute(
                "SELECT * FROM stage_history WHERE id = ?", (history_id,)
            ).fetchone()
            return _row_to_dict(row)

    async def async_delete_stage_history(self, history_id: str) -> bool:
        """Delete a stage history entry (if >1 remains) and recalculate timeline."""
        return await self._run(self._delete_stage_history_sync, history_id)

    def _delete_stage_history_sync(self, history_id: str) -> bool:
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT plant_id FROM stage_history WHERE id = ?", (history_id,)
            ).fetchone()
            if not existing:
                return False
            plant_id = existing["plant_id"]
            count = conn.execute(
                "SELECT COUNT(*) FROM stage_history WHERE plant_id = ?", (plant_id,)
            ).fetchone()[0]
            if count <= 1:
                raise ValueError("Cannot delete the only stage history entry for a plant")
            conn.execute("DELETE FROM stage_history WHERE id = ?", (history_id,))
            self._recalculate_plant_stage_from_history(conn, plant_id)
            return True

    # ------------------------------------------------------------------
    # Scheduled Future Stage Changes CRUD & Auto-Apply
    # ------------------------------------------------------------------
    async def async_schedule_stage_change(
        self,
        plant_id: str,
        target_stage: str,
        scheduled_for: str,
        auto_apply: bool = True,
        notes: str | None = None,
    ) -> dict[str, Any]:
        """Schedule a future stage transition for a plant."""
        if target_stage not in GROW_STAGES:
            raise ValueError(f"Invalid grow stage: {target_stage}")
        return await self._run(
            self._schedule_stage_change_sync,
            plant_id,
            target_stage,
            scheduled_for,
            auto_apply,
            notes,
        )

    def _schedule_stage_change_sync(
        self,
        plant_id: str,
        target_stage: str,
        scheduled_for: str,
        auto_apply: bool,
        notes: str | None,
    ) -> dict[str, Any]:
        sched_id = uuid.uuid4().hex[:12]
        now = utc_now_iso()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO scheduled_stage_changes (
                    id, plant_id, target_stage, scheduled_for, auto_apply, notes, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
                """,
                (
                    sched_id,
                    plant_id,
                    target_stage,
                    scheduled_for,
                    1 if auto_apply else 0,
                    notes,
                    now,
                ),
            )
            row = conn.execute(
                "SELECT * FROM scheduled_stage_changes WHERE id = ?", (sched_id,)
            ).fetchone()
            return dict(row)

    async def async_cancel_scheduled_stage_change(self, schedule_id: str) -> bool:
        """Cancel a pending scheduled stage change."""
        return await self._run(self._cancel_scheduled_stage_change_sync, schedule_id)

    def _cancel_scheduled_stage_change_sync(self, schedule_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "UPDATE scheduled_stage_changes SET status = 'cancelled' WHERE id = ? AND status = 'pending'",
                (schedule_id,),
            )
            return cur.rowcount > 0

    async def async_apply_scheduled_stage_change(
        self, schedule_id: str
    ) -> dict[str, Any] | None:
        """Apply a pending scheduled stage change immediately."""
        return await self._run(self._apply_scheduled_stage_change_sync, schedule_id)

    def _apply_scheduled_stage_change_sync(
        self, schedule_id: str
    ) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM scheduled_stage_changes WHERE id = ? AND status = 'pending'",
                (schedule_id,),
            ).fetchone()
            if not row:
                return None
            now = utc_now_iso()
            self._set_stage_in_conn(
                conn,
                row["plant_id"],
                row["target_stage"],
                notes=row["notes"],
                changed_at=now,
            )
            conn.execute(
                "UPDATE scheduled_stage_changes SET status = 'applied', applied_at = ? WHERE id = ?",
                (now, schedule_id),
            )
            return {
                "schedule_id": schedule_id,
                "plant_id": row["plant_id"],
                "stage": row["target_stage"],
            }

    async def async_process_due_stage_changes(
        self, now_iso: str | None = None
    ) -> list[dict[str, Any]]:
        """Auto-apply all pending scheduled stage changes whose scheduled_for <= now."""
        return await self._run(self._process_due_stage_changes_sync, now_iso)

    def _process_due_stage_changes_sync(
        self, now_iso: str | None
    ) -> list[dict[str, Any]]:
        now_dt = parse_iso_datetime(now_iso) or datetime.now(UTC)
        now_str = now_dt.replace(microsecond=0).isoformat()
        applied: list[dict[str, Any]] = []
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT * FROM scheduled_stage_changes
                WHERE status = 'pending' AND auto_apply = 1
                ORDER BY scheduled_for ASC
                """
            ).fetchall()
            for row in rows:
                sched_dt = parse_iso_datetime(row["scheduled_for"])
                if sched_dt is None or sched_dt > now_dt:
                    continue
                self._set_stage_in_conn(
                    conn,
                    row["plant_id"],
                    row["target_stage"],
                    notes=row["notes"] or "Scheduled stage transition",
                    changed_at=row["scheduled_for"],
                )
                conn.execute(
                    "UPDATE scheduled_stage_changes SET status = 'applied', applied_at = ? WHERE id = ?",
                    (now_str, row["id"]),
                )
                applied.append(
                    {
                        "schedule_id": row["id"],
                        "plant_id": row["plant_id"],
                        "stage": row["target_stage"],
                    }
                )
        return applied

    def _set_plant_stage_sync(
        self,
        plant_id: str,
        stage: str,
        notes: str | None,
        changed_at: str | None,
    ) -> dict[str, Any] | None:
        with self._connect() as conn:
            return self._set_stage_in_conn(conn, plant_id, stage, notes, changed_at)

    async def async_delete_plant(self, plant_id: str) -> list[str]:
        """Delete a plant and return filenames of any cascade-deleted photos."""
        return await self._run(self._delete_plant_sync, plant_id)

    def _delete_plant_sync(self, plant_id: str) -> list[str]:
        with self._connect() as conn:
            photos = conn.execute(
                "SELECT filename FROM photos WHERE plant_id = ?", (plant_id,)
            ).fetchall()
            filenames = [r["filename"] for r in photos]
            conn.execute("DELETE FROM plants WHERE id = ?", (plant_id,))
            return filenames

    # ------------------------------------------------------------------
    # Logs / Journal CRUD
    # ------------------------------------------------------------------
    async def async_create_log(self, data: dict[str, Any]) -> dict[str, Any]:
        """Create a grow journal log entry."""
        return await self._run(self._create_log_sync, data)

    def _create_log_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        log_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        logged_at = data.get("logged_at") or now
        status = data.get("status")
        if status not in ("completed", "planned"):
            status = "planned" if is_timestamp_in_future(logged_at) else "completed"
        nutrients = data.get("nutrients")
        nutrients_json = json.dumps(nutrients) if nutrients else None

        record = {
            "id": log_id,
            "plant_id": data.get("plant_id") or None,
            "environment_id": data.get("environment_id") or None,
            "log_type": data.get("log_type") or "note",
            "title": data.get("title") or None,
            "notes": data.get("notes") or None,
            "logged_at": logged_at,
            "water_volume_ml": data.get("water_volume_ml"),
            "ph": data.get("ph"),
            "ec": data.get("ec"),
            "ppm": data.get("ppm"),
            "runoff_ph": data.get("runoff_ph"),
            "runoff_ec": data.get("runoff_ec"),
            "water_temp_c": data.get("water_temp_c"),
            "nutrients_json": nutrients_json,
            "height_cm": data.get("height_cm"),
            "training_method": data.get("training_method") or None,
            "temp_c": data.get("temp_c"),
            "humidity": data.get("humidity"),
            "vpd_kpa": data.get("vpd_kpa"),
            "status": status,
            "created_at": now,
        }
        cols = ", ".join(record.keys())
        placeholders = ", ".join(["?"] * len(record))
        with self._connect() as conn:
            # Fill environment_id automatically from plant if omitted
            if record["plant_id"] and not record["environment_id"]:
                row = conn.execute(
                    "SELECT environment_id FROM plants WHERE id = ?",
                    (record["plant_id"],),
                ).fetchone()
                if row:
                    record["environment_id"] = row["environment_id"]
            conn.execute(
                f"INSERT INTO logs ({cols}) VALUES ({placeholders})",
                list(record.values()),
            )
            created = conn.execute(
                "SELECT * FROM logs WHERE id = ?", (log_id,)
            ).fetchone()
            return _deserialize_log(created)

    async def async_update_log(
        self, log_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update an existing journal log entry (retrospective edit or rescheduling)."""
        return await self._run(self._update_log_sync, log_id, data)

    def _update_log_sync(
        self, log_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {
            "plant_id",
            "environment_id",
            "log_type",
            "title",
            "notes",
            "logged_at",
            "water_volume_ml",
            "ph",
            "ec",
            "ppm",
            "runoff_ph",
            "runoff_ec",
            "water_temp_c",
            "height_cm",
            "training_method",
            "status",
        }
        updates: dict[str, Any] = {k: v for k, v in data.items() if k in allowed}
        if "log_type" in updates and not updates["log_type"]:
            updates.pop("log_type")
        if "logged_at" in updates and not updates["logged_at"]:
            updates.pop("logged_at")
        if "status" in updates and updates["status"] not in ("completed", "planned"):
            updates.pop("status")
        if "nutrients" in data:
            nuts = data.get("nutrients")
            updates["nutrients_json"] = json.dumps(nuts) if nuts else None

        with self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM logs WHERE id = ?", (log_id,)
            ).fetchone()
            if not existing:
                return None
            if updates:
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE logs SET {set_clause} WHERE id = ?",
                    [*updates.values(), log_id],
                )
            row = conn.execute("SELECT * FROM logs WHERE id = ?", (log_id,)).fetchone()
            return _deserialize_log(row) if row else None

    async def async_complete_log(
        self, log_id: str, overrides: dict[str, Any] | None = None
    ) -> dict[str, Any] | None:
        """Mark a planned journal entry as completed, applying optional overrides."""
        return await self._run(self._complete_log_sync, log_id, overrides or {})

    def _complete_log_sync(
        self, log_id: str, overrides: dict[str, Any]
    ) -> dict[str, Any] | None:
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM logs WHERE id = ?", (log_id,)
            ).fetchone()
            if not existing:
                return None
            data = dict(overrides)
            data["status"] = "completed"
            if not data.get("logged_at") and is_timestamp_in_future(
                existing["logged_at"]
            ):
                data["logged_at"] = utc_now_iso()
        return self._update_log_sync(log_id, data)

    async def async_list_logs(
        self,
        plant_id: str | None = None,
        environment_id: str | None = None,
        log_type: str | None = None,
        status: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        """Query journal logs with optional filters."""
        return await self._run(
            self._list_logs_sync,
            plant_id,
            environment_id,
            log_type,
            status,
            limit,
            offset,
        )

    def _list_logs_sync(
        self,
        plant_id: str | None,
        environment_id: str | None,
        log_type: str | None,
        status: str | None,
        limit: int,
        offset: int,
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if plant_id:
            clauses.append("plant_id = ?")
            params.append(plant_id)
        if environment_id:
            clauses.append("environment_id = ?")
            params.append(environment_id)
        if log_type:
            clauses.append("log_type = ?")
            params.append(log_type)
        if status in ("completed", "planned"):
            clauses.append("status = ?")
            params.append(status)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.extend([max(1, min(limit, 500)), max(0, offset)])
        with self._connect() as conn:
            rows = conn.execute(
                f"""
                SELECT * FROM logs
                {where}
                ORDER BY logged_at DESC, created_at DESC
                LIMIT ? OFFSET ?
                """,
                params,
            ).fetchall()
            return [_deserialize_log(r) for r in rows]

    async def async_delete_log(self, log_id: str) -> bool:
        """Delete a journal log entry."""
        return await self._run(self._delete_log_sync, log_id)

    def _delete_log_sync(self, log_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM logs WHERE id = ?", (log_id,))
            return cur.rowcount > 0

    # ------------------------------------------------------------------
    # Photos CRUD
    # ------------------------------------------------------------------
    async def async_create_photo(self, data: dict[str, Any]) -> dict[str, Any]:
        """Record a saved photo in SQLite."""
        return await self._run(self._create_photo_sync, data)

    def _create_photo_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        photo_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        access_token = data.get("access_token") or secrets.token_urlsafe(24)

        plant_id = data.get("plant_id") or None
        environment_id = data.get("environment_id") or None
        stage = data.get("stage") or None

        with self._connect() as conn:
            if plant_id and (not stage or not environment_id):
                prow = conn.execute(
                    "SELECT stage, environment_id FROM plants WHERE id = ?",
                    (plant_id,),
                ).fetchone()
                if prow:
                    stage = stage or prow["stage"]
                    environment_id = environment_id or prow["environment_id"]

            record = {
                "id": photo_id,
                "plant_id": plant_id,
                "environment_id": environment_id,
                "log_id": data.get("log_id") or None,
                "stage": stage,
                "filename": data["filename"],
                "mime_type": data.get("mime_type") or "image/jpeg",
                "access_token": access_token,
                "caption": data.get("caption") or None,
                "source": data.get("source") or "upload",
                "temp_c": (
                    float(data["temp_c"])
                    if data.get("temp_c") not in (None, "")
                    else None
                ),
                "humidity": (
                    float(data["humidity"])
                    if data.get("humidity") not in (None, "")
                    else None
                ),
                "vpd_kpa": (
                    float(data["vpd_kpa"])
                    if data.get("vpd_kpa") not in (None, "")
                    else None
                ),
                "taken_at": data.get("taken_at") or now,
                "created_at": now,
            }
            cols = ", ".join(record.keys())
            placeholders = ", ".join(["?"] * len(record))
            conn.execute(
                f"INSERT INTO photos ({cols}) VALUES ({placeholders})",
                list(record.values()),
            )
        return record

    async def async_get_photo(self, photo_id: str) -> dict[str, Any] | None:
        """Fetch photo metadata by ID."""
        return await self._run(self._get_photo_sync, photo_id)

    def _get_photo_sync(self, photo_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM photos WHERE id = ?", (photo_id,)
            ).fetchone()
            return _row_to_dict(row)

    async def async_list_photos(
        self,
        plant_id: str | None = None,
        environment_id: str | None = None,
        stage: str | None = None,
        limit: int = 100,
    ) -> list[dict[str, Any]]:
        """List photos with optional plant/environment/stage filters."""
        return await self._run(
            self._list_photos_sync, plant_id, environment_id, stage, limit
        )

    def _list_photos_sync(
        self,
        plant_id: str | None,
        environment_id: str | None,
        stage: str | None,
        limit: int,
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if plant_id:
            clauses.append("plant_id = ?")
            params.append(plant_id)
        if environment_id:
            clauses.append("environment_id = ?")
            params.append(environment_id)
        if stage:
            clauses.append("stage = ?")
            params.append(stage)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(max(1, min(limit, 500)))
        with self._connect() as conn:
            rows = conn.execute(
                f"""
                SELECT * FROM photos
                {where}
                ORDER BY taken_at DESC, created_at DESC
                LIMIT ?
                """,
                params,
            ).fetchall()
            return [dict(r) for r in rows]

    async def async_delete_photo(self, photo_id: str) -> str | None:
        """Delete a photo record and return its filename for disk cleanup."""
        return await self._run(self._delete_photo_sync, photo_id)

    def _delete_photo_sync(self, photo_id: str) -> str | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT filename FROM photos WHERE id = ?", (photo_id,)
            ).fetchone()
            if not row:
                return None
            conn.execute(
                "UPDATE plants SET cover_photo_id = NULL WHERE cover_photo_id = ?",
                (photo_id,),
            )
            conn.execute("DELETE FROM photos WHERE id = ?", (photo_id,))
            return row["filename"]

    # ------------------------------------------------------------------
    # Nutrient Presets & Feeding Schedules CRUD
    # ------------------------------------------------------------------
    async def async_list_nutrient_presets(
        self, stage: str | None = None
    ) -> list[dict[str, Any]]:
        """List saved nutrient presets, optionally filtered by grow stage."""
        return await self._run(self._list_nutrient_presets_sync, stage)

    def _list_nutrient_presets_sync(
        self, stage: str | None
    ) -> list[dict[str, Any]]:
        with self._connect() as conn:
            if stage:
                rows = conn.execute(
                    """
                    SELECT * FROM nutrient_presets
                    WHERE stage = ? OR stage IS NULL
                    ORDER BY stage IS NULL ASC, week_start IS NULL ASC, week_start ASC, name ASC
                    """,
                    (stage,),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT * FROM nutrient_presets
                    ORDER BY stage IS NULL ASC, stage ASC, week_start IS NULL ASC, week_start ASC, name ASC
                    """
                ).fetchall()
            return [_deserialize_preset(r) for r in rows]

    async def async_get_nutrient_preset(
        self, preset_id: str
    ) -> dict[str, Any] | None:
        """Fetch a single nutrient preset by ID."""
        return await self._run(self._get_nutrient_preset_sync, preset_id)

    def _get_nutrient_preset_sync(self, preset_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM nutrient_presets WHERE id = ?", (preset_id,)
            ).fetchone()
            return _deserialize_preset(row) if row else None

    async def async_create_nutrient_preset(
        self, data: dict[str, Any]
    ) -> dict[str, Any]:
        """Create a reusable nutrient preset recipe."""
        return await self._run(self._create_nutrient_preset_sync, data)

    def _create_nutrient_preset_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        preset_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        stage = data.get("stage") or None
        if stage and stage not in GROW_STAGES:
            stage = None
        nutrients = data.get("nutrients") or []
        record = {
            "id": preset_id,
            "name": (data.get("name") or "Nutrient Preset").strip(),
            "stage": stage,
            "week_start": (
                int(data["week_start"]) if data.get("week_start") is not None else None
            ),
            "week_end": (
                int(data["week_end"]) if data.get("week_end") is not None else None
            ),
            "target_ph": data.get("target_ph"),
            "target_ec": data.get("target_ec"),
            "target_ppm": data.get("target_ppm"),
            "nutrients_json": json.dumps(nutrients),
            "notes": data.get("notes") or None,
            "created_at": now,
            "updated_at": now,
        }
        cols = ", ".join(record.keys())
        placeholders = ", ".join(["?"] * len(record))
        with self._connect() as conn:
            conn.execute(
                f"INSERT INTO nutrient_presets ({cols}) VALUES ({placeholders})",
                list(record.values()),
            )
            created = conn.execute(
                "SELECT * FROM nutrient_presets WHERE id = ?", (preset_id,)
            ).fetchone()
            return _deserialize_preset(created)

    async def async_update_nutrient_preset(
        self, preset_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update an existing nutrient preset recipe."""
        return await self._run(self._update_nutrient_preset_sync, preset_id, data)

    def _update_nutrient_preset_sync(
        self, preset_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {
            "name",
            "stage",
            "week_start",
            "week_end",
            "target_ph",
            "target_ec",
            "target_ppm",
            "notes",
        }
        updates: dict[str, Any] = {k: v for k, v in data.items() if k in allowed}
        if "name" in updates and not updates["name"]:
            updates.pop("name")
        if "stage" in updates and updates["stage"] and updates["stage"] not in GROW_STAGES:
            updates["stage"] = None
        if "week_start" in updates and updates["week_start"] is not None:
            updates["week_start"] = int(updates["week_start"])
        if "week_end" in updates and updates["week_end"] is not None:
            updates["week_end"] = int(updates["week_end"])
        if "nutrients" in data:
            updates["nutrients_json"] = json.dumps(data.get("nutrients") or [])

        if not updates:
            return self._get_nutrient_preset_sync(preset_id)

        updates["updated_at"] = utc_now_iso()
        set_clause = ", ".join(f"{k} = ?" for k in updates)
        with self._connect() as conn:
            conn.execute(
                f"UPDATE nutrient_presets SET {set_clause} WHERE id = ?",
                [*updates.values(), preset_id],
            )
            row = conn.execute(
                "SELECT * FROM nutrient_presets WHERE id = ?", (preset_id,)
            ).fetchone()
            return _deserialize_preset(row) if row else None

    async def async_delete_nutrient_preset(self, preset_id: str) -> bool:
        """Delete a nutrient preset."""
        return await self._run(self._delete_nutrient_preset_sync, preset_id)

    def _delete_nutrient_preset_sync(self, preset_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM nutrient_presets WHERE id = ?", (preset_id,)
            )
            return cur.rowcount > 0

    # ------------------------------------------------------------------
    # Grow Cycles CRUD
    # ------------------------------------------------------------------
    async def async_create_grow_cycle(self, data: dict[str, Any]) -> dict[str, Any]:
        """Create a named grow cycle (e.g. Winter 2026 Run)."""
        return await self._run(self._create_grow_cycle_sync, data)

    def _create_grow_cycle_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        cycle_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        status = data.get("status") or "active"
        if status not in ("active", "completed", "archived"):
            status = "active"
        record = {
            "id": cycle_id,
            "name": (data.get("name") or "Grow Cycle").strip(),
            "started_at": data.get("started_at") or now,
            "ended_at": data.get("ended_at") or None,
            "status": status,
            "notes": data.get("notes") or None,
            "created_at": now,
            "updated_at": now,
        }
        cols = ", ".join(record.keys())
        placeholders = ", ".join(["?"] * len(record))
        with self._connect() as conn:
            conn.execute(
                f"INSERT INTO grow_cycles ({cols}) VALUES ({placeholders})",
                list(record.values()),
            )
            row = conn.execute(
                "SELECT * FROM grow_cycles WHERE id = ?", (cycle_id,)
            ).fetchone()
            return dict(row)

    async def async_update_grow_cycle(
        self, cycle_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update a grow cycle."""
        return await self._run(self._update_grow_cycle_sync, cycle_id, data)

    def _update_grow_cycle_sync(
        self, cycle_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {"name", "started_at", "ended_at", "status", "notes"}
        updates = {k: v for k, v in data.items() if k in allowed}
        if "name" in updates and not updates["name"]:
            updates.pop("name")
        if "status" in updates and updates["status"] not in (
            "active",
            "completed",
            "archived",
        ):
            updates.pop("status")
        if not updates:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT * FROM grow_cycles WHERE id = ?", (cycle_id,)
                ).fetchone()
                return _row_to_dict(row)
        updates["updated_at"] = utc_now_iso()
        set_clause = ", ".join(f"{k} = ?" for k in updates)
        with self._connect() as conn:
            conn.execute(
                f"UPDATE grow_cycles SET {set_clause} WHERE id = ?",
                [*updates.values(), cycle_id],
            )
            row = conn.execute(
                "SELECT * FROM grow_cycles WHERE id = ?", (cycle_id,)
            ).fetchone()
            return _row_to_dict(row)

    async def async_delete_grow_cycle(self, cycle_id: str) -> bool:
        """Delete a grow cycle (plants/harvests stay intact with grow_cycle_id=NULL)."""
        return await self._run(self._delete_grow_cycle_sync, cycle_id)

    def _delete_grow_cycle_sync(self, cycle_id: str) -> bool:
        with self._connect() as conn:
            conn.execute(
                "UPDATE plants SET grow_cycle_id = NULL WHERE grow_cycle_id = ?",
                (cycle_id,),
            )
            cur = conn.execute("DELETE FROM grow_cycles WHERE id = ?", (cycle_id,))
            return cur.rowcount > 0

    # ------------------------------------------------------------------
    # Harvests & Curing Logs CRUD
    # ------------------------------------------------------------------
    async def async_upsert_harvest(
        self, plant_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Create or update a plant's harvest & yield record."""
        return await self._run(self._upsert_harvest_sync, plant_id, data)

    def _upsert_harvest_sync(
        self, plant_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        with self._connect() as conn:
            plant = conn.execute(
                "SELECT * FROM plants WHERE id = ?", (plant_id,)
            ).fetchone()
            if not plant:
                return None

            existing = conn.execute(
                "SELECT * FROM harvests WHERE plant_id = ?", (plant_id,)
            ).fetchone()
            now = utc_now_iso()

            rating = data.get("rating")
            if rating is not None and rating != "":
                rating = max(1, min(5, int(rating)))
            else:
                rating = None

            is_keeper = 1 if data.get("is_keeper") else 0
            dry_days = (
                int(data["dry_days"])
                if data.get("dry_days") not in (None, "")
                else None
            )
            grow_cycle_id = data.get("grow_cycle_id")
            if grow_cycle_id is None:
                grow_cycle_id = plant["grow_cycle_id"]

            if existing is None:
                harvest_id = data.get("id") or uuid.uuid4().hex[:12]
                record = {
                    "id": harvest_id,
                    "plant_id": plant_id,
                    "grow_cycle_id": grow_cycle_id or None,
                    "harvested_at": data.get("harvested_at") or now,
                    "wet_weight_g": data.get("wet_weight_g"),
                    "dry_weight_g": data.get("dry_weight_g"),
                    "trim_weight_g": data.get("trim_weight_g"),
                    "dry_days": dry_days,
                    "cure_start_at": data.get("cure_start_at") or None,
                    "cure_rh_pct": data.get("cure_rh_pct"),
                    "light_wattage_override": data.get("light_wattage_override"),
                    "aroma_notes": data.get("aroma_notes") or None,
                    "effect_notes": data.get("effect_notes") or None,
                    "rating": rating,
                    "is_keeper": is_keeper,
                    "notes": data.get("notes") or None,
                    "created_at": now,
                    "updated_at": now,
                }
                cols = ", ".join(record.keys())
                placeholders = ", ".join(["?"] * len(record))
                conn.execute(
                    f"INSERT INTO harvests ({cols}) VALUES ({placeholders})",
                    list(record.values()),
                )
            else:
                harvest_id = existing["id"]
                updates: dict[str, Any] = {
                    "grow_cycle_id": grow_cycle_id or None,
                    "harvested_at": data.get("harvested_at") or existing["harvested_at"],
                    "wet_weight_g": data.get("wet_weight_g"),
                    "dry_weight_g": data.get("dry_weight_g"),
                    "trim_weight_g": data.get("trim_weight_g"),
                    "dry_days": dry_days,
                    "cure_start_at": data.get("cure_start_at") or None,
                    "cure_rh_pct": data.get("cure_rh_pct"),
                    "light_wattage_override": data.get("light_wattage_override"),
                    "aroma_notes": data.get("aroma_notes") or None,
                    "effect_notes": data.get("effect_notes") or None,
                    "rating": rating,
                    "is_keeper": is_keeper,
                    "notes": data.get("notes") or None,
                    "updated_at": now,
                }
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE harvests SET {set_clause} WHERE id = ?",
                    [*updates.values(), harvest_id],
                )

            # Optional automatic stage transition when recording a harvest
            set_stage = data.get("set_plant_stage")
            if set_stage and set_stage in GROW_STAGES and plant["stage"] != set_stage:
                self._set_stage_in_conn(
                    conn,
                    plant_id,
                    set_stage,
                    notes="Harvest recorded",
                    changed_at=data.get("harvested_at") or now,
                )

            row = conn.execute(
                "SELECT * FROM harvests WHERE id = ?", (harvest_id,)
            ).fetchone()
            return dict(row)

    async def async_delete_harvest(self, harvest_id: str) -> bool:
        """Delete a harvest record and its curing logs."""
        return await self._run(self._delete_harvest_sync, harvest_id)

    def _delete_harvest_sync(self, harvest_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM harvests WHERE id = ?", (harvest_id,))
            return cur.rowcount > 0

    async def async_add_curing_log(
        self, harvest_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Log a curing jar RH/burp check and sync latest cure_rh_pct onto harvest."""
        return await self._run(self._add_curing_log_sync, harvest_id, data)

    def _add_curing_log_sync(
        self, harvest_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        with self._connect() as conn:
            harvest = conn.execute(
                "SELECT id FROM harvests WHERE id = ?", (harvest_id,)
            ).fetchone()
            if not harvest:
                return None

            clog_id = uuid.uuid4().hex[:12]
            now = utc_now_iso()
            logged_at = data.get("logged_at") or now
            jar_rh = data.get("jar_rh_pct")
            jar_temp = data.get("jar_temp_c")
            burped = 1 if data.get("burped", True) else 0
            conn.execute(
                """
                INSERT INTO curing_logs (
                    id, harvest_id, logged_at, jar_rh_pct, jar_temp_c, burped, notes, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    clog_id,
                    harvest_id,
                    logged_at,
                    jar_rh,
                    jar_temp,
                    burped,
                    data.get("notes") or None,
                    now,
                ),
            )
            if jar_rh is not None:
                conn.execute(
                    "UPDATE harvests SET cure_rh_pct = ?, updated_at = ? WHERE id = ?",
                    (jar_rh, now, harvest_id),
                )
            row = conn.execute(
                "SELECT * FROM curing_logs WHERE id = ?", (clog_id,)
            ).fetchone()
            return dict(row)

    async def async_delete_curing_log(self, curing_log_id: str) -> bool:
        """Delete a curing jar log entry."""
        return await self._run(self._delete_curing_log_sync, curing_log_id)

    def _delete_curing_log_sync(self, curing_log_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM curing_logs WHERE id = ?", (curing_log_id,)
            )
            return cur.rowcount > 0

    async def async_get_plant_report_data(
        self, plant_id: str
    ) -> dict[str, Any] | None:
        """Collect complete plant history, logs, harvest, and curing logs for export."""
        return await self._run(self._get_plant_report_data_sync, plant_id)

    def _get_plant_report_data_sync(self, plant_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            plant = conn.execute(
                "SELECT * FROM plants WHERE id = ?", (plant_id,)
            ).fetchone()
            if not plant:
                return None
            plant_dict = dict(plant)
            env = None
            if plant_dict.get("environment_id"):
                env = _row_to_dict(
                    conn.execute(
                        "SELECT * FROM environments WHERE id = ?",
                        (plant_dict["environment_id"],),
                    ).fetchone()
                )
            cycle = None
            if plant_dict.get("grow_cycle_id"):
                cycle = _row_to_dict(
                    conn.execute(
                        "SELECT * FROM grow_cycles WHERE id = ?",
                        (plant_dict["grow_cycle_id"],),
                    ).fetchone()
                )
            stage_history = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM stage_history WHERE plant_id = ? ORDER BY started_at ASC",
                    (plant_id,),
                ).fetchall()
            ]
            logs = [
                _deserialize_log(r)
                for r in conn.execute(
                    "SELECT * FROM logs WHERE plant_id = ? ORDER BY logged_at ASC",
                    (plant_id,),
                ).fetchall()
            ]
            harvest_row = conn.execute(
                "SELECT * FROM harvests WHERE plant_id = ?", (plant_id,)
            ).fetchone()
            harvest = dict(harvest_row) if harvest_row else None
            curing_logs = (
                [
                    dict(r)
                    for r in conn.execute(
                        "SELECT * FROM curing_logs WHERE harvest_id = ? ORDER BY logged_at ASC",
                        (harvest["id"],),
                    ).fetchall()
                ]
                if harvest
                else []
            )
            return {
                "plant": plant_dict,
                "environment": env,
                "grow_cycle": cycle,
                "stage_history": stage_history,
                "logs": logs,
                "harvest": harvest,
                "curing_logs": curing_logs,
            }

    # ------------------------------------------------------------------
    # Reminders & Schedules CRUD
    # ------------------------------------------------------------------
    async def async_list_reminders(
        self,
        status: str | None = None,
        plant_id: str | None = None,
    ) -> list[dict[str, Any]]:
        """List reminders with optional status or plant filter."""
        return await self._run(self._list_reminders_sync, status, plant_id)

    def _list_reminders_sync(
        self, status: str | None, plant_id: str | None
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if status:
            clauses.append("status = ?")
            params.append(status)
        if plant_id:
            clauses.append("plant_id = ?")
            params.append(plant_id)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._connect() as conn:
            rows = conn.execute(
                f"SELECT * FROM reminders {where} ORDER BY status ASC, due_at ASC",
                params,
            ).fetchall()
            return [dict(r) for r in rows]

    async def async_create_reminder(self, data: dict[str, Any]) -> dict[str, Any]:
        """Create a recurring or one-time grow reminder."""
        return await self._run(self._create_reminder_sync, data)

    def _create_reminder_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        rem_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        rec_raw = data.get("recurrence_days")
        rec_days = int(rec_raw) if rec_raw not in (None, "", 0, "0") else None
        if rec_days is not None and rec_days <= 0:
            rec_days = None

        status = data.get("status") or "active"
        if status not in ("active", "completed", "paused"):
            status = "active"

        record = {
            "id": rem_id,
            "plant_id": data.get("plant_id") or None,
            "environment_id": data.get("environment_id") or None,
            "title": (data.get("title") or "Grow Reminder").strip(),
            "action_type": data.get("action_type") or "water",
            "due_at": data.get("due_at") or now,
            "recurrence_days": rec_days,
            "moisture_threshold": (
                float(data["moisture_threshold"])
                if data.get("moisture_threshold") not in (None, "")
                else None
            ),
            "auto_log_on_complete": 1 if data.get("auto_log_on_complete", True) else 0,
            "preset_id": data.get("preset_id") or None,
            "notes": data.get("notes") or None,
            "status": status,
            "last_completed_at": None,
            "last_notified_at": None,
            "created_at": now,
            "updated_at": now,
        }
        with self._connect() as conn:
            if record["plant_id"] and not record["environment_id"]:
                prow = conn.execute(
                    "SELECT environment_id FROM plants WHERE id = ?",
                    (record["plant_id"],),
                ).fetchone()
                if prow:
                    record["environment_id"] = prow["environment_id"]
            cols = ", ".join(record.keys())
            placeholders = ", ".join(["?"] * len(record))
            conn.execute(
                f"INSERT INTO reminders ({cols}) VALUES ({placeholders})",
                list(record.values()),
            )
            row = conn.execute(
                "SELECT * FROM reminders WHERE id = ?", (rem_id,)
            ).fetchone()
            return dict(row)

    async def async_update_reminder(
        self, reminder_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update an existing reminder."""
        return await self._run(self._update_reminder_sync, reminder_id, data)

    def _update_reminder_sync(
        self, reminder_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {
            "plant_id",
            "environment_id",
            "title",
            "action_type",
            "due_at",
            "recurrence_days",
            "moisture_threshold",
            "auto_log_on_complete",
            "preset_id",
            "notes",
            "status",
        }
        updates: dict[str, Any] = {k: v for k, v in data.items() if k in allowed}
        if "title" in updates and not updates["title"]:
            updates.pop("title")
        if "due_at" in updates and not updates["due_at"]:
            updates.pop("due_at")
        if "recurrence_days" in updates:
            raw = updates["recurrence_days"]
            updates["recurrence_days"] = (
                int(raw) if raw not in (None, "", 0, "0") and int(raw) > 0 else None
            )
        if "moisture_threshold" in updates:
            raw = updates["moisture_threshold"]
            updates["moisture_threshold"] = (
                float(raw) if raw not in (None, "") else None
            )
        if "auto_log_on_complete" in updates:
            updates["auto_log_on_complete"] = (
                1 if updates["auto_log_on_complete"] else 0
            )
        if "status" in updates and updates["status"] not in (
            "active",
            "completed",
            "paused",
        ):
            updates.pop("status")
        if "due_at" in updates:
            updates["last_notified_at"] = None

        with self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM reminders WHERE id = ?", (reminder_id,)
            ).fetchone()
            if not existing:
                return None
            if updates:
                updates["updated_at"] = utc_now_iso()
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE reminders SET {set_clause} WHERE id = ?",
                    [*updates.values(), reminder_id],
                )
            row = conn.execute(
                "SELECT * FROM reminders WHERE id = ?", (reminder_id,)
            ).fetchone()
            return dict(row)

    async def async_complete_reminder(
        self,
        reminder_id: str,
        create_log: bool | None = None,
        now_iso: str | None = None,
    ) -> dict[str, Any] | None:
        """Complete a reminder, advancing recurrence if repeating & optionally auto-logging."""
        return await self._run(
            self._complete_reminder_sync, reminder_id, create_log, now_iso
        )

    def _complete_reminder_sync(
        self,
        reminder_id: str,
        create_log: bool | None,
        now_iso: str | None,
    ) -> dict[str, Any] | None:
        now_dt = parse_iso_datetime(now_iso) or datetime.now(UTC)
        now_str = now_dt.replace(microsecond=0).isoformat()

        with self._connect() as conn:
            rem = conn.execute(
                "SELECT * FROM reminders WHERE id = ?", (reminder_id,)
            ).fetchone()
            if not rem:
                return None

            should_log = (
                bool(create_log)
                if create_log is not None
                else bool(rem["auto_log_on_complete"])
            )
            created_log: dict[str, Any] | None = None
            if should_log and rem["action_type"] in LOG_TYPES:
                log_id = uuid.uuid4().hex[:12]
                nutrients_json = None
                ph = None
                ec = None
                ppm = None
                if rem["preset_id"]:
                    pr = conn.execute(
                        "SELECT * FROM nutrient_presets WHERE id = ?",
                        (rem["preset_id"],),
                    ).fetchone()
                    if pr:
                        nutrients_json = pr["nutrients_json"]
                        ph = pr["target_ph"]
                        ec = pr["target_ec"]
                        ppm = pr["target_ppm"]
                conn.execute(
                    """
                    INSERT INTO logs (
                        id, plant_id, environment_id, log_type, title, notes,
                        logged_at, ph, ec, ppm, nutrients_json, status, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)
                    """,
                    (
                        log_id,
                        rem["plant_id"],
                        rem["environment_id"],
                        rem["action_type"],
                        rem["title"],
                        rem["notes"] or "Completed from reminder",
                        now_str,
                        ph,
                        ec,
                        ppm,
                        nutrients_json,
                        now_str,
                    ),
                )
                lrow = conn.execute(
                    "SELECT * FROM logs WHERE id = ?", (log_id,)
                ).fetchone()
                created_log = _deserialize_log(lrow)

            rec_days = rem["recurrence_days"]
            if rec_days and int(rec_days) > 0:
                next_due = (
                    (now_dt + timedelta(days=int(rec_days)))
                    .replace(microsecond=0)
                    .isoformat()
                )
                conn.execute(
                    """
                    UPDATE reminders
                    SET due_at = ?, last_completed_at = ?, last_notified_at = NULL,
                        status = 'active', updated_at = ?
                    WHERE id = ?
                    """,
                    (next_due, now_str, now_str, reminder_id),
                )
            else:
                conn.execute(
                    """
                    UPDATE reminders
                    SET status = 'completed', last_completed_at = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (now_str, now_str, reminder_id),
                )

            updated = conn.execute(
                "SELECT * FROM reminders WHERE id = ?", (reminder_id,)
            ).fetchone()
            return {"reminder": dict(updated), "created_log": created_log}

    async def async_mark_reminders_notified(
        self, reminder_ids: list[str], now_iso: str | None = None
    ) -> None:
        """Record notification timestamp on due reminders to prevent duplicate events."""
        if not reminder_ids:
            return
        await self._run(self._mark_reminders_notified_sync, reminder_ids, now_iso)

    def _mark_reminders_notified_sync(
        self, reminder_ids: list[str], now_iso: str | None
    ) -> None:
        now_str = now_iso or utc_now_iso()
        with self._connect() as conn:
            conn.executemany(
                "UPDATE reminders SET last_notified_at = ? WHERE id = ?",
                [(now_str, rid) for rid in reminder_ids],
            )

    async def async_delete_reminder(self, reminder_id: str) -> bool:
        """Delete a reminder."""
        return await self._run(self._delete_reminder_sync, reminder_id)

    def _delete_reminder_sync(self, reminder_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM reminders WHERE id = ?", (reminder_id,))
            return cur.rowcount > 0

    # ------------------------------------------------------------------
    # Pollen Vault CRUD
    # ------------------------------------------------------------------
    async def async_list_pollen_batches(self) -> list[dict[str, Any]]:
        """List all stored pollen batches."""
        return await self._run(self._list_pollen_batches_sync)

    def _list_pollen_batches_sync(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM pollen_batches ORDER BY collected_at DESC, created_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    async def async_create_pollen_batch(self, data: dict[str, Any]) -> dict[str, Any]:
        """Create a pollen vault batch."""
        return await self._run(self._create_pollen_batch_sync, data)

    def _create_pollen_batch_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        batch_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        donor_plant_id = data.get("donor_plant_id") or None
        donor_strain = data.get("donor_strain") or None

        with self._connect() as conn:
            if donor_plant_id and not donor_strain:
                prow = conn.execute(
                    "SELECT strain, name FROM plants WHERE id = ?", (donor_plant_id,)
                ).fetchone()
                if prow:
                    donor_strain = prow["strain"] or prow["name"]

            record = {
                "id": batch_id,
                "name": (data.get("name") or "Pollen Batch").strip(),
                "donor_plant_id": donor_plant_id,
                "donor_strain": donor_strain,
                "donor_type": data.get("donor_type") or "male",
                "collected_at": data.get("collected_at") or now[:10],
                "storage_method": data.get("storage_method") or None,
                "storage_location": data.get("storage_location") or None,
                "viability": data.get("viability") or "high",
                "notes": data.get("notes") or None,
                "created_at": now,
                "updated_at": now,
            }
            cols = ", ".join(record.keys())
            placeholders = ", ".join(["?"] * len(record))
            conn.execute(
                f"INSERT INTO pollen_batches ({cols}) VALUES ({placeholders})",
                list(record.values()),
            )
            row = conn.execute(
                "SELECT * FROM pollen_batches WHERE id = ?", (batch_id,)
            ).fetchone()
            return dict(row)

    async def async_update_pollen_batch(
        self, batch_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update an existing pollen batch."""
        return await self._run(self._update_pollen_batch_sync, batch_id, data)

    def _update_pollen_batch_sync(
        self, batch_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {
            "name",
            "donor_plant_id",
            "donor_strain",
            "donor_type",
            "collected_at",
            "storage_method",
            "storage_location",
            "viability",
            "notes",
        }
        updates = {k: v for k, v in data.items() if k in allowed}
        if "name" in updates and not updates["name"]:
            updates.pop("name")
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM pollen_batches WHERE id = ?", (batch_id,)
            ).fetchone()
            if not existing:
                return None
            if updates:
                updates["updated_at"] = utc_now_iso()
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE pollen_batches SET {set_clause} WHERE id = ?",
                    [*updates.values(), batch_id],
                )
            row = conn.execute(
                "SELECT * FROM pollen_batches WHERE id = ?", (batch_id,)
            ).fetchone()
            return dict(row)

    async def async_delete_pollen_batch(self, batch_id: str) -> bool:
        """Delete a pollen vault batch."""
        return await self._run(self._delete_pollen_batch_sync, batch_id)

    def _delete_pollen_batch_sync(self, batch_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM pollen_batches WHERE id = ?", (batch_id,))
            return cur.rowcount > 0

    # ------------------------------------------------------------------
    # Breeding Crosses & Seed Harvesting (Auto-Mint to Seedbank)
    # ------------------------------------------------------------------
    async def async_list_breeding_crosses(self) -> list[dict[str, Any]]:
        """List all breeding crosses."""
        return await self._run(self._list_breeding_crosses_sync)

    def _list_breeding_crosses_sync(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM breeding_crosses ORDER BY pollination_date DESC, created_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    async def async_create_breeding_cross(self, data: dict[str, Any]) -> dict[str, Any]:
        """Create a breeding cross / pollination project."""
        return await self._run(self._create_breeding_cross_sync, data)

    def _create_breeding_cross_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        cross_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        poll_date = data.get("pollination_date") or now[:10]
        exp_maturity = data.get("expected_maturity_date") or calculate_seed_maturity_date(
            poll_date, weeks=6
        )

        record = {
            "id": cross_id,
            "name": (data.get("name") or "New Cross").strip(),
            "mother_plant_id": data.get("mother_plant_id") or None,
            "mother_name": data.get("mother_name") or None,
            "mother_cross_id": data.get("mother_cross_id") or None,
            "father_plant_id": data.get("father_plant_id") or None,
            "father_name": data.get("father_name") or None,
            "father_cross_id": data.get("father_cross_id") or None,
            "pollen_batch_id": data.get("pollen_batch_id") or None,
            "generation": data.get("generation") or "F1",
            "pollination_date": poll_date,
            "pollination_scope": data.get("pollination_scope") or "branch",
            "branch_tag": data.get("branch_tag") or None,
            "expected_maturity_date": exp_maturity,
            "seed_harvested_at": data.get("seed_harvested_at") or None,
            "seed_count": (
                int(data["seed_count"])
                if data.get("seed_count") not in (None, "")
                else None
            ),
            "minted_seed_batch_id": None,
            "status": data.get("status") or "pollinated",
            "goals": data.get("goals") or None,
            "notes": data.get("notes") or None,
            "created_at": now,
            "updated_at": now,
        }
        cols = ", ".join(record.keys())
        placeholders = ", ".join(["?"] * len(record))
        with self._connect() as conn:
            conn.execute(
                f"INSERT INTO breeding_crosses ({cols}) VALUES ({placeholders})",
                list(record.values()),
            )
            row = conn.execute(
                "SELECT * FROM breeding_crosses WHERE id = ?", (cross_id,)
            ).fetchone()
            return dict(row)

    async def async_update_breeding_cross(
        self, cross_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update an existing breeding cross."""
        return await self._run(self._update_breeding_cross_sync, cross_id, data)

    def _update_breeding_cross_sync(
        self, cross_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {
            "name",
            "mother_plant_id",
            "mother_name",
            "mother_cross_id",
            "father_plant_id",
            "father_name",
            "father_cross_id",
            "pollen_batch_id",
            "generation",
            "pollination_date",
            "pollination_scope",
            "branch_tag",
            "expected_maturity_date",
            "seed_harvested_at",
            "seed_count",
            "status",
            "goals",
            "notes",
        }
        updates: dict[str, Any] = {k: v for k, v in data.items() if k in allowed}
        if "name" in updates and not updates["name"]:
            updates.pop("name")
        if "seed_count" in updates:
            raw = updates["seed_count"]
            updates["seed_count"] = int(raw) if raw not in (None, "") else None
        if (
            "pollination_date" in updates
            and updates["pollination_date"]
            and "expected_maturity_date" not in updates
        ):
            updates["expected_maturity_date"] = calculate_seed_maturity_date(
                updates["pollination_date"], weeks=6
            )

        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM breeding_crosses WHERE id = ?", (cross_id,)
            ).fetchone()
            if not existing:
                return None
            if updates:
                updates["updated_at"] = utc_now_iso()
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE breeding_crosses SET {set_clause} WHERE id = ?",
                    [*updates.values(), cross_id],
                )
            row = conn.execute(
                "SELECT * FROM breeding_crosses WHERE id = ?", (cross_id,)
            ).fetchone()
            return dict(row)

    async def async_harvest_cross_seeds(
        self, cross_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Harvest mature seeds from a cross and auto-mint a Seedbank batch."""
        return await self._run(self._harvest_cross_seeds_sync, cross_id, data)

    def _harvest_cross_seeds_sync(
        self, cross_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        now = utc_now_iso()
        harvested_at = data.get("harvested_at") or now[:10]
        seed_count = (
            int(data["seed_count"]) if data.get("seed_count") not in (None, "") else 0
        )
        mint_seedbank = bool(data.get("mint_seedbank", True))

        with self._connect() as conn:
            cross = conn.execute(
                "SELECT * FROM breeding_crosses WHERE id = ?", (cross_id,)
            ).fetchone()
            if not cross:
                return None

            # Resolve human-readable parent names
            mother_label = cross["mother_name"]
            if not mother_label and cross["mother_plant_id"]:
                prow = conn.execute(
                    "SELECT name, strain FROM plants WHERE id = ?",
                    (cross["mother_plant_id"],),
                ).fetchone()
                if prow:
                    mother_label = prow["strain"] or prow["name"]
            if not mother_label and cross["mother_cross_id"]:
                crow = conn.execute(
                    "SELECT name FROM breeding_crosses WHERE id = ?",
                    (cross["mother_cross_id"],),
                ).fetchone()
                if crow:
                    mother_label = crow["name"]

            father_label = cross["father_name"]
            pollen_donor_type = None
            if cross["pollen_batch_id"]:
                pb = conn.execute(
                    "SELECT name, donor_strain, donor_type FROM pollen_batches WHERE id = ?",
                    (cross["pollen_batch_id"],),
                ).fetchone()
                if pb:
                    pollen_donor_type = pb["donor_type"]
                    father_label = father_label or pb["donor_strain"] or pb["name"]
            if not father_label and cross["father_plant_id"]:
                prow = conn.execute(
                    "SELECT name, strain FROM plants WHERE id = ?",
                    (cross["father_plant_id"],),
                ).fetchone()
                if prow:
                    father_label = prow["strain"] or prow["name"]
            if not father_label and cross["father_cross_id"]:
                crow = conn.execute(
                    "SELECT name FROM breeding_crosses WHERE id = ?",
                    (cross["father_cross_id"],),
                ).fetchone()
                if crow:
                    father_label = crow["name"]

            inferred_seed_type = data.get("seed_type")
            if not inferred_seed_type:
                if cross["generation"] == "S1" or pollen_donor_type in (
                    "reversed_sts",
                    "reversed_cs",
                ):
                    inferred_seed_type = "feminized"
                else:
                    inferred_seed_type = "regular"

            lineage = f"{mother_label or 'Unknown'} × {father_label or 'Unknown'} ({cross['generation']})"

            seed_batch: dict[str, Any] | None = None
            batch_id = cross["minted_seed_batch_id"]
            if mint_seedbank:
                if batch_id:
                    conn.execute(
                        """
                        UPDATE seed_batches
                        SET seed_count = ?, seed_type = ?, harvested_at = ?,
                            storage_location = COALESCE(?, storage_location),
                            notes = COALESCE(?, notes), updated_at = ?
                        WHERE id = ?
                        """,
                        (
                            seed_count,
                            inferred_seed_type,
                            harvested_at,
                            data.get("storage_location") or None,
                            data.get("notes") or None,
                            now,
                            batch_id,
                        ),
                    )
                else:
                    batch_id = uuid.uuid4().hex[:12]
                    batch_record = {
                        "id": batch_id,
                        "name": (data.get("batch_name") or cross["name"]).strip(),
                        "breeder": data.get("breeder") or "Homebred (iGro)",
                        "generation": cross["generation"],
                        "seed_type": inferred_seed_type,
                        "pack_size": seed_count,
                        "seed_count": seed_count,
                        "breeding_cross_id": cross_id,
                        "mother_name": mother_label,
                        "father_name": father_label,
                        "lineage_summary": lineage,
                        "harvested_at": harvested_at,
                        "storage_location": data.get("storage_location") or None,
                        "notes": data.get("notes") or cross["notes"],
                        "created_at": now,
                        "updated_at": now,
                    }
                    bcols = ", ".join(batch_record.keys())
                    bph = ", ".join(["?"] * len(batch_record))
                    conn.execute(
                        f"INSERT INTO seed_batches ({bcols}) VALUES ({bph})",
                        list(batch_record.values()),
                    )
                srow = conn.execute(
                    "SELECT * FROM seed_batches WHERE id = ?", (batch_id,)
                ).fetchone()
                seed_batch = dict(srow) if srow else None

            conn.execute(
                """
                UPDATE breeding_crosses
                SET status = 'harvested', seed_harvested_at = ?, seed_count = ?,
                    minted_seed_batch_id = ?, updated_at = ?
                WHERE id = ?
                """,
                (harvested_at, seed_count, batch_id if mint_seedbank else cross["minted_seed_batch_id"], now, cross_id),
            )
            updated_cross = conn.execute(
                "SELECT * FROM breeding_crosses WHERE id = ?", (cross_id,)
            ).fetchone()
            return {"cross": dict(updated_cross), "seed_batch": seed_batch}

    async def async_delete_breeding_cross(self, cross_id: str) -> bool:
        """Delete a breeding cross."""
        return await self._run(self._delete_breeding_cross_sync, cross_id)

    def _delete_breeding_cross_sync(self, cross_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM breeding_crosses WHERE id = ?", (cross_id,))
            return cur.rowcount > 0

    async def async_list_seed_batches(self) -> list[dict[str, Any]]:
        """List seedbank packs / minted seed batches."""
        return await self._run(self._list_seed_batches_sync)

    def _list_seed_batches_sync(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM seed_batches ORDER BY created_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    async def async_create_seed_batch(self, data: dict[str, Any]) -> dict[str, Any]:
        """Add a seed pack to the Seedbank / Genetics Vault."""
        return await self._run(self._create_seed_batch_sync, data)

    def _create_seed_batch_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        batch_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        pack_raw = data.get("pack_size")
        count_raw = data.get("seed_count")
        pack_size = (
            int(pack_raw)
            if pack_raw not in (None, "")
            else (int(count_raw) if count_raw not in (None, "") else 0)
        )
        seed_count = (
            int(count_raw) if count_raw not in (None, "") else pack_size
        )
        record = {
            "id": batch_id,
            "name": (data.get("name") or "Seed Pack").strip(),
            "breeder": data.get("breeder") or None,
            "generation": data.get("generation") or None,
            "seed_type": data.get("seed_type") or "feminized",
            "pack_size": pack_size,
            "seed_count": max(0, seed_count),
            "expected_flower_days": (
                int(data["expected_flower_days"])
                if data.get("expected_flower_days") not in (None, "")
                else None
            ),
            "germinated_attempted": max(0, int(data.get("germinated_attempted") or 0)),
            "germinated_succeeded": max(0, int(data.get("germinated_succeeded") or 0)),
            "purchased_at": data.get("purchased_at") or None,
            "breeding_cross_id": data.get("breeding_cross_id") or None,
            "mother_name": data.get("mother_name") or None,
            "father_name": data.get("father_name") or None,
            "lineage_summary": data.get("lineage_summary") or None,
            "harvested_at": data.get("harvested_at") or None,
            "storage_location": data.get("storage_location") or None,
            "notes": data.get("notes") or None,
            "created_at": now,
            "updated_at": now,
        }
        cols = ", ".join(record.keys())
        ph = ", ".join(["?"] * len(record))
        with self._connect() as conn:
            conn.execute(
                f"INSERT INTO seed_batches ({cols}) VALUES ({ph})",
                list(record.values()),
            )
            row = conn.execute(
                "SELECT * FROM seed_batches WHERE id = ?", (batch_id,)
            ).fetchone()
            return dict(row)

    async def async_update_seed_batch(
        self, batch_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update a seedbank pack."""
        return await self._run(self._update_seed_batch_sync, batch_id, data)

    def _update_seed_batch_sync(
        self, batch_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {
            "name",
            "breeder",
            "generation",
            "seed_type",
            "pack_size",
            "seed_count",
            "expected_flower_days",
            "germinated_attempted",
            "germinated_succeeded",
            "purchased_at",
            "mother_name",
            "father_name",
            "lineage_summary",
            "storage_location",
            "notes",
        }
        updates: dict[str, Any] = {k: v for k, v in data.items() if k in allowed}
        if "name" in updates and not updates["name"]:
            updates.pop("name")
        for intf in ("pack_size", "expected_flower_days"):
            if intf in updates:
                updates[intf] = (
                    max(0, int(updates[intf]))
                    if updates[intf] not in (None, "")
                    else None
                )
        for non_null_int in ("seed_count", "germinated_attempted", "germinated_succeeded"):
            if non_null_int in updates:
                updates[non_null_int] = (
                    max(0, int(updates[non_null_int]))
                    if updates[non_null_int] not in (None, "")
                    else 0
                )
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM seed_batches WHERE id = ?", (batch_id,)
            ).fetchone()
            if not existing:
                return None
            if updates:
                updates["updated_at"] = utc_now_iso()
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE seed_batches SET {set_clause} WHERE id = ?",
                    [*updates.values(), batch_id],
                )
            row = conn.execute(
                "SELECT * FROM seed_batches WHERE id = ?", (batch_id,)
            ).fetchone()
            return dict(row)

    async def async_pop_seeds(
        self, batch_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Decrement seed pack stock, record germination stats & spawn linked plants."""
        return await self._run(self._pop_seeds_sync, batch_id, data)

    def _pop_seeds_sync(
        self, batch_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        now = utc_now_iso()
        seeds_popped = max(1, int(data.get("seeds_popped") or 1))
        sprouted_raw = data.get("sprouted_count")
        sprouted = (
            max(0, min(int(sprouted_raw), seeds_popped))
            if sprouted_raw not in (None, "")
            else seeds_popped
        )
        create_plants = bool(data.get("create_plants", True))

        with self._connect() as conn:
            batch = conn.execute(
                "SELECT * FROM seed_batches WHERE id = ?", (batch_id,)
            ).fetchone()
            if not batch:
                return None
            new_count = max(0, int(batch["seed_count"] or 0) - seeds_popped)
            new_att = int(batch["germinated_attempted"] or 0) + seeds_popped
            new_succ = int(batch["germinated_succeeded"] or 0) + sprouted
            conn.execute(
                """
                UPDATE seed_batches
                SET seed_count = ?, germinated_attempted = ?, germinated_succeeded = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (new_count, new_att, new_succ, now, batch_id),
            )
            updated_batch = dict(
                conn.execute(
                    "SELECT * FROM seed_batches WHERE id = ?", (batch_id,)
                ).fetchone()
            )

        created_plants: list[dict[str, Any]] = []
        if create_plants and sprouted > 0:
            prefix = (data.get("name_prefix") or updated_batch["name"]).strip()
            plant_type = (
                "autoflower"
                if (updated_batch.get("seed_type") or "").lower() == "autoflower"
                else "photoperiod"
            )
            started_at = data.get("started_at") or now[:10]
            for idx in range(1, sprouted + 1):
                pname = f"{prefix} #{idx}" if sprouted > 1 else prefix
                created_plants.append(
                    self._create_plant_sync(
                        {
                            "name": pname,
                            "strain": updated_batch["name"],
                            "breeder": updated_batch.get("breeder"),
                            "plant_type": plant_type,
                            "medium": data.get("medium") or "soil",
                            "pot_size": data.get("pot_size") or None,
                            "environment_id": data.get("environment_id") or None,
                            "grow_cycle_id": data.get("grow_cycle_id") or None,
                            "breeding_cross_id": updated_batch.get("breeding_cross_id"),
                            "seed_batch_id": batch_id,
                            "expected_flower_days": updated_batch.get(
                                "expected_flower_days"
                            ),
                            "stage": data.get("stage") or STAGE_GERMINATION,
                            "started_at": started_at,
                            "notes": data.get("notes")
                            or (
                                f"Popped from {updated_batch['name']}"
                                + (
                                    f" ({updated_batch['lineage_summary']})"
                                    if updated_batch.get("lineage_summary")
                                    else ""
                                )
                            ),
                        }
                    )
                )

        return {"seed_batch": updated_batch, "plants": created_plants}

    async def async_take_clones(
        self, mother_plant_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Flag mother plant and spawn G1/G2/... linked clone child plants."""
        return await self._run(self._take_clones_sync, mother_plant_id, data)

    def _take_clones_sync(
        self, mother_plant_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        now = utc_now_iso()
        cut_count = max(1, min(int(data.get("count") or 1), 50))
        with self._connect() as conn:
            mother = conn.execute(
                "SELECT * FROM plants WHERE id = ?", (mother_plant_id,)
            ).fetchone()
            if not mother:
                return None
            if not mother["is_mother"]:
                conn.execute(
                    "UPDATE plants SET is_mother = 1, updated_at = ? WHERE id = ?",
                    (now, mother_plant_id),
                )
            mother_dict = dict(
                conn.execute(
                    "SELECT * FROM plants WHERE id = ?", (mother_plant_id,)
                ).fetchone()
            )
            existing_cuts = conn.execute(
                "SELECT COUNT(*) FROM plants WHERE mother_plant_id = ?",
                (mother_plant_id,),
            ).fetchone()[0]

        next_gen = int(mother_dict.get("clone_generation") or 0) + 1
        prefix = (data.get("name_prefix") or f"{mother_dict['name']} Cut").strip()
        cut_date = data.get("cut_date") or now[:10]
        medium = data.get("medium") or "rockwool"
        clones: list[dict[str, Any]] = []
        for i in range(1, cut_count + 1):
            num = existing_cuts + i
            clones.append(
                self._create_plant_sync(
                    {
                        "name": f"{prefix} #{num}",
                        "strain": mother_dict.get("strain") or mother_dict["name"],
                        "breeder": mother_dict.get("breeder"),
                        "plant_type": "clone",
                        "medium": medium,
                        "pot_size": data.get("pot_size") or None,
                        "environment_id": data.get("environment_id")
                        or mother_dict.get("environment_id"),
                        "grow_cycle_id": data.get("grow_cycle_id") or None,
                        "breeding_cross_id": mother_dict.get("breeding_cross_id"),
                        "seed_batch_id": mother_dict.get("seed_batch_id"),
                        "mother_plant_id": mother_plant_id,
                        "clone_generation": next_gen,
                        "rooting_days": (
                            int(data["rooting_days"])
                            if data.get("rooting_days") not in (None, "")
                            else None
                        ),
                        "clone_rooted": (
                            bool(data["clone_rooted"])
                            if data.get("clone_rooted") not in (None, "")
                            else (True if data.get("rooting_days") not in (None, "") else None)
                        ),
                        "expected_flower_days": mother_dict.get("expected_flower_days"),
                        "stage": data.get("stage") or "seedling",
                        "started_at": cut_date,
                        "notes": data.get("notes")
                        or f"G{next_gen} clone taken from {mother_dict['name']}",
                    }
                )
            )

        return {"mother": mother_dict, "clones": clones}

    async def async_delete_seed_batch(self, batch_id: str) -> bool:
        """Delete a seed batch."""
        return await self._run(self._delete_seed_batch_sync, batch_id)

    def _delete_seed_batch_sync(self, batch_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM seed_batches WHERE id = ?", (batch_id,))
            return cur.rowcount > 0

    # ------------------------------------------------------------------
    # Pheno-Hunts & Sibling Phenotype Scorecards CRUD
    # ------------------------------------------------------------------
    async def async_list_pheno_hunts(self) -> list[dict[str, Any]]:
        """List all pheno hunts."""
        return await self._run(self._list_pheno_hunts_sync)

    def _list_pheno_hunts_sync(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM pheno_hunts ORDER BY started_at DESC, created_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    async def async_create_pheno_hunt(self, data: dict[str, Any]) -> dict[str, Any]:
        """Create a pheno-hunt session."""
        return await self._run(self._create_pheno_hunt_sync, data)

    def _create_pheno_hunt_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        hunt_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        cross_id = data.get("breeding_cross_id") or None
        strain = data.get("strain") or None

        with self._connect() as conn:
            if cross_id and not strain:
                crow = conn.execute(
                    "SELECT name FROM breeding_crosses WHERE id = ?", (cross_id,)
                ).fetchone()
                if crow:
                    strain = crow["name"]

            record = {
                "id": hunt_id,
                "name": (data.get("name") or "Pheno Hunt").strip(),
                "breeding_cross_id": cross_id,
                "seed_batch_id": data.get("seed_batch_id") or None,
                "strain": strain,
                "breeder": data.get("breeder") or None,
                "started_at": data.get("started_at") or now[:10],
                "status": data.get("status") or "active",
                "selection_goals": data.get("selection_goals") or None,
                "notes": data.get("notes") or None,
                "created_at": now,
                "updated_at": now,
            }
            cols = ", ".join(record.keys())
            placeholders = ", ".join(["?"] * len(record))
            conn.execute(
                f"INSERT INTO pheno_hunts ({cols}) VALUES ({placeholders})",
                list(record.values()),
            )
            row = conn.execute(
                "SELECT * FROM pheno_hunts WHERE id = ?", (hunt_id,)
            ).fetchone()
            return dict(row)

    async def async_update_pheno_hunt(
        self, hunt_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update a pheno-hunt session."""
        return await self._run(self._update_pheno_hunt_sync, hunt_id, data)

    def _update_pheno_hunt_sync(
        self, hunt_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {
            "name",
            "breeding_cross_id",
            "seed_batch_id",
            "strain",
            "breeder",
            "started_at",
            "status",
            "selection_goals",
            "notes",
        }
        updates = {k: v for k, v in data.items() if k in allowed}
        if "name" in updates and not updates["name"]:
            updates.pop("name")
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM pheno_hunts WHERE id = ?", (hunt_id,)
            ).fetchone()
            if not existing:
                return None
            if updates:
                updates["updated_at"] = utc_now_iso()
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE pheno_hunts SET {set_clause} WHERE id = ?",
                    [*updates.values(), hunt_id],
                )
            row = conn.execute(
                "SELECT * FROM pheno_hunts WHERE id = ?", (hunt_id,)
            ).fetchone()
            return dict(row)

    async def async_delete_pheno_hunt(self, hunt_id: str) -> bool:
        """Delete a pheno hunt and its sibling scores."""
        return await self._run(self._delete_pheno_hunt_sync, hunt_id)

    def _delete_pheno_hunt_sync(self, hunt_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM pheno_hunts WHERE id = ?", (hunt_id,))
            return cur.rowcount > 0

    async def async_upsert_pheno_score(
        self, pheno_hunt_id: str, plant_id: str, data: dict[str, Any]
    ) -> dict[str, Any]:
        """Create or update a phenotype trait scorecard for a sibling plant."""
        return await self._run(
            self._upsert_pheno_score_sync, pheno_hunt_id, plant_id, data
        )

    def _upsert_pheno_score_sync(
        self, pheno_hunt_id: str, plant_id: str, data: dict[str, Any]
    ) -> dict[str, Any]:
        now = utc_now_iso()

        def _int_or_none(val: Any) -> int | None:
            return int(val) if val not in (None, "") else None

        def _float_or_none(val: Any) -> float | None:
            return float(val) if val not in (None, "") else None

        status = data.get("status") or "evaluating"
        if status not in ("evaluating", "keeper", "breeder", "cull"):
            status = "evaluating"

        with self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM pheno_scores WHERE pheno_hunt_id = ? AND plant_id = ?",
                (pheno_hunt_id, plant_id),
            ).fetchone()
            if existing:
                score_id = existing["id"]
                conn.execute(
                    """
                    UPDATE pheno_scores
                    SET pheno_code = ?, status = ?, vigor = ?, stretch_factor = ?,
                        internode_spacing = ?, resin_density = ?, pest_mold_resistance = ?,
                        aroma_score = ?, terpene_notes = ?, flower_days = ?, yield_g = ?,
                        notes = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        data.get("pheno_code") or existing["pheno_code"],
                        status,
                        _int_or_none(data.get("vigor")),
                        _float_or_none(data.get("stretch_factor")),
                        data.get("internode_spacing") or None,
                        _int_or_none(data.get("resin_density")),
                        _int_or_none(data.get("pest_mold_resistance")),
                        _int_or_none(data.get("aroma_score")),
                        data.get("terpene_notes") or None,
                        _int_or_none(data.get("flower_days")),
                        _float_or_none(data.get("yield_g")),
                        data.get("notes") or None,
                        now,
                        score_id,
                    ),
                )
            else:
                score_id = data.get("id") or uuid.uuid4().hex[:12]
                count = conn.execute(
                    "SELECT COUNT(*) FROM pheno_scores WHERE pheno_hunt_id = ?",
                    (pheno_hunt_id,),
                ).fetchone()[0]
                record = {
                    "id": score_id,
                    "pheno_hunt_id": pheno_hunt_id,
                    "plant_id": plant_id,
                    "pheno_code": data.get("pheno_code") or f"#{count + 1}",
                    "status": status,
                    "vigor": _int_or_none(data.get("vigor")),
                    "stretch_factor": _float_or_none(data.get("stretch_factor")),
                    "internode_spacing": data.get("internode_spacing") or None,
                    "resin_density": _int_or_none(data.get("resin_density")),
                    "pest_mold_resistance": _int_or_none(
                        data.get("pest_mold_resistance")
                    ),
                    "aroma_score": _int_or_none(data.get("aroma_score")),
                    "terpene_notes": data.get("terpene_notes") or None,
                    "flower_days": _int_or_none(data.get("flower_days")),
                    "yield_g": _float_or_none(data.get("yield_g")),
                    "notes": data.get("notes") or None,
                    "created_at": now,
                    "updated_at": now,
                }
                cols = ", ".join(record.keys())
                placeholders = ", ".join(["?"] * len(record))
                conn.execute(
                    f"INSERT INTO pheno_scores ({cols}) VALUES ({placeholders})",
                    list(record.values()),
                )
            row = conn.execute(
                "SELECT * FROM pheno_scores WHERE id = ?", (score_id,)
            ).fetchone()
            return dict(row)

    async def async_delete_pheno_score(self, score_id: str) -> bool:
        """Remove a plant's scorecard from a pheno hunt."""
        return await self._run(self._delete_pheno_score_sync, score_id)

    def _delete_pheno_score_sync(self, score_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM pheno_scores WHERE id = ?", (score_id,))
            return cur.rowcount > 0

    # ------------------------------------------------------------------
    # Reservoirs, Dosing Channels & Dosing Runs CRUD (Issue #11)
    # ------------------------------------------------------------------
    async def async_create_reservoir(self, data: dict[str, Any]) -> dict[str, Any]:
        """Create a managed nutrient reservoir."""
        return await self._run(self._create_reservoir_sync, data)

    def _create_reservoir_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        res_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        record = {
            "id": res_id,
            "name": (data.get("name") or "Nutrient Reservoir").strip(),
            "environment_id": data.get("environment_id") or None,
            "capacity_l": float(data.get("capacity_l") or 40.0),
            "current_volume_l": (
                float(data["current_volume_l"])
                if data.get("current_volume_l") not in (None, "")
                else None
            ),
            "ec_entity_id": data.get("ec_entity_id") or None,
            "ph_entity_id": data.get("ph_entity_id") or None,
            "water_temp_entity_id": data.get("water_temp_entity_id") or None,
            "level_entity_id": data.get("level_entity_id") or None,
            "low_level_entity_id": data.get("low_level_entity_id") or None,
            "leak_entity_id": data.get("leak_entity_id") or None,
            "ro_fill_entity_id": data.get("ro_fill_entity_id") or None,
            "circ_pump_entity_id": data.get("circ_pump_entity_id") or None,
            "master_feed_pump_entity_id": data.get("master_feed_pump_entity_id") or None,
            "target_ec": (
                float(data["target_ec"])
                if data.get("target_ec") not in (None, "")
                else None
            ),
            "target_ph": (
                float(data["target_ph"])
                if data.get("target_ph") not in (None, "")
                else None
            ),
            "ec_tolerance": float(data.get("ec_tolerance") or 0.1),
            "ph_tolerance": float(data.get("ph_tolerance") or 0.15),
            "auto_trim_enabled": 1 if data.get("auto_trim_enabled") else 0,
            "auto_ro_topoff": 1 if data.get("auto_ro_topoff") else 0,
            "settle_delay_s": int(data.get("settle_delay_s") or 180),
            "ph_min_bound": float(data.get("ph_min_bound") or 3.5),
            "ph_max_bound": float(data.get("ph_max_bound") or 9.5),
            "ec_max_bound": float(data.get("ec_max_bound") or 5.0),
            "status": data.get("status") or "idle",
            "last_error": None,
            "last_mixed_at": None,
            "last_preset_id": data.get("last_preset_id") or None,
            "notes": data.get("notes") or None,
            "created_at": now,
            "updated_at": now,
        }
        cols = ", ".join(record.keys())
        ph = ", ".join(["?"] * len(record))
        with self._connect() as conn:
            conn.execute(
                f"INSERT INTO reservoirs ({cols}) VALUES ({ph})",
                list(record.values()),
            )
            row = conn.execute(
                "SELECT * FROM reservoirs WHERE id = ?", (res_id,)
            ).fetchone()
            return dict(row)

    async def async_update_reservoir(
        self, reservoir_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update a reservoir configuration or status."""
        return await self._run(self._update_reservoir_sync, reservoir_id, data)

    def _update_reservoir_sync(
        self, reservoir_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {
            "name",
            "environment_id",
            "capacity_l",
            "current_volume_l",
            "ec_entity_id",
            "ph_entity_id",
            "water_temp_entity_id",
            "level_entity_id",
            "low_level_entity_id",
            "leak_entity_id",
            "ro_fill_entity_id",
            "circ_pump_entity_id",
            "master_feed_pump_entity_id",
            "target_ec",
            "target_ph",
            "ec_tolerance",
            "ph_tolerance",
            "auto_trim_enabled",
            "auto_ro_topoff",
            "settle_delay_s",
            "ph_min_bound",
            "ph_max_bound",
            "ec_max_bound",
            "status",
            "last_error",
            "last_mixed_at",
            "last_preset_id",
            "notes",
        }
        updates: dict[str, Any] = {k: v for k, v in data.items() if k in allowed}
        if "name" in updates and not updates["name"]:
            updates.pop("name")
        if "last_preset_id" in updates and updates["last_preset_id"] == "":
            updates["last_preset_id"] = None
        for bf in ("auto_trim_enabled", "auto_ro_topoff"):
            if bf in updates:
                updates[bf] = 1 if updates[bf] else 0
        for ff in (
            "capacity_l",
            "current_volume_l",
            "target_ec",
            "target_ph",
            "ec_tolerance",
            "ph_tolerance",
            "ph_min_bound",
            "ph_max_bound",
            "ec_max_bound",
        ):
            if ff in updates:
                updates[ff] = (
                    float(updates[ff]) if updates[ff] not in (None, "") else None
                )
        if "settle_delay_s" in updates and updates["settle_delay_s"] not in (None, ""):
            updates["settle_delay_s"] = int(updates["settle_delay_s"])

        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM reservoirs WHERE id = ?", (reservoir_id,)
            ).fetchone()
            if not existing:
                return None
            if updates:
                updates["updated_at"] = utc_now_iso()
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE reservoirs SET {set_clause} WHERE id = ?",
                    [*updates.values(), reservoir_id],
                )
            row = conn.execute(
                "SELECT * FROM reservoirs WHERE id = ?", (reservoir_id,)
            ).fetchone()
            return dict(row)

    async def async_delete_reservoir(self, reservoir_id: str) -> bool:
        """Delete a reservoir and its dosing channels."""
        return await self._run(self._delete_reservoir_sync, reservoir_id)

    def _delete_reservoir_sync(self, reservoir_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM reservoirs WHERE id = ?", (reservoir_id,))
            return cur.rowcount > 0

    async def async_create_dosing_channel(
        self, data: dict[str, Any]
    ) -> dict[str, Any]:
        """Create a peristaltic dosing pump channel."""
        return await self._run(self._create_dosing_channel_sync, data)

    def _create_dosing_channel_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        ch_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        role = data.get("role") or "additive"
        default_orders = {
            "silica": 10,
            "cal_mag": 20,
            "base_a": 30,
            "base_b": 40,
            "bloom_pk": 50,
            "additive": 60,
            "ph_down": 90,
            "ph_up": 95,
        }
        cap = float(data.get("bottle_capacity_ml") or 1000.0)
        rem = (
            float(data["bottle_remaining_ml"])
            if data.get("bottle_remaining_ml") not in (None, "")
            else cap
        )
        record = {
            "id": ch_id,
            "reservoir_id": data["reservoir_id"],
            "name": (data.get("name") or "Dosing Channel").strip(),
            "role": role,
            "nutrient_name": data.get("nutrient_name") or data.get("name") or None,
            "entity_id": data.get("entity_id") or None,
            "control_type": data.get("control_type") or "switch",
            "esphome_service": data.get("esphome_service") or None,
            "flow_rate_ml_s": max(0.05, float(data.get("flow_rate_ml_s") or 1.0)),
            "mix_order": (
                int(data["mix_order"])
                if data.get("mix_order") not in (None, "")
                else default_orders.get(role, 60)
            ),
            "stir_delay_s": int(data.get("stir_delay_s") or 30),
            "bottle_capacity_ml": cap,
            "bottle_remaining_ml": rem,
            "low_bottle_alert_ml": float(data.get("low_bottle_alert_ml") or 100.0),
            "max_dose_per_cycle_ml": float(data.get("max_dose_per_cycle_ml") or 50.0),
            "max_daily_dose_ml": float(data.get("max_daily_dose_ml") or 200.0),
            "enabled": 1 if data.get("enabled", True) else 0,
            "notes": data.get("notes") or None,
            "created_at": now,
            "updated_at": now,
        }
        cols = ", ".join(record.keys())
        ph = ", ".join(["?"] * len(record))
        with self._connect() as conn:
            conn.execute(
                f"INSERT INTO dosing_channels ({cols}) VALUES ({ph})",
                list(record.values()),
            )
            row = conn.execute(
                "SELECT * FROM dosing_channels WHERE id = ?", (ch_id,)
            ).fetchone()
            return dict(row)

    async def async_update_dosing_channel(
        self, channel_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update a dosing pump channel."""
        return await self._run(self._update_dosing_channel_sync, channel_id, data)

    def _update_dosing_channel_sync(
        self, channel_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {
            "name",
            "role",
            "nutrient_name",
            "entity_id",
            "control_type",
            "esphome_service",
            "flow_rate_ml_s",
            "mix_order",
            "stir_delay_s",
            "bottle_capacity_ml",
            "bottle_remaining_ml",
            "low_bottle_alert_ml",
            "max_dose_per_cycle_ml",
            "max_daily_dose_ml",
            "enabled",
            "notes",
        }
        updates: dict[str, Any] = {k: v for k, v in data.items() if k in allowed}
        if "name" in updates and not updates["name"]:
            updates.pop("name")
        if "enabled" in updates:
            updates["enabled"] = 1 if updates["enabled"] else 0
        for ff in (
            "flow_rate_ml_s",
            "bottle_capacity_ml",
            "bottle_remaining_ml",
            "low_bottle_alert_ml",
            "max_dose_per_cycle_ml",
            "max_daily_dose_ml",
        ):
            if ff in updates and updates[ff] not in (None, ""):
                updates[ff] = float(updates[ff])
        for intf in ("mix_order", "stir_delay_s"):
            if intf in updates and updates[intf] not in (None, ""):
                updates[intf] = int(updates[intf])

        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM dosing_channels WHERE id = ?", (channel_id,)
            ).fetchone()
            if not existing:
                return None
            if updates:
                updates["updated_at"] = utc_now_iso()
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE dosing_channels SET {set_clause} WHERE id = ?",
                    [*updates.values(), channel_id],
                )
            row = conn.execute(
                "SELECT * FROM dosing_channels WHERE id = ?", (channel_id,)
            ).fetchone()
            return dict(row)

    async def async_consume_channel_bottle(
        self, channel_id: str, dosed_ml: float
    ) -> dict[str, Any] | None:
        """Subtract dosed volume from a channel's remaining bottle inventory."""
        return await self._run(self._consume_channel_bottle_sync, channel_id, dosed_ml)

    def _consume_channel_bottle_sync(
        self, channel_id: str, dosed_ml: float
    ) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT bottle_remaining_ml FROM dosing_channels WHERE id = ?",
                (channel_id,),
            ).fetchone()
            if not row:
                return None
            new_rem = max(0.0, round(float(row["bottle_remaining_ml"]) - dosed_ml, 2))
            conn.execute(
                "UPDATE dosing_channels SET bottle_remaining_ml = ?, updated_at = ? WHERE id = ?",
                (new_rem, utc_now_iso(), channel_id),
            )
            updated = conn.execute(
                "SELECT * FROM dosing_channels WHERE id = ?", (channel_id,)
            ).fetchone()
            return dict(updated)

    async def async_delete_dosing_channel(self, channel_id: str) -> bool:
        """Delete a dosing channel."""
        return await self._run(self._delete_dosing_channel_sync, channel_id)

    def _delete_dosing_channel_sync(self, channel_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM dosing_channels WHERE id = ?", (channel_id,)
            )
            return cur.rowcount > 0

    async def async_record_dosing_run(self, data: dict[str, Any]) -> dict[str, Any]:
        """Record a batch-mix, auto-trim, or manual dosing run audit log."""
        return await self._run(self._record_dosing_run_sync, data)

    def _record_dosing_run_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        run_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        steps = data.get("steps") or []
        record = {
            "id": run_id,
            "reservoir_id": data["reservoir_id"],
            "channel_id": data.get("channel_id") or None,
            "preset_id": data.get("preset_id") or None,
            "run_type": data.get("run_type") or "batch_mix",
            "status": data.get("status") or "completed",
            "target_volume_l": data.get("target_volume_l"),
            "dosed_ml": float(data.get("dosed_ml") or 0.0),
            "steps_json": json.dumps(steps),
            "start_ph": data.get("start_ph"),
            "start_ec": data.get("start_ec"),
            "end_ph": data.get("end_ph"),
            "end_ec": data.get("end_ec"),
            "abort_reason": data.get("abort_reason") or None,
            "started_at": data.get("started_at") or now,
            "completed_at": data.get("completed_at") or now,
        }
        cols = ", ".join(record.keys())
        ph = ", ".join(["?"] * len(record))
        with self._connect() as conn:
            conn.execute(
                f"INSERT INTO dosing_runs ({cols}) VALUES ({ph})",
                list(record.values()),
            )
            row = conn.execute(
                "SELECT * FROM dosing_runs WHERE id = ?", (run_id,)
            ).fetchone()
            out = dict(row)
            out["steps"] = json.loads(out.pop("steps_json", "[]") or "[]")
            return out

    async def async_get_daily_channel_dose(self, channel_id: str) -> float:
        """Return total mL dosed on a channel today (UTC)."""
        return await self._run(self._get_daily_channel_dose_sync, channel_id)

    def _get_daily_channel_dose_sync(self, channel_id: str) -> float:
        today_prefix = utc_now_iso()[:10]
        total = 0.0
        with self._connect() as conn:
            for r in conn.execute(
                "SELECT steps_json FROM dosing_runs WHERE status = 'completed' AND started_at >= ?",
                (today_prefix,),
            ).fetchall():
                try:
                    steps = json.loads(r["steps_json"] or "[]")
                except (ValueError, TypeError):
                    steps = []
                for st in steps:
                    if st.get("channel_id") == channel_id:
                        total += float(st.get("dose_ml") or 0.0)
        return round(total, 2)

    # ------------------------------------------------------------------
    # Per-Plant Fertigation Schedules & Events CRUD (Issue #10)
    # ------------------------------------------------------------------
    async def async_upsert_fertigation_schedule(
        self, plant_id: str, data: dict[str, Any]
    ) -> dict[str, Any]:
        """Create or update a plant's high-frequency fertigation schedule."""
        return await self._run(
            self._upsert_fertigation_schedule_sync, plant_id, data
        )

    def _upsert_fertigation_schedule_sync(
        self, plant_id: str, data: dict[str, Any]
    ) -> dict[str, Any]:
        now = utc_now_iso()
        allowed = {
            "reservoir_id",
            "mode",
            "schedule_type",
            "pump_entity_id",
            "valve_entity_id",
            "use_shared_pump",
            "esphome_watchdog_entity_id",
            "flow_rate_ml_s",
            "feeds_per_day",
            "shot_duration_s",
            "target_shot_ml",
            "window_start",
            "window_end",
            "p1_ramp_shots",
            "p1_interval_min",
            "p3_dryback_cutoff_min",
            "interval_hours",
            "moisture_threshold_pct",
            "moisture_cooldown_min",
            "max_shot_duration_s",
            "max_daily_volume_ml",
            "leak_entity_id",
            "auto_log_action",
            "last_fed_at",
            "last_error",
        }
        updates: dict[str, Any] = {k: v for k, v in data.items() if k in allowed}
        if "fixed_times" in data:
            updates["fixed_times_json"] = json.dumps(data["fixed_times"] or [])
        if "use_shared_pump" in updates:
            updates["use_shared_pump"] = 1 if updates["use_shared_pump"] else 0
        for ff in (
            "flow_rate_ml_s",
            "shot_duration_s",
            "target_shot_ml",
            "interval_hours",
            "moisture_threshold_pct",
            "max_shot_duration_s",
            "max_daily_volume_ml",
        ):
            if ff in updates:
                updates[ff] = (
                    float(updates[ff]) if updates[ff] not in (None, "") else None
                )
        for intf in (
            "feeds_per_day",
            "p1_ramp_shots",
            "p1_interval_min",
            "p3_dryback_cutoff_min",
            "moisture_cooldown_min",
        ):
            if intf in updates and updates[intf] not in (None, ""):
                updates[intf] = int(updates[intf])

        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM fertigation_schedules WHERE plant_id = ?", (plant_id,)
            ).fetchone()
            if existing:
                sched_id = existing["id"]
                if updates:
                    updates["updated_at"] = now
                    set_clause = ", ".join(f"{k} = ?" for k in updates)
                    conn.execute(
                        f"UPDATE fertigation_schedules SET {set_clause} WHERE id = ?",
                        [*updates.values(), sched_id],
                    )
            else:
                sched_id = data.get("id") or uuid.uuid4().hex[:12]
                record: dict[str, Any] = {
                    "id": sched_id,
                    "plant_id": plant_id,
                    "reservoir_id": None,
                    "mode": "off",
                    "schedule_type": "high_frequency",
                    "pump_entity_id": None,
                    "valve_entity_id": None,
                    "use_shared_pump": 0,
                    "esphome_watchdog_entity_id": None,
                    "flow_rate_ml_s": 10.0,
                    "feeds_per_day": 4,
                    "shot_duration_s": 15.0,
                    "target_shot_ml": None,
                    "window_start": "08:00",
                    "window_end": "20:00",
                    "p1_ramp_shots": 2,
                    "p1_interval_min": 30,
                    "p3_dryback_cutoff_min": 120,
                    "interval_hours": 6.0,
                    "fixed_times_json": "[]",
                    "moisture_threshold_pct": 35.0,
                    "moisture_cooldown_min": 90,
                    "max_shot_duration_s": 60.0,
                    "max_daily_volume_ml": 4000.0,
                    "leak_entity_id": None,
                    "auto_log_action": "feed",
                    "last_fed_at": None,
                    "last_error": None,
                    "created_at": now,
                    "updated_at": now,
                }
                for k, v in updates.items():
                    if v is not None or k in (
                        "reservoir_id",
                        "pump_entity_id",
                        "valve_entity_id",
                        "esphome_watchdog_entity_id",
                        "target_shot_ml",
                        "leak_entity_id",
                        "last_fed_at",
                        "last_error",
                    ):
                        record[k] = v
                cols = ", ".join(record.keys())
                ph = ", ".join(["?"] * len(record))
                conn.execute(
                    f"INSERT INTO fertigation_schedules ({cols}) VALUES ({ph})",
                    list(record.values()),
                )

            row = conn.execute(
                "SELECT * FROM fertigation_schedules WHERE id = ?", (sched_id,)
            ).fetchone()
            out = dict(row)
            out["fixed_times"] = json.loads(out.pop("fixed_times_json", "[]") or "[]")
            return out

    async def async_delete_fertigation_schedule(self, plant_id: str) -> bool:
        """Delete a plant's fertigation schedule."""
        return await self._run(self._delete_fertigation_schedule_sync, plant_id)

    def _delete_fertigation_schedule_sync(self, plant_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM fertigation_schedules WHERE plant_id = ?", (plant_id,)
            )
            return cur.rowcount > 0

    async def async_record_fertigation_event(
        self, data: dict[str, Any]
    ) -> dict[str, Any]:
        """Record a fertigation shot or safety-blocked attempt."""
        return await self._run(self._record_fertigation_event_sync, data)

    def _record_fertigation_event_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        ev_id = data.get("id") or uuid.uuid4().hex[:12]
        now = data.get("logged_at") or utc_now_iso()
        record = {
            "id": ev_id,
            "plant_id": data["plant_id"],
            "schedule_id": data.get("schedule_id") or None,
            "reservoir_id": data.get("reservoir_id") or None,
            "trigger_type": data.get("trigger_type") or "manual",
            "duration_s": float(data.get("duration_s") or 0.0),
            "volume_ml": float(data.get("volume_ml") or 0.0),
            "status": data.get("status") or "completed",
            "block_reason": data.get("block_reason") or None,
            "reservoir_ph": data.get("reservoir_ph"),
            "reservoir_ec": data.get("reservoir_ec"),
            "logged_at": now,
        }
        cols = ", ".join(record.keys())
        ph = ", ".join(["?"] * len(record))
        with self._connect() as conn:
            conn.execute(
                f"INSERT INTO fertigation_events ({cols}) VALUES ({ph})",
                list(record.values()),
            )
            row = conn.execute(
                "SELECT * FROM fertigation_events WHERE id = ?", (ev_id,)
            ).fetchone()
            return dict(row)

    async def async_get_daily_fertigation_volume(self, plant_id: str) -> float:
        """Return total automated fertigation volume (mL) delivered today (UTC)."""
        return await self._run(self._get_daily_fertigation_volume_sync, plant_id)

    def _get_daily_fertigation_volume_sync(self, plant_id: str) -> float:
        today_prefix = utc_now_iso()[:10]
        with self._connect() as conn:
            val = conn.execute(
                """
                SELECT COALESCE(SUM(volume_ml), 0)
                FROM fertigation_events
                WHERE plant_id = ? AND status = 'completed' AND logged_at >= ?
                """,
                (plant_id, today_prefix),
            ).fetchone()[0]
            return round(float(val or 0.0), 1)

    # ------------------------------------------------------------------
    # Batch Multi-Plant / Whole-Tent Operations (Issue #9)
    # ------------------------------------------------------------------
    async def async_create_logs_batch(
        self,
        plant_ids: list[str],
        data: dict[str, Any],
        *,
        split_water_volume: bool = False,
        env_readings_by_plant: dict[str, dict[str, Any]] | None = None,
    ) -> list[dict[str, Any]]:
        """Create journal entries across multiple plants in one batch operation."""
        return await self._run(
            self._create_logs_batch_sync,
            plant_ids,
            data,
            split_water_volume,
            env_readings_by_plant or {},
        )

    def _create_logs_batch_sync(
        self,
        plant_ids: list[str],
        data: dict[str, Any],
        split_water_volume: bool,
        env_readings_by_plant: dict[str, dict[str, Any]],
    ) -> list[dict[str, Any]]:
        unique_ids = list(dict.fromkeys(pid for pid in plant_ids if pid))
        if not unique_ids:
            return []

        base = dict(data)
        raw_vol = base.get("water_volume_ml")
        per_plant_vol = raw_vol
        if split_water_volume and raw_vol is not None:
            per_plant_vol = round(float(raw_vol) / len(unique_ids), 1)

        base_nutrients = base.get("nutrients")
        if split_water_volume and base_nutrients and per_plant_vol is not None:
            base_nutrients = scale_nutrients_for_volume(base_nutrients, per_plant_vol)

        created: list[dict[str, Any]] = []
        for pid in unique_ids:
            entry = {**base, "plant_id": pid}
            if per_plant_vol is not None:
                entry["water_volume_ml"] = per_plant_vol
            if base_nutrients is not None:
                entry["nutrients"] = base_nutrients
            readings = env_readings_by_plant.get(pid) or {}
            for k in ("temp_c", "humidity", "vpd_kpa"):
                if entry.get(k) is None and readings.get(k) is not None:
                    entry[k] = readings[k]
            created.append(self._create_log_sync(entry))
        return created

    async def async_batch_set_plant_stage(
        self,
        plant_ids: list[str],
        stage: str,
        notes: str | None = None,
        changed_at: str | None = None,
    ) -> list[dict[str, Any]]:
        """Transition multiple plants to a target growth stage."""
        return await self._run(
            self._batch_set_plant_stage_sync, plant_ids, stage, notes, changed_at
        )

    def _batch_set_plant_stage_sync(
        self,
        plant_ids: list[str],
        stage: str,
        notes: str | None,
        changed_at: str | None,
    ) -> list[dict[str, Any]]:
        updated: list[dict[str, Any]] = []
        for pid in dict.fromkeys(p for p in plant_ids if p):
            res = self._set_plant_stage_sync(pid, stage, notes, changed_at)
            if res is not None:
                updated.append(res)
        return updated

    async def async_batch_move_plants(
        self, plant_ids: list[str], environment_id: str | None
    ) -> list[dict[str, Any]]:
        """Bulk-assign multiple plants to a target environment (or unassign)."""
        return await self._run(self._batch_move_plants_sync, plant_ids, environment_id)

    def _batch_move_plants_sync(
        self, plant_ids: list[str], environment_id: str | None
    ) -> list[dict[str, Any]]:
        unique_ids = list(dict.fromkeys(p for p in plant_ids if p))
        if not unique_ids:
            return []
        now = utc_now_iso()
        target_env = environment_id or None
        updated: list[dict[str, Any]] = []
        with self._connect() as conn:
            for pid in unique_ids:
                conn.execute(
                    "UPDATE plants SET environment_id = ?, updated_at = ? WHERE id = ?",
                    (target_env, now, pid),
                )
                row = conn.execute(
                    "SELECT * FROM plants WHERE id = ?", (pid,)
                ).fetchone()
                if row:
                    updated.append(dict(row))
        return updated

    async def async_get_plant_analytics_inputs(
        self, plant_id: str, since_iso: str | None = None
    ) -> dict[str, Any]:
        """Fetch completed logs and stage history for a plant's analytics charts."""
        return await self._run(
            self._get_plant_analytics_inputs_sync, plant_id, since_iso
        )

    def _get_plant_analytics_inputs_sync(
        self, plant_id: str, since_iso: str | None
    ) -> dict[str, Any]:
        with self._connect() as conn:
            if since_iso:
                log_rows = conn.execute(
                    """
                    SELECT * FROM logs
                    WHERE plant_id = ? AND status = 'completed' AND logged_at >= ?
                    ORDER BY logged_at ASC, created_at ASC
                    """,
                    (plant_id, since_iso),
                ).fetchall()
            else:
                log_rows = conn.execute(
                    """
                    SELECT * FROM logs
                    WHERE plant_id = ? AND status = 'completed'
                    ORDER BY logged_at ASC, created_at ASC
                    """,
                    (plant_id,),
                ).fetchall()
            stage_rows = conn.execute(
                """
                SELECT * FROM stage_history
                WHERE plant_id = ?
                ORDER BY started_at ASC
                """,
                (plant_id,),
            ).fetchall()
            return {
                "logs": [_deserialize_log(r) for r in log_rows],
                "stage_history": [dict(r) for r in stage_rows],
            }

    # ------------------------------------------------------------------
    # Energy Tracking & Grow Expenses (Issue #12)
    # ------------------------------------------------------------------
    async def async_record_energy_step(
        self,
        env_id: str,
        *,
        delta_kwh: float,
        delta_cost: float,
        power_w: float | None,
        sample_at_iso: str,
        snapshot_date: str,
        updated_readings: dict[str, float] | None = None,
    ) -> dict[str, Any] | None:
        """Persist incremental kWh & cost into environment totals & daily snapshot."""
        return await self._run(
            self._record_energy_step_sync,
            env_id,
            delta_kwh,
            delta_cost,
            power_w,
            sample_at_iso,
            snapshot_date,
            updated_readings,
        )

    def _record_energy_step_sync(
        self,
        env_id: str,
        delta_kwh: float,
        delta_cost: float,
        power_w: float | None,
        sample_at_iso: str,
        snapshot_date: str,
        updated_readings: dict[str, float] | None,
    ) -> dict[str, Any] | None:
        d_kwh = max(0.0, float(delta_kwh or 0.0))
        d_cost = max(0.0, float(delta_cost or 0.0))
        now = utc_now_iso()
        with self._connect() as conn:
            env_row = conn.execute(
                "SELECT * FROM environments WHERE id = ?", (env_id,)
            ).fetchone()
            if not env_row:
                return None

            new_cum_kwh = round(
                float(env_row["cumulative_energy_kwh"] or 0.0) + d_kwh, 6
            )
            new_cum_cost = round(
                float(env_row["cumulative_energy_cost"] or 0.0) + d_cost, 6
            )
            readings_json = (
                json.dumps(updated_readings)
                if updated_readings is not None
                else env_row["last_energy_readings_json"]
            )
            conn.execute(
                """
                UPDATE environments
                SET cumulative_energy_kwh = ?,
                    cumulative_energy_cost = ?,
                    last_energy_sample_at = ?,
                    last_energy_readings_json = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    new_cum_kwh,
                    new_cum_cost,
                    sample_at_iso,
                    readings_json,
                    now,
                    env_id,
                ),
            )

            snap = conn.execute(
                """
                SELECT * FROM energy_snapshots
                WHERE environment_id = ? AND snapshot_date = ?
                """,
                (env_id, snapshot_date),
            ).fetchone()

            if snap:
                new_kwh = round(float(snap["kwh_total"] or 0.0) + d_kwh, 6)
                new_cost = round(float(snap["cost_total"] or 0.0) + d_cost, 6)
                old_cnt = int(snap["sample_count"] or 0)
                old_avg = snap["avg_power_w"]
                old_peak = snap["peak_power_w"]
                if power_w is not None:
                    new_cnt = old_cnt + 1
                    new_avg = round(
                        (
                            ((float(old_avg) * old_cnt) if old_avg is not None else 0.0)
                            + float(power_w)
                        )
                        / new_cnt,
                        1,
                    )
                    new_peak = round(
                        max(float(old_peak or 0.0), float(power_w)), 1
                    )
                else:
                    new_cnt = old_cnt
                    new_avg = old_avg
                    new_peak = old_peak
                conn.execute(
                    """
                    UPDATE energy_snapshots
                    SET kwh_total = ?, cost_total = ?, avg_power_w = ?,
                        peak_power_w = ?, sample_count = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        new_kwh,
                        new_cost,
                        new_avg,
                        new_peak,
                        new_cnt,
                        now,
                        snap["id"],
                    ),
                )
            elif d_kwh > 0 or d_cost > 0 or power_w is not None:
                conn.execute(
                    """
                    INSERT INTO energy_snapshots (
                        id, environment_id, snapshot_date, kwh_total, cost_total,
                        avg_power_w, peak_power_w, sample_count, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        uuid.uuid4().hex[:12],
                        env_id,
                        snapshot_date,
                        round(d_kwh, 6),
                        round(d_cost, 6),
                        round(float(power_w), 1) if power_w is not None else None,
                        round(float(power_w), 1) if power_w is not None else None,
                        1 if power_w is not None else 0,
                        now,
                    ),
                )

            updated = conn.execute(
                "SELECT * FROM environments WHERE id = ?", (env_id,)
            ).fetchone()
            return _deserialize_environment(updated)

    async def async_reset_environment_energy(self, env_id: str) -> dict[str, Any] | None:
        """Reset an environment's cumulative energy/cost counters and snapshots."""
        return await self._run(self._reset_environment_energy_sync, env_id)

    def _reset_environment_energy_sync(self, env_id: str) -> dict[str, Any] | None:
        now = utc_now_iso()
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id FROM environments WHERE id = ?", (env_id,)
            ).fetchone()
            if not row:
                return None
            conn.execute(
                """
                UPDATE environments
                SET cumulative_energy_kwh = 0.0,
                    cumulative_energy_cost = 0.0,
                    last_energy_sample_at = NULL,
                    last_energy_readings_json = NULL,
                    updated_at = ?
                WHERE id = ?
                """,
                (now, env_id),
            )
            conn.execute(
                "DELETE FROM energy_snapshots WHERE environment_id = ?", (env_id,)
            )
            updated = conn.execute(
                "SELECT * FROM environments WHERE id = ?", (env_id,)
            ).fetchone()
            return _deserialize_environment(updated)

    async def async_list_expenses(self) -> list[dict[str, Any]]:
        """List all logged grow expenses / consumables."""
        return await self._run(self._list_expenses_sync)

    def _list_expenses_sync(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM grow_expenses ORDER BY incurred_at DESC, created_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    async def async_create_expense(self, data: dict[str, Any]) -> dict[str, Any]:
        """Log a consumable or grow expense (seeds, substrate, nutrients, etc.)."""
        return await self._run(self._create_expense_sync, data)

    def _create_expense_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        exp_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        record = {
            "id": exp_id,
            "title": (data.get("title") or "Grow Expense").strip(),
            "category": (data.get("category") or "nutrients").strip(),
            "amount": max(0.0, round(float(data.get("amount") or 0.0), 2)),
            "currency": (data.get("currency") or "$").strip() or "$",
            "grow_cycle_id": data.get("grow_cycle_id") or None,
            "environment_id": data.get("environment_id") or None,
            "plant_id": data.get("plant_id") or None,
            "incurred_at": data.get("incurred_at") or now[:10],
            "notes": data.get("notes") or None,
            "created_at": now,
            "updated_at": now,
        }
        cols = ", ".join(record.keys())
        ph = ", ".join(["?"] * len(record))
        with self._connect() as conn:
            conn.execute(
                f"INSERT INTO grow_expenses ({cols}) VALUES ({ph})",
                list(record.values()),
            )
            row = conn.execute(
                "SELECT * FROM grow_expenses WHERE id = ?", (exp_id,)
            ).fetchone()
            return dict(row)

    async def async_update_expense(
        self, expense_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update a logged grow expense."""
        return await self._run(self._update_expense_sync, expense_id, data)

    def _update_expense_sync(
        self, expense_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {
            "title",
            "category",
            "amount",
            "currency",
            "grow_cycle_id",
            "environment_id",
            "plant_id",
            "incurred_at",
            "notes",
        }
        updates: dict[str, Any] = {k: v for k, v in data.items() if k in allowed}
        if "title" in updates and not updates["title"]:
            updates.pop("title")
        if "amount" in updates:
            updates["amount"] = max(
                0.0, round(float(updates["amount"] or 0.0), 2)
            )
        for nullable in ("grow_cycle_id", "environment_id", "plant_id"):
            if nullable in updates and updates[nullable] == "":
                updates[nullable] = None
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM grow_expenses WHERE id = ?", (expense_id,)
            ).fetchone()
            if not existing:
                return None
            if updates:
                updates["updated_at"] = utc_now_iso()
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE grow_expenses SET {set_clause} WHERE id = ?",
                    [*updates.values(), expense_id],
                )
            row = conn.execute(
                "SELECT * FROM grow_expenses WHERE id = ?", (expense_id,)
            ).fetchone()
            return dict(row)

    async def async_delete_expense(self, expense_id: str) -> bool:
        """Delete a grow expense."""
        return await self._run(self._delete_expense_sync, expense_id)

    def _delete_expense_sync(self, expense_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM grow_expenses WHERE id = ?", (expense_id,))
            return cur.rowcount > 0

    # ------------------------------------------------------------------
    # Lighting / DLI & PPFD Tracking (Issue #4)
    # ------------------------------------------------------------------
    async def async_record_dli_step(
        self,
        env_id: str,
        *,
        delta_dli: float,
        ppfd: float | None,
        sample_at_iso: str,
        snapshot_date: str,
    ) -> dict[str, Any] | None:
        """Persist incremental daily DLI (mol/m²) with automatic local-midnight rollover."""
        return await self._run(
            self._record_dli_step_sync,
            env_id,
            delta_dli,
            ppfd,
            sample_at_iso,
            snapshot_date,
        )

    def _record_dli_step_sync(
        self,
        env_id: str,
        delta_dli: float,
        ppfd: float | None,
        sample_at_iso: str,
        snapshot_date: str,
    ) -> dict[str, Any] | None:
        inc = max(0.0, float(delta_dli or 0.0))
        now = utc_now_iso()
        with self._connect() as conn:
            env_row = conn.execute(
                "SELECT * FROM environments WHERE id = ?", (env_id,)
            ).fetchone()
            if not env_row:
                return None

            same_day = env_row["dli_today_date"] == snapshot_date
            base_dli = float(env_row["dli_today_mol"] or 0.0) if same_day else 0.0
            new_dli = round(base_dli + inc, 6)

            conn.execute(
                """
                UPDATE environments
                SET dli_today_mol = ?,
                    dli_today_date = ?,
                    last_ppfd_sample_at = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (new_dli, snapshot_date, sample_at_iso, now, env_id),
            )

            snap = conn.execute(
                """
                SELECT * FROM dli_snapshots
                WHERE environment_id = ? AND snapshot_date = ?
                """,
                (env_id, snapshot_date),
            ).fetchone()

            if snap:
                old_cnt = int(snap["sample_count"] or 0)
                old_avg = snap["avg_ppfd"]
                old_peak = snap["peak_ppfd"]
                if ppfd is not None and ppfd > 0:
                    new_cnt = old_cnt + 1
                    new_avg = round(
                        (
                            ((float(old_avg) * old_cnt) if old_avg is not None else 0.0)
                            + float(ppfd)
                        )
                        / new_cnt,
                        1,
                    )
                    new_peak = round(max(float(old_peak or 0.0), float(ppfd)), 1)
                else:
                    new_cnt = old_cnt
                    new_avg = old_avg
                    new_peak = old_peak
                conn.execute(
                    """
                    UPDATE dli_snapshots
                    SET dli_mol = ?, avg_ppfd = ?, peak_ppfd = ?,
                        sample_count = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (new_dli, new_avg, new_peak, new_cnt, now, snap["id"]),
                )
            elif new_dli > 0 or (ppfd is not None and ppfd > 0):
                conn.execute(
                    """
                    INSERT INTO dli_snapshots (
                        id, environment_id, snapshot_date, dli_mol,
                        avg_ppfd, peak_ppfd, sample_count, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        uuid.uuid4().hex[:12],
                        env_id,
                        snapshot_date,
                        new_dli,
                        round(float(ppfd), 1) if ppfd and ppfd > 0 else None,
                        round(float(ppfd), 1) if ppfd and ppfd > 0 else None,
                        1 if ppfd and ppfd > 0 else 0,
                        now,
                    ),
                )

            updated = conn.execute(
                "SELECT * FROM environments WHERE id = ?", (env_id,)
            ).fetchone()
            return _deserialize_environment(updated)

    async def async_reset_environment_dli(self, env_id: str) -> dict[str, Any] | None:
        """Reset an environment's daily DLI accumulator to 0."""
        return await self._run(self._reset_environment_dli_sync, env_id)

    def _reset_environment_dli_sync(self, env_id: str) -> dict[str, Any] | None:
        now = utc_now_iso()
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id FROM environments WHERE id = ?", (env_id,)
            ).fetchone()
            if not row:
                return None
            conn.execute(
                """
                UPDATE environments
                SET dli_today_mol = 0.0, last_ppfd_sample_at = NULL, updated_at = ?
                WHERE id = ?
                """,
                (now, env_id),
            )
            updated = conn.execute(
                "SELECT * FROM environments WHERE id = ?", (env_id,)
            ).fetchone()
            return _deserialize_environment(updated)

    # ------------------------------------------------------------------
    # Timelapses & Auto-Snapshot tracking (Issue #3)
    # ------------------------------------------------------------------
    async def async_mark_auto_snapshot_date(
        self, target_type: str, target_id: str, date_str: str
    ) -> None:
        """Record that a daily auto-snapshot ran on date_str for an env or plant."""
        await self._run(
            self._mark_auto_snapshot_date_sync, target_type, target_id, date_str
        )

    def _mark_auto_snapshot_date_sync(
        self, target_type: str, target_id: str, date_str: str
    ) -> None:
        table = "environments" if target_type == "environment" else "plants"
        now = utc_now_iso()
        with self._connect() as conn:
            conn.execute(
                f"UPDATE {table} SET last_auto_snapshot_date = ?, updated_at = ? WHERE id = ?",
                (date_str, now, target_id),
            )

    async def async_create_timelapse(self, data: dict[str, Any]) -> dict[str, Any]:
        """Persist metadata for a generated timelapse file."""
        return await self._run(self._create_timelapse_sync, data)

    def _create_timelapse_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        tl_id = data.get("id") or uuid.uuid4().hex[:12]
        now = utc_now_iso()
        access_token = data.get("access_token") or secrets.token_urlsafe(24)
        record = {
            "id": tl_id,
            "plant_id": data.get("plant_id") or None,
            "environment_id": data.get("environment_id") or None,
            "title": (data.get("title") or "Grow Timelapse").strip(),
            "filename": data["filename"],
            "mime_type": data.get("mime_type") or "image/gif",
            "output_format": (data.get("output_format") or "gif").lower(),
            "access_token": access_token,
            "frame_count": int(data.get("frame_count") or 0),
            "fps": float(data.get("fps") or 4.0),
            "width": int(data["width"]) if data.get("width") is not None else None,
            "height": int(data["height"]) if data.get("height") is not None else None,
            "file_size_bytes": int(data.get("file_size_bytes") or 0),
            "stage_filter": data.get("stage_filter") or None,
            "start_date": data.get("start_date") or None,
            "end_date": data.get("end_date") or None,
            "show_overlay": 1 if data.get("show_overlay", True) else 0,
            "created_at": now,
        }
        cols = ", ".join(record.keys())
        placeholders = ", ".join(["?"] * len(record))
        with self._connect() as conn:
            conn.execute(
                f"INSERT INTO timelapses ({cols}) VALUES ({placeholders})",
                list(record.values()),
            )
        return {**record, "show_overlay": bool(record["show_overlay"])}

    async def async_get_timelapse(self, timelapse_id: str) -> dict[str, Any] | None:
        """Fetch timelapse metadata by ID."""
        return await self._run(self._get_timelapse_sync, timelapse_id)

    def _get_timelapse_sync(self, timelapse_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM timelapses WHERE id = ?", (timelapse_id,)
            ).fetchone()
            if not row:
                return None
            rec = dict(row)
            rec["show_overlay"] = bool(rec.get("show_overlay", 1))
            return rec

    async def async_list_timelapses(
        self,
        *,
        plant_id: str | None = None,
        environment_id: str | None = None,
        limit: int = 50,
    ) -> list[dict[str, Any]]:
        """List saved timelapses with optional plant/environment filters."""
        return await self._run(
            self._list_timelapses_sync, plant_id, environment_id, limit
        )

    def _list_timelapses_sync(
        self,
        plant_id: str | None,
        environment_id: str | None,
        limit: int,
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if plant_id:
            clauses.append("plant_id = ?")
            params.append(plant_id)
        if environment_id:
            clauses.append("environment_id = ?")
            params.append(environment_id)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(max(1, min(limit, 200)))
        with self._connect() as conn:
            rows = conn.execute(
                f"""
                SELECT * FROM timelapses
                {where}
                ORDER BY created_at DESC
                LIMIT ?
                """,
                params,
            ).fetchall()
            out: list[dict[str, Any]] = []
            for r in rows:
                rec = dict(r)
                rec["show_overlay"] = bool(rec.get("show_overlay", 1))
                out.append(rec)
            return out

    async def async_delete_timelapse(self, timelapse_id: str) -> str | None:
        """Delete a timelapse record and return its filename for disk cleanup."""
        return await self._run(self._delete_timelapse_sync, timelapse_id)

    def _delete_timelapse_sync(self, timelapse_id: str) -> str | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT filename FROM timelapses WHERE id = ?", (timelapse_id,)
            ).fetchone()
            if not row:
                return None
            filename = row["filename"]
            conn.execute("DELETE FROM timelapses WHERE id = ?", (timelapse_id,))
            return filename

    # ------------------------------------------------------------------
    # Breeders & Strains Catalogue CRUD (Issue #40)
    # ------------------------------------------------------------------
    def _ensure_breeder_in_conn(
        self, conn: sqlite3.Connection, name: str
    ) -> dict[str, Any] | None:
        clean = (name or "").strip()
        if not clean:
            return None
        row = conn.execute(
            "SELECT * FROM breeders WHERE name = ? COLLATE NOCASE", (clean,)
        ).fetchone()
        if row:
            return dict(row)
        now = utc_now_iso()
        bid = uuid.uuid4().hex[:12]
        record = {
            "id": bid,
            "name": clean,
            "website": None,
            "notes": None,
            "created_at": now,
            "updated_at": now,
        }
        conn.execute(
            """
            INSERT INTO breeders (id, name, website, notes, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (bid, clean, None, None, now, now),
        )
        return record

    def _ensure_strain_in_conn(
        self,
        conn: sqlite3.Connection,
        name: str,
        *,
        breeder_name: str | None = None,
        breeder_id: str | None = None,
        plant_type: str = "photoperiod",
        expected_flower_days: int | None = None,
        lineage: str | None = None,
        notes: str | None = None,
    ) -> dict[str, Any] | None:
        clean = (name or "").strip()
        if not clean:
            return None
        eff_breeder_id = breeder_id
        if not eff_breeder_id and breeder_name:
            b_rec = self._ensure_breeder_in_conn(conn, breeder_name)
            eff_breeder_id = b_rec["id"] if b_rec else None

        row = conn.execute(
            "SELECT * FROM strains WHERE name = ? COLLATE NOCASE", (clean,)
        ).fetchone()
        if row:
            return dict(row)

        now = utc_now_iso()
        sid = uuid.uuid4().hex[:12]
        record = {
            "id": sid,
            "name": clean,
            "breeder_id": eff_breeder_id,
            "plant_type": (plant_type or "photoperiod").strip() or "photoperiod",
            "expected_flower_days": (
                int(expected_flower_days)
                if expected_flower_days not in (None, "")
                else None
            ),
            "lineage": (lineage or "").strip() or None,
            "notes": (notes or "").strip() or None,
            "created_at": now,
            "updated_at": now,
        }
        cols = ", ".join(record.keys())
        placeholders = ", ".join(["?"] * len(record))
        conn.execute(
            f"INSERT INTO strains ({cols}) VALUES ({placeholders})",
            list(record.values()),
        )
        return record

    async def async_list_breeders(self) -> list[dict[str, Any]]:
        """List all breeders in the catalogue alphabetically."""
        return await self._run(self._list_breeders_sync)

    def _list_breeders_sync(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM breeders ORDER BY name COLLATE NOCASE ASC"
            ).fetchall()
            return [dict(r) for r in rows]

    async def async_create_breeder(self, data: dict[str, Any]) -> dict[str, Any]:
        """Create a new breeder (or return existing case-insensitive match)."""
        return await self._run(self._create_breeder_sync, data)

    def _create_breeder_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        clean = (data.get("name") or "").strip()
        if not clean:
            raise ValueError("Breeder name is required")
        now = utc_now_iso()
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM breeders WHERE name = ? COLLATE NOCASE", (clean,)
            ).fetchone()
            if existing:
                updates: dict[str, Any] = {}
                if data.get("website") is not None:
                    updates["website"] = (data.get("website") or "").strip() or None
                if data.get("notes") is not None:
                    updates["notes"] = (data.get("notes") or "").strip() or None
                if updates:
                    updates["updated_at"] = now
                    set_clause = ", ".join(f"{k} = ?" for k in updates)
                    conn.execute(
                        f"UPDATE breeders SET {set_clause} WHERE id = ?",
                        [*updates.values(), existing["id"]],
                    )
                    existing = conn.execute(
                        "SELECT * FROM breeders WHERE id = ?", (existing["id"],)
                    ).fetchone()
                return dict(existing)

            bid = data.get("id") or uuid.uuid4().hex[:12]
            record = {
                "id": bid,
                "name": clean,
                "website": (data.get("website") or "").strip() or None,
                "notes": (data.get("notes") or "").strip() or None,
                "created_at": now,
                "updated_at": now,
            }
            cols = ", ".join(record.keys())
            placeholders = ", ".join(["?"] * len(record))
            conn.execute(
                f"INSERT INTO breeders ({cols}) VALUES ({placeholders})",
                list(record.values()),
            )
            return record

    async def async_update_breeder(
        self, breeder_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update an existing breeder."""
        return await self._run(self._update_breeder_sync, breeder_id, data)

    def _update_breeder_sync(
        self, breeder_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {"name", "website", "notes"}
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM breeders WHERE id = ?", (breeder_id,)
            ).fetchone()
            if not existing:
                return None
            updates = {k: v for k, v in data.items() if k in allowed}
            if "name" in updates:
                clean_name = (updates["name"] or "").strip()
                if not clean_name:
                    updates.pop("name")
                else:
                    updates["name"] = clean_name
            for opt_f in ("website", "notes"):
                if opt_f in updates:
                    updates[opt_f] = (updates[opt_f] or "").strip() or None
            if updates:
                updates["updated_at"] = utc_now_iso()
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE breeders SET {set_clause} WHERE id = ?",
                    [*updates.values(), breeder_id],
                )
            row = conn.execute(
                "SELECT * FROM breeders WHERE id = ?", (breeder_id,)
            ).fetchone()
            return _row_to_dict(row)

    async def async_delete_breeder(self, breeder_id: str) -> bool:
        """Delete a breeder (strains remain with breeder_id=NULL)."""
        return await self._run(self._delete_breeder_sync, breeder_id)

    def _delete_breeder_sync(self, breeder_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM breeders WHERE id = ?", (breeder_id,))
            return cur.rowcount > 0

    async def async_list_strains(
        self, breeder_id: str | None = None
    ) -> list[dict[str, Any]]:
        """List all strains in the catalogue alphabetically."""
        return await self._run(self._list_strains_sync, breeder_id)

    def _list_strains_sync(self, breeder_id: str | None) -> list[dict[str, Any]]:
        with self._connect() as conn:
            if breeder_id:
                rows = conn.execute(
                    "SELECT * FROM strains WHERE breeder_id = ? ORDER BY name COLLATE NOCASE ASC",
                    (breeder_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM strains ORDER BY name COLLATE NOCASE ASC"
                ).fetchall()
            return [dict(r) for r in rows]

    async def async_create_strain(self, data: dict[str, Any]) -> dict[str, Any]:
        """Create a new strain in the catalogue (auto-creating breeder if name given)."""
        return await self._run(self._create_strain_sync, data)

    def _create_strain_sync(self, data: dict[str, Any]) -> dict[str, Any]:
        clean = (data.get("name") or "").strip()
        if not clean:
            raise ValueError("Strain name is required")
        now = utc_now_iso()
        with self._connect() as conn:
            breeder_id = (data.get("breeder_id") or "").strip() or None
            breeder_name = (data.get("breeder") or "").strip() or None
            if not breeder_id and breeder_name:
                b_rec = self._ensure_breeder_in_conn(conn, breeder_name)
                breeder_id = b_rec["id"] if b_rec else None

            existing = conn.execute(
                "SELECT * FROM strains WHERE name = ? COLLATE NOCASE", (clean,)
            ).fetchone()
            if existing:
                updates: dict[str, Any] = {}
                if breeder_id is not None:
                    updates["breeder_id"] = breeder_id
                if data.get("plant_type"):
                    updates["plant_type"] = str(data["plant_type"]).strip()
                if data.get("expected_flower_days") not in (None, ""):
                    updates["expected_flower_days"] = int(data["expected_flower_days"])
                if data.get("lineage") is not None:
                    updates["lineage"] = (data.get("lineage") or "").strip() or None
                if data.get("notes") is not None:
                    updates["notes"] = (data.get("notes") or "").strip() or None
                if updates:
                    updates["updated_at"] = now
                    set_clause = ", ".join(f"{k} = ?" for k in updates)
                    conn.execute(
                        f"UPDATE strains SET {set_clause} WHERE id = ?",
                        [*updates.values(), existing["id"]],
                    )
                    existing = conn.execute(
                        "SELECT * FROM strains WHERE id = ?", (existing["id"],)
                    ).fetchone()
                return dict(existing)

            sid = data.get("id") or uuid.uuid4().hex[:12]
            record = {
                "id": sid,
                "name": clean,
                "breeder_id": breeder_id,
                "plant_type": (data.get("plant_type") or "photoperiod").strip() or "photoperiod",
                "expected_flower_days": (
                    int(data["expected_flower_days"])
                    if data.get("expected_flower_days") not in (None, "")
                    else None
                ),
                "lineage": (data.get("lineage") or "").strip() or None,
                "notes": (data.get("notes") or "").strip() or None,
                "created_at": now,
                "updated_at": now,
            }
            cols = ", ".join(record.keys())
            placeholders = ", ".join(["?"] * len(record))
            conn.execute(
                f"INSERT INTO strains ({cols}) VALUES ({placeholders})",
                list(record.values()),
            )
            return record

    async def async_update_strain(
        self, strain_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Update an existing strain in the catalogue."""
        return await self._run(self._update_strain_sync, strain_id, data)

    def _update_strain_sync(
        self, strain_id: str, data: dict[str, Any]
    ) -> dict[str, Any] | None:
        allowed = {
            "name",
            "breeder_id",
            "plant_type",
            "expected_flower_days",
            "lineage",
            "notes",
        }
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM strains WHERE id = ?", (strain_id,)
            ).fetchone()
            if not existing:
                return None
            updates = {k: v for k, v in data.items() if k in allowed}
            if not updates.get("breeder_id") and data.get("breeder"):
                b_rec = self._ensure_breeder_in_conn(conn, str(data["breeder"]))
                if b_rec:
                    updates["breeder_id"] = b_rec["id"]
            if "name" in updates:
                clean = (updates["name"] or "").strip()
                if not clean:
                    updates.pop("name")
                else:
                    updates["name"] = clean
            if "breeder_id" in updates and updates["breeder_id"] == "":
                updates["breeder_id"] = None
            if "expected_flower_days" in updates:
                v = updates["expected_flower_days"]
                updates["expected_flower_days"] = int(v) if v not in (None, "") else None
            for opt_f in ("lineage", "notes"):
                if opt_f in updates:
                    updates[opt_f] = (updates[opt_f] or "").strip() or None
            if updates:
                updates["updated_at"] = utc_now_iso()
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE strains SET {set_clause} WHERE id = ?",
                    [*updates.values(), strain_id],
                )
            row = conn.execute(
                "SELECT * FROM strains WHERE id = ?", (strain_id,)
            ).fetchone()
            return _row_to_dict(row)

    async def async_delete_strain(self, strain_id: str) -> bool:
        """Delete a strain from the catalogue."""
        return await self._run(self._delete_strain_sync, strain_id)

    def _delete_strain_sync(self, strain_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM strains WHERE id = ?", (strain_id,))
            return cur.rowcount > 0
