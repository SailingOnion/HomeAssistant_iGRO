/**
 * API client and formatting helpers for the iGro Home Assistant panel.
 */

export const STAGE_META = {
  germination: { label: "Germination", color: "#a16207", bg: "rgba(161, 98, 7, 0.16)", icon: "🌱" },
  seedling:    { label: "Seedling",    color: "#65a30d", bg: "rgba(101, 163, 13, 0.16)", icon: "🌿" },
  vegetative:  { label: "Vegetative",  color: "#16a34a", bg: "rgba(22, 163, 74, 0.16)", icon: "🪴" },
  flowering:   { label: "Flowering",   color: "#9333ea", bg: "rgba(147, 51, 234, 0.16)", icon: "🌸" },
  drying:      { label: "Drying",      color: "#d97706", bg: "rgba(217, 119, 6, 0.16)", icon: "🍂" },
  curing:      { label: "Curing",      color: "#0284c7", bg: "rgba(2, 132, 199, 0.16)", icon: "🫙" },
  harvested:   { label: "Harvested",   color: "#059669", bg: "rgba(5, 150, 105, 0.16)", icon: "✨" },
  archived:    { label: "Archived",    color: "#64748b", bg: "rgba(100, 116, 139, 0.16)", icon: "📦" },
};

export const LOG_TYPE_META = {
  water:        { label: "Water",        icon: "💧", color: "#0ea5e9" },
  feed:         { label: "Feed",         icon: "🧪", color: "#10b981" },
  training:     { label: "Training",     icon: "✂️", color: "#f59e0b" },
  defoliation:  { label: "Defoliation",  icon: "🍃", color: "#84cc16" },
  measurement:  { label: "Measurement",  icon: "📏", color: "#8b5cf6" },
  transplant:   { label: "Transplant",   icon: "🪴", color: "#a16207" },
  flush:        { label: "Flush",        icon: "🚿", color: "#06b6d4" },
  pest_issue:   { label: "Pest / Issue", icon: "🪲", color: "#ef4444" },
  pollination:  { label: "Pollination",  icon: "🌼", color: "#eab308" },
  reversal:     { label: "Reversal (STS/CS)", icon: "⚗️", color: "#ec4899" },
  stage_change: { label: "Stage Change", icon: "🔄", color: "#a855f7" },
  note:         { label: "Note",         icon: "📝", color: "#64748b" },
};

export const POLLEN_DONOR_META = {
  male:         { label: "Male Donor",       icon: "♂️", cls: "badge-info" },
  reversed_sts: { label: "Reversed (STS)",   icon: "⚗️", cls: "badge-warn" },
  reversed_cs:  { label: "Reversed (CS)",    icon: "⚗️", cls: "badge-warn" },
  other:        { label: "Other",            icon: "🌼", cls: "badge-muted" },
};

export const PHENO_STATUS_META = {
  evaluating: { label: "Evaluating", icon: "🔍", cls: "badge-info" },
  keeper:     { label: "Keeper",     icon: "🏆", cls: "badge-ok" },
  breeder:    { label: "Breeder",    icon: "🧬", cls: "badge-warn" },
  cull:       { label: "Cull",       icon: "❌", cls: "badge-danger" },
};

export const BREEDING_GENERATIONS = [
  "F1", "F2", "F3", "F4", "S1", "BX1", "BX2", "IX", "Polyhybrid", "Landrace", "Other",
];

export const SEED_TYPE_META = {
  feminized:  { label: "Feminized",  icon: "♀️", cls: "badge-ok" },
  regular:    { label: "Regular",    icon: "⚧️", cls: "badge-info" },
  autoflower: { label: "Autoflower", icon: "⚡", cls: "badge-warn" },
  fast:       { label: "Fast Version", icon: "⏱️", cls: "badge-info" },
  cbd:        { label: "CBD / Hemp", icon: "💚", cls: "badge-ok" },
  landrace:   { label: "Landrace",   icon: "🌍", cls: "badge-muted" },
};

export const EXPENSE_CATEGORY_META = {
  seeds:       { label: "Seeds / Clones", icon: "🌰", cls: "badge-ok" },
  substrate:   { label: "Substrate / Pots", icon: "🪨", cls: "badge-muted" },
  nutrients:   { label: "Nutrients", icon: "🧪", cls: "badge-info" },
  equipment:   { label: "Equipment", icon: "⚙️", cls: "badge-warn" },
  electricity: { label: "Electricity", icon: "⚡", cls: "badge-warn" },
  other:       { label: "Other", icon: "💵", cls: "badge-muted" },
};

