"""Constants for the iGro Home Assistant integration."""

from __future__ import annotations

DOMAIN = "igro"
PLATFORMS = [
    "sensor",
    "binary_sensor",
    "switch",
    "select",
    "number",
    "button",
    "calendar",
    "todo",
]

# Configuration keys
CONF_DB_PATH = "db_path"
CONF_MEDIA_PATH = "media_path"
CONF_PANEL_TITLE = "panel_title"
CONF_PANEL_ICON = "panel_icon"
CONF_LEAF_TEMP_OFFSET_C = "leaf_temp_offset_c"

DEFAULT_DB_FILENAME = "igro.db"
DEFAULT_MEDIA_DIRNAME = "igro_media"
DEFAULT_PANEL_TITLE = "iGro"
DEFAULT_PANEL_ICON = "mdi:sprout"
DEFAULT_LEAF_TEMP_OFFSET_C = -2.0

STATIC_URL_PATH = "/igro_static"
PANEL_URL_PATH = "igro"

# Dispatcher signals for dynamic entity updates
SIGNAL_ENTITIES_CHANGED = f"{DOMAIN}_entities_changed"

# Grow stages in lifecycle order
STAGE_GERMINATION = "germination"
STAGE_SEEDLING = "seedling"
STAGE_VEGETATIVE = "vegetative"
STAGE_FLOWERING = "flowering"
STAGE_DRYING = "drying"
STAGE_CURING = "curing"
STAGE_HARVESTED = "harvested"
STAGE_ARCHIVED = "archived"

GROW_STAGES: list[str] = [
    STAGE_GERMINATION,
    STAGE_SEEDLING,
    STAGE_VEGETATIVE,
    STAGE_FLOWERING,
    STAGE_DRYING,
    STAGE_CURING,
    STAGE_HARVESTED,
    STAGE_ARCHIVED,
]

ACTIVE_STAGES: set[str] = {
    STAGE_GERMINATION,
    STAGE_SEEDLING,
    STAGE_VEGETATIVE,
    STAGE_FLOWERING,
    STAGE_DRYING,
    STAGE_CURING,
}

STAGE_LABELS: dict[str, str] = {
    STAGE_GERMINATION: "Germination",
    STAGE_SEEDLING: "Seedling",
    STAGE_VEGETATIVE: "Vegetative",
    STAGE_FLOWERING: "Flowering",
    STAGE_DRYING: "Drying",
    STAGE_CURING: "Curing",
    STAGE_HARVESTED: "Harvested",
    STAGE_ARCHIVED: "Archived",
}

# Recommended VPD ranges in kPa per stage: (min_kpa, max_kpa)
STAGE_VPD_TARGETS: dict[str, tuple[float, float]] = {
    STAGE_GERMINATION: (0.4, 0.8),
    STAGE_SEEDLING: (0.4, 0.8),
    STAGE_VEGETATIVE: (0.8, 1.2),
    STAGE_FLOWERING: (1.2, 1.6),
    STAGE_DRYING: (0.7, 1.0),
    STAGE_CURING: (0.6, 0.9),
}

# Recommended Daily Light Integral (DLI) targets in mol/m²/day per stage
DEFAULT_LUX_TO_PPFD_FACTOR = 0.015
STAGE_DLI_TARGETS: dict[str, tuple[float, float]] = {
    STAGE_GERMINATION: (8.0, 14.0),
    STAGE_SEEDLING: (12.0, 18.0),
    STAGE_VEGETATIVE: (25.0, 40.0),
    STAGE_FLOWERING: (40.0, 55.0),
    STAGE_DRYING: (0.0, 0.0),
    STAGE_CURING: (0.0, 0.0),
}

# Plant types & grow mediums
PLANT_TYPES: list[str] = [
    "photoperiod",
    "autoflower",
    "clone",
    "vegetable",
    "herb",
    "houseplant",
    "other",
]

GROW_MEDIUMS: list[str] = [
    "soil",
    "coco",
    "hydroponic",
    "dwc",
    "aeroponic",
    "living_soil",
    "rockwool",
    "other",
]

ENVIRONMENT_TYPES: list[str] = [
    "tent",
    "room",
    "cabinet",
    "greenhouse",
    "outdoor",
    "drying_tent",
    "other",
]

# Journal / log entry types
LOG_TYPE_WATER = "water"
LOG_TYPE_FEED = "feed"
LOG_TYPE_TRAINING = "training"
LOG_TYPE_MEASUREMENT = "measurement"
LOG_TYPE_STAGE_CHANGE = "stage_change"
LOG_TYPE_PEST_ISSUE = "pest_issue"
LOG_TYPE_FLUSH = "flush"
LOG_TYPE_DEFOLIATION = "defoliation"
LOG_TYPE_TRANSPLANT = "transplant"
LOG_TYPE_POLLINATION = "pollination"
LOG_TYPE_REVERSAL = "reversal"
LOG_TYPE_NOTE = "note"

