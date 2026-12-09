/**
 * Modal builders for iGro (Plant, Environment, Journal Log, Photo Upload / Camera Snap, Lightbox).
 */

import {
  BREEDING_GENERATIONS,
  CLIMATE_MODE_META,
  DOSING_ROLE_META,
  EXPENSE_CATEGORY_META,
  FERTIGATION_MODE_META,
  LOG_TYPE_META,
  NUTRIENT_UNITS,
  PHENO_STATUS_META,
  POLLEN_DONOR_META,
  REMINDER_ACTION_META,
  SEED_TYPE_META,
  STAGE_META,
  TRAINING_METHODS,
  computeNextPlantName,
  escapeHtml,
  formatDateTime,
  formatFileSize,
  formatOptionLabel,
  scaleNutrientsForVolume,
  stageBadgeHtml,
  toLocalDatetimeInput,
} from "./api.js?v=1.7.0";
import { renderLineChartSvg } from "./charts.js?v=1.7.0";

function entityCheckListHtml(entities = [], selected = [], fieldName, emptyLabel) {
  const selSet = new Set(selected || []);
  const allItems = [...entities];
  for (const sid of selSet) {
    if (!allItems.some((e) => e.entity_id === sid)) {
      allItems.push({ entity_id: sid, name: sid, state: "" });
    }
  }
  if (!allItems.length) {
    return `<div style="font-size:12px;color:var(--igro-text-muted);padding:8px;border:1px dashed var(--igro-border);border-radius:8px;">${escapeHtml(emptyLabel)}</div>`;
  }
  return `
    <div style="max-height:130px;overflow-y:auto;border:1px solid var(--igro-border);border-radius:8px;padding:6px 8px;display:flex;flex-direction:column;gap:5px;background:var(--igro-surface-2);">
      ${allItems
        .map(
          (e) => `
        <label style="display:flex;align-items:center;gap:7px;font-size:12px;cursor:pointer;">
          <input type="checkbox" name="${escapeHtml(fieldName)}" value="${escapeHtml(e.entity_id)}" ${selSet.has(e.entity_id) ? "checked" : ""} />
          <span><strong>${escapeHtml(e.name)}</strong> <span style="color:var(--igro-text-muted);">(${escapeHtml(e.entity_id)})</span></span>
        </label>
      `
        )
        .join("")}
    </div>
  `;
}

function entityOptionsHtml(entities = [], selected = "", placeholder = "None") {
  const opts = [`<option value="">${escapeHtml(placeholder)}</option>`];
  const seen = new Set();
  for (const e of entities) {
    seen.add(e.entity_id);
    const sel = e.entity_id === selected ? "selected" : "";
    opts.push(
      `<option value="${escapeHtml(e.entity_id)}" ${sel}>${escapeHtml(e.name)} (${escapeHtml(e.entity_id)})</option>`
    );
  }
  if (selected && !seen.has(selected)) {
    opts.push(`<option value="${escapeHtml(selected)}" selected>${escapeHtml(selected)}</option>`);
  }
  return opts.join("");
}

function strainSelectFieldHtml(
  strains = [],
  selectedName = "",
  fieldName = "strain",
  emptyLabel = "Select strain..."
) {
  const cleanSel = (selectedName || "").trim();
  const hasMatch =
    cleanSel &&
    strains.some((s) => (s.name || "").toLowerCase() === cleanSel.toLowerCase());
  const opts = [`<option value="">${escapeHtml(emptyLabel)}</option>`];
  for (const s of strains) {
    const sel =
      cleanSel && (s.name || "").toLowerCase() === cleanSel.toLowerCase()
        ? "selected"
        : "";
    const metaLabel = s.breeder_name ? ` (${s.breeder_name})` : "";
    opts.push(
      `<option value="${escapeHtml(s.name)}" data-breeder="${escapeHtml(s.breeder_name || "")}" data-plant-type="${escapeHtml(s.plant_type || "")}" data-flower-days="${s.expected_flower_days ?? ""}" ${sel}>${escapeHtml(s.name)}${escapeHtml(metaLabel)}</option>`
    );
  }
  if (cleanSel && !hasMatch) {
    opts.push(
      `<option value="${escapeHtml(cleanSel)}" selected>${escapeHtml(cleanSel)}</option>`
    );
  }
  opts.push(`<option value="__new__">+ Add new strain...</option>`);
  return `
    <select class="select" name="${escapeHtml(fieldName)}" data-catalogue-select="strain">
      ${opts.join("")}
    </select>
    <input class="input" name="${escapeHtml(fieldName)}_custom" data-catalogue-custom="strain" placeholder="Enter new strain name..." style="display:none;margin-top:6px;" />
  `;
}

function breederSelectFieldHtml(
  breeders = [],
  selectedName = "",
  fieldName = "breeder",
  emptyLabel = "Select breeder..."
) {
  const cleanSel = (selectedName || "").trim();
  const hasMatch =
    cleanSel &&
    breeders.some((b) => (b.name || "").toLowerCase() === cleanSel.toLowerCase());
  const opts = [`<option value="">${escapeHtml(emptyLabel)}</option>`];
  for (const b of breeders) {
    const sel =
      cleanSel && (b.name || "").toLowerCase() === cleanSel.toLowerCase()
        ? "selected"
        : "";
    opts.push(
      `<option value="${escapeHtml(b.name)}" ${sel}>${escapeHtml(b.name)}</option>`
    );
  }
  if (cleanSel && !hasMatch) {
    opts.push(
      `<option value="${escapeHtml(cleanSel)}" selected>${escapeHtml(cleanSel)}</option>`
    );
  }
  opts.push(`<option value="__new__">+ Add new breeder...</option>`);
  return `
    <select class="select" name="${escapeHtml(fieldName)}" data-catalogue-select="breeder">
      ${opts.join("")}
    </select>
    <input class="input" name="${escapeHtml(fieldName)}_custom" data-catalogue-custom="breeder" placeholder="Enter new breeder name..." style="display:none;margin-top:6px;" />
  `;
}