export const DOSING_ROLE_META = {
  silica:   { label: "Silica",     icon: "🪨", order: 10 },
  cal_mag:  { label: "Cal-Mag",    icon: "🦴", order: 20 },
  base_a:   { label: "Base A",     icon: "🧪", order: 30 },
  base_b:   { label: "Base B",     icon: "🧫", order: 40 },
  bloom_pk: { label: "Bloom / PK", icon: "🌸", order: 50 },
  additive: { label: "Additive",   icon: "✨", order: 60 },
  ph_down:  { label: "pH Down",    icon: "🔻", order: 90 },
  ph_up:    { label: "pH Up",      icon: "🔺", order: 95 },
};

export const FERTIGATION_MODE_META = {
  off:                { label: "Off",                icon: "⏸", cls: "badge-muted" },
  scheduled:          { label: "Scheduled",          icon: "⏱", cls: "badge-ok" },
  moisture_triggered: { label: "Moisture Triggered", icon: "💧", cls: "badge-info" },
};

export const CLIMATE_MODE_META = {
  off:          { label: "Off (Monitor Only)", icon: "⏹", cls: "badge-muted" },
  manual:       { label: "Manual",             icon: "✋", cls: "badge-muted" },
  auto_vpd:     { label: "Auto VPD-Priority",  icon: "🌿", cls: "badge-ok" },
  auto_climate: { label: "Auto Temp/RH Band",  icon: "🌡️", cls: "badge-info" },
  esphome_mimo: { label: "ESPHome MIMO Sync",  icon: "🤖", cls: "badge-ok" },
};

export const REMINDER_ACTION_META = {
  water:        { label: "Water",        icon: "💧", color: "#0ea5e9" },
  feed:         { label: "Feed",         icon: "🧪", color: "#10b981" },
  training:     { label: "Training",     icon: "✂️", color: "#f59e0b" },
  defoliation:  { label: "Defoliation",  icon: "🍃", color: "#84cc16" },
  measurement:  { label: "Measurement",  icon: "📏", color: "#8b5cf6" },
  flush:        { label: "Flush",        icon: "🚿", color: "#06b6d4" },
  burp_jars:    { label: "Burp Jars",    icon: "🫙", color: "#0284c7" },
  stage_change: { label: "Stage Change", icon: "🔄", color: "#a855f7" },
  note:         { label: "Task / Note",  icon: "⏰", color: "#64748b" },
};

export const NUTRIENT_UNITS = ["mL/L", "mL/gal", "g/L", "g/gal", "tsp/gal", "mL", "g"];

export const ML_PER_US_GALLON = 3785.411784;