LOG_TYPES: list[str] = [
    LOG_TYPE_WATER,
    LOG_TYPE_FEED,
    LOG_TYPE_TRAINING,
    LOG_TYPE_DEFOLIATION,
    LOG_TYPE_MEASUREMENT,
    LOG_TYPE_TRANSPLANT,
    LOG_TYPE_FLUSH,
    LOG_TYPE_PEST_ISSUE,
    LOG_TYPE_POLLINATION,
    LOG_TYPE_REVERSAL,
    LOG_TYPE_STAGE_CHANGE,
    LOG_TYPE_NOTE,
]

# Breeding & pheno-hunt enumerations
BREEDING_GENERATIONS: list[str] = [
    "F1",
    "F2",
    "F3",
    "F4",
    "S1",
    "BX1",
    "BX2",
    "IX",
    "Polyhybrid",
    "Landrace",
    "Other",
]

POLLEN_DONOR_TYPES: list[str] = [
    "male",
    "reversed_sts",
    "reversed_cs",
    "other",
]

POLLEN_VIABILITIES: list[str] = ["high", "medium", "low", "depleted"]

PHENO_STATUSES: list[str] = ["evaluating", "keeper", "breeder", "cull"]

# Fertigation & Reservoir Dosing enumerations
FERTIGATION_MODES: list[str] = ["off", "scheduled", "moisture_triggered"]
FERTIGATION_SCHEDULE_TYPES: list[str] = ["high_frequency", "interval", "fixed_times"]
DOSING_CHANNEL_ROLES: list[str] = [
    "silica",
    "cal_mag",
    "base_a",
    "base_b",
    "bloom_pk",
    "additive",
    "ph_down",
    "ph_up",
]
DOSING_ROLE_DEFAULT_ORDER: dict[str, int] = {
    "silica": 10,
    "cal_mag": 20,
    "base_a": 30,
    "base_b": 40,
    "bloom_pk": 50,
    "additive": 60,
    "ph_down": 90,
    "ph_up": 95,
}

# VPD status values
VPD_STATUS_OPTIMAL = "optimal"
VPD_STATUS_LOW = "low"
VPD_STATUS_HIGH = "high"
VPD_STATUS_UNKNOWN = "unknown"

# HA Events
EVENT_LOG_CREATED = f"{DOMAIN}_log_created"
EVENT_STAGE_CHANGED = f"{DOMAIN}_stage_changed"
EVENT_PHOTO_ADDED = f"{DOMAIN}_photo_added"
EVENT_HARVEST_RECORDED = f"{DOMAIN}_harvest_recorded"
EVENT_REMINDER_DUE = f"{DOMAIN}_reminder_due"
EVENT_FERTIGATION_SHOT = f"{DOMAIN}_fertigation_shot"
EVENT_FERTIGATION_EMERGENCY_STOP = f"{DOMAIN}_fertigation_emergency_stop"
EVENT_DOSING_RUN_COMPLETED = f"{DOMAIN}_dosing_run_completed"
EVENT_DOSING_SAFETY_ABORT = f"{DOMAIN}_dosing_safety_abort"
EVENT_LIGHT_SCHEDULE_TOGGLED = f"{DOMAIN}_light_schedule_toggled"
EVENT_CLIMATE_ACTION = f"{DOMAIN}_climate_action"
EVENT_ESPHOME_SYNCED = f"{DOMAIN}_esphome_synced"
EVENT_TIMELAPSE_GENERATED = f"{DOMAIN}_timelapse_generated"

# Climate control modes (Issues #5 & #6)
CLIMATE_CONTROL_MODES: list[str] = [
    "off",
    "manual",
    "auto_vpd",
    "auto_climate",
    "esphome_mimo",
]

# Services
SERVICE_LOG_ACTION = "log_action"
SERVICE_ADVANCE_STAGE = "advance_stage"
SERVICE_SET_STAGE = "set_stage"
SERVICE_CAPTURE_PHOTO = "capture_photo"
SERVICE_CREATE_PLANT = "create_plant"
SERVICE_RECORD_HARVEST = "record_harvest"
SERVICE_CREATE_REMINDER = "create_reminder"
SERVICE_COMPLETE_REMINDER = "complete_reminder"
SERVICE_FERTIGATE_PLANT = "fertigate_plant"
SERVICE_MIX_RESERVOIR_BATCH = "mix_reservoir_batch"
SERVICE_DOSE_CHANNEL = "dose_channel"
SERVICE_EMERGENCY_STOP = "emergency_stop"
SERVICE_SET_LIGHT_SCHEDULE = "set_light_schedule"
SERVICE_OVERRIDE_LIGHT = "override_light"
SERVICE_LOG_EXPENSE = "log_expense"
SERVICE_SET_CLIMATE_MODE = "set_climate_mode"
SERVICE_SYNC_CONTROLLER = "sync_controller"
SERVICE_GENERATE_TIMELAPSE = "generate_timelapse"