export function renderPlantModal(plant, state, haEntities) {
  const isEdit = Boolean(plant?.id);
  const meta = state.meta || {};
  const stages = meta.stages || Object.keys(STAGE_META);
  const plantTypes = meta.plant_types || ["photoperiod", "autoflower", "clone", "vegetable", "herb", "houseplant", "other"];
  const mediums = meta.mediums || ["soil", "coco", "hydroponic", "dwc", "living_soil", "rockwool", "other"];
  const startDate = (plant?.started_at || new Date().toISOString()).slice(0, 10);
  const strains = state.strains || [];
  const breeders = state.breeders || [];
  const autoNameHint = isEdit
    ? "e.g. Northern Lights #1"
    : `Auto: ${computeNextPlantName(plant?.strain || "Northern Lights", state.plants || [])}`;

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "Edit Plant" : "🌱 Add New Plant"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="plant-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Strain / Cultivar</label>
                ${strainSelectFieldHtml(strains, plant?.strain || "", "strain", "Select strain...")}
              </div>
              <div class="form-field">
                <label class="form-label">Breeder / Source</label>
                ${breederSelectFieldHtml(breeders, plant?.breeder || "", "breeder", "Select breeder...")}
              </div>
              <div class="form-field full">
                <label class="form-label">${isEdit ? "Plant Name *" : "Plant Name (optional - defaults to Strain #N)"}</label>
                <input class="input" name="name" id="plant-name-input" ${isEdit ? "required" : ""} placeholder="${escapeHtml(autoNameHint)}" value="${escapeHtml(plant?.name || "")}" />
              </div>
              ${
                !isEdit
                  ? `
                    <div class="form-field">
                      <label class="form-label">Quantity (Batch Create 1-100)</label>
                      <input class="input" type="number" min="1" max="100" step="1" name="quantity" id="plant-quantity-input" value="1" />
                    </div>
                    <div class="form-field">
                      <label class="form-label">Starting # (optional, for batches)</label>
                      <input class="input" type="number" min="1" max="10000" step="1" name="start_index" id="plant-start-index-input" placeholder="Auto" />
                    </div>
                    <div class="form-field full" id="plant-batch-preview" style="display:none;padding:9px 12px;border-radius:10px;background:var(--igro-accent-soft);border:1px solid var(--igro-accent);font-size:12px;font-weight:600;"></div>
                  `
                  : ""
              }
              <div class="form-field">
                <label class="form-label">Plant Type</label>
                <select class="select" name="plant_type">
                  ${plantTypes.map((t) => `<option value="${t}" ${plant?.plant_type === t ? "selected" : ""}>${escapeHtml(formatOptionLabel(t))}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Grow Stage</label>
                <select class="select" name="stage">
                  ${stages.map((s) => `<option value="${s}" ${(plant?.stage || "germination") === s ? "selected" : ""}>${escapeHtml(STAGE_META[s]?.label || formatOptionLabel(s))}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Environment / Tent</label>
                <select class="select" name="environment_id">
                  <option value="">Unassigned</option>
                  ${(state.environments || []).map((e) => `<option value="${escapeHtml(e.id)}" ${plant?.environment_id === e.id ? "selected" : ""}>${escapeHtml(e.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Grow Cycle (optional)</label>
                <select class="select" name="grow_cycle_id">
                  <option value="">None</option>
                  ${(state.grow_cycles || []).map((c) => `<option value="${escapeHtml(c.id)}" ${plant?.grow_cycle_id === c.id ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Start Date</label>
                <input class="input" type="date" name="started_at" value="${escapeHtml(startDate)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Grow Medium</label>
                <select class="select" name="medium">
                  ${mediums.map((m) => `<option value="${m}" ${(plant?.medium || "soil") === m ? "selected" : ""}>${escapeHtml(formatOptionLabel(m))}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Pot Size</label>
                <input class="input" name="pot_size" placeholder="e.g. 5 gal fabric" value="${escapeHtml(plant?.pot_size || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Expected Flower Days</label>
                <input class="input" type="number" min="1" max="365" name="expected_flower_days" placeholder="e.g. 63" value="${plant?.expected_flower_days ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Seed Pack (Vault)</label>
                <select class="select" name="seed_batch_id">
                  <option value="">None / Unlinked</option>
                  ${(state.seed_batches || []).map((sb) => `<option value="${escapeHtml(sb.id)}" ${plant?.seed_batch_id === sb.id ? "selected" : ""}>${escapeHtml(sb.name)}${sb.breeder ? ` (${escapeHtml(sb.breeder)})` : ""}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Mother Plant (if Clone)</label>
                <select class="select" name="mother_plant_id">
                  <option value="">None (From Seed)</option>
                  ${(state.plants || []).filter((p) => p.id !== plant?.id).map((p) => `<option value="${escapeHtml(p.id)}" ${plant?.mother_plant_id === p.id ? "selected" : ""}>${p.is_mother ? "👑 " : ""}${escapeHtml(p.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Clone Rooting Status</label>
                <select class="select" name="clone_rooted">
                  <option value="" ${plant?.clone_rooted === null || plant?.clone_rooted === undefined ? "selected" : ""}>N/A or Rooting in Dome</option>
                  <option value="1" ${plant?.clone_rooted === 1 || plant?.clone_rooted === true ? "selected" : ""}>✅ Rooted (Success)</option>
                  <option value="0" ${plant?.clone_rooted === 0 || plant?.clone_rooted === false ? "selected" : ""}>❌ Failed to Root</option>
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Rooting Days</label>
                <input class="input" type="number" min="0" max="90" name="rooting_days" placeholder="e.g. 10" value="${plant?.rooting_days ?? ""}" />
              </div>
              <div class="form-field full">
                <label style="display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
                  <input type="checkbox" name="is_mother" ${plant?.is_mother ? "checked" : ""} />
                  <span>👑 Flag as Mother Plant (tracks clone cuts, strike rate &amp; lineage tree)</span>
                </label>
              </div>
              <div class="form-field">
                <label class="form-label">Soil Moisture Sensor (HA)</label>
                <select class="select" name="soil_moisture_entity_id">
                  ${entityOptionsHtml(haEntities.moisture, plant?.soil_moisture_entity_id, "None")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Dedicated Camera (HA)</label>
                <select class="select" name="camera_entity_id">
                  ${entityOptionsHtml(haEntities.cameras, plant?.camera_entity_id, "Inherit from environment")}
                </select>
              </div>
              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">📸 Daily Auto-Snapshot (Timelapse Helper)</div>
              <div class="form-field full">
                <label style="display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
                  <input type="checkbox" name="auto_snapshot_enabled" ${plant?.auto_snapshot_enabled ? "checked" : ""} />
                  <span>Automatically snap a daily camera photo for this plant (no YAML needed)</span>
                </label>
              </div>
              <div class="form-field">
                <label class="form-label">Daily Capture Time</label>
                <input class="input" type="time" name="auto_snapshot_time" value="${escapeHtml(plant?.auto_snapshot_time || "12:00")}" />
              </div>
              <div class="form-field" style="justify-content:flex-end;">
                <label style="display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:600;cursor:pointer;margin-top:20px;">
                  <input type="checkbox" name="auto_snapshot_only_lights_on" ${plant?.auto_snapshot_only_lights_on !== false ? "checked" : ""} />
                  <span>Only capture while lights are ON</span>
                </label>
              </div>
              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Phenotype notes, germination method, goals...">${escapeHtml(plant?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary" id="plant-submit-btn">${isEdit ? "Save Changes" : "Create Plant"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderEnvironmentModal(env, state, haEntities) {
  const isEdit = Boolean(env?.id);
  const envTypes = state.meta?.environment_types || ["tent", "room", "cabinet", "greenhouse", "outdoor", "drying_tent", "other"];

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "Edit Environment" : "⛺ Add Grow Environment"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="env-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label">Name *</label>
                <input class="input" name="name" required placeholder="e.g. 4x4 Flower Tent" value="${escapeHtml(env?.name || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Type</label>
                <select class="select" name="env_type">
                  ${envTypes.map((t) => `<option value="${t}" ${(env?.env_type || "tent") === t ? "selected" : ""}>${escapeHtml(formatOptionLabel(t))}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Dimensions</label>
                <input class="input" name="dimensions" placeholder="e.g. 4x4x6.5 ft" value="${escapeHtml(env?.dimensions || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Light Schedule</label>
                <input class="input" name="light_schedule" placeholder="18/6 or 12/12" value="${escapeHtml(env?.light_schedule || "18/6")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Light Wattage (W, for g/W)</label>
                <input class="input" type="number" step="5" min="0" name="light_wattage" placeholder="e.g. 480" value="${env?.light_wattage ?? ""}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Leaf Temp Offset (°C for VPD)</label>
                <input class="input" type="number" step="0.5" name="leaf_temp_offset_c" value="${env?.leaf_temp_offset_c ?? -2.0}" />
              </div>

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">🔗 Link Home Assistant Sensors & Devices</div>

              <div class="form-field">
                <label class="form-label">Temperature Sensor</label>
                <select class="select" name="temp_entity_id">
                  ${entityOptionsHtml(haEntities.temperature, env?.temp_entity_id, "None")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Humidity Sensor</label>
                <select class="select" name="humidity_entity_id">
                  ${entityOptionsHtml(haEntities.humidity, env?.humidity_entity_id, "None")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">CO₂ Sensor</label>
                <select class="select" name="co2_entity_id">
                  ${entityOptionsHtml(haEntities.co2, env?.co2_entity_id, "None")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Tent Camera</label>
                <select class="select" name="camera_entity_id">
                  ${entityOptionsHtml(haEntities.cameras, env?.camera_entity_id, "None")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Grow Light Switch / Entity</label>
                <select class="select" name="light_entity_id">
                  ${entityOptionsHtml(haEntities.controls, env?.light_entity_id, "None")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Exhaust / Fan Entity</label>
                <select class="select" name="exhaust_entity_id">
                  ${entityOptionsHtml(haEntities.controls, env?.exhaust_entity_id, "None")}
                </select>
              </div>
              <div class="form-field full">
                <label class="form-label">Humidifier / Dehumidifier Entity</label>
                <select class="select" name="humidifier_entity_id">
                  ${entityOptionsHtml(haEntities.controls, env?.humidifier_entity_id, "None")}
                </select>
              </div>

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">💡 Automated Light On/Off Schedule (Controls Grow Light Entity)</div>

              <div class="form-field full">
                <label style="display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
                  <input type="checkbox" name="light_schedule_enabled" ${env?.light_schedule_enabled ? "checked" : ""} />
                  <span>Enable automated light switch timer (turns bound Grow Light Entity on &amp; off)</span>
                </label>
              </div>
              <div class="form-field full">
                <label class="form-label">Quick Photoperiod Presets</label>
                <div class="chip-selector">
                  ${["24/0", "20/4", "18/6", "12/12", "0/24"]
                    .map(
                      (preset) =>
                        `<button type="button" class="chip-opt ${(env?.light_schedule || "18/6") === preset ? "selected" : ""}" data-light-preset="${preset}">${preset}</button>`
                    )
                    .join("")}
                </div>
              </div>
              <div class="form-field">
                <label class="form-label">Lights On Time (Local)</label>
                <input class="input" type="time" name="light_on_time" value="${escapeHtml(env?.light_on_time || "06:00")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Lights Off Time (Local)</label>
                <input class="input" type="time" name="light_off_time" value="${escapeHtml(env?.light_off_time || "00:00")}" />
              </div>
              <div class="form-field">
                <label class="form-label">High-Temp Safety Cutoff (°C)</label>
                <input class="input" type="number" step="0.5" min="20" max="50" name="light_high_temp_cutoff_c" placeholder="Optional (e.g. 32)" value="${env?.light_high_temp_cutoff_c ?? ""}" />
              </div>
              <div class="form-field" style="justify-content:center;">
                <label style="display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:600;cursor:pointer;margin-top:16px;">
                  <input type="checkbox" name="light_auto_stage_flip" ${env?.light_auto_stage_flip ? "checked" : ""} />
                  <span>Auto-flip 18/6 ↔ 12/12 on Stage</span>
                </label>
              </div>

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">☀️ Lighting Intensity — PPFD / PAR &amp; Daily Light Integral (DLI)</div>

              <div class="form-field full">
                <label class="form-label">PPFD / PAR or Lux Sensor (auto-converts Lux → PPFD)</label>
                <select class="select" name="light_sensor_entity_id">
                  ${entityOptionsHtml([...(haEntities.illuminance || []), ...(haEntities.sensors || [])], env?.light_sensor_entity_id, "None")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Lux → PPFD Factor</label>
                <input class="input" type="number" step="0.0005" min="0.001" max="1" name="lux_to_ppfd_factor" value="${env?.lux_to_ppfd_factor ?? 0.015}" />
              </div>
              <div class="form-field">
                <label class="form-label">Light Power Sensor (W, optional)</label>
                <select class="select" name="light_power_entity_id">
                  ${entityOptionsHtml(haEntities.power, env?.light_power_entity_id, "None")}
                </select>
              </div>
              <div class="form-field full">
                <div class="chip-selector">
                  <button type="button" class="chip-opt" data-lux-factor="0.015">Full-Spec LED (0.015)</button>
                  <button type="button" class="chip-opt" data-lux-factor="0.014">Cool LED (0.014)</button>
                  <button type="button" class="chip-opt" data-lux-factor="0.012">HPS (0.012)</button>
                  <button type="button" class="chip-opt" data-lux-factor="0.0185">Sunlight (0.0185)</button>
                </div>
              </div>
              <div class="form-field">
                <label class="form-label">Min DLI Target (mol/m²/d)</label>
                <input class="input" type="number" step="1" min="0" max="100" name="target_dli_min" placeholder="Auto (stage)" value="${env?.target_dli_min ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Max DLI Target (mol/m²/d)</label>
                <input class="input" type="number" step="1" min="0" max="100" name="target_dli_max" placeholder="Auto (stage)" value="${env?.target_dli_max ?? ""}" />
              </div>

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">📸 Daily Lights-On Camera Snapshot (Timelapse Helper)</div>
              <div class="form-field full">
                <label style="display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
                  <input type="checkbox" name="auto_snapshot_enabled" ${env?.auto_snapshot_enabled ? "checked" : ""} />
                  <span>Schedule an automatic daily tent camera snapshot (no manual YAML automation required)</span>
                </label>
              </div>
              <div class="form-field">
                <label class="form-label">Snapshot Timing Mode</label>
                <select class="select" name="auto_snapshot_mode">
                  <option value="lights_on_offset" ${(env?.auto_snapshot_mode || "lights_on_offset") === "lights_on_offset" ? "selected" : ""}>After Lights-On (Offset)</option>
                  <option value="fixed_time" ${env?.auto_snapshot_mode === "fixed_time" ? "selected" : ""}>Fixed Local Time</option>
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Lights-On Offset (min)</label>
                <input class="input" type="number" step="5" min="0" max="720" name="auto_snapshot_offset_min" value="${env?.auto_snapshot_offset_min ?? 30}" />
              </div>
              <div class="form-field">
                <label class="form-label">Fixed Daily Time (if Fixed mode)</label>
                <input class="input" type="time" name="auto_snapshot_time" value="${escapeHtml(env?.auto_snapshot_time || "12:00")}" />
              </div>
              <div class="form-field" style="justify-content:flex-end;">
                <label style="display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:600;cursor:pointer;margin-top:20px;">
                  <input type="checkbox" name="auto_snapshot_only_lights_on" ${env?.auto_snapshot_only_lights_on !== false ? "checked" : ""} />
                  <span>Only capture while lights are ON</span>
                </label>
              </div>
              ${
                env?.last_auto_snapshot_date
                  ? `<div class="form-field full" style="font-size:11px;color:var(--igro-text-muted);">Last auto-snapshot captured: <strong>${escapeHtml(env.last_auto_snapshot_date)}</strong></div>`
                  : ""
              }

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">⚡ Energy, Power &amp; Electricity Cost Tracking</div>

              <div class="form-field full">
                <label class="form-label">Power Sensors (W / kW — live draw &amp; Riemann kWh fallback)</label>
                ${entityCheckListHtml(haEntities.power, env?.power_entity_ids, "power_entity_ids", "No W/kW power sensors found in Home Assistant.")}
              </div>
              <div class="form-field full">
                <label class="form-label">Cumulative Energy Sensors (kWh / Wh — preferred for exact kWh)</label>
                ${entityCheckListHtml(haEntities.energy, env?.energy_entity_ids, "energy_entity_ids", "No kWh/Wh energy sensors found in Home Assistant.")}
              </div>
              <div class="form-field full">
                <label class="form-label">Live Tariff Sensor (optional — e.g. Octopus Agile / Time-of-Use)</label>
                <select class="select" name="tariff_entity_id">
                  ${entityOptionsHtml(haEntities.sensors, env?.tariff_entity_id, "None (use fixed electricity rate below)")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Fixed Electricity Rate (per kWh)</label>
                <input class="input" type="number" step="0.001" min="0" name="electricity_rate" placeholder="e.g. 0.28" value="${env?.electricity_rate ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Currency Symbol</label>
                <input class="input" name="currency" maxlength="6" placeholder="e.g. $, £, €" value="${escapeHtml(env?.currency || (state.meta?.currency === "GBP" ? "£" : state.meta?.currency === "EUR" ? "€" : "$"))}" />
              </div>
              ${
                isEdit && (env?.cumulative_energy_kwh > 0 || env?.cumulative_energy_cost > 0)
                  ? `<div class="form-field full" style="display:flex;flex-direction:row;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border-radius:8px;background:var(--igro-surface-2);border:1px solid var(--igro-border);font-size:12px;">
                      <span>Tracked so far: <strong>${env.cumulative_energy_kwh} kWh</strong> · <strong>${escapeHtml(env.currency || "$")}${Number(env.cumulative_energy_cost || 0).toFixed(2)}</strong></span>
                      <button type="button" class="btn btn-sm btn-danger" data-reset-env-energy="${escapeHtml(env.id)}">↺ Reset Counters</button>
                    </div>`
                  : ""
              }

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">🎯 Target Alert Ranges (optional — VPD auto-adapts to plant stage if blank)</div>

              <div class="form-field">
                <label class="form-label">Min VPD (kPa)</label>
                <input class="input" type="number" step="0.05" name="target_vpd_min" placeholder="Auto" value="${env?.target_vpd_min ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Max VPD (kPa)</label>
                <input class="input" type="number" step="0.05" name="target_vpd_max" placeholder="Auto" value="${env?.target_vpd_max ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Min Temp (°C)</label>
                <input class="input" type="number" step="0.5" name="target_temp_min_c" placeholder="e.g. 20" value="${env?.target_temp_min_c ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Max Temp (°C)</label>
                <input class="input" type="number" step="0.5" name="target_temp_max_c" placeholder="e.g. 28" value="${env?.target_temp_max_c ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Min Humidity (%)</label>
                <input class="input" type="number" step="1" name="target_humidity_min" placeholder="e.g. 45" value="${env?.target_humidity_min ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Max Humidity (%)</label>
                <input class="input" type="number" step="1" name="target_humidity_max" placeholder="e.g. 65" value="${env?.target_humidity_max ?? ""}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Light model, exhaust CFM, ducting notes...">${escapeHtml(env?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Environment" : "Create Environment"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderScaledMixHtml(nutrients, waterVolumeMl) {
  const vol = parseFloat(waterVolumeMl);
  if (!Number.isFinite(vol) || vol <= 0) {
    return `<span style="color:var(--igro-text-muted);">Enter a Water Volume (mL) above to auto-calculate exact total mix dosages.</span>`;
  }
  const scaled = scaleNutrientsForVolume(
    (nutrients || []).filter((n) => n?.name && n?.amount !== "" && n?.amount !== null && n?.amount !== undefined),
    vol
  );
  if (!scaled.length) {
    return `<span style="color:var(--igro-text-muted);">Add nutrients with amounts above to preview scaled totals for ${(vol / 1000).toFixed(2)} L.</span>`;
  }
  const liters = (vol / 1000).toFixed(2);
  const gal = (vol / 3785.411784).toFixed(2);
  return `
    <div style="font-weight:600;margin-bottom:6px;">🧮 Total Mix for ${vol} mL (${liters} L / ${gal} gal):</div>
    <div class="log-chips" style="margin-top:0;">
      ${scaled
        .map(
          (n) =>
            `<span class="log-chip" style="border-color:var(--igro-accent);color:var(--igro-text);"><strong>${escapeHtml(n.name)}</strong>: ${n.total_amount ?? n.amount} ${escapeHtml(n.total_unit || n.unit || "")}</span>`
        )
        .join("")}
    </div>
  `;
}

function nutrientUnitSelectHtml(selected = "mL/L") {
  const units = NUTRIENT_UNITS.includes(selected) ? NUTRIENT_UNITS : [selected, ...NUTRIENT_UNITS];
  return `<select class="select" name="nut_unit">${units
    .map((u) => `<option value="${escapeHtml(u)}" ${u === selected ? "selected" : ""}>${escapeHtml(u)}</option>`)
    .join("")}</select>`;
}

export function renderLogModal(defaults, state) {
  const isEdit = Boolean(defaults.id);
  const batchPlantIds = Array.isArray(defaults.batch_plant_ids) ? defaults.batch_plant_ids : [];
  const isBatch = batchPlantIds.length > 0 || Boolean(defaults.batch_environment_id);
  const batchCount = batchPlantIds.length;
  const selectedType = defaults.log_type || "water";
  const selectedPlantId =
    defaults.plant_id !== undefined ? defaults.plant_id || "" : state.plants?.[0]?.id ?? "";
  const selectedPlant = (state.plants || []).find((p) => p.id === selectedPlantId);
  const selectableTypes = ["water", "feed", "training", "defoliation", "measurement", "transplant", "flush", "pest_issue", "pollination", "reversal", "note"];
  const showWaterFields = ["water", "feed", "flush"].includes(selectedType);
  const showFeedFields = selectedType === "feed";
  const showTrainingFields = selectedType === "training";
  const showMeasureFields = selectedType === "measurement";
  const nutrients = defaults.nutrients?.length
    ? defaults.nutrients
    : showFeedFields
    ? [{ name: "", amount: "", unit: "mL/L" }]
    : [];
  const loggedAtLocal = defaults.logged_at_local ?? toLocalDatetimeInput(defaults.logged_at);
  const selectedStatus = defaults.status || "completed";

  const allPresets = state.nutrient_presets || [];
  const suggestedIds = new Set(selectedPlant?.suggested_preset_ids || []);
  const suggestedPresets = allPresets.filter((pr) => suggestedIds.has(pr.id));
  const otherPresets = allPresets.filter((pr) => !suggestedIds.has(pr.id));

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Journal Entry" : isBatch ? `📦 Batch Grow Action (${defaults.batch_label || `${batchCount} plants`})` : "📓 Log Grow Action"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="log-form">
          <div class="modal-body">
            ${
              isBatch
                ? `<div style="padding:10px 12px;border-radius:10px;background:rgba(22,163,74,0.12);border:1px solid var(--igro-accent);font-size:13px;margin-bottom:4px;">
                    <strong>📦 Batch Target:</strong> ${escapeHtml(defaults.batch_label || `${batchCount} selected plants`)}
                  </div>`
                : ""
            }
            <div class="form-field">
              <label class="form-label">Action Type</label>
              <input type="hidden" name="log_type" value="${escapeHtml(selectedType)}" />
              <div class="chip-selector">
                ${selectableTypes
                  .map((t) => {
                    const m = LOG_TYPE_META[t];
                    return `<button type="button" class="chip-opt ${selectedType === t ? "selected" : ""}" data-log-type="${t}">${m.icon} ${m.label}</button>`;
                  })
                  .join("")}
              </div>
            </div>

            <div class="form-grid">
              ${
                isBatch
                  ? ""
                  : `
                <div class="form-field">
                  <label class="form-label">Plant</label>
                  <select class="select" name="plant_id">
                    <option value="">General / All Plants</option>
                    ${(state.plants || []).map((p) => `<option value="${escapeHtml(p.id)}" ${selectedPlantId === p.id ? "selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
                  </select>
                </div>
              `
              }
              <div class="form-field ${isBatch ? "full" : ""}">
                <label class="form-label">Title (optional)</label>
                <input class="input" name="title" placeholder="${escapeHtml(LOG_TYPE_META[selectedType]?.label || "Summary")}" value="${escapeHtml(defaults.title || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Date & Time (past or future)</label>
                <input class="input" type="datetime-local" id="log-datetime-input" name="logged_at" value="${escapeHtml(loggedAtLocal)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Status</label>
                <select class="select" id="log-status-select" name="status">
                  <option value="completed" ${selectedStatus === "completed" ? "selected" : ""}>✅ Completed</option>
                  <option value="planned" ${selectedStatus === "planned" ? "selected" : ""}>📅 Planned / Scheduled</option>
                </select>
              </div>

              ${
                showFeedFields
                  ? `
                <div class="form-field full">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;gap:8px;flex-wrap:wrap;">
                    <label class="form-label" style="margin:0;">🧪 Apply Feed Recipe</label>
                    <button type="button" class="btn btn-sm" data-open-recipes-tab="1">📚 Manage Feed Recipes</button>
                  </div>
                  ${
                    allPresets.length
                      ? `
                    <select class="select" id="log-preset-select">
                      <option value="">- Choose a saved Feed Recipe to auto-fill -</option>
                      ${
                        suggestedPresets.length
                          ? `<optgroup label="⭐ Recommended for ${escapeHtml(selectedPlant?.name || "Plant")} (${escapeHtml(STAGE_META[selectedPlant?.stage]?.label || "")} Wk ${selectedPlant?.stage_week ?? 1})">
                              ${suggestedPresets.map((pr) => `<option value="${escapeHtml(pr.id)}" ${defaults.preset_id === pr.id ? "selected" : ""}>⭐ ${escapeHtml(pr.name)}</option>`).join("")}
                            </optgroup>`
                          : ""
                      }
                      ${
                        otherPresets.length
                          ? `<optgroup label="${suggestedPresets.length ? "Other Feed Recipes" : "Saved Feed Recipes"}">
                              ${otherPresets.map((pr) => `<option value="${escapeHtml(pr.id)}" ${defaults.preset_id === pr.id ? "selected" : ""}>${escapeHtml(pr.name)}</option>`).join("")}
                            </optgroup>`
                          : ""
                      }
                    </select>
                  `
                      : `<div style="padding:8px 10px;border-radius:8px;background:var(--igro-surface-2);border:1px solid var(--igro-border);font-size:12px;color:var(--igro-text-muted);">
                          No Feed Recipes saved yet - add ingredients below and check <strong>💾 Save as Feed Recipe</strong> to reuse them with one click.
                        </div>`
                  }
                </div>
              `
                  : ""
              }

              ${
                showWaterFields
                  ? `
                <div class="form-field">
                  <label class="form-label">Water Volume (mL)${isBatch ? " — Total or Per-Plant" : ""}</label>
                  <input class="input" type="number" step="50" name="water_volume_ml" placeholder="e.g. 2000" value="${defaults.water_volume_ml ?? ""}" />
                </div>
                ${
                  isBatch
                    ? `
                  <div class="form-field full">
                    <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600;">
                      <input type="checkbox" name="split_water_volume" ${defaults.split_water_volume ? "checked" : ""} />
                      <span>⚖️ Split total water volume evenly across all targeted plants (unchecked = apply full volume to each plant)</span>
                    </label>
                  </div>
                `
                    : ""
                }
                <div class="form-field">
                  <label class="form-label">Input pH</label>
                  <input class="input" type="number" step="0.1" min="0" max="14" name="ph" placeholder="e.g. 6.3" value="${defaults.ph ?? ""}" />
                </div>
                <div class="form-field">
                  <label class="form-label">Input EC (mS/cm)</label>
                  <input class="input" type="number" step="0.1" name="ec" placeholder="e.g. 1.4" value="${defaults.ec ?? ""}" />
                </div>
                <div class="form-field">
                  <label class="form-label">Input PPM</label>
                  <input class="input" type="number" step="10" name="ppm" placeholder="e.g. 700" value="${defaults.ppm ?? ""}" />
                </div>
                <div class="form-field">
                  <label class="form-label">Runoff pH</label>
                  <input class="input" type="number" step="0.1" min="0" max="14" name="runoff_ph" placeholder="optional" value="${defaults.runoff_ph ?? ""}" />
                </div>
                <div class="form-field">
                  <label class="form-label">Runoff EC</label>
                  <input class="input" type="number" step="0.1" name="runoff_ec" placeholder="optional" value="${defaults.runoff_ec ?? ""}" />
                </div>
              `
                  : ""
              }

              ${
                showFeedFields
                  ? `
                <div class="form-field full">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                    <label class="form-label">Nutrients / Additives</label>
                    <button type="button" class="btn btn-sm" data-add-nutrient="1">+ Add Nutrient</button>
                  </div>
                  <div id="nutrients-list" style="display:flex;flex-direction:column;gap:8px;">
                    ${nutrients
                      .map(
                        (n, idx) => `
                      <div class="nutrient-row" data-nutrient-row="${idx}">
                        <input class="input" name="nut_name" placeholder="Nutrient (e.g. Cal-Mag)" value="${escapeHtml(n.name || "")}" />
                        <input class="input" type="number" step="0.1" name="nut_amount" placeholder="Qty (e.g. 2)" value="${escapeHtml(n.amount ?? "")}" />
                        ${nutrientUnitSelectHtml(n.unit || "mL/L")}
                        <button type="button" class="btn btn-sm btn-danger" data-remove-nutrient="${idx}">✕</button>
                      </div>
                    `
                      )
                      .join("")}
                  </div>
                  <div id="scaled-mix-preview" style="margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--igro-surface-2);border:1px solid var(--igro-border);font-size:12px;">
                    ${renderScaledMixHtml(nutrients, defaults.water_volume_ml)}
                  </div>
                  ${
                    !isEdit
                      ? `
                    <div style="margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--igro-surface-2);border:1px solid var(--igro-border);">
                      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600;">
                        <input type="checkbox" id="log-save-as-recipe" name="save_as_recipe" ${defaults.save_as_recipe ? "checked" : ""} />
                        <span>💾 Save these ingredients as a reusable Feed Recipe</span>
                      </label>
                      <div id="save-as-recipe-fields" style="display:${defaults.save_as_recipe ? "grid" : "none"};grid-template-columns:1fr 1fr;gap:8px;margin-top:10px;">
                        <div class="form-field" style="grid-column:1 / -1;">
                          <label class="form-label">Recipe Name *</label>
                          <input class="input" id="log-recipe-name" name="recipe_name" placeholder="e.g. Flower Week 4 Bloom" value="${escapeHtml(defaults.recipe_name || "")}" />
                        </div>
                        <div class="form-field">
                          <label class="form-label">Target Stage (optional)</label>
                          <select class="select" name="recipe_stage">
                            <option value="">Any Stage</option>
                            ${(state.meta?.stages || Object.keys(STAGE_META))
                              .map((s) => `<option value="${s}" ${(defaults.recipe_stage ?? selectedPlant?.stage ?? "") === s ? "selected" : ""}>${STAGE_META[s]?.label || s}</option>`)
                              .join("")}
                          </select>
                        </div>
                        <div class="form-field">
                          <label class="form-label">Stage Week Range (optional)</label>
                          <div style="display:grid;grid-template-columns:1fr auto 1fr;gap:6px;align-items:center;">
                            <input class="input" type="number" min="1" max="52" name="recipe_week_start" placeholder="From wk" value="${defaults.recipe_week_start ?? ""}" />
                            <span style="color:var(--igro-text-muted);">-</span>
                            <input class="input" type="number" min="1" max="52" name="recipe_week_end" placeholder="To wk" value="${defaults.recipe_week_end ?? ""}" />
                          </div>
                        </div>
                      </div>
                    </div>
                  `
                      : ""
                  }
                </div>
              `
                  : ""
              }

              ${
                showTrainingFields
                  ? `
                <div class="form-field full">
                  <label class="form-label">Training Method</label>
                  <select class="select" name="training_method">
                    ${TRAINING_METHODS.map((m) => `<option value="${escapeHtml(m)}" ${defaults.training_method === m ? "selected" : ""}>${escapeHtml(m)}</option>`).join("")}
                  </select>
                </div>
              `
                  : ""
              }

              ${
                showMeasureFields
                  ? `
                <div class="form-field full">
                  <label class="form-label">Plant Height (cm)</label>
                  <input class="input" type="number" step="0.5" name="height_cm" placeholder="e.g. 42.5" value="${defaults.height_cm ?? ""}" />
                </div>
              `
                  : ""
              }

              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Leaf color, vigor, runoff observations, adjustments...">${escapeHtml(defaults.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Changes" : "Save Entry"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderPresetModal(preset, state) {
  const isEdit = Boolean(preset?.id);
  const stages = state.meta?.stages || Object.keys(STAGE_META);
  const nutrients = preset?.nutrients?.length
    ? preset.nutrients
    : [{ name: "", amount: "", unit: "mL/L" }];

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Feed Recipe" : "🧪 New Feed Recipe"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="preset-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label">Recipe Name *</label>
                <input class="input" name="name" required placeholder="e.g. Veg Week 2-4 Base" value="${escapeHtml(preset?.name || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Target Stage (optional)</label>
                <select class="select" name="stage">
                  <option value="">Any Stage</option>
                  ${stages.map((s) => `<option value="${s}" ${preset?.stage === s ? "selected" : ""}>${STAGE_META[s]?.label || s}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Stage Week Range (optional)</label>
                <div style="display:grid;grid-template-columns:1fr auto 1fr;gap:6px;align-items:center;">
                  <input class="input" type="number" min="1" max="52" name="week_start" placeholder="From wk" value="${preset?.week_start ?? ""}" />
                  <span style="color:var(--igro-text-muted);">–</span>
                  <input class="input" type="number" min="1" max="52" name="week_end" placeholder="To wk" value="${preset?.week_end ?? ""}" />
                </div>
              </div>
              <div class="form-field">
                <label class="form-label">Target pH</label>
                <input class="input" type="number" step="0.1" min="0" max="14" name="target_ph" placeholder="e.g. 6.0" value="${preset?.target_ph ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Target EC (mS/cm)</label>
                <input class="input" type="number" step="0.1" name="target_ec" placeholder="e.g. 1.4" value="${preset?.target_ec ?? ""}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Target PPM (optional)</label>
                <input class="input" type="number" step="10" name="target_ppm" placeholder="e.g. 700" value="${preset?.target_ppm ?? ""}" />
              </div>

              <div class="form-field full">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                  <label class="form-label">Nutrients & Dosages</label>
                  <button type="button" class="btn btn-sm" data-add-nutrient="1">+ Add Nutrient</button>
                </div>
                <div id="nutrients-list" style="display:flex;flex-direction:column;gap:8px;">
                  ${nutrients
                    .map(
                      (n, idx) => `
                    <div class="nutrient-row" data-nutrient-row="${idx}">
                      <input class="input" name="nut_name" placeholder="Nutrient (e.g. Grow A)" value="${escapeHtml(n.name || "")}" />
                      <input class="input" type="number" step="0.1" name="nut_amount" placeholder="Qty" value="${escapeHtml(n.amount ?? "")}" />
                      ${nutrientUnitSelectHtml(n.unit || "mL/L")}
                      <button type="button" class="btn btn-sm btn-danger" data-remove-nutrient="${idx}">✕</button>
                    </div>
                  `
                    )
                    .join("")}
                </div>
              </div>

              <div class="form-field full">
                <label class="form-label">Mixing Order / Notes</label>
                <textarea class="textarea" name="notes" placeholder="e.g. Mix Silica first, wait 10 min, then Cal-Mag, A, B, pH last...">${escapeHtml(preset?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Recipe" : "Create Recipe"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderPhotoModal(defaults, state, haEntities) {
  const mode = defaults.mode || "upload";
  const selectedPlantId = defaults.plant_id || (state.plants?.[0]?.id ?? "");
  const plant = (state.plants || []).find((p) => p.id === selectedPlantId);
  const defaultCamera = defaults.camera_entity_id || plant?.effective_camera_entity_id || haEntities.cameras?.[0]?.entity_id || "";

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">📷 Add Grow Photo</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="photo-form">
          <div class="modal-body">
            <div class="chip-selector">
              <button type="button" class="chip-opt ${mode === "upload" ? "selected" : ""}" data-photo-mode="upload">⬆️ Upload from Device</button>
              <button type="button" class="chip-opt ${mode === "camera" ? "selected" : ""}" data-photo-mode="camera">🎥 Snap from HA Camera</button>
            </div>
            <input type="hidden" name="mode" value="${mode}" />

            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Plant</label>
                <select class="select" name="plant_id">
                  <option value="">General / Tent</option>
                  ${(state.plants || []).map((p) => `<option value="${escapeHtml(p.id)}" ${selectedPlantId === p.id ? "selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Grow Stage</label>
                <select class="select" name="stage">
                  <option value="">Auto (plant's current stage)</option>
                  ${Object.entries(STAGE_META).map(([k, v]) => `<option value="${k}" ${defaults.stage === k ? "selected" : ""}>${v.label}</option>`).join("")}
                </select>
              </div>

              ${
                mode === "upload"
                  ? `
                <div class="form-field full">
                  <label class="form-label">Image File *</label>
                  <input class="input" type="file" name="file" accept="image/*" required />
                </div>
                <div class="form-field full">
                  <label class="form-label">Date Taken (optional — leave blank for now)</label>
                  <input class="input" type="datetime-local" name="taken_at" />
                </div>
              `
                  : `
                <div class="form-field full">
                  <label class="form-label">Home Assistant Camera *</label>
                  <select class="select" name="camera_entity_id" required>
                    ${entityOptionsHtml(haEntities.cameras, defaultCamera, "Select a camera...")}
                  </select>
                </div>
              `
              }

              <div class="form-field full">
                <label class="form-label">Caption</label>
                <input class="input" name="caption" placeholder="e.g. Day 21 Flower — trichomes stacking!" />
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${mode === "upload" ? "Upload Photo" : "Capture Snapshot"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderLightboxModal(photo) {
  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:820px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${escapeHtml(photo.plant_name || photo.environment_name || "Grow Photo")}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <div class="modal-body">
          <img class="lightbox-img" src="${escapeHtml(photo.url)}" alt="${escapeHtml(photo.caption || "Grow photo")}" />
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
            <div>
              ${photo.stage ? stageBadgeHtml(photo.stage) : ""}
              <span style="margin-left:8px;font-size:13px;color:var(--igro-text-muted);">${formatDateTime(photo.taken_at)}</span>
              ${photo.caption ? `<p style="margin:8px 0 0;font-size:14px;">${escapeHtml(photo.caption)}</p>` : ""}
            </div>
            <div style="display:flex;gap:8px;">
              ${photo.plant_id ? `<button class="btn btn-sm" data-set-cover="${escapeHtml(photo.id)}" data-plant-id="${escapeHtml(photo.plant_id)}">⭐ Set Cover</button>` : ""}
              <button class="btn btn-sm btn-danger" data-delete-photo="${escapeHtml(photo.id)}">🗑 Delete</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderStageModal({ plant, targetStage }) {
  const todayLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  const targetLabel = STAGE_META[targetStage]?.label || targetStage;

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:480px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">🔄 Change Growth Stage</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="stage-form">
          <div class="modal-body">
            <div style="font-size:14px;font-weight:600;">${escapeHtml(plant.name)}</div>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px;border-radius:12px;background:var(--igro-surface-2);border:1px solid var(--igro-border);">
              ${stageBadgeHtml(plant.stage)}
              <span style="color:var(--igro-text-muted);font-weight:700;">→</span>
              ${stageBadgeHtml(targetStage)}
            </div>
            <input type="hidden" name="today_default" value="${todayLocal}" />
            <div class="form-field">
              <label class="form-label">Transition Date (past to backdate, future to schedule)</label>
              <input class="input" type="date" id="stage-date-input" name="changed_at" value="${todayLocal}" />
            </div>
            <div id="stage-schedule-options" style="display:none;padding:10px 12px;border-radius:10px;background:rgba(14, 165, 233, 0.12);border:1px solid rgba(14, 165, 233, 0.35);font-size:13px;">
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" name="auto_apply" checked />
                <span>Auto-apply stage transition automatically on this date</span>
              </label>
            </div>
            <div class="form-field">
              <label class="form-label">Note (optional)</label>
              <textarea class="textarea" id="stage-note-input" name="notes" placeholder="e.g. Flipped light schedule to 12/12, transplanted to 5 gal fabric pot..."></textarea>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary" id="stage-submit-btn" data-target-label="${escapeHtml(targetLabel)}">Move to ${escapeHtml(targetLabel)}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderStageHistoryModal({ plant, history }, state) {
  const isEdit = Boolean(history?.id);
  const stages = state.meta?.stages || Object.keys(STAGE_META);
  const dateVal = (history?.started_at || new Date().toISOString()).slice(0, 10);

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:460px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Stage History" : "📅 Add Past Stage"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="stage-history-form">
          <div class="modal-body">
            <div style="font-size:13px;color:var(--igro-text-muted);">Plant: <strong>${escapeHtml(plant.name)}</strong> — dates automatically re-chain chronologically.</div>
            <div class="form-field">
              <label class="form-label">Stage</label>
              <select class="select" name="stage">
                ${stages.map((s) => `<option value="${s}" ${(history?.stage || "germination") === s ? "selected" : ""}>${STAGE_META[s]?.label || s}</option>`).join("")}
              </select>
            </div>
            <div class="form-field">
              <label class="form-label">Start Date *</label>
              <input class="input" type="date" name="started_at" required value="${escapeHtml(dateVal)}" />
            </div>
            <div class="form-field">
              <label class="form-label">Notes (optional)</label>
              <textarea class="textarea" name="notes" placeholder="Notes about this stage...">${escapeHtml(history?.notes || "")}</textarea>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Changes" : "Add Stage"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderConfirmModal({ title, message, confirmLabel = "Delete", danger = true }) {
  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:440px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${escapeHtml(title || "Confirm Action")}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <div class="modal-body">
          <p style="margin:0;font-size:14px;line-height:1.5;color:var(--igro-text);">${escapeHtml(message || "Are you sure?")}</p>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn" data-close-modal="1">Cancel</button>
          <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" id="confirm-modal-ok">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    </div>
  `;
}

export function renderHarvestModal({ plant, harvest }, state) {
  const isEdit = Boolean(harvest?.id);
  const harvestedDate = (harvest?.harvested_at || new Date().toISOString()).slice(0, 10);
  const cureDate = harvest?.cure_start_at ? harvest.cure_start_at.slice(0, 10) : "";

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "🌾 Edit Harvest & Yield" : "🌾 Record Harvest & Yield"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="harvest-form">
          <div class="modal-body">
            <div style="font-size:14px;font-weight:700;">🪴 ${escapeHtml(plant.name)}${plant.strain ? ` · ${escapeHtml(plant.strain)}` : ""}</div>
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Harvest Date</label>
                <input class="input" type="date" name="harvested_at" value="${escapeHtml(harvestedDate)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Grow Cycle</label>
                <select class="select" name="grow_cycle_id">
                  <option value="">None</option>
                  ${(state.grow_cycles || []).map((c) => `<option value="${escapeHtml(c.id)}" ${(harvest?.grow_cycle_id || plant.grow_cycle_id) === c.id ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Wet Weight (g)</label>
                <input class="input" type="number" step="0.1" min="0" name="wet_weight_g" placeholder="e.g. 420" value="${harvest?.wet_weight_g ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Dry Flower Weight (g)</label>
                <input class="input" type="number" step="0.1" min="0" name="dry_weight_g" placeholder="e.g. 98.5" value="${harvest?.dry_weight_g ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Trim / Larf Weight (g)</label>
                <input class="input" type="number" step="0.1" min="0" name="trim_weight_g" placeholder="e.g. 24" value="${harvest?.trim_weight_g ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Dry Duration (days)</label>
                <input class="input" type="number" step="1" min="0" name="dry_days" placeholder="e.g. 10" value="${harvest?.dry_days ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Cure Start Date</label>
                <input class="input" type="date" name="cure_start_at" value="${escapeHtml(cureDate)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Current Jar RH (%)</label>
                <input class="input" type="number" step="0.5" min="0" max="100" name="cure_rh_pct" placeholder="e.g. 62" value="${harvest?.cure_rh_pct ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Rating (1–5 ★)</label>
                <select class="select" name="rating">
                  <option value="">Unrated</option>
                  ${[5, 4, 3, 2, 1].map((r) => `<option value="${r}" ${harvest?.rating === r ? "selected" : ""}>${"★".repeat(r)} (${r}/5)</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Light Wattage Override (W)</label>
                <input class="input" type="number" step="5" min="0" name="light_wattage_override" placeholder="Auto from tent" value="${harvest?.light_wattage_override ?? ""}" />
              </div>
              <div class="form-field full">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600;">
                  <input type="checkbox" name="is_keeper" ${harvest?.is_keeper ? "checked" : ""} />
                  <span>🏆 Mark as Keeper Phenotype</span>
                </label>
              </div>
              <div class="form-field">
                <label class="form-label">Aroma / Terpene Notes</label>
                <input class="input" name="aroma_notes" placeholder="e.g. Pine, citrus, gas" value="${escapeHtml(harvest?.aroma_notes || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Effect / Smoke Notes</label>
                <input class="input" name="effect_notes" placeholder="e.g. Uplifting, smooth, relaxing" value="${escapeHtml(harvest?.effect_notes || "")}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Update Plant Stage (optional)</label>
                <select class="select" name="set_plant_stage">
                  <option value="">Keep current stage (${escapeHtml(STAGE_META[plant.stage]?.label || plant.stage)})</option>
                  <option value="drying">Drying</option>
                  <option value="curing">Curing</option>
                  <option value="harvested">Harvested</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div class="form-field full">
                <label class="form-label">Harvest & Pheno Notes</label>
                <textarea class="textarea" name="notes" placeholder="Trichome ratio, bud density, trim ease, keeper notes...">${escapeHtml(harvest?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Harvest" : "Record Harvest"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderCuringLogModal({ harvest, plantName }) {
  const nowLocal = toLocalDatetimeInput();
  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:460px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">🫙 Log Jar Check / Burp</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="curing-form">
          <div class="modal-body">
            <div style="font-size:13px;color:var(--igro-text-muted);">Plant: <strong>${escapeHtml(plantName || "Harvest")}</strong></div>
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label">Date & Time</label>
                <input class="input" type="datetime-local" name="logged_at" value="${escapeHtml(nowLocal)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Jar Humidity (%)</label>
                <input class="input" type="number" step="0.5" min="0" max="100" name="jar_rh_pct" placeholder="e.g. 62" value="${harvest?.cure_rh_pct ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Jar Temp (°C, optional)</label>
                <input class="input" type="number" step="0.5" name="jar_temp_c" placeholder="e.g. 19.5" />
              </div>
              <div class="form-field full">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600;">
                  <input type="checkbox" name="burped" checked />
                  <span>Jar burped / aired out</span>
                </label>
              </div>
              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Smell developing nicely, added 62% Boveda pack..."></textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Jar Check</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderGrowCycleModal(cycle) {
  const isEdit = Boolean(cycle?.id);
  const startDate = (cycle?.started_at || new Date().toISOString()).slice(0, 10);
  const endDate = cycle?.ended_at ? cycle.ended_at.slice(0, 10) : "";

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:480px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Grow Cycle" : "🗓 New Grow Cycle"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="cycle-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label">Cycle Name *</label>
                <input class="input" name="name" required placeholder="e.g. Winter 2026 Run" value="${escapeHtml(cycle?.name || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Start Date</label>
                <input class="input" type="date" name="started_at" value="${escapeHtml(startDate)}" />
              </div>
              <div class="form-field">
                <label class="form-label">End Date (optional)</label>
                <input class="input" type="date" name="ended_at" value="${escapeHtml(endDate)}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Status</label>
                <select class="select" name="status">
                  <option value="active" ${(cycle?.status || "active") === "active" ? "selected" : ""}>Active</option>
                  <option value="completed" ${cycle?.status === "completed" ? "selected" : ""}>Completed</option>
                  <option value="archived" ${cycle?.status === "archived" ? "selected" : ""}>Archived</option>
                </select>
              </div>
              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Run goals, nutrient line tested, lessons learned...">${escapeHtml(cycle?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Cycle" : "Create Cycle"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderReminderModal(reminder, state) {
  const isEdit = Boolean(reminder?.id);
  const defaultDue = reminder?.due_at
    ? toLocalDatetimeInput(reminder.due_at)
    : toLocalDatetimeInput(new Date(Date.now() + 3600 * 1000).toISOString());
  const actionType = reminder?.action_type || "water";
  const presets = state.nutrient_presets || [];
  const autoLogChecked =
    reminder?.auto_log_on_complete === undefined ? true : Boolean(reminder.auto_log_on_complete);

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Reminder" : "⏰ New Grow Reminder"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="reminder-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label">Reminder Title *</label>
                <input class="input" name="title" required placeholder="e.g. Water Northern Lights #1" value="${escapeHtml(reminder?.title || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Action Type</label>
                <select class="select" name="action_type">
                  ${Object.entries(REMINDER_ACTION_META)
                    .map(
                      ([k, v]) =>
                        `<option value="${k}" ${actionType === k ? "selected" : ""}>${v.icon} ${escapeHtml(v.label)}</option>`
                    )
                    .join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Due Date & Time *</label>
                <input class="input" type="datetime-local" name="due_at" required value="${escapeHtml(defaultDue)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Plant (optional)</label>
                <select class="select" name="plant_id">
                  <option value="">General / All Plants</option>
                  ${(state.plants || [])
                    .map(
                      (p) =>
                        `<option value="${escapeHtml(p.id)}" ${reminder?.plant_id === p.id ? "selected" : ""}>${escapeHtml(p.name)}</option>`
                    )
                    .join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Environment / Tent (optional)</label>
                <select class="select" name="environment_id">
                  <option value="">Auto from plant / None</option>
                  ${(state.environments || [])
                    .map(
                      (e) =>
                        `<option value="${escapeHtml(e.id)}" ${reminder?.environment_id === e.id ? "selected" : ""}>${escapeHtml(e.name)}</option>`
                    )
                    .join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Repeat Every (days, optional)</label>
                <input class="input" type="number" min="1" max="365" step="1" name="recurrence_days" placeholder="One-time if blank (e.g. 3)" value="${reminder?.recurrence_days ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Soil Moisture Trigger (% optional)</label>
                <input class="input" type="number" min="1" max="100" step="1" name="moisture_threshold" placeholder="Alert early if moisture < %" value="${reminder?.moisture_threshold ?? ""}" />
              </div>
              ${
                presets.length
                  ? `
                <div class="form-field full">
                  <label class="form-label">Linked Feed Recipe (optional - auto-fills journal when completed)</label>
                  <select class="select" name="preset_id">
                    <option value="">None</option>
                    ${presets
                      .map(
                        (pr) =>
                          `<option value="${escapeHtml(pr.id)}" ${reminder?.preset_id === pr.id ? "selected" : ""}>🧪 ${escapeHtml(pr.name)}</option>`
                      )
                      .join("")}
                  </select>
                </div>
              `
                  : ""
              }
              ${
                isEdit
                  ? `
                <div class="form-field full">
                  <label class="form-label">Status</label>
                  <select class="select" name="status">
                    <option value="active" ${(reminder?.status || "active") === "active" ? "selected" : ""}>Active</option>
                    <option value="paused" ${reminder?.status === "paused" ? "selected" : ""}>Paused</option>
                    <option value="completed" ${reminder?.status === "completed" ? "selected" : ""}>Completed</option>
                  </select>
                </div>
              `
                  : ""
              }
              <div class="form-field full">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600;">
                  <input type="checkbox" name="auto_log_on_complete" ${autoLogChecked ? "checked" : ""} />
                  <span>📓 Automatically create a Grow Journal entry when marked done</span>
                </label>
              </div>
              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Dosage reminders, runoff check, burp duration...">${escapeHtml(reminder?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Reminder" : "Create Reminder"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderPollenModal(batch, state) {
  const isEdit = Boolean(batch?.id);
  const collected = (batch?.collected_at || new Date().toISOString()).slice(0, 10);

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Pollen Batch" : "🌼 Store Pollen Batch"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="pollen-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label">Batch Name *</label>
                <input class="input" name="name" required placeholder="e.g. Northern Lights #3 Reversed Pollen" value="${escapeHtml(batch?.name || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Donor Plant (optional)</label>
                <select class="select" name="donor_plant_id">
                  <option value="">External / Unlisted</option>
                  ${(state.plants || [])
                    .map(
                      (p) =>
                        `<option value="${escapeHtml(p.id)}" ${batch?.donor_plant_id === p.id ? "selected" : ""}>${escapeHtml(p.name)}${p.strain ? ` (${escapeHtml(p.strain)})` : ""}</option>`
                    )
                    .join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Donor Strain / Cultivar</label>
                ${strainSelectFieldHtml(state.strains || [], batch?.donor_strain || "", "donor_strain", "Auto from plant / Select strain...")}
              </div>
              <div class="form-field">
                <label class="form-label">Donor Type</label>
                <select class="select" name="donor_type">
                  ${Object.entries(POLLEN_DONOR_META)
                    .map(
                      ([k, v]) =>
                        `<option value="${k}" ${(batch?.donor_type || "male") === k ? "selected" : ""}>${v.icon} ${escapeHtml(v.label)}</option>`
                    )
                    .join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Collection Date</label>
                <input class="input" type="date" name="collected_at" value="${escapeHtml(collected)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Storage Method</label>
                <input class="input" name="storage_method" placeholder="e.g. Freezer vial + flour & silica" value="${escapeHtml(batch?.storage_method || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Storage Location</label>
                <input class="input" name="storage_location" placeholder="e.g. Deep Freezer Box A-2" value="${escapeHtml(batch?.storage_location || "")}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Viability</label>
                <select class="select" name="viability">
                  ${["high", "medium", "low", "depleted"]
                    .map(
                      (v) =>
                        `<option value="${v}" ${(batch?.viability || "high") === v ? "selected" : ""}>${escapeHtml(formatOptionLabel(v))}</option>`
                    )
                    .join("")}
                </select>
              </div>
              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Drying protocol, STS spray schedule, thaw count...">${escapeHtml(batch?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Pollen Batch" : "Store Pollen"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderCrossModal(cross, state) {
  const isEdit = Boolean(cross?.id);
  const pollDate = (cross?.pollination_date || new Date().toISOString()).slice(0, 10);
  const expMat = cross?.expected_maturity_date ? cross.expected_maturity_date.slice(0, 10) : "";
  const gens = state.meta?.breeding_generations || BREEDING_GENERATIONS;
  const plants = state.plants || [];
  const otherCrosses = (state.breeding_crosses || []).filter((c) => c.id !== cross?.id);
  const pollenBatches = state.pollen_batches || [];

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Breeding Cross" : "🧬 New Breeding Cross / Pollination"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="cross-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label">Cross / Project Name *</label>
                <input class="input" name="name" required placeholder="e.g. Northern Haze F1" value="${escapeHtml(cross?.name || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Generation</label>
                <select class="select" name="generation">
                  ${gens.map((g) => `<option value="${g}" ${(cross?.generation || "F1") === g ? "selected" : ""}>${g}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Status</label>
                <select class="select" name="status">
                  ${["planned", "pollinated", "maturing", "harvested", "failed"]
                    .map((s) => `<option value="${s}" ${(cross?.status || "pollinated") === s ? "selected" : ""}>${escapeHtml(formatOptionLabel(s))}</option>`)
                    .join("")}
                </select>
              </div>

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">♀️ Seed Parent (Mother)</div>
              <div class="form-field">
                <label class="form-label">Mother Plant</label>
                <select class="select" name="mother_plant_id">
                  <option value="">None / External</option>
                  ${plants.map((p) => `<option value="${escapeHtml(p.id)}" ${cross?.mother_plant_id === p.id ? "selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Mother Pedigree Cross (for multi-gen tree)</label>
                <select class="select" name="mother_cross_id">
                  <option value="">None (P1 / Foundation)</option>
                  ${otherCrosses.map((c) => `<option value="${escapeHtml(c.id)}" ${cross?.mother_cross_id === c.id ? "selected" : ""}>${escapeHtml(c.name)} (${escapeHtml(c.generation)})</option>`).join("")}
                </select>
              </div>
              <div class="form-field full">
                <label class="form-label">Mother Strain / Fallback Name</label>
                <input class="input" name="mother_name" placeholder="Optional if plant or parent cross selected" value="${escapeHtml(cross?.mother_name || "")}" />
              </div>

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">♂️ Pollen Donor (Father / Reversed)</div>
              <div class="form-field">
                <label class="form-label">Pollen Vault Batch</label>
                <select class="select" name="pollen_batch_id">
                  <option value="">None (Live plant / External)</option>
                  ${pollenBatches.map((pb) => `<option value="${escapeHtml(pb.id)}" ${cross?.pollen_batch_id === pb.id ? "selected" : ""}>🌼 ${escapeHtml(pb.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Donor Plant</label>
                <select class="select" name="father_plant_id">
                  <option value="">None / External</option>
                  ${plants.map((p) => `<option value="${escapeHtml(p.id)}" ${cross?.father_plant_id === p.id ? "selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Donor Pedigree Cross (multi-gen)</label>
                <select class="select" name="father_cross_id">
                  <option value="">None (P1 / Foundation)</option>
                  ${otherCrosses.map((c) => `<option value="${escapeHtml(c.id)}" ${cross?.father_cross_id === c.id ? "selected" : ""}>${escapeHtml(c.name)} (${escapeHtml(c.generation)})</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Donor Strain / Fallback Name</label>
                <input class="input" name="father_name" placeholder="Optional if batch/plant selected" value="${escapeHtml(cross?.father_name || "")}" />
              </div>

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">🌼 Pollination Details</div>
              <div class="form-field">
                <label class="form-label">Pollination Date</label>
                <input class="input" type="date" name="pollination_date" value="${escapeHtml(pollDate)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Expected Seed Maturity (blank = +6 wks)</label>
                <input class="input" type="date" name="expected_maturity_date" value="${escapeHtml(expMat)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Pollination Scope</label>
                <select class="select" name="pollination_scope">
                  <option value="branch" ${(cross?.pollination_scope || "branch") === "branch" ? "selected" : ""}>Tagged Branch</option>
                  <option value="whole_plant" ${cross?.pollination_scope === "whole_plant" ? "selected" : ""}>Whole Plant</option>
                  <option value="open_pollination" ${cross?.pollination_scope === "open_pollination" ? "selected" : ""}>Open Pollination</option>
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Branch Tag / Marker</label>
                <input class="input" name="branch_tag" placeholder="e.g. Lower-left yellow tag" value="${escapeHtml(cross?.branch_tag || "")}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Breeding Goals</label>
                <input class="input" name="goals" placeholder="e.g. Lock in blueberry terps + faster 8-wk finish" value="${escapeHtml(cross?.goals || "")}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Pollination technique, isolation steps, observations...">${escapeHtml(cross?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Cross" : "Create Cross"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderHarvestSeedsModal(cross) {
  const today = new Date().toISOString().slice(0, 10);
  const defaultType = cross?.generation === "S1" ? "feminized" : "regular";

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:480px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">🌰 Harvest Seeds & Mint to Seedbank</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="harvest-seeds-form">
          <div class="modal-body">
            <div style="font-size:14px;font-weight:700;">🧬 ${escapeHtml(cross.name)} (${escapeHtml(cross.generation)})</div>
            <div style="font-size:12px;color:var(--igro-text-muted);margin-bottom:8px;">
              ♀️ ${escapeHtml(cross.mother_display)} × ♂️ ${escapeHtml(cross.father_display)}
            </div>
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Harvest Date</label>
                <input class="input" type="date" name="harvested_at" value="${escapeHtml(cross.seed_harvested_at || today)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Mature Seed Count *</label>
                <input class="input" type="number" min="0" step="1" name="seed_count" required placeholder="e.g. 120" value="${cross.seed_count ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Seed Batch Name</label>
                <input class="input" name="batch_name" value="${escapeHtml(cross.name)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Seed Type</label>
                <select class="select" name="seed_type">
                  <option value="feminized" ${defaultType === "feminized" ? "selected" : ""}>Feminized</option>
                  <option value="regular" ${defaultType === "regular" ? "selected" : ""}>Regular</option>
                  <option value="autoflower">Autoflower</option>
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Breeder Label</label>
                <input class="input" name="breeder" placeholder="Homebred (iGro)" value="Homebred (iGro)" />
              </div>
              <div class="form-field">
                <label class="form-label">Storage Location</label>
                <input class="input" name="storage_location" placeholder="e.g. Seed Fridge Vial #4" />
              </div>
              <div class="form-field full">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600;">
                  <input type="checkbox" name="mint_seedbank" checked />
                  <span>🌰 Auto-mint new Seedbank batch with full pedigree lineage</span>
                </label>
              </div>
              <div class="form-field full">
                <label class="form-label">Seed Quality / Harvest Notes</label>
                <textarea class="textarea" name="notes" placeholder="Tiger striping, germination test results, drying cure..."></textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">🌰 Harvest & Mint Seeds</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function renderPedigreeNodeHtml(node, role = null) {
  if (!node) return "";
  const icon =
    node.node_type === "cross"
      ? "🧬"
      : node.node_type === "pollen"
      ? "🌼"
      : node.node_type === "plant"
      ? "🪴"
      : "🌱";
  const roleTag =
    role === "mother"
      ? `<span class="pedigree-role mother">♀️ Mother</span>`
      : role === "father"
      ? `<span class="pedigree-role father">♂️ Donor</span>`
      : `<span class="pedigree-role root">🧬 Target Cross</span>`;
  const hasParents = Boolean(node.mother || node.father);

  return `
    <div class="pedigree-branch">
      <div class="pedigree-node ${node.node_type || ""}">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
          ${roleTag}
          ${node.generation ? `<span class="badge badge-info">${escapeHtml(node.generation)}</span>` : ""}
        </div>
        <div style="font-weight:700;font-size:13px;">${icon} ${escapeHtml(node.name)}</div>
        ${node.plant_name ? `<div style="font-size:11px;color:var(--igro-text-muted);">Plant: ${escapeHtml(node.plant_name)}</div>` : ""}
        ${node.strain && node.strain !== node.name ? `<div style="font-size:11px;color:var(--igro-text-muted);">${escapeHtml(node.strain)}</div>` : ""}
      </div>
      ${
        hasParents
          ? `<div class="pedigree-parents">
              ${node.mother ? renderPedigreeNodeHtml(node.mother, "mother") : ""}
              ${node.father ? renderPedigreeNodeHtml(node.father, "father") : ""}
            </div>`
          : ""
      }
    </div>
  `;
}

export function renderPedigreeModal(cross) {
  const tree = cross.pedigree_tree;
  const descendants = cross.descendants || [];

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:860px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">🌳 Pedigree Tree — ${escapeHtml(cross.name)} (${escapeHtml(cross.generation)})</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <div class="modal-body">
          <div style="font-size:12px;color:var(--igro-text-muted);margin-bottom:8px;">
            Multi-generation ancestry (left → right traces back to parents &amp; grandparents).
          </div>
          <div class="pedigree-scroll">
            ${tree ? renderPedigreeNodeHtml(tree, null) : `<p>No pedigree lineage linked yet.</p>`}
          </div>
          ${
            descendants.length
              ? `
            <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--igro-border);">
              <div style="font-weight:700;font-size:13px;margin-bottom:8px;">⬇️ Descendant Crosses (${descendants.length})</div>
              <div style="display:flex;flex-wrap:wrap;gap:8px;">
                ${descendants
                  .map(
                    (d) =>
                      `<button type="button" class="btn btn-sm" data-view-pedigree="${escapeHtml(d.id)}">🧬 ${escapeHtml(d.name)} (${escapeHtml(d.generation || "")})</button>`
                  )
                  .join("")}
              </div>
            </div>
          `
              : ""
          }
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-primary" data-close-modal="1">Close</button>
        </div>
      </div>
    </div>
  `;
}

export function renderPhenoHuntModal(hunt, state) {
  const isEdit = Boolean(hunt?.id);
  const startDate = (hunt?.started_at || new Date().toISOString()).slice(0, 10);

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:520px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Pheno Hunt" : "🔍 New Pheno Hunt"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="pheno-hunt-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label">Pheno Hunt Name *</label>
                <input class="input" name="name" required placeholder="e.g. Northern Haze F1 — 6-Pack Hunt" value="${escapeHtml(hunt?.name || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Linked Cross (optional)</label>
                <select class="select" name="breeding_cross_id">
                  <option value="">None (Commercial pack)</option>
                  ${(state.breeding_crosses || [])
                    .map(
                      (c) =>
                        `<option value="${escapeHtml(c.id)}" ${hunt?.breeding_cross_id === c.id ? "selected" : ""}>🧬 ${escapeHtml(c.name)} (${escapeHtml(c.generation)})</option>`
                    )
                    .join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Seed Batch (optional)</label>
                <select class="select" name="seed_batch_id">
                  <option value="">None</option>
                  ${(state.seed_batches || [])
                    .map(
                      (sb) =>
                        `<option value="${escapeHtml(sb.id)}" ${hunt?.seed_batch_id === sb.id ? "selected" : ""}>🌰 ${escapeHtml(sb.name)} (${sb.seed_count} seeds)</option>`
                    )
                    .join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Strain</label>
                ${strainSelectFieldHtml(state.strains || [], hunt?.strain || "", "strain", "Select strain...")}
              </div>
              <div class="form-field">
                <label class="form-label">Breeder</label>
                ${breederSelectFieldHtml(state.breeders || [], hunt?.breeder || "", "breeder", "Select breeder...")}
              </div>
              <div class="form-field">
                <label class="form-label">Start Date</label>
                <input class="input" type="date" name="started_at" value="${escapeHtml(startDate)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Status</label>
                <select class="select" name="status">
                  <option value="active" ${(hunt?.status || "active") === "active" ? "selected" : ""}>Active</option>
                  <option value="completed" ${hunt?.status === "completed" ? "selected" : ""}>Completed</option>
                  <option value="archived" ${hunt?.status === "archived" ? "selected" : ""}>Archived</option>
                </select>
              </div>
              <div class="form-field full">
                <label class="form-label">Selection Goals</label>
                <input class="input" name="selection_goals" placeholder="e.g. Heavy resin, <2x stretch, citrus gas terps" value="${escapeHtml(hunt?.selection_goals || "")}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Germination rates, environment notes...">${escapeHtml(hunt?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Hunt" : "Create Pheno Hunt"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderPhenoScoreModal({ hunt, score }, state) {
  const isEdit = Boolean(score?.id);
  const existingPlantIds = new Set((hunt.scores || []).map((s) => s.plant_id));
  const plants = (state.plants || []).filter(
    (p) => isEdit ? p.id === score.plant_id : !existingPlantIds.has(p.id)
  );
  const ratingSelect = (name, val) => `
    <select class="select" name="${name}">
      <option value="">—</option>
      ${[5, 4, 3, 2, 1].map((n) => `<option value="${n}" ${Number(val) === n ? "selected" : ""}>${"★".repeat(n)} (${n}/5)</option>`).join("")}
    </select>
  `;

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? `✏️ Score ${escapeHtml(score.plant_name)}` : "🔍 Add & Score Sibling Phenotype"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="pheno-score-form">
          <div class="modal-body">
            <div style="font-size:13px;color:var(--igro-text-muted);margin-bottom:4px;">Pheno Hunt: <strong>${escapeHtml(hunt.name)}</strong></div>
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Plant *</label>
                <select class="select" name="plant_id" required ${isEdit ? "disabled" : ""}>
                  ${
                    isEdit
                      ? `<option value="${escapeHtml(score.plant_id)}" selected>${escapeHtml(score.plant_name)}</option>`
                      : plants.length
                      ? plants.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("")
                      : `<option value="">No available plants</option>`
                  }
                </select>
                ${isEdit ? `<input type="hidden" name="plant_id" value="${escapeHtml(score.plant_id)}" />` : ""}
              </div>
              <div class="form-field">
                <label class="form-label">Pheno Code</label>
                <input class="input" name="pheno_code" placeholder="e.g. #1, #2, A" value="${escapeHtml(score?.pheno_code || "")}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Selection Status</label>
                <select class="select" name="status">
                  ${Object.entries(PHENO_STATUS_META)
                    .map(
                      ([k, v]) =>
                        `<option value="${k}" ${(score?.status || "evaluating") === k ? "selected" : ""}>${v.icon} ${escapeHtml(v.label)}</option>`
                    )
                    .join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Vigor (1–5)</label>
                ${ratingSelect("vigor", score?.vigor)}
              </div>
              <div class="form-field">
                <label class="form-label">Resin / Trichomes (1–5)</label>
                ${ratingSelect("resin_density", score?.resin_density)}
              </div>
              <div class="form-field">
                <label class="form-label">Pest & Mold Resistance (1–5)</label>
                ${ratingSelect("pest_mold_resistance", score?.pest_mold_resistance)}
              </div>
              <div class="form-field">
                <label class="form-label">Aroma / Terps (1–5)</label>
                ${ratingSelect("aroma_score", score?.aroma_score)}
              </div>
              <div class="form-field">
                <label class="form-label">Stretch Factor (e.g. 2.0x)</label>
                <input class="input" type="number" step="0.1" min="0.5" max="10" name="stretch_factor" placeholder="e.g. 1.8" value="${score?.stretch_factor ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Internode Spacing</label>
                <select class="select" name="internode_spacing">
                  <option value="">—</option>
                  <option value="tight" ${score?.internode_spacing === "tight" ? "selected" : ""}>Tight</option>
                  <option value="medium" ${score?.internode_spacing === "medium" ? "selected" : ""}>Medium</option>
                  <option value="lanky" ${score?.internode_spacing === "lanky" ? "selected" : ""}>Lanky / Stretchy</option>
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Flowering Time (days)</label>
                <input class="input" type="number" step="1" min="20" max="200" name="flower_days" placeholder="e.g. 63" value="${score?.flower_days ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Dry Yield (g, blank = from harvest)</label>
                <input class="input" type="number" step="0.1" min="0" name="yield_g" placeholder="Auto from harvest" value="${score?.yield_g ?? ""}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Terpene / Aroma Notes</label>
                <input class="input" name="terpene_notes" placeholder="e.g. Blueberry muffin, fuel, pine" value="${escapeHtml(score?.terpene_notes || "")}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Pheno Notes</label>
                <textarea class="textarea" name="notes" placeholder="Structure, bud density, clone rooting speed, herm check...">${escapeHtml(score?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Scorecard" : "Add to Pheno Hunt"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderReservoirModal(reservoir, state, haEntities) {
  const isEdit = Boolean(reservoir?.id);
  const allSensors = haEntities.sensors || [];
  const allControls = haEntities.controls || [];
  const allBinary = haEntities.binary_sensors || [];

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Reservoir" : "🛢 Add Nutrient Reservoir"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="reservoir-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label">Reservoir Name *</label>
                <input class="input" name="name" required placeholder="e.g. Flower Res 60L" value="${escapeHtml(reservoir?.name || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Linked Environment (optional)</label>
                <select class="select" name="environment_id">
                  <option value="">Shared / Global</option>
                  ${(state.environments || [])
                    .map(
                      (e) =>
                        `<option value="${escapeHtml(e.id)}" ${reservoir?.environment_id === e.id ? "selected" : ""}>${escapeHtml(e.name)}</option>`
                    )
                    .join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Capacity (L)</label>
                <input class="input" type="number" step="1" min="1" name="capacity_l" value="${reservoir?.capacity_l ?? 40}" />
              </div>
              <div class="form-field">
                <label class="form-label">Current Volume (L, optional)</label>
                <input class="input" type="number" step="0.5" min="0" name="current_volume_l" placeholder="e.g. 35" value="${reservoir?.current_volume_l ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Settle Delay Between Auto-Trims (s)</label>
                <input class="input" type="number" step="10" min="30" name="settle_delay_s" value="${reservoir?.settle_delay_s ?? 180}" />
              </div>
              <div class="form-field full">
                <label class="form-label">🧪 Active Feed Recipe (attached to auto-fertigation journal logs)</label>
                <select class="select" name="last_preset_id">
                  <option value="">None (Plain water / unlinked mix)</option>
                  ${(state.nutrient_presets || [])
                    .map(
                      (pr) =>
                        `<option value="${escapeHtml(pr.id)}" ${reservoir?.last_preset_id === pr.id ? "selected" : ""}>🧪 ${escapeHtml(pr.name)}</option>`
                    )
                    .join("")}
                </select>
                <span style="font-size:11px;color:var(--igro-text-muted);margin-top:3px;display:block;">
                  Automatically updated after Ordered Batch Mix, or pick a recipe manually for hand-mixed reservoirs so every plant feed shot logs scaled ingredients.
                </span>
              </div>

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">🔗 Live Sensors &amp; Safety Interlocks</div>
              <div class="form-field">
                <label class="form-label">pH Sensor</label>
                <select class="select" name="ph_entity_id">${entityOptionsHtml(allSensors, reservoir?.ph_entity_id, "None")}</select>
              </div>
              <div class="form-field">
                <label class="form-label">EC Sensor</label>
                <select class="select" name="ec_entity_id">${entityOptionsHtml(allSensors, reservoir?.ec_entity_id, "None")}</select>
              </div>
              <div class="form-field">
                <label class="form-label">Water Temp Sensor</label>
                <select class="select" name="water_temp_entity_id">${entityOptionsHtml(haEntities.temperature || allSensors, reservoir?.water_temp_entity_id, "None")}</select>
              </div>
              <div class="form-field">
                <label class="form-label">Water Level Sensor (%)</label>
                <select class="select" name="level_entity_id">${entityOptionsHtml(allSensors, reservoir?.level_entity_id, "None")}</select>
              </div>
              <div class="form-field">
                <label class="form-label">Low-Level Float Interlock</label>
                <select class="select" name="low_level_entity_id">${entityOptionsHtml(allBinary, reservoir?.low_level_entity_id, "None")}</select>
              </div>
              <div class="form-field">
                <label class="form-label">Leak Detector Kill-Switch</label>
                <select class="select" name="leak_entity_id">${entityOptionsHtml(allBinary, reservoir?.leak_entity_id, "None")}</select>
              </div>

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">⚙️ Pumps &amp; Valves</div>
              <div class="form-field">
                <label class="form-label">Circulation / Mixing Pump</label>
                <select class="select" name="circ_pump_entity_id">${entityOptionsHtml(allControls, reservoir?.circ_pump_entity_id, "None")}</select>
              </div>
              <div class="form-field">
                <label class="form-label">RO Top-Off Valve</label>
                <select class="select" name="ro_fill_entity_id">${entityOptionsHtml(allControls, reservoir?.ro_fill_entity_id, "None")}</select>
              </div>
              <div class="form-field full">
                <label class="form-label">Shared Master Feed Pump (for solenoid-valve manifolds)</label>
                <select class="select" name="master_feed_pump_entity_id">${entityOptionsHtml(allControls, reservoir?.master_feed_pump_entity_id, "None (Per-plant dedicated pumps)")}</select>
              </div>

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">🎯 Target pH / EC &amp; Guardrails</div>
              <div class="form-field">
                <label class="form-label">Target pH</label>
                <input class="input" type="number" step="0.05" min="3" max="9" name="target_ph" placeholder="e.g. 5.8" value="${reservoir?.target_ph ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Target EC (mS/cm)</label>
                <input class="input" type="number" step="0.05" min="0" max="5" name="target_ec" placeholder="e.g. 1.6" value="${reservoir?.target_ec ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">pH Tolerance (±)</label>
                <input class="input" type="number" step="0.05" min="0.05" name="ph_tolerance" value="${reservoir?.ph_tolerance ?? 0.15}" />
              </div>
              <div class="form-field">
                <label class="form-label">EC Tolerance (±)</label>
                <input class="input" type="number" step="0.05" min="0.05" name="ec_tolerance" value="${reservoir?.ec_tolerance ?? 0.1}" />
              </div>
              <div class="form-field full">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600;">
                  <input type="checkbox" name="auto_trim_enabled" ${reservoir?.auto_trim_enabled ? "checked" : ""} />
                  <span>🎯 Enable Closed-Loop Auto-pH &amp; Auto-EC Trimming</span>
                </label>
              </div>
              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Chiller temp, airstones, pump specs...">${escapeHtml(reservoir?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Reservoir" : "Create Reservoir"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderDosingChannelModal({ reservoir, channel }, haEntities) {
  const isEdit = Boolean(channel?.id);
  const role = channel?.role || "base_a";
  const ctrlType = channel?.control_type || "switch";
  const allEntities = [...(haEntities.controls || []), ...(haEntities.numbers || [])];

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Dosing Channel" : "🧪 Add Peristaltic Dosing Channel"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="dosing-channel-form">
          <div class="modal-body">
            <div style="font-size:13px;color:var(--igro-text-muted);margin-bottom:4px;">Reservoir: <strong>${escapeHtml(reservoir.name)}</strong></div>
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Channel Name *</label>
                <input class="input" name="name" required placeholder="e.g. Pump 1 — Silica" value="${escapeHtml(channel?.name || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Chemical Role</label>
                <select class="select" name="role">
                  ${Object.entries(DOSING_ROLE_META)
                    .map(([k, v]) => `<option value="${k}" ${role === k ? "selected" : ""}>${v.icon} ${escapeHtml(v.label)}</option>`)
                    .join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Preset Nutrient Match Name</label>
                <input class="input" name="nutrient_name" placeholder="e.g. Silica, Cal-Mag, Grow A" value="${escapeHtml(channel?.nutrient_name || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Control Mode</label>
                <select class="select" name="control_type">
                  <option value="switch" ${ctrlType === "switch" ? "selected" : ""}>Timed Switch Relay (switch.*)</option>
                  <option value="number_ml" ${ctrlType === "number_ml" ? "selected" : ""}>ESPHome mL Number (number.*)</option>
                  <option value="esphome_service" ${ctrlType === "esphome_service" ? "selected" : ""}>ESPHome Custom Service</option>
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">HA Relay / Number Entity</label>
                <select class="select" name="entity_id">${entityOptionsHtml(allEntities, channel?.entity_id, "None (Dry-run / Virtual)")}</select>
              </div>
              <div class="form-field">
                <label class="form-label">ESPHome Service (optional)</label>
                <input class="input" name="esphome_service" placeholder="e.g. esphome.doser_pump1" value="${escapeHtml(channel?.esphome_service || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Calibrated Flow Rate (mL/s)</label>
                <input class="input" type="number" step="0.01" min="0.05" name="flow_rate_ml_s" value="${channel?.flow_rate_ml_s ?? 1.0}" />
              </div>
              <div class="form-field">
                <label class="form-label">Mix Sequence Order (lower first)</label>
                <input class="input" type="number" step="1" min="1" max="100" name="mix_order" value="${channel?.mix_order ?? DOSING_ROLE_META[role]?.order ?? 60}" />
              </div>
              <div class="form-field">
                <label class="form-label">Stir Delay After Dose (s)</label>
                <input class="input" type="number" step="5" min="0" max="600" name="stir_delay_s" value="${channel?.stir_delay_s ?? 30}" />
              </div>
              <div class="form-field">
                <label class="form-label">Bottle Capacity (mL)</label>
                <input class="input" type="number" step="50" min="50" name="bottle_capacity_ml" value="${channel?.bottle_capacity_ml ?? 1000}" />
              </div>
              <div class="form-field">
                <label class="form-label">Remaining in Bottle (mL)</label>
                <input class="input" type="number" step="10" min="0" name="bottle_remaining_ml" value="${channel?.bottle_remaining_ml ?? 1000}" />
              </div>
              <div class="form-field">
                <label class="form-label">Low-Bottle Alert (mL)</label>
                <input class="input" type="number" step="10" min="0" name="low_bottle_alert_ml" value="${channel?.low_bottle_alert_ml ?? 100}" />
              </div>
              <div class="form-field">
                <label class="form-label">Max Dose / Cycle Safety Cap (mL)</label>
                <input class="input" type="number" step="1" min="1" name="max_dose_per_cycle_ml" value="${channel?.max_dose_per_cycle_ml ?? 50}" />
              </div>
              <div class="form-field">
                <label class="form-label">Max Daily Safety Cap (mL)</label>
                <input class="input" type="number" step="5" min="1" name="max_daily_dose_ml" value="${channel?.max_daily_dose_ml ?? 200}" />
              </div>
              <div class="form-field full">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600;">
                  <input type="checkbox" name="enabled" ${channel?.enabled === false ? "" : "checked"} />
                  <span>Channel Enabled</span>
                </label>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Channel" : "Add Channel"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderMixBatchModal(reservoir, state) {
  const presets = state.nutrient_presets || [];
  const defaultVol = reservoir.current_volume_l || reservoir.capacity_l || 20;

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:500px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">🧪 Ordered Batch Mix - ${escapeHtml(reservoir.name)}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="mix-batch-form">
          <div class="modal-body">
            <p style="margin:0 0 8px;font-size:13px;color:var(--igro-text-muted);">
              Select a saved Feed Recipe and target water volume. iGro will dose channels strictly in mix-order (Silica → Cal-Mag → Base A → Base B → Additives) with stir delays and safety caps, and attach the recipe to future auto-fertigation journal logs.
            </p>
            <div class="form-grid">
              <div class="form-field full">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;gap:8px;">
                  <label class="form-label" style="margin:0;">Feed Recipe *</label>
                  <button type="button" class="btn btn-sm" data-open-new-recipe-from-mix="1">+ New Recipe</button>
                </div>
                <select class="select" name="preset_id" required>
                  ${
                    presets.length
                      ? presets.map((pr) => `<option value="${escapeHtml(pr.id)}" ${reservoir?.last_preset_id === pr.id ? "selected" : ""}>🧪 ${escapeHtml(pr.name)}</option>`).join("")
                      : `<option value="">No Feed Recipes saved yet - click + New Recipe above</option>`
                  }
                </select>
              </div>
              <div class="form-field full">
                <label class="form-label">Batch Volume (Liters) *</label>
                <input class="input" type="number" step="0.5" min="1" max="1000" name="target_volume_l" required value="${defaultVol}" />
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary" ${presets.length ? "" : "disabled"}>🧪 Start Ordered Mix</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderCalibrateChannelModal(channel) {
  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:480px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">🎯 Calibrate &amp; Dose — ${escapeHtml(channel.name)}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="calibrate-channel-form">
          <div class="modal-body">
            <div class="log-chips" style="margin-top:0;margin-bottom:8px;">
              <span class="log-chip">Current rate: <strong>${channel.flow_rate_ml_s} mL/s</strong></span>
              <span class="log-chip">Bottle: <strong>${Math.round(channel.bottle_remaining_ml)} / ${Math.round(channel.bottle_capacity_ml)} mL</strong></span>
            </div>

            <div style="padding:10px 12px;border-radius:10px;background:var(--igro-surface-2);border:1px solid var(--igro-border);margin-bottom:10px;">
              <div style="font-weight:700;font-size:13px;margin-bottom:6px;">💧 Quick Prime / Manual Dose</div>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <input class="input" type="number" step="0.5" min="0.5" max="200" id="quick-dose-ml" value="5" style="width:90px;" />
                <button type="button" class="btn btn-sm" id="btn-prime-channel">💧 Prime Line</button>
                <button type="button" class="btn btn-sm btn-primary" id="btn-manual-dose-channel">🧪 Dose mL</button>
              </div>
            </div>

            <div style="font-weight:700;font-size:13px;margin-bottom:4px;">📏 Flow Rate Calibration Wizard</div>
            <p style="margin:0 0 8px;font-size:12px;color:var(--igro-text-muted);">
              Run the pump into a graduated cylinder for a known duration (e.g. 10s), enter the measured mL below, and iGro computes &amp; saves the exact <code>mL/s</code>.
            </p>
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Test Duration (seconds)</label>
                <input class="input" type="number" step="1" min="1" name="test_seconds" value="10" required />
              </div>
              <div class="form-field">
                <label class="form-label">Measured Output (mL)</label>
                <input class="input" type="number" step="0.1" min="0.1" name="measured_ml" placeholder="e.g. 12.5" required />
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Close</button>
            <button type="submit" class="btn btn-primary">💾 Save Calibrated Rate</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderFertigationModal({ plant, schedule }, state, haEntities) {
  const s = schedule || {};
  const mode = s.mode || "off";
  const schedType = s.schedule_type || "high_frequency";
  const controls = haEntities.controls || [];
  const binary = haEntities.binary_sensors || [];
  const numbers = haEntities.numbers || [];
  const fixedCsv = Array.isArray(s.fixed_times) ? s.fixed_times.join(", ") : "";

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">💧 Fertigation Schedule — ${escapeHtml(plant.name)}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="fertigation-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Fertigation Mode</label>
                <select class="select" name="mode">
                  ${Object.entries(FERTIGATION_MODE_META)
                    .map(([k, v]) => `<option value="${k}" ${mode === k ? "selected" : ""}>${v.icon} ${escapeHtml(v.label)}</option>`)
                    .join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Linked Reservoir</label>
                <select class="select" name="reservoir_id">
                  <option value="">None (Standalone)</option>
                  ${(state.reservoirs || [])
                    .map((r) => `<option value="${escapeHtml(r.id)}" ${s.reservoir_id === r.id ? "selected" : ""}>🛢 ${escapeHtml(r.name)}</option>`)
                    .join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Schedule Mode</label>
                <select class="select" name="schedule_type">
                  <option value="high_frequency" ${schedType === "high_frequency" ? "selected" : ""}>High-Frequency (P1/P2/P3 Crop Steering)</option>
                  <option value="interval" ${schedType === "interval" ? "selected" : ""}>Interval (Every N Hours)</option>
                  <option value="fixed_times" ${schedType === "fixed_times" ? "selected" : ""}>Fixed Clock Times</option>
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Auto-Journal Action</label>
                <select class="select" name="auto_log_action">
                  <option value="feed" ${(s.auto_log_action || "feed") === "feed" ? "selected" : ""}>🧪 Feed</option>
                  <option value="water" ${s.auto_log_action === "water" ? "selected" : ""}>💧 Water</option>
                </select>
              </div>

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">⚙️ Pump, Solenoid Valve &amp; ESPHome Watchdog</div>
              <div class="form-field">
                <label class="form-label">Plant Pump Relay (switch.*)</label>
                <select class="select" name="pump_entity_id">${entityOptionsHtml(controls, s.pump_entity_id, "None (Virtual / Shared)")}</select>
              </div>
              <div class="form-field">
                <label class="form-label">Plant Solenoid Valve (optional)</label>
                <select class="select" name="valve_entity_id">${entityOptionsHtml(controls, s.valve_entity_id, "None")}</select>
              </div>
              <div class="form-field">
                <label class="form-label">ESPHome Max-On Watchdog (number.*)</label>
                <select class="select" name="esphome_watchdog_entity_id">${entityOptionsHtml(numbers, s.esphome_watchdog_entity_id, "None")}</select>
              </div>
              <div class="form-field">
                <label class="form-label">Leak Detector Override</label>
                <select class="select" name="leak_entity_id">${entityOptionsHtml(binary, s.leak_entity_id, "Inherit from Reservoir")}</select>
              </div>
              <div class="form-field full">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600;">
                  <input type="checkbox" name="use_shared_pump" ${s.use_shared_pump ? "checked" : ""} />
                  <span>Use Reservoir Master Feed Pump (opens valve 0.5s before pump ON, closes 0.5s after pump OFF)</span>
                </label>
              </div>

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">⏱ Dosing, Crop Steering (P1/P2/P3) &amp; Moisture Trigger</div>
              <div class="form-field">
                <label class="form-label">Calibrated Flow Rate (mL/s)</label>
                <input class="input" type="number" step="0.5" min="0.1" name="flow_rate_ml_s" value="${s.flow_rate_ml_s ?? 10}" />
              </div>
              <div class="form-field">
                <label class="form-label">Feeds Per Day (1–24)</label>
                <input class="input" type="number" step="1" min="1" max="24" name="feeds_per_day" value="${s.feeds_per_day ?? 4}" />
              </div>
              <div class="form-field">
                <label class="form-label">Shot Duration (seconds)</label>
                <input class="input" type="number" step="1" min="1" max="300" name="shot_duration_s" value="${s.shot_duration_s ?? 15}" />
              </div>
              <div class="form-field">
                <label class="form-label">Target Shot Volume (mL, optional)</label>
                <input class="input" type="number" step="10" min="0" name="target_shot_ml" placeholder="Overrides duration" value="${s.target_shot_ml ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Active Window Start (Lights-On)</label>
                <input class="input" type="time" name="window_start" value="${escapeHtml(s.window_start || "08:00")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Active Window End (Lights-Off)</label>
                <input class="input" type="time" name="window_end" value="${escapeHtml(s.window_end || "20:00")}" />
              </div>
              <div class="form-field">
                <label class="form-label">P1 Ramp Shots</label>
                <input class="input" type="number" step="1" min="0" max="12" name="p1_ramp_shots" value="${s.p1_ramp_shots ?? 2}" />
              </div>
              <div class="form-field">
                <label class="form-label">P1 Ramp Spacing (min)</label>
                <input class="input" type="number" step="5" min="5" max="180" name="p1_interval_min" value="${s.p1_interval_min ?? 30}" />
              </div>
              <div class="form-field">
                <label class="form-label">P3 Dryback Cutoff Before Lights-Off (min)</label>
                <input class="input" type="number" step="15" min="0" max="480" name="p3_dryback_cutoff_min" value="${s.p3_dryback_cutoff_min ?? 120}" />
              </div>
              <div class="form-field">
                <label class="form-label">Interval Hours (Interval Mode)</label>
                <input class="input" type="number" step="0.5" min="0.5" name="interval_hours" value="${s.interval_hours ?? 6}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Fixed Times (HH:MM comma-separated, Fixed Mode)</label>
                <input class="input" name="fixed_times" placeholder="e.g. 08:30, 12:00, 16:00" value="${escapeHtml(fixedCsv)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Moisture Trigger Threshold (%)</label>
                <input class="input" type="number" step="1" min="1" max="100" name="moisture_threshold_pct" value="${s.moisture_threshold_pct ?? 35}" />
              </div>
              <div class="form-field">
                <label class="form-label">Moisture Trigger Cooldown (min)</label>
                <input class="input" type="number" step="5" min="5" name="moisture_cooldown_min" value="${s.moisture_cooldown_min ?? 90}" />
              </div>

              <div class="form-field full" style="margin-top:4px;font-weight:700;font-size:13px;">🛡 Flood &amp; Hardware Safety Caps</div>
              <div class="form-field">
                <label class="form-label">Max Single-Shot Duration Cap (s)</label>
                <input class="input" type="number" step="5" min="5" max="600" name="max_shot_duration_s" value="${s.max_shot_duration_s ?? 60}" />
              </div>
              <div class="form-field">
                <label class="form-label">Max Daily Total Volume Cap (mL)</label>
                <input class="input" type="number" step="100" min="100" name="max_daily_volume_ml" value="${s.max_daily_volume_ml ?? 4000}" />
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Fertigation Schedule</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderBatchStageModal({ label, defaultStage = "flowering" }, state) {
  const stages = state.meta?.stages || Object.keys(STAGE_META);
  const todayLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:480px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">🔄 Batch Stage Transition</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="batch-stage-form">
          <div class="modal-body">
            <div style="padding:10px 12px;border-radius:10px;background:rgba(22,163,74,0.12);border:1px solid var(--igro-accent);font-size:13px;">
              <strong>Target:</strong> ${escapeHtml(label)}
            </div>
            <input type="hidden" name="today_default" value="${todayLocal}" />
            <div class="form-field">
              <label class="form-label">Target Grow Stage *</label>
              <select class="select" name="stage" required>
                ${stages.map((s) => `<option value="${s}" ${defaultStage === s ? "selected" : ""}>${STAGE_META[s]?.icon || ""} ${STAGE_META[s]?.label || s}</option>`).join("")}
              </select>
            </div>
            <div class="form-field">
              <label class="form-label">Transition Date (past to backdate, future to schedule)</label>
              <input class="input" type="date" id="batch-stage-date" name="changed_at" value="${todayLocal}" />
            </div>
            <div id="batch-stage-schedule-opts" style="display:none;padding:10px 12px;border-radius:10px;background:rgba(14,165,233,0.12);border:1px solid rgba(14,165,233,0.35);font-size:13px;">
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" name="auto_apply" checked />
                <span>Auto-apply transition for all targeted plants on this date</span>
              </label>
            </div>
            <div class="form-field">
              <label class="form-label">Notes (optional)</label>
              <textarea class="textarea" name="notes" placeholder="e.g. Flipped entire tent to 12/12 flowering schedule..."></textarea>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary" id="batch-stage-submit">🔄 Update Stages</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderBatchMoveModal({ label }, state) {
  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:440px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">⛺ Move Plants to Environment</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="batch-move-form">
          <div class="modal-body">
            <div style="padding:10px 12px;border-radius:10px;background:rgba(22,163,74,0.12);border:1px solid var(--igro-accent);font-size:13px;">
              <strong>Moving:</strong> ${escapeHtml(label)}
            </div>
            <div class="form-field">
              <label class="form-label">Destination Environment / Tent</label>
              <select class="select" name="environment_id">
                <option value="">Unassigned (No Tent)</option>
                ${(state.environments || [])
                  .map((e) => `<option value="${escapeHtml(e.id)}">⛺ ${escapeHtml(e.name)}</option>`)
                  .join("")}
              </select>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">⛺ Move Plants</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderEnvClimateHistoryModal({ env, rangeHours = 24, loading = false, error = null, history = null, unit = "°C" }) {
  const isF = Boolean(unit && unit.toUpperCase().includes("F"));
  const convTemp = (c) => (c === null || c === undefined ? null : isF ? Math.round(((c * 9) / 5 + 32) * 10) / 10 : c);
  const tempTargetMin = convTemp(env.target_temp_min_c);
  const tempTargetMax = convTemp(env.target_temp_max_c);
  const vpdStats = history?.vpdStats || {};
  const tempStats = history?.tempStats || {};
  const humStats = history?.humStats || {};

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:880px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">📈 Climate History — ⛺ ${escapeHtml(env.name)}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <div class="modal-body">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
            <div class="nav-tabs">
              ${[
                [24, "24 Hours"],
                [168, "7 Days"],
                [720, "30 Days"],
              ]
                .map(
                  ([hrs, lbl]) =>
                    `<button type="button" class="nav-tab ${rangeHours === hrs ? "active" : ""}" data-env-hist-range="${hrs}">${lbl}</button>`
                )
                .join("")}
            </div>
            <span style="font-size:12px;color:var(--igro-text-muted);">
              Target VPD: <strong>${env.effective_vpd_min ?? "—"}–${env.effective_vpd_max ?? "—"} kPa</strong>
            </span>
          </div>

          ${
            loading
              ? `<div class="chart-empty" style="margin-top:12px;">⏳ Loading Home Assistant recorder history...</div>`
              : error
              ? `<div class="chart-empty" style="margin-top:12px;color:var(--igro-danger);">⚠️ ${escapeHtml(error)}</div>`
              : `
            <div class="stat-chips" style="grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));margin-top:10px;">
              <div class="stat-chip">
                <div class="stat-chip-label">Optimal VPD Time</div>
                <div class="stat-chip-val" style="color:${(vpdStats.optimalPct ?? 0) >= 80 ? "var(--igro-accent)" : (vpdStats.optimalPct ?? 0) >= 50 ? "var(--igro-warn)" : "var(--igro-danger)"};">
                  ${vpdStats.optimalPct !== null && vpdStats.optimalPct !== undefined ? `${vpdStats.optimalPct}%` : "—"}
                </div>
              </div>
              <div class="stat-chip">
                <div class="stat-chip-label">VPD Avg (Min–Max)</div>
                <div class="stat-chip-val">${vpdStats.avg ?? "—"} kPa</div>
                <div style="font-size:10px;color:var(--igro-text-muted);">${vpdStats.min ?? "—"}–${vpdStats.max ?? "—"}</div>
              </div>
              <div class="stat-chip">
                <div class="stat-chip-label">Temp Avg (${escapeHtml(unit)})</div>
                <div class="stat-chip-val">${tempStats.avg ?? "—"}${tempStats.avg !== null && tempStats.avg !== undefined ? escapeHtml(unit) : ""}</div>
                <div style="font-size:10px;color:var(--igro-text-muted);">${tempStats.min ?? "—"}–${tempStats.max ?? "—"}</div>
              </div>
              <div class="stat-chip">
                <div class="stat-chip-label">Humidity Avg</div>
                <div class="stat-chip-val">${humStats.avg !== null && humStats.avg !== undefined ? `${humStats.avg}%` : "—"}</div>
                <div style="font-size:10px;color:var(--igro-text-muted);">${humStats.min ?? "—"}–${humStats.max ?? "—"}%</div>
              </div>
            </div>

            <div class="chart-card" style="margin-top:12px;">
              <div class="chart-header">
                <h4 class="chart-title">🌿 Leaf VPD (kPa)</h4>
                ${vpdStats.optimalPct !== null && vpdStats.optimalPct !== undefined ? `<span class="badge ${vpdStats.optimalPct >= 80 ? "badge-ok" : "badge-warn"}">${vpdStats.optimalPct}% optimal</span>` : ""}
              </div>
              ${renderLineChartSvg({
                series: [{ label: "Leaf VPD", color: "#16a34a", points: history?.vpdPoints || [] }],
                yUnit: "kPa",
                targetMin: env.effective_vpd_min,
                targetMax: env.effective_vpd_max,
                height: 200,
                emptyMessage: "No VPD history found. Ensure Temperature & Humidity sensors are linked and recorded in HA.",
              })}
            </div>

            <div class="charts-grid" style="margin-top:12px;">
              <div class="chart-card">
                <div class="chart-header">
                  <h4 class="chart-title">🌡 Temperature (${escapeHtml(unit)})</h4>
                </div>
                ${renderLineChartSvg({
                  series: [{ label: `Temp (${unit})`, color: "#f59e0b", points: history?.tempPoints || [] }],
                  yUnit: unit,
                  targetMin: tempTargetMin,
                  targetMax: tempTargetMax,
                  height: 190,
                  emptyMessage: "No temperature sensor history recorded in this window.",
                })}
              </div>
              <div class="chart-card">
                <div class="chart-header">
                  <h4 class="chart-title">💧 Relative Humidity (%)</h4>
                </div>
                ${renderLineChartSvg({
                  series: [{ label: "Humidity", color: "#0ea5e9", points: history?.humPoints || [] }],
                  yUnit: "%",
                  targetMin: env.target_humidity_min,
                  targetMax: env.target_humidity_max,
                  height: 190,
                  emptyMessage: "No humidity sensor history recorded in this window.",
                })}
              </div>
            </div>
          `
          }
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-primary" data-close-modal="1">Close</button>
        </div>
      </div>
    </div>
  `;
}

export function renderSeedBatchModal(batch, state = {}) {
  const isEdit = Boolean(batch?.id);
  const seedTypes = Object.entries(SEED_TYPE_META);
  const purchaseDate = (batch?.purchased_at || "").slice(0, 10);
  const strains = state.strains || [];
  const breeders = state.breeders || [];

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Seed Pack" : "🌰 Add Seed Pack to Vault"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="seed-batch-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Strain / Cultivar *</label>
                ${strainSelectFieldHtml(strains, batch?.name || "", "name", "Select strain...")}
              </div>
              <div class="form-field">
                <label class="form-label">Breeder / Seedbank</label>
                ${breederSelectFieldHtml(breeders, batch?.breeder || "", "breeder", "Select breeder...")}
              </div>
              <div class="form-field">
                <label class="form-label">Seed Type</label>
                <select class="select" name="seed_type">
                  ${seedTypes.map(([k, m]) => `<option value="${k}" ${(batch?.seed_type || "feminized") === k ? "selected" : ""}>${m.icon} ${m.label}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Generation / Filial</label>
                <select class="select" name="generation">
                  <option value="">Unspecified</option>
                  ${BREEDING_GENERATIONS.map((g) => `<option value="${g}" ${batch?.generation === g ? "selected" : ""}>${g}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Expected Flower Days</label>
                <input class="input" type="number" min="1" max="365" name="expected_flower_days" placeholder="e.g. 63" value="${batch?.expected_flower_days ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Original Pack Size</label>
                <input class="input" type="number" min="0" name="pack_size" placeholder="e.g. 10" value="${batch?.pack_size ?? (batch?.seed_count ?? 10)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Seeds Remaining *</label>
                <input class="input" type="number" min="0" required name="seed_count" placeholder="e.g. 10" value="${batch?.seed_count ?? 10}" />
              </div>
              <div class="form-field">
                <label class="form-label">Mother / Female Parent</label>
                <input class="input" name="mother_name" placeholder="e.g. Apple Fritter" value="${escapeHtml(batch?.mother_name || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Father / Pollen Parent</label>
                <input class="input" name="father_name" placeholder="e.g. Kush Mints #11" value="${escapeHtml(batch?.father_name || "")}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Lineage Summary</label>
                <input class="input" name="lineage_summary" placeholder="e.g. (Sour Apple x Animal Cookies) x (Bubba Kush x Animal Mints)" value="${escapeHtml(batch?.lineage_summary || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Storage Location</label>
                <input class="input" name="storage_location" placeholder="e.g. Mini Fridge · Drawer 2" value="${escapeHtml(batch?.storage_location || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Purchase / Harvest Date</label>
                <input class="input" type="date" name="purchased_at" value="${escapeHtml(purchaseDate)}" />
              </div>
              ${isEdit ? `
                <div class="form-field">
                  <label class="form-label">Seeds Attempted (Germination)</label>
                  <input class="input" type="number" min="0" name="germinated_attempted" value="${batch?.germinated_attempted ?? 0}" />
                </div>
                <div class="form-field">
                  <label class="form-label">Seeds Sprouted (Succeeded)</label>
                  <input class="input" type="number" min="0" name="germinated_succeeded" value="${batch?.germinated_succeeded ?? 0}" />
                </div>
              ` : ""}
              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Terpene expectations, pheno notes, breeder description...">${escapeHtml(batch?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Pack" : "Add to Vault"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderPopSeedModal(batch, state) {
  const mediums = state.meta?.mediums || ["soil", "coco", "hydroponic", "dwc", "living_soil", "rockwool", "other"];
  const today = new Date().toISOString().slice(0, 10);
  const avail = batch?.seed_count ?? 0;
  const defaultPop = avail > 0 ? Math.min(avail, 1) : 1;

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">🌱 Pop Seeds — ${escapeHtml(batch?.name || "Seed Pack")}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="pop-seed-form">
          <div class="modal-body">
            <div style="font-size:12px;color:var(--igro-text-muted);background:var(--igro-surface-2);padding:10px 12px;border-radius:10px;">
              <strong>${avail}</strong> seed${avail === 1 ? "" : "s"} currently in pack${batch?.breeder ? ` · ${escapeHtml(batch.breeder)}` : ""}.
              Popping decrements pack stock, updates germination rate %, and spawns linked plant records.
            </div>
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Seeds Popped (Attempted) *</label>
                <input class="input" type="number" min="1" max="100" required name="seeds_popped" value="${defaultPop}" />
              </div>
              <div class="form-field">
                <label class="form-label">Sprouted Count (Blank = all)</label>
                <input class="input" type="number" min="0" max="100" name="sprouted_count" placeholder="Same as popped" value="" />
              </div>
              <div class="form-field full">
                <label class="form-label">Plant Name Prefix</label>
                <input class="input" name="name_prefix" placeholder="${escapeHtml(batch?.name || "Plant")}" value="${escapeHtml(batch?.name || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Environment / Tent</label>
                <select class="select" name="environment_id">
                  <option value="">Unassigned</option>
                  ${(state.environments || []).map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Grow Cycle (optional)</label>
                <select class="select" name="grow_cycle_id">
                  <option value="">None</option>
                  ${(state.grow_cycles || []).map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Medium</label>
                <select class="select" name="medium">
                  ${mediums.map((m) => `<option value="${m}" ${m === "soil" ? "selected" : ""}>${escapeHtml(formatOptionLabel(m))}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Start Date</label>
                <input class="input" type="date" name="started_at" value="${today}" />
              </div>
              <div class="form-field full">
                <label style="display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
                  <input type="checkbox" name="create_plants" checked />
                  <span>Automatically create linked Plant cards for sprouted seeds</span>
                </label>
              </div>
              <div class="form-field full">
                <label class="form-label">Germination Notes</label>
                <textarea class="textarea" name="notes" placeholder="Paper towel method, 1% H2O2 soak, root riot plugs..."></textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">🌱 Pop Seeds</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderTakeClonesModal(plant, state) {
  const mediums = state.meta?.mediums || ["rockwool", "coco", "hydroponic", "soil", "dwc", "living_soil", "other"];
  const today = new Date().toISOString().slice(0, 10);
  const nextGen = (Number(plant?.clone_generation) || 0) + 1;

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">🌿 Take Clones — ${escapeHtml(plant?.name || "Mother")}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="take-clones-form">
          <div class="modal-body">
            <div style="font-size:12px;color:var(--igro-text-muted);background:var(--igro-surface-2);padding:10px 12px;border-radius:10px;">
              Spawns <strong>G${nextGen}</strong> clone plant${nextGen > 1 ? "s" : ""} linked to <strong>${escapeHtml(plant?.name || "")}</strong>${plant?.seed_batch_name ? ` (Seed Pack: ${escapeHtml(plant.seed_batch_name)})` : ""} and flags this plant as a 👑 Mother.
            </div>
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Number of Cuts *</label>
                <input class="input" type="number" min="1" max="50" required name="count" value="2" />
              </div>
              <div class="form-field">
                <label class="form-label">Cut Date</label>
                <input class="input" type="date" name="cut_date" value="${today}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Clone Name Prefix</label>
                <input class="input" name="name_prefix" value="${escapeHtml(`${plant?.name || "Mother"} Cut`)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Rooting Medium</label>
                <select class="select" name="medium">
                  ${mediums.map((m) => `<option value="${m}" ${m === "rockwool" ? "selected" : ""}>${escapeHtml(formatOptionLabel(m))}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Destination Tent</label>
                <select class="select" name="environment_id">
                  <option value="">Inherit / Unassigned</option>
                  ${(state.environments || []).map((e) => `<option value="${escapeHtml(e.id)}" ${plant?.environment_id === e.id ? "selected" : ""}>${escapeHtml(e.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Grow Cycle (optional)</label>
                <select class="select" name="grow_cycle_id">
                  <option value="">None</option>
                  ${(state.grow_cycles || []).map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Rooting Status</label>
                <select class="select" name="clone_rooted">
                  <option value="">⏳ Rooting in Dome</option>
                  <option value="1">✅ Already Rooted</option>
                  <option value="0">❌ Failed</option>
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Rooting Days (optional)</label>
                <input class="input" type="number" min="0" max="90" name="rooting_days" placeholder="e.g. 10" />
              </div>
              <div class="form-field full">
                <label class="form-label">Cloning Notes</label>
                <textarea class="textarea" name="notes" placeholder="Clonex gel, humidity dome at 85% RH, 24°C heat mat..."></textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">🌿 Take Clones</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function fmtMinsCountdown(mins) {
  if (mins === null || mins === undefined) return "";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h <= 0) return `${m}m`;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function renderLightControlModal(env) {
  const ls = env.light_schedule_state || {};
  const enabled = Boolean(env.light_schedule_enabled);
  const onTime = ls.on_time || env.light_on_time || "06:00";
  const offTime = ls.off_time || env.light_off_time || "00:00";
  const photoperiod = ls.photoperiod || env.light_schedule || "18/6";
  const nextLabel =
    ls.next_transition_action && ls.minutes_to_transition !== null && ls.minutes_to_transition !== undefined
      ? `Turns ${ls.next_transition_action.toUpperCase()} in ${fmtMinsCountdown(ls.minutes_to_transition)}`
      : photoperiod === "24/0"
      ? "Always ON (24/0)"
      : photoperiod === "0/24"
      ? "Always OFF (0/24)"
      : "—";

  const phaseBadges = {
    day: `<span class="badge badge-warn">☀️ Lights On (Scheduled)</span>`,
    night: `<span class="badge badge-muted">🌙 Dark Period (Scheduled)</span>`,
    override_on: `<span class="badge badge-info">⚡ Override: Forced ON</span>`,
    override_off: `<span class="badge badge-info">⚡ Override: Forced OFF</span>`,
    paused: `<span class="badge badge-warn">⏸ Schedule Paused</span>`,
    thermal_cutoff: `<span class="badge badge-danger">🔥 High-Temp Safety Cutoff</span>`,
    disabled: `<span class="badge badge-muted">⏹ Timer Disabled</span>`,
  };
  const phaseBadge = phaseBadges[ls.phase || "disabled"] || phaseBadges.disabled;

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:560px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">💡 Light Timer — ${escapeHtml(env.name)}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <div class="modal-body">
          ${
            !env.light_entity_id
              ? `<div style="padding:10px 12px;border-radius:10px;background:rgba(245,158,11,0.12);border:1px solid var(--igro-warn);font-size:12px;">
                  ⚠️ No <strong>Grow Light Switch / Entity</strong> is linked to this environment yet. Click <strong>✏️ Edit</strong> on the environment card to bind your Home Assistant <code>switch.*</code> or <code>light.*</code> entity.
                </div>`
              : ""
          }
          ${
            ls.in_flowering_dark_period
              ? `<div style="padding:10px 12px;border-radius:10px;background:rgba(239,68,68,0.12);border:1px solid var(--igro-danger);font-size:12px;">
                  ⚠️ <strong>Flowering Dark Period Active:</strong> Plants in this tent are flowering and currently in their dark cycle. Forcing lights ON during dark hours can cause plant stress or hermaphroditism.
                </div>`
              : ""
          }

          <div class="stat-chips" style="grid-template-columns:repeat(3, 1fr);">
            <div class="stat-chip">
              <div class="stat-chip-label">HA Switch State</div>
              <div class="stat-chip-val">${env.light_state ? escapeHtml(env.light_state.toUpperCase()) : "—"}</div>
            </div>
            <div class="stat-chip">
              <div class="stat-chip-label">Photoperiod</div>
              <div class="stat-chip-val">${escapeHtml(photoperiod)}</div>
            </div>
            <div class="stat-chip">
              <div class="stat-chip-label">Next Switch</div>
              <div class="stat-chip-val" style="font-size:12px;">${escapeHtml(nextLabel)}</div>
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 12px;border-radius:10px;background:var(--igro-surface-2);border:1px solid var(--igro-border);">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              ${phaseBadge}
              ${env.light_entity_id ? `<span style="font-size:11px;color:var(--igro-text-muted);">${escapeHtml(env.light_entity_id)}</span>` : ""}
            </div>
            <button type="button" class="btn btn-sm ${enabled ? "" : "btn-primary"}" id="btn-light-toggle-enabled">
              ${enabled ? "⏹ Disable Timer" : "▶️ Enable Timer"}
            </button>
          </div>

          <form id="light-schedule-quick-form" style="display:flex;flex-direction:column;gap:10px;padding:12px;border-radius:10px;border:1px solid var(--igro-border);">
            <div style="font-weight:700;font-size:13px;">⏰ Schedule Window</div>
            <div class="chip-selector">
              ${["24/0", "20/4", "18/6", "12/12", "0/24"]
                .map(
                  (preset) =>
                    `<button type="button" class="chip-opt ${photoperiod === preset ? "selected" : ""}" data-light-preset="${preset}">${preset}</button>`
                )
                .join("")}
            </div>
            <input type="hidden" name="light_schedule" value="${escapeHtml(photoperiod)}" />
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Lights On Time</label>
                <input class="input" type="time" name="light_on_time" value="${escapeHtml(onTime)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Lights Off Time</label>
                <input class="input" type="time" name="light_off_time" value="${escapeHtml(offTime)}" />
              </div>
              <div class="form-field">
                <label class="form-label">High-Temp Cutoff (°C)</label>
                <input class="input" type="number" step="0.5" min="20" max="50" name="light_high_temp_cutoff_c" placeholder="Optional" value="${env.light_high_temp_cutoff_c ?? ""}" />
              </div>
              <div class="form-field" style="justify-content:center;">
                <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;cursor:pointer;margin-top:16px;">
                  <input type="checkbox" name="light_auto_stage_flip" ${env.light_auto_stage_flip ? "checked" : ""} />
                  <span>Auto-flip 18/6 ↔ 12/12</span>
                </label>
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="btn btn-sm btn-primary">💾 Save Schedule</button>
            </div>
          </form>

          <form id="light-override-form" style="display:flex;flex-direction:column;gap:10px;padding:12px;border-radius:10px;border:1px solid var(--igro-border);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <span style="font-weight:700;font-size:13px;">⚡ Manual Override / Maintenance</span>
              ${
                ls.override_active
                  ? `<button type="button" class="btn btn-sm btn-primary" id="btn-light-resume">▶️ Resume Schedule</button>`
                  : ""
              }
            </div>
            ${
              ls.override_active
                ? `<div style="font-size:12px;color:var(--igro-text-muted);">Active override: <strong>${escapeHtml(ls.override_mode)}</strong>${ls.override_until ? ` until ${formatDateTime(ls.override_until)}` : " (indefinite)"}</div>`
                : ""
            }
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Override Action</label>
                <select class="select" name="mode">
                  <option value="force_on">☀️ Force Lights ON</option>
                  <option value="force_off">🌙 Force Lights OFF</option>
                  <option value="pause">⏸ Pause Schedule (Manual)</option>
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Duration</label>
                <select class="select" name="duration">
                  <option value="30">30 minutes</option>
                  <option value="60" selected>1 hour</option>
                  <option value="120">2 hours</option>
                  <option value="next_cycle">Until next on/off transition</option>
                  <option value="indefinite">Indefinite (until resumed)</option>
                </select>
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="btn btn-sm">⚡ Apply Override</button>
            </div>
          </form>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn" data-close-modal="1">Close</button>
        </div>
      </div>
    </div>
  `;
}

export function renderExpenseModal(expense, state) {
  const isEdit = Boolean(expense?.id);
  const cats = Object.entries(EXPENSE_CATEGORY_META);
  const defaultCur =
    expense?.currency ||
    (state.meta?.currency === "GBP" ? "£" : state.meta?.currency === "EUR" ? "€" : "$");
  const today = (expense?.incurred_at || new Date().toISOString()).slice(0, 10);

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:520px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Grow Expense" : "💵 Log Grow Expense / Consumable"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="expense-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label">Item / Expense Title *</label>
                <input class="input" name="title" required placeholder="e.g. Coco Coir 50L + Perlite, Athena Pro Pack..." value="${escapeHtml(expense?.title || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Category</label>
                <select class="select" name="category">
                  ${cats.map(([k, m]) => `<option value="${k}" ${(expense?.category || "nutrients") === k ? "selected" : ""}>${m.icon} ${m.label}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Date</label>
                <input class="input" type="date" name="incurred_at" value="${escapeHtml(today)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Amount *</label>
                <input class="input" type="number" step="0.01" min="0" required name="amount" placeholder="e.g. 45.00" value="${expense?.amount ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Currency</label>
                <input class="input" name="currency" maxlength="6" value="${escapeHtml(defaultCur)}" />
              </div>
              <div class="form-field">
                <label class="form-label">Grow Cycle (optional)</label>
                <select class="select" name="grow_cycle_id">
                  <option value="">None</option>
                  ${(state.grow_cycles || []).map((c) => `<option value="${escapeHtml(c.id)}" ${expense?.grow_cycle_id === c.id ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Environment / Tent (optional)</label>
                <select class="select" name="environment_id">
                  <option value="">None</option>
                  ${(state.environments || []).map((e) => `<option value="${escapeHtml(e.id)}" ${expense?.environment_id === e.id ? "selected" : ""}>${escapeHtml(e.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field full">
                <label class="form-label">Specific Plant (optional — allocates 100% to this plant)</label>
                <select class="select" name="plant_id">
                  <option value="">Split across Cycle / Tent</option>
                  ${(state.plants || []).map((p) => `<option value="${escapeHtml(p.id)}" ${expense?.plant_id === p.id ? "selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Vendor, pack size, receipt notes...">${escapeHtml(expense?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Expense" : "Log Expense"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderClimateControlModal(data, state, haEntities) {
  const env = data.env || {};
  const subTab = data.subTab || "control"; // control | esphome | recipes
  const cs = env.climate_state || {};
  const esp = env.esphome_status || {};
  const mimoCfg = env.esphome_mimo_config || {};
  const defaultRecipes = state.meta?.default_stage_climate_recipes || {};
  const customRecipes = env.stage_climate_recipes || {};
  const recipeStages = ["germination", "seedling", "vegetative", "flowering", "drying", "curing"];
  const modes = Object.entries(CLIMATE_MODE_META);
  const allControls = haEntities.controls || [];
  const allNumbers = haEntities.numbers || [];
  const allSelects = haEntities.selects || [];
  const allSensors = haEntities.sensors || [];
  const allStatusEnts = [...(haEntities.binary_sensors || []), ...allSensors, ...allControls];

  let bodyHtml = "";
  if (subTab === "control") {
    bodyHtml = `
      <form id="climate-control-form" style="display:flex;flex-direction:column;gap:14px;">
        <div class="stat-chips" style="grid-template-columns:repeat(auto-fit, minmax(110px, 1fr));">
          <div class="stat-chip">
            <div class="stat-chip-label">Active Phase</div>
            <div class="stat-chip-val">${cs.phase === "night" ? "🌙 Night" : "☀️ Day"}</div>
            <div style="font-size:10px;color:var(--igro-text-muted);">${escapeHtml(cs.active_stage || "vegetative")}</div>
          </div>
          <div class="stat-chip">
            <div class="stat-chip-label">Target VPD</div>
            <div class="stat-chip-val">${cs.target_vpd ?? "—"} kPa</div>
          </div>
          <div class="stat-chip">
            <div class="stat-chip-label">Target Temp / RH</div>
            <div class="stat-chip-val" style="font-size:13px;">${cs.target_temp_c ?? "—"}°C · ${cs.target_rh ?? "—"}%</div>
          </div>
          <div class="stat-chip">
            <div class="stat-chip-label">Exhaust Cmd</div>
            <div class="stat-chip-val">${cs.exhaust_target_pct !== null && cs.exhaust_target_pct !== undefined ? `${cs.exhaust_target_pct}%` : "—"}</div>
          </div>
        </div>
        ${
          cs.failsafe_active
            ? `<div style="padding:10px 12px;border-radius:10px;background:rgba(239,68,68,0.12);border:1px solid var(--igro-danger);font-size:12px;">
                🚨 <strong>Sensor Failsafe Active:</strong> ${escapeHtml(cs.failsafe_reason || "Sensor unavailable")} — holding safe exhaust fallback (${env.exhaust_failsafe_pct ?? 50}%).
              </div>`
            : ""
        }

        <div class="form-grid">
          <div class="form-field full">
            <label class="form-label">Climate Control Mode</label>
            <select class="select" name="climate_control_mode">
              ${modes.map(([k, m]) => `<option value="${k}" ${(env.climate_control_mode || "off") === k ? "selected" : ""}>${m.icon} ${m.label}</option>`).join("")}
            </select>
          </div>

          <div class="form-field full" style="font-weight:700;font-size:13px;margin-top:4px;">☀️ / 🌙 Day &amp; Night Targets (leave blank to auto-follow Stage Recipe)</div>
          <div class="form-field">
            <label class="form-label">Day Target Temp (°C)</label>
            <input class="input" type="number" step="0.5" name="day_temp_target_c" placeholder="Auto (${defaultRecipes[cs.active_stage]?.day_temp_c ?? 25})" value="${env.day_temp_target_c ?? ""}" />
          </div>
          <div class="form-field">
            <label class="form-label">Night Target Temp (°C)</label>
            <input class="input" type="number" step="0.5" name="night_temp_target_c" placeholder="Auto (${defaultRecipes[cs.active_stage]?.night_temp_c ?? 20})" value="${env.night_temp_target_c ?? ""}" />
          </div>
          <div class="form-field">
            <label class="form-label">Day Target Humidity (%)</label>
            <input class="input" type="number" step="1" name="day_humidity_target" placeholder="Auto (${defaultRecipes[cs.active_stage]?.day_rh ?? 60})" value="${env.day_humidity_target ?? ""}" />
          </div>
          <div class="form-field">
            <label class="form-label">Night Target Humidity (%)</label>
            <input class="input" type="number" step="1" name="night_humidity_target" placeholder="Auto (${defaultRecipes[cs.active_stage]?.night_rh ?? 55})" value="${env.night_humidity_target ?? ""}" />
          </div>
          <div class="form-field">
            <label class="form-label">Day Target VPD (kPa)</label>
            <input class="input" type="number" step="0.05" name="day_vpd_target" placeholder="Auto (${defaultRecipes[cs.active_stage]?.day_vpd ?? 1.0})" value="${env.day_vpd_target ?? ""}" />
          </div>
          <div class="form-field">
            <label class="form-label">Night Target VPD (kPa)</label>
            <input class="input" type="number" step="0.05" name="night_vpd_target" placeholder="Auto (${defaultRecipes[cs.active_stage]?.night_vpd ?? 0.9})" value="${env.night_vpd_target ?? ""}" />
          </div>
          <div class="form-field">
            <label class="form-label">Day Light Intensity (%)</label>
            <input class="input" type="number" min="0" max="100" step="5" name="day_light_intensity_pct" placeholder="Auto" value="${env.day_light_intensity_pct ?? ""}" />
          </div>
          <div class="form-field">
            <label class="form-label">Sunrise / Sunset Ramp (min)</label>
            <input class="input" type="number" min="0" max="120" name="sunrise_sunset_ramp_min" value="${env.sunrise_sunset_ramp_min ?? 15}" />
          </div>

          <div class="form-field full" style="font-weight:700;font-size:13px;margin-top:4px;">🔌 Additional Climate Actuators (Exhaust, Light &amp; Humidifier linked in Edit Env)</div>
          <div class="form-field">
            <label class="form-label">Dehumidifier Entity</label>
            <select class="select" name="dehumidifier_entity_id">${entityOptionsHtml(allControls, env.dehumidifier_entity_id, "None")}</select>
          </div>
          <div class="form-field">
            <label class="form-label">Heater Entity</label>
            <select class="select" name="heater_entity_id">${entityOptionsHtml(allControls, env.heater_entity_id, "None")}</select>
          </div>
          <div class="form-field">
            <label class="form-label">Cooler / AC Entity</label>
            <select class="select" name="cooler_entity_id">${entityOptionsHtml(allControls, env.cooler_entity_id, "None")}</select>
          </div>
          <div class="form-field">
            <label class="form-label">Circulation Fan Entity</label>
            <select class="select" name="circ_fan_entity_id">${entityOptionsHtml(allControls, env.circ_fan_entity_id, "None")}</select>
          </div>

          <div class="form-field full" style="font-weight:700;font-size:13px;margin-top:4px;">🛡️ Fan Clamps, Deadbands &amp; Thermal Light Dimming</div>
          <div class="form-field">
            <label class="form-label">Exhaust Min Speed (% neg. pressure)</label>
            <input class="input" type="number" min="0" max="100" name="exhaust_min_pct" value="${env.exhaust_min_pct ?? 20}" />
          </div>
          <div class="form-field">
            <label class="form-label">Exhaust Max Speed (%)</label>
            <input class="input" type="number" min="0" max="100" name="exhaust_max_pct" value="${env.exhaust_max_pct ?? 100}" />
          </div>
          <div class="form-field">
            <label class="form-label">Sensor-Fault Failsafe Fan (%)</label>
            <input class="input" type="number" min="0" max="100" name="exhaust_failsafe_pct" value="${env.exhaust_failsafe_pct ?? 50}" />
          </div>
          <div class="form-field">
            <label class="form-label">Temp Deadband (°C)</label>
            <input class="input" type="number" step="0.1" min="0.1" name="climate_deadband_temp_c" value="${env.climate_deadband_temp_c ?? 0.5}" />
          </div>
          <div class="form-field">
            <label class="form-label">RH Deadband (%)</label>
            <input class="input" type="number" step="0.5" min="0.5" name="climate_deadband_rh" value="${env.climate_deadband_rh ?? 3.0}" />
          </div>
          <div class="form-field">
            <label class="form-label">VPD Deadband (kPa)</label>
            <input class="input" type="number" step="0.02" min="0.02" name="climate_deadband_vpd" value="${env.climate_deadband_vpd ?? 0.08}" />
          </div>
          <div class="form-field">
            <label class="form-label">Thermal Light Dim Start (°C)</label>
            <input class="input" type="number" step="0.5" name="thermal_dim_start_c" placeholder="e.g. 30.0" value="${env.thermal_dim_start_c ?? ""}" />
          </div>
          <div class="form-field">
            <label class="form-label">Thermal Dim Floor (%)</label>
            <input class="input" type="number" min="5" max="90" name="thermal_dim_min_pct" value="${env.thermal_dim_min_pct ?? 30}" />
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;">
          <button type="submit" class="btn btn-primary">💾 Save Climate Control</button>
        </div>
      </form>
    `;
  } else if (subTab === "esphome") {
    bodyHtml = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:10px;background:var(--igro-surface-2);border:1px solid var(--igro-border);font-size:12px;">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <span class="badge ${esp.online ? "badge-ok" : "badge-muted"}">${esp.configured ? (esp.online ? "🟢 Controller Online" : "🔴 Offline") : "Not Mapped"}</span>
          ${esp.sync_status && esp.sync_status !== "unconfigured" ? `<span class="badge ${esp.sync_status === "synced" ? "badge-ok" : "badge-warn"}">Sync: ${escapeHtml(esp.sync_status)}</span>` : ""}
          ${esp.manual_override ? `<span class="badge badge-warn">✋ Local Override</span>` : ""}
          ${esp.last_synced_at ? `<span style="color:var(--igro-text-muted);">Synced ${formatDateTime(esp.last_synced_at)}</span>` : ""}
        </div>
        <button type="button" class="btn btn-sm btn-primary" id="btn-sync-esphome-now">🔄 Sync Setpoints Now</button>
      </div>
      ${esp.last_sync_error ? `<div style="font-size:12px;color:var(--igro-danger);">⚠️ ${escapeHtml(esp.last_sync_error)}</div>` : ""}

      <form id="esphome-mimo-form" style="display:flex;flex-direction:column;gap:12px;">
        <div class="form-grid">
          <div class="form-field full">
            <label style="display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
              <input type="checkbox" name="auto_sync" ${mimoCfg.auto_sync !== false ? "checked" : ""} />
              <span>Auto-sync active stage &amp; Day/Night setpoints to ESPHome on every change</span>
            </label>
          </div>
          <div class="form-field full">
            <label class="form-label">Target ESPHome Controller Mode Option</label>
            <input class="input" name="controller_mode" placeholder="e.g. vpd, climate, manual, off" value="${escapeHtml(mimoCfg.controller_mode || "vpd")}" />
          </div>

          <div class="form-field full" style="font-weight:700;font-size:13px;margin-top:4px;">📤 Writable Setpoint Entities (iGro → ESPHome)</div>
          <div class="form-field">
            <label class="form-label">Target VPD (number.*)</label>
            <select class="select" name="target_vpd_entity_id">${entityOptionsHtml(allNumbers, mimoCfg.target_vpd_entity_id, "None")}</select>
          </div>
          <div class="form-field">
            <label class="form-label">Target Temp (number.*)</label>
            <select class="select" name="target_temp_entity_id">${entityOptionsHtml(allNumbers, mimoCfg.target_temp_entity_id, "None")}</select>
          </div>
          <div class="form-field">
            <label class="form-label">Target RH (number.*)</label>
            <select class="select" name="target_rh_entity_id">${entityOptionsHtml(allNumbers, mimoCfg.target_rh_entity_id, "None")}</select>
          </div>
          <div class="form-field">
            <label class="form-label">Leaf Temp Offset (number.*)</label>
            <select class="select" name="leaf_offset_entity_id">${entityOptionsHtml(allNumbers, mimoCfg.leaf_offset_entity_id, "None")}</select>
          </div>
          <div class="form-field">
            <label class="form-label">Max Light % (number.*)</label>
            <select class="select" name="max_light_entity_id">${entityOptionsHtml(allNumbers, mimoCfg.max_light_entity_id, "None")}</select>
          </div>
          <div class="form-field">
            <label class="form-label">Sunrise/Sunset Ramp (number.*)</label>
            <select class="select" name="ramp_minutes_entity_id">${entityOptionsHtml(allNumbers, mimoCfg.ramp_minutes_entity_id, "None")}</select>
          </div>
          <div class="form-field full">
            <label class="form-label">MIMO Controller Mode (select.*)</label>
            <select class="select" name="mode_entity_id">${entityOptionsHtml(allSelects, mimoCfg.mode_entity_id, "None")}</select>
          </div>

          <div class="form-field full" style="font-weight:700;font-size:13px;margin-top:4px;">📥 Live MIMO Telemetry Entities (ESPHome → iGro)</div>
          <div class="form-field">
            <label class="form-label">Online / Status Entity</label>
            <select class="select" name="status_entity_id">${entityOptionsHtml(allStatusEnts, mimoCfg.status_entity_id, "None")}</select>
          </div>
          <div class="form-field">
            <label class="form-label">Manual Override Flag</label>
            <select class="select" name="override_entity_id">${entityOptionsHtml(allStatusEnts, mimoCfg.override_entity_id, "None")}</select>
          </div>
          <div class="form-field">
            <label class="form-label">Exhaust Fan Duty (% sensor)</label>
            <select class="select" name="fan_duty_entity_id">${entityOptionsHtml(allSensors, mimoCfg.fan_duty_entity_id, "None")}</select>
          </div>
          <div class="form-field">
            <label class="form-label">Humidifier Duty (% sensor)</label>
            <select class="select" name="humidifier_duty_entity_id">${entityOptionsHtml(allSensors, mimoCfg.humidifier_duty_entity_id, "None")}</select>
          </div>
          <div class="form-field full">
            <label class="form-label">Light Dimmer Duty (% sensor)</label>
            <select class="select" name="light_duty_entity_id">${entityOptionsHtml(allSensors, mimoCfg.light_duty_entity_id, "None")}</select>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;">
          <button type="submit" class="btn btn-primary">💾 Save ESPHome Bindings</button>
        </div>
      </form>
    `;
  } else {
    bodyHtml = `
      <div style="font-size:12px;color:var(--igro-text-muted);">
        Per-stage Day/Night targets automatically activate when plants in <strong>${escapeHtml(env.name)}</strong> change stage — driving both closed-loop HA control and ESPHome MIMO setpoint sync.
      </div>
      <form id="stage-recipes-form" style="display:flex;flex-direction:column;gap:10px;">
        <div class="pheno-table-wrap">
          <table class="pheno-table">
            <thead>
              <tr>
                <th>Stage</th>
                <th>Day °C</th>
                <th>Night °C</th>
                <th>Day RH%</th>
                <th>Night RH%</th>
                <th>Day VPD</th>
                <th>Night VPD</th>
                <th>Light %</th>
              </tr>
            </thead>
            <tbody>
              ${recipeStages
                .map((st) => {
                  const rec = { ...(defaultRecipes[st] || {}), ...(customRecipes[st] || {}) };
                  return `
                    <tr>
                      <td>${STAGE_META[st]?.icon || ""} <strong>${STAGE_META[st]?.label || st}</strong></td>
                      <td><input class="input" style="width:66px;padding:4px 6px;" type="number" step="0.5" name="${st}__day_temp_c" value="${rec.day_temp_c ?? ""}" /></td>
                      <td><input class="input" style="width:66px;padding:4px 6px;" type="number" step="0.5" name="${st}__night_temp_c" value="${rec.night_temp_c ?? ""}" /></td>
                      <td><input class="input" style="width:62px;padding:4px 6px;" type="number" step="1" name="${st}__day_rh" value="${rec.day_rh ?? ""}" /></td>
                      <td><input class="input" style="width:62px;padding:4px 6px;" type="number" step="1" name="${st}__night_rh" value="${rec.night_rh ?? ""}" /></td>
                      <td><input class="input" style="width:66px;padding:4px 6px;" type="number" step="0.05" name="${st}__day_vpd" value="${rec.day_vpd ?? ""}" /></td>
                      <td><input class="input" style="width:66px;padding:4px 6px;" type="number" step="0.05" name="${st}__night_vpd" value="${rec.night_vpd ?? ""}" /></td>
                      <td><input class="input" style="width:62px;padding:4px 6px;" type="number" step="5" min="0" max="100" name="${st}__light_pct" value="${rec.light_pct ?? ""}" /></td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" id="btn-reset-stage-recipes">↺ Reset to Defaults</button>
          <button type="submit" class="btn btn-primary">💾 Save Stage Recipes</button>
        </div>
      </form>
    `;
  }

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:740px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">🌡️ Climate &amp; ESPHome MIMO — ${escapeHtml(env.name)}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <div class="modal-body">
          <div class="nav-tabs" style="margin-bottom:4px;">
            <button type="button" class="nav-tab ${subTab === "control" ? "active" : ""}" data-climate-subtab="control">🎛️ Closed-Loop Control</button>
            <button type="button" class="nav-tab ${subTab === "esphome" ? "active" : ""}" data-climate-subtab="esphome">🤖 ESPHome MIMO</button>
            <button type="button" class="nav-tab ${subTab === "recipes" ? "active" : ""}" data-climate-subtab="recipes">📋 Stage Recipes</button>
          </div>
          ${bodyHtml}
        </div>
        <div class="modal-footer">
          <button type="button" class="btn" data-close-modal="1">Close</button>
        </div>
      </div>
    </div>
  `;
}

export function renderTimelapseModal(defaults = {}, state = {}) {
  const plants = state.plants || [];
  const envs = state.environments || [];
  const caps = defaults.capabilities || state.meta?.timelapse_capabilities || {};
  const supported = caps.supported_formats || [];
  const hasAnyEncoder = supported.length > 0;
  const targetType = defaults.target_type || (defaults.environment_id && !defaults.plant_id ? "environment" : "plant");
  const selectedPlantId = defaults.plant_id || (targetType === "plant" ? plants[0]?.id || "" : "");
  const selectedEnvId = defaults.environment_id || (targetType === "environment" ? envs[0]?.id || "" : "");
  const selectedStage = defaults.stage || "";
  const selectedFmt = defaults.output_format || "auto";
  const fps = defaults.fps ?? 4;
  const maxWidth = defaults.max_width ?? 720;
  const showOverlay = defaults.show_overlay !== false;
  const includeEnvPhotos = Boolean(defaults.include_environment_photos);
  const generating = Boolean(defaults.generating);
  const result = defaults.result || null;
  const errorMsg = defaults.error || "";

  const fmtOption = (fmt, label) => {
    const ok = fmt === "auto" ? hasAnyEncoder : supported.includes(fmt);
    const suffix = ok ? "" : " (unavailable — install encoder)";
    return `<option value="${fmt}" ${selectedFmt === fmt ? "selected" : ""} ${ok ? "" : "disabled"}>${label}${suffix}</option>`;
  };

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:640px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">🎬 Generate Grow Timelapse</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="timelapse-form">
          <div class="modal-body">
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:8px 10px;border-radius:10px;background:var(--igro-surface-2);border:1px solid var(--igro-border);font-size:12px;">
              <span style="font-weight:700;">Encoders:</span>
              <span class="badge ${caps.pillow_available ? "badge-ok" : "badge-muted"}">${caps.pillow_available ? "✅ Pillow (GIF/WebP + Overlays)" : "⚠️ Pillow not found"}</span>
              <span class="badge ${caps.ffmpeg_available ? "badge-ok" : "badge-muted"}">${caps.ffmpeg_available ? "✅ FFmpeg (MP4 / H.264)" : "ℹ️ FFmpeg not found (MP4 disabled)"}</span>
            </div>

            ${
              !hasAnyEncoder
                ? `<div class="badge badge-danger" style="padding:10px;white-space:normal;line-height:1.4;">⚠️ Neither Pillow nor FFmpeg is available in this Home Assistant environment. Install Pillow or FFmpeg to enable timelapse generation.</div>`
                : ""
            }

            ${
              errorMsg
                ? `<div class="badge badge-danger" style="padding:10px;white-space:normal;line-height:1.4;">⚠️ ${escapeHtml(errorMsg)}</div>`
                : ""
            }

            <div class="form-grid">
              <div class="form-field">
                <label class="form-label">Source Target</label>
                <select class="select" name="target_type" id="tl-target-type">
                  <option value="plant" ${targetType === "plant" ? "selected" : ""}>🪴 Single Plant</option>
                  <option value="environment" ${targetType === "environment" ? "selected" : ""}>⛺ Whole Environment / Tent</option>
                </select>
              </div>
              <div class="form-field" id="tl-plant-field" style="${targetType === "plant" ? "" : "display:none;"}">
                <label class="form-label">Plant *</label>
                <select class="select" name="plant_id">
                  ${plants.length ? plants.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === selectedPlantId ? "selected" : ""}>${escapeHtml(p.name)} (${p.photo_count || 0} photos)</option>`).join("") : `<option value="">No plants yet</option>`}
                </select>
              </div>
              <div class="form-field" id="tl-env-field" style="${targetType === "environment" ? "" : "display:none;"}">
                <label class="form-label">Environment *</label>
                <select class="select" name="environment_id">
                  ${envs.length ? envs.map((e) => `<option value="${escapeHtml(e.id)}" ${e.id === selectedEnvId ? "selected" : ""}>${escapeHtml(e.name)}</option>`).join("") : `<option value="">No environments yet</option>`}
                </select>
              </div>

              <div class="form-field">
                <label class="form-label">Stage Filter</label>
                <select class="select" name="stage">
                  <option value="">All Stages</option>
                  ${Object.entries(STAGE_META).map(([k, v]) => `<option value="${k}" ${selectedStage === k ? "selected" : ""}>${v.icon} ${v.label}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Output Format</label>
                <select class="select" name="output_format">
                  ${fmtOption("auto", `Auto (${(caps.recommended_format || "gif").toUpperCase()})`)}
                  ${fmtOption("gif", "Animated GIF (.gif)")}
                  ${fmtOption("webp", "Animated WebP (.webp)")}
                  ${fmtOption("mp4", "MP4 Video (.mp4 — H.264)")}
                </select>
              </div>

              <div class="form-field">
                <label class="form-label">Start Date (optional)</label>
                <input class="input" type="date" name="start_date" value="${escapeHtml(defaults.start_date || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">End Date (optional)</label>
                <input class="input" type="date" name="end_date" value="${escapeHtml(defaults.end_date || "")}" />
              </div>

              <div class="form-field">
                <label class="form-label">Frame Rate (FPS)</label>
                <input class="input" type="number" step="0.5" min="0.5" max="30" name="fps" value="${fps}" />
              </div>
              <div class="form-field">
                <label class="form-label">Max Resolution Width</label>
                <select class="select" name="max_width">
                  <option value="480" ${Number(maxWidth) === 480 ? "selected" : ""}>480 px (Compact / Fast GIF)</option>
                  <option value="720" ${Number(maxWidth) === 720 ? "selected" : ""}>720 px (HD Balanced)</option>
                  <option value="1080" ${Number(maxWidth) === 1080 ? "selected" : ""}>1080 px (Full HD)</option>
                </select>
              </div>

              <div class="form-field full">
                <label class="form-label">Custom Title (optional)</label>
                <input class="input" name="title" placeholder="Auto-generated from plant &amp; stage" value="${escapeHtml(defaults.title || "")}" />
              </div>

              <div class="form-field full" style="display:flex;flex-direction:column;gap:6px;">
                <label style="display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
                  <input type="checkbox" name="show_overlay" ${showOverlay ? "checked" : ""} ${caps.overlay_available === false ? "disabled" : ""} />
                  <span>Burn Day #, Stage, Date &amp; VPD overlay bar onto each frame</span>
                </label>
                <label id="tl-include-env-wrap" style="display:${targetType === "plant" ? "inline-flex" : "none"};align-items:center;gap:8px;font-size:12px;color:var(--igro-text-muted);cursor:pointer;">
                  <input type="checkbox" name="include_environment_photos" ${includeEnvPhotos ? "checked" : ""} />
                  <span>Also include untagged tent camera snapshots from this plant's environment</span>
                </label>
              </div>
            </div>

            ${
              result
                ? `
                  <div style="margin-top:8px;padding:12px;border-radius:12px;background:var(--igro-surface-2);border:1px solid var(--igro-border);">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                      <strong>✨ ${escapeHtml(result.title)}</strong>
                      <div style="display:flex;gap:6px;flex-wrap:wrap;">
                        <span class="badge badge-ok">${escapeHtml((result.output_format || "").toUpperCase())}</span>
                        <span class="badge badge-muted">${result.frame_count} frames · ${result.fps} FPS</span>
                        <span class="badge badge-muted">${formatFileSize(result.file_size_bytes)}</span>
                      </div>
                    </div>
                    ${
                      result.output_format === "mp4"
                        ? `<video src="${escapeHtml(result.url)}" controls loop autoplay muted playsinline style="width:100%;max-height:360px;border-radius:8px;background:#000;"></video>`
                        : `<img src="${escapeHtml(result.url)}" alt="${escapeHtml(result.title)}" style="width:100%;max-height:360px;object-fit:contain;border-radius:8px;background:#0f172a;" />`
                    }
                    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
                      <a class="btn btn-primary btn-sm" href="${escapeHtml(result.download_url || result.url)}" download style="text-decoration:none;">⬇️ Download ${escapeHtml((result.output_format || "file").toUpperCase())}</a>
                    </div>
                  </div>
                `
                : ""
            }
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Close</button>
            <button type="submit" class="btn btn-primary" ${generating || !hasAnyEncoder ? "disabled" : ""}>
              ${generating ? "⏳ Rendering Timelapse..." : result ? "🔄 Re-Generate Timelapse" : "🎬 Generate Timelapse"}
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderBreederModal(breeder) {
  const isEdit = Boolean(breeder?.id);
  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:480px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Breeder" : "🏷 Add Breeder to Catalogue"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="breeder-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label">Breeder Name *</label>
                <input class="input" name="name" required placeholder="e.g. Sensi Seeds" value="${escapeHtml(breeder?.name || "")}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Website (optional)</label>
                <input class="input" name="website" placeholder="https://..." value="${escapeHtml(breeder?.website || "")}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Specialty, region, favorite lines...">${escapeHtml(breeder?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Breeder" : "Add Breeder"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderStrainModal(strain, state = {}) {
  const isEdit = Boolean(strain?.id);
  const breeders = state.breeders || [];
  const plantTypes = state.meta?.plant_types || [
    "photoperiod",
    "autoflower",
    "clone",
    "vegetable",
    "herb",
    "houseplant",
    "other",
  ];
  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal" style="max-width:540px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? "✏️ Edit Strain" : "🌿 Add Strain to Catalogue"}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal="1">✕</button>
        </div>
        <form id="strain-form">
          <div class="modal-body">
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label">Strain / Cultivar Name *</label>
                <input class="input" name="name" required placeholder="e.g. Northern Lights" value="${escapeHtml(strain?.name || "")}" />
              </div>
              <div class="form-field">
                <label class="form-label">Breeder</label>
                <select class="select" name="breeder_id">
                  <option value="">Unspecified</option>
                  ${breeders.map((b) => `<option value="${escapeHtml(b.id)}" ${strain?.breeder_id === b.id ? "selected" : ""}>${escapeHtml(b.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Default Plant Type</label>
                <select class="select" name="plant_type">
                  ${plantTypes.map((t) => `<option value="${t}" ${(strain?.plant_type || "photoperiod") === t ? "selected" : ""}>${escapeHtml(formatOptionLabel(t))}</option>`).join("")}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label">Expected Flower Days</label>
                <input class="input" type="number" min="1" max="365" name="expected_flower_days" placeholder="e.g. 56" value="${strain?.expected_flower_days ?? ""}" />
              </div>
              <div class="form-field">
                <label class="form-label">Lineage / Parents</label>
                <input class="input" name="lineage" placeholder="e.g. Afghani x Thai" value="${escapeHtml(strain?.lineage || "")}" />
              </div>
              <div class="form-field full">
                <label class="form-label">Notes</label>
                <textarea class="textarea" name="notes" placeholder="Aroma, stretch, feeding sensitivity...">${escapeHtml(strain?.notes || "")}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" data-close-modal="1">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Save Strain" : "Add Strain"}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}