export function buildInlineFeedRecipePayload({
  recipeName,
  fallbackTitle,
  stage = null,
  weekStart = null,
  weekEnd = null,
  ph = null,
  ec = null,
  ppm = null,
  nutrients = [],
  notes = null,
} = {}) {
  const cleanNutrients = (nutrients || [])
    .filter((n) => n && String(n.name || "").trim())
    .map((n) => ({
      name: String(n.name).trim(),
      amount: n.amount !== undefined && n.amount !== null ? String(n.amount).trim() : "",
      unit: String(n.unit || "mL/L").trim() || "mL/L",
    }));
  if (!cleanNutrients.length) return null;

  const parseOptInt = (v) => {
    if (v === null || v === undefined || v === "") return null;
    const parsed = parseInt(v, 10);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const parseOptFloat = (v) => {
    if (v === null || v === undefined || v === "") return null;
    const parsed = parseFloat(v);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const name =
    String(recipeName || "").trim() ||
    String(fallbackTitle || "").trim() ||
    "Feed Recipe";

  return {
    name,
    stage: stage ? String(stage).trim() : null,
    week_start: parseOptInt(weekStart),
    week_end: parseOptInt(weekEnd),
    target_ph: parseOptFloat(ph),
    target_ec: parseOptFloat(ec),
    target_ppm: parseOptFloat(ppm),
    nutrients: cleanNutrients,
    notes: notes ? String(notes).trim() : null,
  };
}

export function scaleNutrientsForVolume(nutrients = [], waterVolumeMl = null) {
  const vol = parseFloat(waterVolumeMl);
  const hasVol = Number.isFinite(vol) && vol > 0;
  const liters = hasVol ? vol / 1000 : null;
  const gallons = hasVol ? vol / ML_PER_US_GALLON : null;

  return nutrients.map((item) => {
    const entry = { ...item };
    const qty = parseFloat(item.amount);
    const unit = (item.unit || "").trim();
    const lower = unit.toLowerCase();
    if (Number.isFinite(qty) && hasVol) {
      if (lower.endsWith("/l") || lower.endsWith("/liter")) {
        entry.total_amount = Math.round(qty * liters * 100) / 100;
        entry.total_unit = unit.split("/")[0].trim() || "mL";
      } else if (lower.endsWith("/gal") || lower.endsWith("/gallon")) {
        entry.total_amount = Math.round(qty * gallons * 100) / 100;
        entry.total_unit = unit.split("/")[0].trim() || "mL";
      } else {
        entry.total_amount = Math.round(qty * 100) / 100;
        entry.total_unit = unit;
      }
    }
    return entry;
  });
}

export const TRAINING_METHODS = [
  "LST (Low Stress Training)",
  "Topping",
  "FIM",
  "SCROG",
  "SOG",
  "Mainlining / Manifold",
  "Supercropping",
  "Lollipopping",
  "HST",
  "Other",
];

export function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const OPTION_LABEL_OVERRIDES = {
  dwc: "DWC",
  ph_down: "pH down",
  ph_up: "pH up",
};

export function formatOptionLabel(raw) {
  if (raw === null || raw === undefined) return "";
  const key = String(raw).trim().toLowerCase();
  if (!key) return "";
  if (OPTION_LABEL_OVERRIDES[key]) return OPTION_LABEL_OVERRIDES[key];
  const text = key.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatFileSize(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function computeBatchPlantNames(
  baseName,
  quantity = 1,
  existingPlants = [],
  startIndex = null
) {
  const qty = Math.max(1, Math.min(100, parseInt(quantity || 1, 10) || 1));
  const cleanBase = String(baseName || "").trim() || "Plant";
  let firstNum = 1;
  const parsedStart = startIndex !== null && startIndex !== "" ? parseInt(startIndex, 10) : NaN;
  if (Number.isFinite(parsedStart) && parsedStart >= 1) {
    firstNum = parsedStart;
  } else {
    const escaped = cleanBase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rx = new RegExp(`^${escaped}(?:\\s*#?\\s*(\\d+))?$`, "i");
    let highest = 0;
    for (const item of existingPlants || []) {
      const raw = typeof item === "string" ? item : item?.name || "";
      const trimmed = String(raw).trim();
      if (!trimmed) continue;
      const m = rx.exec(trimmed);
      if (!m) continue;
      const num = m[1] !== undefined ? parseInt(m[1], 10) : 1;
      if (Number.isFinite(num) && num > highest) highest = num;
    }
    firstNum = highest + 1;
  }
  const names = [];
  for (let i = 0; i < qty; i += 1) {
    names.push(`${cleanBase} #${firstNum + i}`);
  }
  return names;
}

export function computeNextPlantName(baseName, existingPlants = []) {
  return computeBatchPlantNames(baseName, 1, existingPlants)[0];
}

export function formatTemp(tempC, targetUnit = "°C") {
  if (tempC === null || tempC === undefined) return "—";
  if (targetUnit && targetUnit.toUpperCase().includes("F")) {
    const f = (tempC * 9) / 5 + 32;
    return `${f.toFixed(1)}°F`;
  }
  return `${Number(tempC).toFixed(1)}°C`;
}

export function formatDate(iso) {
  if (!iso) return "—";
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function toLocalDatetimeInput(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

export function fromLocalDatetimeInput(val) {
  if (!val) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function formatRelative(iso) {
  if (!iso) return "Never";
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  const diffMs = Date.now() - d.getTime();
  if (diffMs < -60000) {
    const futMins = Math.ceil(-diffMs / 60000);
    if (futMins < 60) return `In ${futMins}m`;
    const futHrs = Math.ceil(futMins / 60);
    if (futHrs < 24) return `In ${futHrs}h`;
    const futDays = Math.ceil(futHrs / 24);
    if (futDays === 1) return "Tomorrow";
    if (futDays < 30) return `In ${futDays}d`;
    return formatDate(iso);
  }
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days}d ago`;
  return formatDate(iso);
}

export function stageBadgeHtml(stage) {
  const meta = STAGE_META[stage] || { label: stage || "Unknown", color: "#64748b", bg: "rgba(100,116,139,0.16)", icon: "🌱" };
  return `<span class="badge" style="color:${meta.color};background:${meta.bg};border-color:${meta.color}40">${meta.icon} ${escapeHtml(meta.label)}</span>`;
}

export function vpdBadgeHtml(env) {
  if (env.vpd_kpa === null || env.vpd_kpa === undefined) {
    return `<span class="badge badge-muted">VPD —</span>`;
  }
  const st = env.vpd_status || "unknown";
  const cls =
    st === "optimal"
      ? "badge-ok"
      : st === "low"
      ? "badge-info"
      : st === "high"
      ? "badge-danger"
      : "badge-muted";
  return `<span class="badge ${cls}">VPD ${env.vpd_kpa.toFixed(2)} kPa</span>`;
}

export function downloadTextFile(filename, content, mimeType = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class IGroApi {
  constructor(hass) {
    this.hass = hass;
  }

  async getState() {
    return this.hass.callWS({ type: "igro/get_state" });
  }

  async subscribeUpdates(onEvent) {
    if (!this.hass?.connection?.subscribeMessage) {
      return null;
    }
    return this.hass.connection.subscribeMessage(onEvent, {
      type: "igro/subscribe",
    });
  }

  async listHaEntities() {
    return this.hass.callWS({ type: "igro/list_ha_entities" });
  }

  async createEnvironment(data) {
    return this.hass.callWS({ type: "igro/environments/create", data });
  }

  async updateEnvironment(environment_id, data) {
    return this.hass.callWS({ type: "igro/environments/update", environment_id, data });
  }

  async deleteEnvironment(environment_id) {
    return this.hass.callWS({ type: "igro/environments/delete", environment_id });
  }

  async setLightSchedule(environment_id, data) {
    return this.hass.callWS({
      type: "igro/environments/set_light_schedule",
      environment_id,
      data,
    });
  }

  async overrideLight(environment_id, { mode = null, duration_minutes = null, until_next_cycle = false } = {}) {
    return this.hass.callWS({
      type: "igro/environments/light_override",
      environment_id,
      mode,
      duration_minutes,
      until_next_cycle,
    });
  }

  async resetEnvironmentEnergy(environment_id) {
    return this.hass.callWS({
      type: "igro/environments/reset_energy",
      environment_id,
    });
  }

  async syncController(environment_id, force = true) {
    return this.hass.callWS({
      type: "igro/environments/sync_controller",
      environment_id,
      force,
    });
  }

  async createExpense(data) {
    return this.hass.callWS({ type: "igro/expenses/create", data });
  }

  async updateExpense(expense_id, data) {
    return this.hass.callWS({ type: "igro/expenses/update", expense_id, data });
  }

  async deleteExpense(expense_id) {
    return this.hass.callWS({ type: "igro/expenses/delete", expense_id });
  }

  async createPlant(data, { quantity = 1, start_index = null } = {}) {
    const payload = { type: "igro/plants/create", data };
    if (quantity && quantity > 1) payload.quantity = quantity;
    if (start_index !== null && start_index !== undefined && start_index !== "") {
      payload.start_index = start_index;
    }
    return this.hass.callWS(payload);
  }

  async updatePlant(plant_id, data) {
    return this.hass.callWS({ type: "igro/plants/update", plant_id, data });
  }

  async setPlantStage(plant_id, stage, notes = null, changed_at = null) {
    const payload = { type: "igro/plants/set_stage", plant_id, stage, notes };
    if (changed_at) payload.changed_at = changed_at;
    return this.hass.callWS(payload);
  }

  async setBatchPlantStage({
    plant_ids = null,
    environment_id = null,
    stage,
    notes = null,
    changed_at = null,
    auto_apply = true,
  }) {
    const payload = { type: "igro/plants/set_stage", stage, notes, auto_apply };
    if (plant_ids?.length) payload.plant_ids = plant_ids;
    if (environment_id) payload.environment_id = environment_id;
    if (changed_at) payload.changed_at = changed_at;
    return this.hass.callWS(payload);
  }

  async batchMovePlants(plant_ids, environment_id = null) {
    return this.hass.callWS({
      type: "igro/plants/batch_move",
      plant_ids,
      environment_id,
    });
  }

  async deletePlant(plant_id) {
    return this.hass.callWS({ type: "igro/plants/delete", plant_id });
  }

  async listLogs(filters = {}) {
    return this.hass.callWS({ type: "igro/logs/list", ...filters });
  }

  async createLog(data, { save_as_recipe = null } = {}) {
    const payload = { type: "igro/logs/create", data };
    if (save_as_recipe) payload.save_as_recipe = save_as_recipe;
    return this.hass.callWS(payload);
  }

  async createBatchLog(
    data,
    {
      plant_ids = null,
      environment_id = null,
      split_water_volume = false,
      save_as_recipe = null,
    } = {}
  ) {
    const payload = {
      type: "igro/logs/create",
      data,
      split_water_volume: Boolean(split_water_volume),
    };
    if (plant_ids?.length) payload.plant_ids = plant_ids;
    if (environment_id) payload.environment_id = environment_id;
    if (save_as_recipe) payload.save_as_recipe = save_as_recipe;
    return this.hass.callWS(payload);
  }

  async updateLog(log_id, data) {
    return this.hass.callWS({ type: "igro/logs/update", log_id, data });
  }

  async completeLog(log_id, data = {}) {
    return this.hass.callWS({ type: "igro/logs/complete", log_id, data });
  }

  async deleteLog(log_id) {
    return this.hass.callWS({ type: "igro/logs/delete", log_id });
  }

  async addStageHistory(plant_id, stage, started_at, notes = null) {
    return this.hass.callWS({
      type: "igro/stage_history/add",
      plant_id,
      stage,
      started_at,
      notes,
    });
  }

  async updateStageHistory(history_id, data) {
    return this.hass.callWS({
      type: "igro/stage_history/update",
      history_id,
      data,
    });
  }

  async deleteStageHistory(history_id) {
    return this.hass.callWS({ type: "igro/stage_history/delete", history_id });
  }

  async scheduleStageChange(plant_id, target_stage, scheduled_for, auto_apply = true, notes = null) {
    return this.hass.callWS({
      type: "igro/stage_schedule/create",
      plant_id,
      target_stage,
      scheduled_for,
      auto_apply,
      notes,
    });
  }

  async applyScheduledStageChange(schedule_id) {
    return this.hass.callWS({ type: "igro/stage_schedule/apply", schedule_id });
  }

  async cancelScheduledStageChange(schedule_id) {
    return this.hass.callWS({ type: "igro/stage_schedule/cancel", schedule_id });
  }

  async listPhotos(filters = {}) {
    return this.hass.callWS({ type: "igro/photos/list", ...filters });
  }

  async captureCameraPhoto({ camera_entity_id, plant_id = null, environment_id = null, stage = null, caption = null }) {
    return this.hass.callWS({
      type: "igro/photos/capture_camera",
      camera_entity_id,
      plant_id,
      environment_id,
      stage,
      caption,
    });
  }

  async deletePhoto(photo_id) {
    return this.hass.callWS({ type: "igro/photos/delete", photo_id });
  }

  async setCoverPhoto(plant_id, photo_id) {
    return this.hass.callWS({ type: "igro/photos/set_cover", plant_id, photo_id });
  }

  async listPresets(stage = null) {
    return this.hass.callWS({ type: "igro/presets/list", stage });
  }

  async createPreset(data) {
    return this.hass.callWS({ type: "igro/presets/create", data });
  }

  async updatePreset(preset_id, data) {
    return this.hass.callWS({ type: "igro/presets/update", preset_id, data });
  }

  async deletePreset(preset_id) {
    return this.hass.callWS({ type: "igro/presets/delete", preset_id });
  }

  async createGrowCycle(data) {
    return this.hass.callWS({ type: "igro/cycles/create", data });
  }

  async updateGrowCycle(cycle_id, data) {
    return this.hass.callWS({ type: "igro/cycles/update", cycle_id, data });
  }

  async deleteGrowCycle(cycle_id) {
    return this.hass.callWS({ type: "igro/cycles/delete", cycle_id });
  }

  async upsertHarvest(plant_id, data) {
    return this.hass.callWS({ type: "igro/harvests/upsert", plant_id, data });
  }

  async deleteHarvest(harvest_id) {
    return this.hass.callWS({ type: "igro/harvests/delete", harvest_id });
  }

  async addCuringLog(harvest_id, data) {
    return this.hass.callWS({ type: "igro/curing/add", harvest_id, data });
  }

  async deleteCuringLog(curing_log_id) {
    return this.hass.callWS({ type: "igro/curing/delete", curing_log_id });
  }

  async exportPlantReport(plant_id) {
    return this.hass.callWS({ type: "igro/reports/export", plant_id });
  }

  async listReminders(filters = {}) {
    return this.hass.callWS({ type: "igro/reminders/list", ...filters });
  }

  async createReminder(data) {
    return this.hass.callWS({ type: "igro/reminders/create", data });
  }

  async updateReminder(reminder_id, data) {
    return this.hass.callWS({ type: "igro/reminders/update", reminder_id, data });
  }

  async completeReminder(reminder_id, create_log = null) {
    const payload = { type: "igro/reminders/complete", reminder_id };
    if (create_log !== null) payload.create_log = create_log;
    return this.hass.callWS(payload);
  }

  async deleteReminder(reminder_id) {
    return this.hass.callWS({ type: "igro/reminders/delete", reminder_id });
  }

  async createPollenBatch(data) {
    return this.hass.callWS({ type: "igro/pollen/create", data });
  }

  async updatePollenBatch(batch_id, data) {
    return this.hass.callWS({ type: "igro/pollen/update", batch_id, data });
  }

  async deletePollenBatch(batch_id) {
    return this.hass.callWS({ type: "igro/pollen/delete", batch_id });
  }

  async createBreedingCross(data) {
    return this.hass.callWS({ type: "igro/crosses/create", data });
  }

  async updateBreedingCross(cross_id, data) {
    return this.hass.callWS({ type: "igro/crosses/update", cross_id, data });
  }

  async harvestCrossSeeds(cross_id, data) {
    return this.hass.callWS({ type: "igro/crosses/harvest_seeds", cross_id, data });
  }

  async deleteBreedingCross(cross_id) {
    return this.hass.callWS({ type: "igro/crosses/delete", cross_id });
  }

  async createSeedBatch(data) {
    return this.hass.callWS({ type: "igro/seed_batches/create", data });
  }

  async updateSeedBatch(batch_id, data) {
    return this.hass.callWS({ type: "igro/seed_batches/update", batch_id, data });
  }

  async popSeeds(batch_id, data) {
    return this.hass.callWS({ type: "igro/seed_batches/pop", batch_id, data });
  }

  async deleteSeedBatch(batch_id) {
    return this.hass.callWS({ type: "igro/seed_batches/delete", batch_id });
  }

  async takeClones(mother_plant_id, data) {
    return this.hass.callWS({ type: "igro/plants/take_clones", mother_plant_id, data });
  }

  async createPhenoHunt(data) {
    return this.hass.callWS({ type: "igro/pheno_hunts/create", data });
  }

  async updatePhenoHunt(hunt_id, data) {
    return this.hass.callWS({ type: "igro/pheno_hunts/update", hunt_id, data });
  }

  async deletePhenoHunt(hunt_id) {
    return this.hass.callWS({ type: "igro/pheno_hunts/delete", hunt_id });
  }

  async upsertPhenoScore(pheno_hunt_id, plant_id, data) {
    return this.hass.callWS({
      type: "igro/pheno_scores/upsert",
      pheno_hunt_id,
      plant_id,
      data,
    });
  }

  async deletePhenoScore(score_id) {
    return this.hass.callWS({ type: "igro/pheno_scores/delete", score_id });
  }

  async createReservoir(data) {
    return this.hass.callWS({ type: "igro/reservoirs/create", data });
  }

  async updateReservoir(reservoir_id, data) {
    return this.hass.callWS({ type: "igro/reservoirs/update", reservoir_id, data });
  }

  async deleteReservoir(reservoir_id) {
    return this.hass.callWS({ type: "igro/reservoirs/delete", reservoir_id });
  }

  async mixReservoirBatch(reservoir_id, preset_id, target_volume_l) {
    return this.hass.callWS({
      type: "igro/reservoirs/mix_batch",
      reservoir_id,
      preset_id,
      target_volume_l,
    });
  }

  async autoTrimReservoir(reservoir_id) {
    return this.hass.callWS({ type: "igro/reservoirs/auto_trim", reservoir_id });
  }

  async emergencyStop(reason = null) {
    return this.hass.callWS({ type: "igro/reservoirs/emergency_stop", reason });
  }

  async clearReservoirLockout(reservoir_id) {
    return this.hass.callWS({ type: "igro/reservoirs/clear_lockout", reservoir_id });
  }

  async createDosingChannel(data) {
    return this.hass.callWS({ type: "igro/dosing_channels/create", data });
  }

  async updateDosingChannel(channel_id, data) {
    return this.hass.callWS({ type: "igro/dosing_channels/update", channel_id, data });
  }

  async deleteDosingChannel(channel_id) {
    return this.hass.callWS({ type: "igro/dosing_channels/delete", channel_id });
  }

  async doseChannel(channel_id, dose_ml, run_type = "manual_dose") {
    return this.hass.callWS({
      type: "igro/dosing_channels/dose",
      channel_id,
      dose_ml,
      run_type,
    });
  }

  async refillChannel(channel_id, remaining_ml = null) {
    return this.hass.callWS({
      type: "igro/dosing_channels/refill",
      channel_id,
      remaining_ml,
    });
  }

  async upsertFertigationSchedule(plant_id, data) {
    return this.hass.callWS({ type: "igro/fertigation/upsert", plant_id, data });
  }

  async deleteFertigationSchedule(plant_id) {
    return this.hass.callWS({ type: "igro/fertigation/delete", plant_id });
  }

  async runFertigationShot(plant_id, duration_s = null) {
    const payload = { type: "igro/fertigation/run_shot", plant_id };
    if (duration_s !== null) payload.duration_s = duration_s;
    return this.hass.callWS(payload);
  }

  async getPlantAnalytics(plant_id, days = null) {
    const payload = { type: "igro/analytics/plant", plant_id };
    if (days !== null) payload.days = days;
    return this.hass.callWS(payload);
  }

  async getTimelapseCapabilities() {
    return this.hass.callWS({ type: "igro/timelapses/capabilities" });
  }

  async listTimelapses(filters = {}) {
    return this.hass.callWS({ type: "igro/timelapses/list", ...filters });
  }

  async generateTimelapse(data) {
    return this.hass.callWS({ type: "igro/timelapses/generate", ...data });
  }

  async deleteTimelapse(timelapse_id) {
    return this.hass.callWS({ type: "igro/timelapses/delete", timelapse_id });
  }

  async createBreeder(data) {
    return this.hass.callWS({ type: "igro/breeders/create", data });
  }

  async updateBreeder(breeder_id, data) {
    return this.hass.callWS({ type: "igro/breeders/update", breeder_id, data });
  }

  async deleteBreeder(breeder_id) {
    return this.hass.callWS({ type: "igro/breeders/delete", breeder_id });
  }

  async createStrain(data) {
    return this.hass.callWS({ type: "igro/strains/create", data });
  }

  async updateStrain(strain_id, data) {
    return this.hass.callWS({ type: "igro/strains/update", strain_id, data });
  }

  async deleteStrain(strain_id) {
    return this.hass.callWS({ type: "igro/strains/delete", strain_id });
  }

  async getHaHistory(entity_ids = [], hours = 24) {
    const valid = entity_ids.filter(Boolean);
    if (!valid.length) return {};
    const end = new Date();
    const start = new Date(end.getTime() - hours * 3600 * 1000);
    return this.hass.callWS({
      type: "history/history_during_period",
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      entity_ids: valid,
      minimal_response: true,
      no_attributes: true,
      significant_changes_only: false,
    });
  }

  async uploadPhoto(formData) {
    const url = "/api/igro/photos/upload";
    let resp;
    if (typeof this.hass.fetchWithAuth === "function") {
      resp = await this.hass.fetchWithAuth(url, { method: "POST", body: formData });
    } else {
      const token = this.hass.auth?.data?.access_token;
      resp = await fetch(url, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
    }
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(json.error || `Upload failed (${resp.status})`);
    }
    return json;
  }
}