# Consumable / grow expense categories
EXPENSE_CATEGORIES: list[str] = [
    "seeds",
    "substrate",
    "nutrients",
    "equipment",
    "electricity",
    "other",
]

# Light schedule presets (label -> on_hours)
LIGHT_SCHEDULE_PRESETS: dict[str, int] = {
    "24/0": 24,
    "20/4": 20,
    "18/6": 18,
    "12/12": 12,
    "0/24": 0,
}

# Allowed photo MIME types / extensions
ALLOWED_IMAGE_EXTENSIONS: set[str] = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
MAX_PHOTO_SIZE_BYTES = 15 * 1024 * 1024  # 15 MB

# Timelapse generator & daily auto-snapshot constants (Issue #3)
TIMELAPSE_FORMATS: list[str] = ["gif", "webp", "mp4"]
TIMELAPSE_SUBDIR = "timelapses"
DEFAULT_TIMELAPSE_FPS = 4.0
DEFAULT_TIMELAPSE_MAX_WIDTH = 720
AUTO_SNAPSHOT_MODES: list[str] = ["lights_on_offset", "fixed_time"]

# Starter Breeders & Strains Catalogue (Issue #40, seeded once on first init/upgrade)
STARTER_BREEDERS: list[str] = [
    "Ace Seeds",
    "Barney's Farm",
    "Bodhi Seeds",
    "Compound Genetics",
    "DNA Genetics",
    "Dutch Passion",
    "Ethos Genetics",
    "Fast Buds",
    "Green House Seed Co.",
    "Homebred / Unknown",
    "Humboldt Seed Company",
    "In House Genetics",
    "Mephisto Genetics",
    "Night Owl Seeds",
    "Royal Queen Seeds",
    "Sensi Seeds",
    "Serious Seeds",
    "Sweet Seeds",
]

STARTER_STRAINS: list[tuple[str, str, str, int, str]] = [
    # (name, breeder, plant_type, expected_flower_days, lineage)
    ("AK-47", "Serious Seeds", "photoperiod", 60, "Colombian x Mexican x Thai x Afghani"),
    ("Amnesia Haze", "Royal Queen Seeds", "photoperiod", 75, "South Asian x Jamaican Landrace"),
    ("Blue Dream", "Humboldt Seed Company", "photoperiod", 65, "Blueberry x Haze"),
    ("Blueberry", "Dutch Passion", "photoperiod", 60, "Purple Thai x Thai x Afghani"),
    ("Blueberry Muffin", "Humboldt Seed Company", "photoperiod", 50, "Blueberry x Purple Panty Dropper"),
    ("Bubble Gum", "Serious Seeds", "photoperiod", 60, "Indiana Bubblegum"),
    ("Double Grape", "Mephisto Genetics", "autoflower", 70, "Sour Stomper x Grape Crinkle"),
    ("Forum Stomper", "Mephisto Genetics", "autoflower", 70, "GSC Forum Cut x Sour Stomper"),
    ("Gelato #33", "Homebred / Unknown", "photoperiod", 60, "Sunset Sherbet x Thin Mint GSC"),
    ("Girl Scout Cookies", "Homebred / Unknown", "photoperiod", 63, "OG Kush x Durban Poison"),
    ("Gorilla Glue #4 (GG4)", "Homebred / Unknown", "photoperiod", 63, "Chem's Sister x Sour Dubb x Chocolate Diesel"),
    ("Jack Herer", "Sensi Seeds", "photoperiod", 65, "Haze x Northern Lights #5 x Shiva Skunk"),
    ("Malawi", "Ace Seeds", "photoperiod", 84, "Malawi Sativa Landrace"),
    ("Mephisto's Wedding", "Mephisto Genetics", "autoflower", 75, "Wedding Cake x Double Grape x Creme de la Chem"),
    ("Northern Lights", "Sensi Seeds", "photoperiod", 56, "Afghani x Thai"),
    ("OG Kush", "DNA Genetics", "photoperiod", 63, "Chemdawg x Lemon Thai x Pakistani Kush"),
    ("Pineapple Express", "Barney's Farm", "photoperiod", 60, "Trainwreck x Hawaiian"),
    ("Purple Lemonade", "Fast Buds", "autoflower", 65, "Purple x Citrus Cali"),
    ("Skunk #1", "Sensi Seeds", "photoperiod", 55, "Afghani x Acapulco Gold x Colombian Gold"),
    ("Sour Diesel", "DNA Genetics", "photoperiod", 70, "Chemdawg 91 x Super Skunk"),
    ("Super Lemon Haze", "Green House Seed Co.", "photoperiod", 70, "Lemon Skunk x Super Silver Haze"),
    ("Wedding Cake", "Barney's Farm", "photoperiod", 60, "Triangle Kush x Animal Mints"),
    ("White Widow", "Green House Seed Co.", "photoperiod", 60, "Brazilian Sativa x South Indian Indica"),
    ("Zkittlez", "Barney's Farm", "photoperiod", 60, "Grape Ape x Grapefruit"),
]
