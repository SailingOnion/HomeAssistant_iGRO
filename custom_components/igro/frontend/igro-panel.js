/**
 * iGro Home Assistant Custom Sidebar Panel (<igro-panel>).
 * Grow with Jane-inspired plant lifecycle, environment, journal & photo manager.
 */

import {
  CLIMATE_MODE_META,
  DOSING_ROLE_META,
  EXPENSE_CATEGORY_META,
  FERTIGATION_MODE_META,
  IGroApi,
  LOG_TYPE_META,
  NUTRIENT_UNITS,
  PHENO_STATUS_META,
  POLLEN_DONOR_META,
  REMINDER_ACTION_META,
  SEED_TYPE_META,
  STAGE_META,
  buildInlineFeedRecipePayload,
  computeBatchPlantNames,
  computeNextPlantName,
  downloadTextFile,
  escapeHtml,
  formatDate,
  formatDateTime,
  formatFileSize,
  formatOptionLabel,
  formatRelative,
  formatTemp,
  fromLocalDatetimeInput,
  scaleNutrientsForVolume,
  stageBadgeHtml,
  vpdBadgeHtml,
} from "./api.js?v=1.7.0";
import {
  computeLeafVpdHistory,
  computeOptimalRangeStats,
  parseHaHistorySeries,
  renderBarChartSvg,
  renderLineChartSvg,
} from "./charts.js?v=1.7.0";
import {
  renderBatchMoveModal,
  renderBatchStageModal,
  renderBreederModal,
  renderCalibrateChannelModal,
  renderClimateControlModal,
  renderConfirmModal,
  renderCrossModal,
  renderCuringLogModal,
  renderDosingChannelModal,
  renderEnvClimateHistoryModal,
  renderEnvironmentModal,
  renderExpenseModal,
  renderFertigationModal,
  renderGrowCycleModal,
  renderHarvestModal,
  renderHarvestSeedsModal,
  renderLightControlModal,
  renderLightboxModal,
  renderLogModal,
  renderMixBatchModal,
  renderPedigreeModal,
  renderPhenoHuntModal,
  renderPhenoScoreModal,
  renderPhotoModal,
  renderPlantModal,
  renderPollenModal,
  renderPopSeedModal,
  renderPresetModal,
  renderReminderModal,
  renderReservoirModal,
  renderScaledMixHtml,
  renderSeedBatchModal,
  renderStageHistoryModal,
  renderStageModal,
  renderStrainModal,
  renderTakeClonesModal,
  renderTimelapseModal,
} from "./modals.js?v=1.7.0";
import { PANEL_STYLES } from "./styles.js?v=1.7.0";

class IGroPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._hass = null;
    this._api = null;
    this._narrow = false;
    this._initialized = false;

    this._tab = "overview"; // overview | plants | environments | journal | gallery | breeding | archive
    this._selectedPlantId = null;
    this._plantSubTab = "journal"; // journal | photos | history | harvest
    this._journalSubTab = "logs"; // logs | reminders | presets
    this._breedingSubTab = "crosses"; // crosses | phenos | pollen | seeds
    this._vaultSubTab = "seedbank"; // seedbank | lineage
    this._fertSubTab = "reservoirs"; // reservoirs | schedules | history
    this._selectedPhenoHuntId = null;
    this._multiSelectMode = false;
    this._selectedPlantIds = new Set();
    this._filters = {
      plantSearch: "",
      plantStage: "",
      plantEnv: "",
      logPlant: "",
      logType: "",
      logStatus: "",
      photoPlant: "",
      photoStage: "",
      archiveSearch: "",
      archiveCycle: "",
      archiveKeepersOnly: false,
      archiveSort: "newest",
      vaultSearch: "",
      vaultSeedType: "",
      vaultInStockOnly: false,
      catalogueSearch: "",
      recipeSearch: "",
      recipeStage: "",
    };

    this._state = {
      environments: [],
      plants: [],
      recent_logs: [],
      planned_logs: [],
      scheduled_stage_changes: [],
      recent_photos: [],
      timelapses: [],
      breeders: [],
      strains: [],
      nutrient_presets: [],
      grow_cycles: [],
      harvests: [],
      reminders: [],
      pollen_batches: [],
      breeding_crosses: [],
      seed_batches: [],
      clone_lineage_trees: [],
      pheno_hunts: [],
      reservoirs: [],
      dosing_channels: [],
      dosing_runs: [],
      fertigation_schedules: [],
      fertigation_events: [],
      energy_snapshots: [],
      dli_snapshots: [],
      grow_expenses: [],
      summary: {},
      meta: { temperature_unit: "°C", currency: "USD" },
    };
    this._haEntities = {
      temperature: [],
      humidity: [],
      moisture: [],
      co2: [],
      power: [],
      energy: [],
      illuminance: [],
      controls: [],
      cameras: [],
      sensors: [],
      binary_sensors: [],
      numbers: [],
      selects: [],
    };
    this._journalLogs = [];
    this._galleryPhotos = [];
    this._plantLogs = [];
    this._plantPhotos = [];
    this._plantAnalytics = null;
    this._chartDays = null;
    this._heightUnit = "cm";

    this._modal = null; // { type: 'plant'|'env'|'log'|'photo'|'lightbox', data: ... }
    this._toast = null;
    this._toastTimer = null;
    this._pollTimer = null;
    this._unsubUpdates = null;
    this._liveRefreshTimer = null;
    this._refreshInFlight = false;
    this._refreshQueued = false;
  }

  set hass(hass) {
    this._hass = hass;
    this._api = new IGroApi(hass);
    if (!this._initialized) {
      this._initialized = true;
      this._loadAll();
      this._startLiveSubscription();
    }
  }

  set narrow(narrow) {
    if (this._narrow !== narrow) {
      this._narrow = narrow;
      this._render();
    }
  }

  _isEditingField() {
    const active = this.shadowRoot?.activeElement;
    if (!active) return false;
    const tag = active.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }

  async _startLiveSubscription() {
    if (this._unsubUpdates || !this._api) return;
    try {
      this._unsubUpdates = await this._api.subscribeUpdates(() => {
        if (this._modal || this._isEditingField()) return;
        clearTimeout(this._liveRefreshTimer);
        this._liveRefreshTimer = setTimeout(() => {
          if (!this._modal && !this._isEditingField()) {
            this._refreshState(true);
          }
        }, 250);
      });
    } catch (err) {
      console.warn("iGro: live update subscription unavailable", err);
    }
  }

  connectedCallback() {
    this._onKeyDown = (e) => {
      if (e.key === "Escape" && this._modal) {
        this._modal = null;
        this._render();
      }
    };
    window.addEventListener("keydown", this._onKeyDown);
    if (this._initialized && !this._unsubUpdates) {
      this._startLiveSubscription();
    }
    this._pollTimer = setInterval(() => {
      if (this._api && !this._modal && !this._isEditingField()) {
        this._refreshState(true);
      }
    }, 30000);
  }

  disconnectedCallback() {
    if (this._onKeyDown) {
      window.removeEventListener("keydown", this._onKeyDown);
      this._onKeyDown = null;
    }
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    if (this._liveRefreshTimer) {
      clearTimeout(this._liveRefreshTimer);
      this._liveRefreshTimer = null;
    }
    if (typeof this._unsubUpdates === "function") {
      try {
        this._unsubUpdates();
      } catch (_err) {
        // Ignore teardown errors when connection already closed
      }
      this._unsubUpdates = null;
    }
  }

  _openConfirm({ title, message, confirmLabel = "Delete", danger = true, onConfirm }) {
    this._modal = {
      type: "confirm",
      data: { title, message, confirmLabel, danger, onConfirm },
    };
    this._render();
  }

  _showToast(message, isError = false) {
    this._toast = { message, isError };
    this._render();
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this._toast = null;
      this._render();
    }, 3200);
  }

  async _loadAll() {
    await Promise.all([this._refreshState(false), this._refreshHaEntities()]);
    this._render();
  }

  async _refreshHaEntities() {
    try {
      this._haEntities = await this._api.listHaEntities();
    } catch (err) {
      console.warn("iGro: failed to list HA entities", err);
    }
  }

  async _refreshState(shouldRender = true) {
    if (!this._api) return;
    if (this._refreshInFlight) {
      this._refreshQueued = true;
      return;
    }
    this._refreshInFlight = true;
    try {
      this._state = await this._api.getState();
      if (this._tab === "journal") {
        await this._loadJournal();
      } else if (this._tab === "gallery") {
        await this._loadGallery();
      }
      if (this._selectedPlantId) {
        const exists = (this._state.plants || []).some((p) => p.id === this._selectedPlantId);
        if (!exists) {
          this._selectedPlantId = null;
        } else {
          await this._loadPlantDetails(this._selectedPlantId);
        }
      }
      if (shouldRender) this._render();
    } catch (err) {
      this._showToast(`Failed to load iGro data: ${err.message || err}`, true);
    } finally {
      this._refreshInFlight = false;
      if (this._refreshQueued) {
        this._refreshQueued = false;
        await this._refreshState(shouldRender);
      }
    }
  }

  async _loadJournal() {
    const res = await this._api.listLogs({
      plant_id: this._filters.logPlant || null,
      log_type: this._filters.logType || null,
      status: this._filters.logStatus || null,
      limit: 150,
    });
    this._journalLogs = res.logs || [];
  }

  async _loadGallery() {
    const res = await this._api.listPhotos({
      plant_id: this._filters.photoPlant || null,
      stage: this._filters.photoStage || null,
      limit: 150,
    });
    this._galleryPhotos = res.photos || [];
  }

  async _loadPlantDetails(plantId) {
    const [logsRes, photosRes, analyticsRes] = await Promise.all([
      this._api.listLogs({ plant_id: plantId, limit: 150 }),
      this._api.listPhotos({ plant_id: plantId, limit: 150 }),
      this._api.getPlantAnalytics(plantId, this._chartDays).catch(() => null),
    ]);
    this._plantLogs = logsRes.logs || [];
    this._plantPhotos = photosRes.photos || [];
    this._plantAnalytics = analyticsRes;
  }

  async _openEnvClimateHistory(env, rangeHours = 24) {
    const unit = this._state.meta?.temperature_unit || "°C";
    this._modal = {
      type: "env_history",
      data: { env, rangeHours, loading: true, error: null, history: null, unit },
    };
    this._render();

    const entityIds = [env.temp_entity_id, env.humidity_entity_id, env.vpd_entity_id].filter(Boolean);
    if (!entityIds.length) {
      this._modal.data = {
        ...this._modal.data,
        loading: false,
        error: "Link Temperature & Humidity sensors on this environment to view climate history.",
      };
      this._render();
      return;
    }

    try {
      const raw = await this._api.getHaHistory(entityIds, rangeHours);
      const isDisplayF = Boolean(unit && unit.toUpperCase().includes("F"));
      const srcIsF = Boolean(env.temperature_unit && env.temperature_unit.toUpperCase().includes("F"));
      const toC = (v) => (srcIsF ? ((v - 32) * 5) / 9 : v);
      const toDisplay = (c) => (isDisplayF ? (c * 9) / 5 + 32 : c);

      const tempCPoints = env.temp_entity_id
        ? parseHaHistorySeries(raw?.[env.temp_entity_id] || [], { transformVal: toC })
        : [];
      const tempPoints = tempCPoints.map((p) => ({
        tsMs: p.tsMs,
        val: Math.round(toDisplay(p.val) * 10) / 10,
      }));
      const humPoints = env.humidity_entity_id
        ? parseHaHistorySeries(raw?.[env.humidity_entity_id] || [])
        : [];
      let vpdPoints = env.vpd_entity_id
        ? parseHaHistorySeries(raw?.[env.vpd_entity_id] || [])
        : [];
      if (!vpdPoints.length && tempCPoints.length && humPoints.length) {
        vpdPoints = computeLeafVpdHistory(
          tempCPoints,
          humPoints,
          env.leaf_temp_offset_c ?? -2.0
        );
      }

      const vpdStats = computeOptimalRangeStats(
        vpdPoints,
        env.effective_vpd_min,
        env.effective_vpd_max
      );
      const tempStats = computeOptimalRangeStats(
        tempPoints,
        env.target_temp_min_c !== null && env.target_temp_min_c !== undefined
          ? toDisplay(env.target_temp_min_c)
          : null,
        env.target_temp_max_c !== null && env.target_temp_max_c !== undefined
          ? toDisplay(env.target_temp_max_c)
          : null
      );
      const humStats = computeOptimalRangeStats(
        humPoints,
        env.target_humidity_min,
        env.target_humidity_max
      );

      if (this._modal?.type === "env_history" && this._modal.data?.env?.id === env.id) {
        this._modal.data = {
          ...this._modal.data,
          loading: false,
          error: null,
          history: { vpdPoints, tempPoints, humPoints, vpdStats, tempStats, humStats },
        };
        this._render();
      }
    } catch (err) {
      if (this._modal?.type === "env_history") {
        this._modal.data = {
          ...this._modal.data,
          loading: false,
          error: `Could not fetch HA recorder history: ${err.message || err}`,
        };
        this._render();
      }
    }
  }

  async _openPlantDetail(plantId) {
    this._tab = "plants";
    this._selectedPlantId = plantId;
    this._plantSubTab = "journal";
    await this._loadPlantDetails(plantId);
    this._render();
  }

  async _switchTab(tab) {
    this._tab = tab;
    this._selectedPlantId = null;
    if (tab === "journal") await this._loadJournal();
    if (tab === "gallery") await this._loadGallery();
    this._render();
  }

  // ------------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------------
  _render() {
    const unit = this._state.meta?.temperature_unit || "°C";
    let mainHtml = "";

    if (this._tab === "overview") {
      mainHtml = this._renderOverview(unit);
    } else if (this._tab === "plants") {
      mainHtml = this._selectedPlantId
        ? this._renderPlantDetail(unit)
        : this._renderPlantsList();
    } else if (this._tab === "environments") {
      mainHtml = this._renderEnvironments(unit);
    } else if (this._tab === "journal") {
      mainHtml = this._renderJournal(unit);
    } else if (this._tab === "gallery") {
      mainHtml = this._renderGallery();
    } else if (this._tab === "fertigation") {
      mainHtml = this._renderFertigation(unit);
    } else if (this._tab === "recipes") {
      mainHtml = this._renderFeedRecipes();
    } else if (this._tab === "breeding") {
      mainHtml = this._renderBreeding();
    } else if (this._tab === "vault") {
      mainHtml = this._renderVault();
    } else if (this._tab === "archive") {
      mainHtml = this._renderArchive();
    }

    let modalHtml = "";
    if (this._modal) {
      if (this._modal.type === "plant") {
        modalHtml = renderPlantModal(this._modal.data, this._state, this._haEntities);
      } else if (this._modal.type === "env") {
        modalHtml = renderEnvironmentModal(this._modal.data, this._state, this._haEntities);
      } else if (this._modal.type === "log") {
        modalHtml = renderLogModal(this._modal.data || {}, this._state);
      } else if (this._modal.type === "preset") {
        modalHtml = renderPresetModal(this._modal.data, this._state);
      } else if (this._modal.type === "photo") {
        modalHtml = renderPhotoModal(this._modal.data || {}, this._state, this._haEntities);
      } else if (this._modal.type === "lightbox") {
        modalHtml = renderLightboxModal(this._modal.data);
      } else if (this._modal.type === "stage") {
        modalHtml = renderStageModal(this._modal.data);
      } else if (this._modal.type === "stage_history") {
        modalHtml = renderStageHistoryModal(this._modal.data, this._state);
      } else if (this._modal.type === "harvest") {
        modalHtml = renderHarvestModal(this._modal.data, this._state);
      } else if (this._modal.type === "curing") {
        modalHtml = renderCuringLogModal(this._modal.data);
      } else if (this._modal.type === "cycle") {
        modalHtml = renderGrowCycleModal(this._modal.data);
      } else if (this._modal.type === "reminder") {
        modalHtml = renderReminderModal(this._modal.data, this._state);
      } else if (this._modal.type === "pollen") {
        modalHtml = renderPollenModal(this._modal.data, this._state);
      } else if (this._modal.type === "cross") {
        modalHtml = renderCrossModal(this._modal.data, this._state);
      } else if (this._modal.type === "harvest_seeds") {
        modalHtml = renderHarvestSeedsModal(this._modal.data);
      } else if (this._modal.type === "pedigree") {
        modalHtml = renderPedigreeModal(this._modal.data);
      } else if (this._modal.type === "pheno_hunt") {
        modalHtml = renderPhenoHuntModal(this._modal.data, this._state);
      } else if (this._modal.type === "pheno_score") {
        modalHtml = renderPhenoScoreModal(this._modal.data, this._state);
      } else if (this._modal.type === "reservoir") {
        modalHtml = renderReservoirModal(this._modal.data, this._state, this._haEntities);
      } else if (this._modal.type === "dosing_channel") {
        modalHtml = renderDosingChannelModal(this._modal.data, this._haEntities);
      } else if (this._modal.type === "mix_batch") {
        modalHtml = renderMixBatchModal(this._modal.data, this._state);
      } else if (this._modal.type === "calibrate_channel") {
        modalHtml = renderCalibrateChannelModal(this._modal.data);
      } else if (this._modal.type === "fertigation") {
        modalHtml = renderFertigationModal(this._modal.data, this._state, this._haEntities);
      } else if (this._modal.type === "batch_stage") {
        modalHtml = renderBatchStageModal(this._modal.data, this._state);
      } else if (this._modal.type === "batch_move") {
        modalHtml = renderBatchMoveModal(this._modal.data, this._state);
      } else if (this._modal.type === "env_history") {
        modalHtml = renderEnvClimateHistoryModal(this._modal.data);
      } else if (this._modal.type === "light_control") {
        const liveEnv =
          (this._state.environments || []).find((e) => e.id === this._modal.data?.id) ||
          this._modal.data;
        modalHtml = renderLightControlModal(liveEnv);
      } else if (this._modal.type === "climate_control") {
        const liveEnv =
          (this._state.environments || []).find((e) => e.id === this._modal.data?.env?.id) ||
          this._modal.data?.env;
        modalHtml = renderClimateControlModal(
          { ...this._modal.data, env: liveEnv },
          this._state,
          this._haEntities
        );
      } else if (this._modal.type === "seed_batch") {
        modalHtml = renderSeedBatchModal(this._modal.data, this._state);
      } else if (this._modal.type === "breeder") {
        modalHtml = renderBreederModal(this._modal.data);
      } else if (this._modal.type === "strain") {
        modalHtml = renderStrainModal(this._modal.data, this._state);
      } else if (this._modal.type === "pop_seed") {
        modalHtml = renderPopSeedModal(this._modal.data, this._state);
      } else if (this._modal.type === "take_clones") {
        modalHtml = renderTakeClonesModal(this._modal.data, this._state);
      } else if (this._modal.type === "expense") {
        modalHtml = renderExpenseModal(this._modal.data, this._state);
      } else if (this._modal.type === "timelapse") {
        modalHtml = renderTimelapseModal(this._modal.data || {}, this._state);
      } else if (this._modal.type === "confirm") {
        modalHtml = renderConfirmModal(this._modal.data);
      }
    }

    this.shadowRoot.innerHTML = `
      <style>${PANEL_STYLES}</style>
      <header class="topbar">
        <div class="topbar-left">
          <button class="menu-btn ${this._narrow ? "visible" : ""}" id="ha-menu-toggle" title="Toggle Home Assistant Menu">☰</button>
          <div class="brand" data-tab="overview">
            <span class="brand-icon">🌱</span>
            <span>iGro</span>
          </div>
          <nav class="nav-tabs">
            <button class="nav-tab ${this._tab === "overview" ? "active" : ""}" data-tab="overview">📊 Overview</button>
            <button class="nav-tab ${this._tab === "plants" ? "active" : ""}" data-tab="plants">🪴 Plants</button>
            <button class="nav-tab ${this._tab === "environments" ? "active" : ""}" data-tab="environments">⛺ Environments</button>
            <button class="nav-tab ${this._tab === "fertigation" ? "active" : ""}" data-tab="fertigation">💧 Fertigation</button>
            <button class="nav-tab ${this._tab === "recipes" ? "active" : ""}" data-tab="recipes">🧪 Feed Recipes</button>
            <button class="nav-tab ${this._tab === "journal" ? "active" : ""}" data-tab="journal">📓 Journal</button>
            <button class="nav-tab ${this._tab === "gallery" ? "active" : ""}" data-tab="gallery">📷 Gallery</button>
            <button class="nav-tab ${this._tab === "vault" ? "active" : ""}" data-tab="vault">🌰 Vault</button>
            <button class="nav-tab ${this._tab === "breeding" ? "active" : ""}" data-tab="breeding">🧬 Breeding</button>
            <button class="nav-tab ${this._tab === "archive" ? "active" : ""}" data-tab="archive">🏆 Archive</button>
          </nav>
        </div>
        <div class="topbar-actions">
          <button class="btn" id="btn-refresh" title="Refresh live sensors">↻</button>
          <button class="btn" id="btn-quick-log">+ Log</button>
          <button class="btn btn-primary" id="btn-add-plant">+ Plant</button>
        </div>
      </header>
      <main class="container">
        ${mainHtml}
      </main>
      ${modalHtml}
      ${this._toast ? `<div class="toast ${this._toast.isError ? "error" : ""}">${escapeHtml(this._toast.message)}</div>` : ""}
    `;

    this._bindEvents();
  }

  _renderOverview(unit) {
    const s = this._state.summary || {};
    const envs = this._state.environments || [];
    const activePlants = (this._state.plants || []).filter(
      (p) => !["harvested", "archived"].includes(p.stage)
    );
    const recentLogs = (this._state.recent_logs || []).slice(0, 8);
    const activeReminders = (this._state.reminders || []).filter((r) => r.status === "active");
    const prioritizedReminders = [...activeReminders]
      .sort((a, b) => Number(Boolean(b.is_due)) - Number(Boolean(a.is_due)))
      .slice(0, 5);
    const dueCount = s.due_reminders ?? activeReminders.filter((r) => r.is_due).length;

    return `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Active Plants</div>
            <div class="kpi-value">${s.active_plants ?? activePlants.length}</div>
          </div>
          <span class="kpi-emoji">🪴</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Environments</div>
            <div class="kpi-value">${s.total_environments ?? envs.length}</div>
          </div>
          <span class="kpi-emoji">⛺</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Climate Alerts</div>
            <div class="kpi-value" style="color:${(s.alerts_count || 0) > 0 ? "var(--igro-danger)" : "var(--igro-accent)"}">${s.alerts_count ?? 0}</div>
          </div>
          <span class="kpi-emoji">${(s.alerts_count || 0) > 0 ? "⚠️" : "✅"}</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Due Tasks</div>
            <div class="kpi-value" style="color:${dueCount > 0 ? "var(--igro-warn)" : "var(--igro-accent)"}">${dueCount} <span style="font-size:14px;color:var(--igro-text-muted);font-weight:500;">/ ${activeReminders.length} active</span></div>
          </div>
          <span class="kpi-emoji">⏰</span>
        </div>
      </div>

      <div class="section-header">
        <h2 class="section-title">⏰ Due Today & Upcoming Tasks${dueCount > 0 ? ` <span class="badge badge-warn" style="margin-left:6px;">${dueCount} due</span>` : ""}</h2>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-sm" id="btn-add-reminder-overview">+ Reminder</button>
          <button class="btn btn-sm" data-open-reminders-tab="1">All Reminders (${activeReminders.length}) →</button>
        </div>
      </div>
      ${
        prioritizedReminders.length
          ? `<div class="timeline">${prioritizedReminders.map((r) => this._renderReminderItem(r, true)).join("")}</div>`
          : `<div class="empty-state" style="padding:20px;">
              <p style="margin:0;">No upcoming tasks scheduled. Click <strong>+ Reminder</strong> to set watering, feeding, or curing schedules synced to HA Calendar & To-Do.</p>
            </div>`
      }

      <div class="section-header">
        <h2 class="section-title">⛺ Live Environments</h2>
        <button class="btn btn-sm" id="btn-add-env">+ Add Environment</button>
      </div>
      ${
        envs.length
          ? `<div class="grid-cards">${envs.map((e) => this._renderEnvCard(e, unit, true)).join("")}</div>`
          : `<div class="empty-state">
              <div class="empty-state-emoji">⛺</div>
              <h3>No grow tents or rooms yet</h3>
              <p>Create an environment and link your Home Assistant temperature, humidity & camera sensors for live VPD tracking.</p>
              <button class="btn btn-primary" id="btn-empty-env">+ Create First Environment</button>
            </div>`
      }

      <div class="section-header">
        <h2 class="section-title">🪴 Active Plants</h2>
        <button class="btn btn-sm" data-tab="plants">View All (${(this._state.plants || []).length}) →</button>
      </div>
      ${
        activePlants.length
          ? `<div class="grid-cards">${activePlants.map((p) => this._renderPlantCard(p)).join("")}</div>`
          : `<div class="empty-state">
              <div class="empty-state-emoji">🌱</div>
              <h3>Start your first grow</h3>
              <p>Add a plant to track stages from germination through curing, log feedings, and snap progress photos.</p>
              <button class="btn btn-primary" id="btn-empty-plant">+ Add First Plant</button>
            </div>`
      }

      <div class="section-header">
        <h2 class="section-title">📓 Recent Activity</h2>
        <button class="btn btn-sm" data-tab="journal">Full Journal →</button>
      </div>
      ${
        recentLogs.length
          ? `<div class="timeline">${recentLogs.map((l) => this._renderLogItem(l, unit, false)).join("")}</div>`
          : `<div class="empty-state"><p>No journal entries logged yet. Click <strong>+ Log</strong> above to record your first watering or note.</p></div>`
      }
    `;
  }

  _renderPlantCard(p, multiSelect = false) {
    const isSelected = multiSelect && this._selectedPlantIds.has(p.id);
    const clickAttr = multiSelect
      ? `data-toggle-select-plant="${escapeHtml(p.id)}"`
      : `data-open-plant="${escapeHtml(p.id)}"`;
    return `
      <div class="card clickable ${isSelected ? "selected-card" : ""}" ${clickAttr}>
        <div class="plant-cover">
          ${
            p.cover_photo_url
              ? `<img src="${escapeHtml(p.cover_photo_url)}" alt="${escapeHtml(p.name)}" loading="lazy" />`
              : `<span class="plant-cover-placeholder">${STAGE_META[p.stage]?.icon || "🌱"}</span>`
          }
          <div class="plant-cover-overlay">
            ${
              multiSelect
                ? `<span class="select-check-pill ${isSelected ? "checked" : ""}">${isSelected ? "☑️ Selected" : "⬜ Select"}</span>`
                : stageBadgeHtml(p.stage)
            }
            <span class="plant-day-pill">Day ${p.total_days ?? 0} · Wk ${p.stage_week ?? 1}</span>
          </div>
        </div>
        <div class="card-body">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <h3 class="plant-title" style="margin:0;">${escapeHtml(p.name)}</h3>
            <div style="display:flex;gap:4px;flex-shrink:0;">
              ${p.is_mother ? `<span class="badge badge-warn" title="Mother Plant">👑</span>` : ""}
              ${p.clone_generation ? `<span class="badge badge-ok" title="Clone Generation">G${p.clone_generation}</span>` : ""}
            </div>
          </div>
          <div class="plant-subtitle">
            ${escapeHtml([p.strain, p.breeder].filter(Boolean).join(" · ") || formatOptionLabel(p.plant_type || "plant"))}
          </div>
          <div class="meta-row">
            ${p.environment_name ? `<span>⛺ ${escapeHtml(p.environment_name)}</span>` : ""}
            <span>🪨 ${escapeHtml(formatOptionLabel(p.medium || "soil"))}</span>
            ${p.pot_size ? `<span>🏺 ${escapeHtml(p.pot_size)}</span>` : ""}
          </div>
          <div class="stat-chips">
            <div class="stat-chip">
              <div class="stat-chip-label">Watered</div>
              <div class="stat-chip-val">${p.days_since_watered !== null && p.days_since_watered !== undefined ? `${p.days_since_watered}d ago` : "—"}</div>
            </div>
            <div class="stat-chip">
              <div class="stat-chip-label">${p.soil_moisture !== null && p.soil_moisture !== undefined ? "Moisture" : "Last pH"}</div>
              <div class="stat-chip-val">${p.soil_moisture !== null && p.soil_moisture !== undefined ? `${p.soil_moisture}%` : p.last_ph ?? "—"}</div>
            </div>
            <div class="stat-chip">
              <div class="stat-chip-label">Stage Day</div>
              <div class="stat-chip-val">D${p.stage_days ?? 0}</div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  _renderPlantsList() {
    const f = this._filters;
    const plants = (this._state.plants || []).filter((p) => {
      if (f.plantStage && p.stage !== f.plantStage) return false;
      if (f.plantEnv && p.environment_id !== f.plantEnv) return false;
      if (f.plantSearch) {
        const q = f.plantSearch.toLowerCase();
        const hay = `${p.name} ${p.strain || ""} ${p.breeder || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const visibleIds = new Set(plants.map((p) => p.id));
    const selectedCount = [...this._selectedPlantIds].filter((id) => visibleIds.has(id)).length;

    return `
      <div class="section-header" style="margin-top:0;">
        <h2 class="section-title">🪴 Plants (${plants.length})</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn ${this._multiSelectMode ? "btn-primary" : ""}" id="btn-toggle-multiselect">${this._multiSelectMode ? "✕ Exit Multi-Select" : "☑️ Multi-Select"}</button>
          <button class="btn btn-primary" id="btn-add-plant-2">+ Add Plant</button>
        </div>
      </div>
      ${
        this._multiSelectMode
          ? `
        <div class="batch-toolbar">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>☑️ ${selectedCount} selected</strong>
            <button class="btn btn-sm" id="btn-batch-select-all">Select All (${plants.length})</button>
            <button class="btn btn-sm" id="btn-batch-clear">Clear</button>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-sm btn-primary" id="btn-batch-log" ${selectedCount ? "" : "disabled"}>📓 Batch Log</button>
            <button class="btn btn-sm" id="btn-batch-stage" ${selectedCount ? "" : "disabled"}>🔄 Bulk Stage</button>
            <button class="btn btn-sm" id="btn-batch-move" ${selectedCount ? "" : "disabled"}>⛺ Move Tent</button>
          </div>
        </div>
      `
          : ""
      }
      <div class="filter-bar">
        <input class="input" id="filter-plant-search" placeholder="Search name, strain, breeder..." value="${escapeHtml(f.plantSearch)}" style="min-width:220px;" />
        <select class="select" id="filter-plant-stage">
          <option value="">All Stages</option>
          ${Object.entries(STAGE_META).map(([k, v]) => `<option value="${k}" ${f.plantStage === k ? "selected" : ""}>${v.label}</option>`).join("")}
        </select>
        <select class="select" id="filter-plant-env">
          <option value="">All Environments</option>
          ${(this._state.environments || []).map((e) => `<option value="${escapeHtml(e.id)}" ${f.plantEnv === e.id ? "selected" : ""}>${escapeHtml(e.name)}</option>`).join("")}
        </select>
      </div>
      ${
        plants.length
          ? `<div class="grid-cards">${plants.map((p) => this._renderPlantCard(p, this._multiSelectMode)).join("")}</div>`
          : `<div class="empty-state">
              <div class="empty-state-emoji">🌱</div>
              <h3>No matching plants</h3>
              <p>Try clearing filters or add a new plant to start tracking.</p>
            </div>`
      }
    `;
  }

  _renderPlantDetail(unit) {
    const plant = (this._state.plants || []).find((p) => p.id === this._selectedPlantId);
    if (!plant) return "";
    const stages = this._state.meta?.stages || Object.keys(STAGE_META);
    const curIdx = stages.indexOf(plant.stage);

    let subHtml = "";
    if (this._plantSubTab === "journal") {
      subHtml = this._plantLogs.length
        ? `<div class="timeline">${this._plantLogs.map((l) => this._renderLogItem(l, unit, true)).join("")}</div>`
        : `<div class="empty-state"><p>No logs for ${escapeHtml(plant.name)} yet. Use the quick action buttons above!</p></div>`;
    } else if (this._plantSubTab === "charts") {
      subHtml = this._renderPlantCharts(plant);
    } else if (this._plantSubTab === "photos") {
      const plantTimelapses = (this._state.timelapses || []).filter(
        (tl) => tl.plant_id === plant.id
      );
      subHtml = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px;color:var(--igro-text-muted);">
            <span>${this._plantPhotos.length} photo(s)</span>
            ${
              plant.auto_snapshot_enabled
                ? `<span class="badge badge-ok">📸 Daily Snap @ ${escapeHtml(plant.auto_snapshot_time || "12:00")}</span>`
                : ""
            }
          </div>
          <button class="btn btn-sm btn-primary" id="btn-plant-timelapse">🎬 Create Timelapse</button>
        </div>
        ${
          plantTimelapses.length
            ? `<div style="margin-bottom:14px;">
                <div style="font-size:13px;font-weight:700;margin-bottom:8px;">🎬 Saved Timelapses (${plantTimelapses.length})</div>
                <div class="photo-grid">${plantTimelapses.map((tl) => this._renderTimelapseCard(tl)).join("")}</div>
              </div>`
            : ""
        }
        ${
          this._plantPhotos.length
            ? `<div class="photo-grid">${this._plantPhotos.map((ph) => this._renderPhotoCard(ph)).join("")}</div>`
            : `<div class="empty-state"><p>No photos yet. Upload one or capture directly from your tent camera!</p></div>`
        }
      `;
    } else if (this._plantSubTab === "history") {
      const hist = plant.stage_history || [];
      subHtml = `
        <div style="display:flex;justify-content:flex-end;margin-bottom:12px;">
          <button class="btn btn-sm btn-primary" id="btn-add-stage-history">+ Add Past Stage</button>
        </div>
        ${
          hist.length
            ? `<div class="timeline">${hist
                .map(
                  (h) => `
              <div class="log-item">
                <div class="log-icon" style="background:var(--igro-accent-soft);">${STAGE_META[h.stage]?.icon || "🌱"}</div>
                <div class="log-body">
                  <div class="log-header">
                    <span class="log-title">${STAGE_META[h.stage]?.label || h.stage}</span>
                    <div style="display:flex;align-items:center;gap:6px;">
                      <span class="log-time">${formatDate(h.started_at)} → ${h.ended_at ? formatDate(h.ended_at) : "Current"}</span>
                      <button class="btn btn-sm btn-icon" data-edit-stage-history="${escapeHtml(h.id)}" title="Edit stage date/notes">✏️</button>
                      ${hist.length > 1 ? `<button class="btn btn-sm btn-icon btn-danger" data-delete-stage-history="${escapeHtml(h.id)}" title="Delete stage entry">✕</button>` : ""}
                    </div>
                  </div>
                  ${h.notes ? `<p class="log-notes">${escapeHtml(h.notes)}</p>` : ""}
                </div>
              </div>
            `
                )
                .join("")}</div>`
            : `<div class="empty-state"><p>No stage history recorded.</p></div>`
        }
      `;
    } else if (this._plantSubTab === "harvest") {
      const h = plant.harvest;
      if (!h) {
        subHtml = `
          <div class="empty-state">
            <div class="empty-state-emoji">🌾</div>
            <h3>No harvest recorded yet</h3>
            <p>Record wet weight, dry flower weight, trim, drying days, curing RH, and tasting notes once this plant finishes.</p>
            <button class="btn btn-primary" data-record-harvest="${escapeHtml(plant.id)}">🌾 Record Harvest</button>
          </div>
        `;
      } else {
        const curingLogs = h.curing_logs || [];
        subHtml = `
          <div class="card" style="margin-bottom:16px;">
            <div class="card-body">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <h3 style="margin:0;">🌾 Harvest Summary</h3>
                  <span class="badge badge-muted">📅 ${formatDate(h.harvested_at)}</span>
                  ${h.rating ? `<span class="badge badge-warn">${"★".repeat(h.rating)}</span>` : ""}
                  ${h.is_keeper ? `<span class="badge badge-ok">🏆 Keeper</span>` : ""}
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button class="btn btn-sm" data-export-report-md="${escapeHtml(plant.id)}">📄 Export MD</button>
                  <button class="btn btn-sm" data-export-report-json="${escapeHtml(plant.id)}">📦 Export JSON</button>
                  <button class="btn btn-sm" data-record-harvest="${escapeHtml(plant.id)}">✏️ Edit</button>
                  <button class="btn btn-sm btn-danger" data-delete-harvest="${escapeHtml(h.id)}">🗑</button>
                </div>
              </div>

              <div class="stat-chips" style="grid-template-columns:repeat(auto-fit, minmax(115px, 1fr));margin-top:14px;">
                <div class="stat-chip">
                  <div class="stat-chip-label">Wet Weight</div>
                  <div class="stat-chip-val">${h.wet_weight_g !== null && h.wet_weight_g !== undefined ? `${h.wet_weight_g} g` : "—"}</div>
                </div>
                <div class="stat-chip">
                  <div class="stat-chip-label">Dry Flower</div>
                  <div class="stat-chip-val" style="color:var(--igro-accent);">${h.dry_weight_g !== null && h.dry_weight_g !== undefined ? `${h.dry_weight_g} g` : "—"}${h.dry_weight_oz ? ` (${h.dry_weight_oz} oz)` : ""}</div>
                </div>
                <div class="stat-chip">
                  <div class="stat-chip-label">Retention</div>
                  <div class="stat-chip-val">${h.retention_pct !== null && h.retention_pct !== undefined ? `${h.retention_pct}%` : "—"}</div>
                </div>
                <div class="stat-chip">
                  <div class="stat-chip-label">Trim / Larf</div>
                  <div class="stat-chip-val">${h.trim_weight_g !== null && h.trim_weight_g !== undefined ? `${h.trim_weight_g} g` : "—"}</div>
                </div>
                <div class="stat-chip">
                  <div class="stat-chip-label">Efficiency</div>
                  <div class="stat-chip-val">${h.grams_per_watt !== null && h.grams_per_watt !== undefined ? `${h.grams_per_watt} g/W` : "—"}</div>
                </div>
                <div class="stat-chip">
                  <div class="stat-chip-label">Cure / Jar RH</div>
                  <div class="stat-chip-val">${h.cure_rh_pct !== null && h.cure_rh_pct !== undefined ? `${h.cure_rh_pct}%` : "—"}${h.curing_days !== null && h.curing_days !== undefined ? ` · D${h.curing_days}` : ""}</div>
                </div>
                ${
                  h.energy_cost && (h.energy_cost.total_cost > 0 || h.energy_cost.allocated_kwh > 0)
                    ? `<div class="stat-chip">
                        <div class="stat-chip-label">Cost / Gram</div>
                        <div class="stat-chip-val">${h.energy_cost.cost_per_gram !== null && h.energy_cost.cost_per_gram !== undefined ? `${escapeHtml(h.energy_cost.currency || "$")}${Number(h.energy_cost.cost_per_gram).toFixed(2)}/g` : "—"}</div>
                      </div>
                      <div class="stat-chip">
                        <div class="stat-chip-label">g / kWh</div>
                        <div class="stat-chip-val">${h.energy_cost.grams_per_kwh !== null && h.energy_cost.grams_per_kwh !== undefined ? h.energy_cost.grams_per_kwh : "—"}</div>
                      </div>`
                    : ""
                }
              </div>

              ${
                h.aroma_notes || h.effect_notes
                  ? `<div class="log-chips" style="margin-top:12px;">
                      ${h.aroma_notes ? `<span class="log-chip">👃 Aroma: ${escapeHtml(h.aroma_notes)}</span>` : ""}
                      ${h.effect_notes ? `<span class="log-chip">✨ Effects: ${escapeHtml(h.effect_notes)}</span>` : ""}
                      ${h.dry_days ? `<span class="log-chip">🍂 Dried ${h.dry_days} days</span>` : ""}
                    </div>`
                  : ""
              }
              ${h.notes ? `<p class="log-notes">${escapeHtml(h.notes)}</p>` : ""}
            </div>
          </div>

          <div class="section-header" style="margin-top:8px;">
            <h3 class="section-title">🫙 Curing & Burping Log (${curingLogs.length})</h3>
            <button class="btn btn-primary btn-sm" data-add-curing="${escapeHtml(h.id)}" data-plant-name="${escapeHtml(plant.name)}">+ Log Jar Check / Burp</button>
          </div>
          ${
            curingLogs.length
              ? `<div class="timeline">${curingLogs
                  .map(
                    (cl) => `
                  <div class="log-item">
                    <div class="log-icon" style="background:rgba(2,132,199,0.16);color:#0284c7;">🫙</div>
                    <div class="log-body">
                      <div class="log-header">
                        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                          <span class="log-title">${cl.burped ? "Jar Burped" : "Jar Checked"}</span>
                          ${cl.jar_rh_pct !== null && cl.jar_rh_pct !== undefined ? `<span class="badge ${cl.jar_rh_pct >= 58 && cl.jar_rh_pct <= 65 ? "badge-ok" : "badge-warn"}">RH ${cl.jar_rh_pct}%</span>` : ""}
                          ${cl.jar_temp_c !== null && cl.jar_temp_c !== undefined ? `<span class="badge badge-muted">${formatTemp(cl.jar_temp_c, unit)}</span>` : ""}
                        </div>
                        <div style="display:flex;align-items:center;gap:6px;">
                          <span class="log-time" title="${escapeHtml(formatDateTime(cl.logged_at))}">${formatRelative(cl.logged_at)}</span>
                          <button class="btn btn-sm btn-icon btn-danger" data-delete-curing="${escapeHtml(cl.id)}" title="Delete curing entry">✕</button>
                        </div>
                      </div>
                      ${cl.notes ? `<p class="log-notes">${escapeHtml(cl.notes)}</p>` : ""}
                    </div>
                  </div>
                `
                  )
                  .join("")}</div>`
              : `<div class="empty-state"><p>No jar checks logged yet. Click <strong>+ Log Jar Check / Burp</strong> to track curing humidity.</p></div>`
          }
        `;
      }
    }

    const schedStages = plant.scheduled_stage_changes || [];
    const schedBannerHtml = schedStages.length
      ? `
        <div style="margin-bottom:16px;display:flex;flex-direction:column;gap:8px;">
          ${schedStages
            .map(
              (sc) => `
            <div class="log-item" style="border-style:dashed;border-color:var(--igro-info);">
              <div class="log-icon" style="background:rgba(14,165,233,0.16);color:var(--igro-info);">📅</div>
              <div class="log-body">
                <div class="log-header">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span class="log-title">Scheduled Stage Transition</span>
                    ${stageBadgeHtml(sc.target_stage)}
                    <span class="badge badge-info">${formatDate(sc.scheduled_for)} (${formatRelative(sc.scheduled_for)})</span>
                    ${sc.auto_apply ? `<span class="badge badge-ok">Auto-apply</span>` : `<span class="badge badge-muted">Manual</span>`}
                  </div>
                  <div style="display:flex;gap:6px;">
                    <button class="btn btn-sm btn-primary" data-apply-sched-stage="${escapeHtml(sc.id)}">▶ Apply Now</button>
                    <button class="btn btn-sm btn-danger" data-cancel-sched-stage="${escapeHtml(sc.id)}">✕</button>
                  </div>
                </div>
                ${sc.notes ? `<p class="log-notes">${escapeHtml(sc.notes)}</p>` : ""}
              </div>
            </div>
          `
            )
            .join("")}
        </div>
      `
      : "";

    return `
      <div style="margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
        <button class="btn" id="btn-back-plants">← Back to Plants</button>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn" data-export-report-md="${escapeHtml(plant.id)}">📄 Export Report</button>
          <button class="btn" id="btn-edit-plant">✏️ Edit</button>
          <button class="btn btn-danger" id="btn-delete-plant">🗑 Delete</button>
        </div>
      </div>

      <div class="detail-hero">
        <div class="detail-photo">
          ${
            plant.cover_photo_url
              ? `<img src="${escapeHtml(plant.cover_photo_url)}" alt="${escapeHtml(plant.name)}" />`
              : `<span style="font-size:64px;">${STAGE_META[plant.stage]?.icon || "🌱"}</span>`
          }
        </div>
        <div class="detail-info">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <h1 style="margin:0;font-size:24px;">${escapeHtml(plant.name)}</h1>
            ${stageBadgeHtml(plant.stage)}
            ${plant.is_mother ? `<span class="badge badge-warn">👑 Mother Plant</span>` : ""}
            ${
              plant.mother_plant_id
                ? `<button class="badge badge-ok" style="border:none;cursor:pointer;" data-open-plant="${escapeHtml(plant.mother_plant_id)}" title="Open mother plant">🌿 G${plant.clone_generation || 1} Clone of ${escapeHtml(plant.mother_plant_name || "Mother")}</button>`
                : ""
            }
            ${
              plant.seed_batch_name
                ? `<span class="badge badge-muted">🌰 ${escapeHtml(plant.seed_batch_name)}</span>`
                : ""
            }
            ${
              plant.clone_rooted === 1 || plant.clone_rooted === true
                ? `<span class="badge badge-ok">✅ Rooted${plant.rooting_days !== null && plant.rooting_days !== undefined ? ` (${plant.rooting_days}d)` : ""}</span>`
                : plant.clone_rooted === 0 || plant.clone_rooted === false
                ? `<span class="badge badge-danger">❌ Failed Root</span>`
                : ""
            }
          </div>
          <p style="margin:4px 0 10px;color:var(--igro-text-muted);font-size:14px;">
            ${escapeHtml([plant.strain, plant.breeder, plant.plant_type ? formatOptionLabel(plant.plant_type) : null].filter(Boolean).join(" · "))}
          </p>
          <div class="meta-row">
            ${plant.environment_name ? `<span>⛺ ${escapeHtml(plant.environment_name)}</span>` : "<span>⛺ Unassigned</span>"}
            ${plant.grow_cycle_name ? `<span>🗓 ${escapeHtml(plant.grow_cycle_name)}</span>` : ""}
            <span>🪨 ${escapeHtml(formatOptionLabel(plant.medium || "soil"))}</span>
            ${plant.pot_size ? `<span>🏺 ${escapeHtml(plant.pot_size)}</span>` : ""}
            <span>📅 Started ${formatDate(plant.started_at)}</span>
          </div>

          <div class="stat-chips" style="grid-template-columns:repeat(auto-fit, minmax(110px, 1fr));">
            <div class="stat-chip">
              <div class="stat-chip-label">Total Age</div>
              <div class="stat-chip-val">Day ${plant.total_days ?? 0}</div>
            </div>
            <div class="stat-chip">
              <div class="stat-chip-label">In Stage</div>
              <div class="stat-chip-val">Wk ${plant.stage_week ?? 1} · D${plant.stage_days ?? 0}</div>
            </div>
            <div class="stat-chip">
              <div class="stat-chip-label">Last Watered</div>
              <div class="stat-chip-val">${plant.days_since_watered !== null && plant.days_since_watered !== undefined ? `${plant.days_since_watered}d ago` : "—"}</div>
            </div>
            <div class="stat-chip">
              <div class="stat-chip-label">Last pH / EC</div>
              <div class="stat-chip-val">${plant.last_ph ?? "—"} / ${plant.last_ec ?? "—"}</div>
            </div>
            ${
              plant.soil_moisture !== null && plant.soil_moisture !== undefined
                ? `<div class="stat-chip"><div class="stat-chip-label">Soil Moisture</div><div class="stat-chip-val">${plant.soil_moisture}%</div></div>`
                : ""
            }
            ${
              plant.latest_height_cm !== null && plant.latest_height_cm !== undefined
                ? `<div class="stat-chip"><div class="stat-chip-label">Height</div><div class="stat-chip-val">${plant.latest_height_cm} cm</div></div>`
                : ""
            }
          </div>

          <div style="margin-top:14px;">
            <div class="form-label" style="margin-bottom:4px;">Lifecycle Stage (click to transition)</div>
            <div class="stage-stepper">
              ${stages
                .map((s, idx) => {
                  const cls = idx === curIdx ? "current" : idx < curIdx ? "completed" : "";
                  return `<button class="stage-step ${cls}" data-set-stage="${s}">${STAGE_META[s]?.icon || ""} ${STAGE_META[s]?.label || s}</button>`;
                })
                .join("")}
            </div>
          </div>

          <div class="quick-actions">
            <button class="btn btn-primary btn-sm" data-plant-log="water">💧 Water</button>
            <button class="btn btn-primary btn-sm" data-plant-log="feed">🧪 Feed</button>
            ${(() => {
              const firstId = plant.suggested_preset_ids?.[0];
              const topPreset = firstId
                ? (this._state.nutrient_presets || []).find((pr) => pr.id === firstId)
                : null;
              return topPreset
                ? `<button class="btn btn-sm" style="border-color:var(--igro-accent);color:var(--igro-accent);" data-apply-plant-preset="${escapeHtml(topPreset.id)}">⭐ ${escapeHtml(topPreset.name)}</button>`
                : "";
            })()}
            <button class="btn btn-sm" data-plant-log="training">✂️ Training</button>
            <button class="btn btn-sm" data-plant-log="measurement">📏 Measure</button>
            <button class="btn btn-sm" data-plant-log="note">📝 Note</button>
            <button class="btn btn-sm" id="btn-plant-upload-photo">⬆️ Upload Photo</button>
            ${
              plant.effective_camera_entity_id
                ? `<button class="btn btn-sm" id="btn-plant-snap-cam">🎥 Snap Camera</button>`
                : ""
            }
            <button class="btn btn-sm" data-plant-reminder="${escapeHtml(plant.id)}">⏰ + Reminder</button>
            <button class="btn btn-sm" data-take-clones="${escapeHtml(plant.id)}">🌿 Take Clones</button>
            <button class="btn btn-sm" data-toggle-mother="${escapeHtml(plant.id)}">${plant.is_mother ? "👑 Unset Mother" : "👑 Set Mother"}</button>
            <button class="btn btn-sm" data-config-fertigation="${escapeHtml(plant.id)}">💧 ${plant.fertigation ? "Fertigation" : "+ Fertigation"}</button>
            ${plant.fertigation ? `<button class="btn btn-sm btn-primary" data-run-fert-shot="${escapeHtml(plant.id)}">⚡ Pulse Feed</button>` : ""}
            <button class="btn btn-sm" data-record-harvest="${escapeHtml(plant.id)}">🌾 ${plant.harvest ? "Edit Harvest" : "Record Harvest"}</button>
          </div>
          ${
            plant.clone_count > 0
              ? `
                <div style="margin-top:12px;padding:10px 12px;border-radius:10px;background:rgba(234,179,8,0.08);border:1px solid var(--igro-border);font-size:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                  <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
                    <strong>👑 Mother Lineage Stats:</strong>
                    <span>🌿 ${plant.clone_count} cut${plant.clone_count === 1 ? "" : "s"} taken</span>
                    ${plant.clone_strike_rate_pct !== null && plant.clone_strike_rate_pct !== undefined ? `<span>🎯 Strike Rate: <strong>${plant.clone_strike_rate_pct}%</strong></span>` : ""}
                    ${plant.avg_rooting_days !== null && plant.avg_rooting_days !== undefined ? `<span>⏱ Avg Rooting: <strong>${plant.avg_rooting_days}d</strong></span>` : ""}
                  </div>
                  <button class="btn btn-sm" id="btn-view-plant-lineage">🌳 View Lineage Tree</button>
                </div>
              `
              : ""
          }
          ${
            plant.energy_cost && (plant.energy_cost.allocated_kwh > 0 || plant.energy_cost.total_cost > 0)
              ? (() => {
                  const ec = plant.energy_cost;
                  const cur = escapeHtml(ec.currency || "$");
                  return `
                    <div style="margin-top:10px;padding:10px 12px;border-radius:10px;background:rgba(14,165,233,0.08);border:1px solid var(--igro-border);font-size:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
                        <strong>⚡ Energy &amp; Cost:</strong>
                        <span>🔋 <strong>${ec.allocated_kwh} kWh</strong></span>
                        <span>🔌 Elec: <strong>${cur}${Number(ec.electricity_cost || 0).toFixed(2)}</strong></span>
                        ${ec.consumables_cost > 0 ? `<span>💵 Consumables: <strong>${cur}${Number(ec.consumables_cost).toFixed(2)}</strong></span>` : ""}
                        <span>💰 Total: <strong>${cur}${Number(ec.total_cost || 0).toFixed(2)}</strong></span>
                        ${ec.cost_per_gram !== null && ec.cost_per_gram !== undefined ? `<span class="badge badge-ok">${cur}${Number(ec.cost_per_gram).toFixed(2)}/g</span>` : ""}
                        ${ec.grams_per_kwh !== null && ec.grams_per_kwh !== undefined ? `<span class="badge badge-info">${ec.grams_per_kwh} g/kWh</span>` : ""}
                      </div>
                    </div>
                  `;
                })()
              : ""
          }
          ${
            plant.fertigation
              ? (() => {
                  const fs = plant.fertigation;
                  const fm = FERTIGATION_MODE_META[fs.mode] || FERTIGATION_MODE_META.off;
                  return `
                    <div style="margin-top:12px;padding:10px 12px;border-radius:10px;background:var(--igro-surface-2);border:1px solid var(--igro-border);font-size:12px;">
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                          <strong>💧 Fertigation:</strong>
                          <span class="badge ${fm.cls}">${fm.icon} ${fm.label}</span>
                          ${fs.reservoir_name ? `<span class="badge badge-muted">🛢 ${escapeHtml(fs.reservoir_name)}</span>` : ""}
                          <span>Today: <strong>${fs.daily_volume_ml ?? 0} / ${fs.max_daily_volume_ml ?? 4000} mL</strong></span>
                        </div>
                        ${fs.next_fertigation_at ? `<span style="color:var(--igro-text-muted);">Next: ${formatRelative(fs.next_fertigation_at)}</span>` : ""}
                      </div>
                      ${
                        fs.shot_times?.length
                          ? `<div class="log-chips" style="margin-top:6px;">${fs.shot_times.map((t) => `<span class="log-chip">⏱ ${escapeHtml(t)}</span>`).join("")}</div>`
                          : ""
                      }
                    </div>
                  `;
                })()
              : ""
          }
          ${plant.notes ? `<p class="log-notes" style="margin-top:12px;">${escapeHtml(plant.notes)}</p>` : ""}
        </div>
      </div>

      ${schedBannerHtml}
      <div class="nav-tabs" style="margin-bottom:14px;">
        <button class="nav-tab ${this._plantSubTab === "journal" ? "active" : ""}" data-plant-subtab="journal">📓 Journal (${this._plantLogs.length})</button>
        <button class="nav-tab ${this._plantSubTab === "charts" ? "active" : ""}" data-plant-subtab="charts">📈 Charts</button>
        <button class="nav-tab ${this._plantSubTab === "photos" ? "active" : ""}" data-plant-subtab="photos">📷 Photos (${this._plantPhotos.length})</button>
        <button class="nav-tab ${this._plantSubTab === "history" ? "active" : ""}" data-plant-subtab="history">📅 Stage History</button>
        <button class="nav-tab ${this._plantSubTab === "harvest" ? "active" : ""}" data-plant-subtab="harvest">🌾 Harvest & Cure${plant.harvest?.dry_weight_g ? ` (${plant.harvest.dry_weight_g}g)` : ""}</button>
      </div>
      ${subHtml}
    `;
  }

  _renderPlantCharts(plant) {
    const a = this._plantAnalytics;
    if (!a) {
      return `<div class="empty-state"><p>Loading charts for ${escapeHtml(plant.name)}...</p></div>`;
    }
    const sm = a.summary || {};
    const markers = a.stage_markers || [];
    const useInches = this._heightUnit === "in";

    const heightPts = (a.height || []).map((p) => ({
      tsMs: new Date(p.ts).getTime(),
      val: useInches ? p.in : p.cm,
    }));
    const inPhPts = (a.ph || [])
      .filter((p) => p.input_ph !== null && p.input_ph !== undefined)
      .map((p) => ({ tsMs: new Date(p.ts).getTime(), val: p.input_ph }));
    const outPhPts = (a.ph || [])
      .filter((p) => p.runoff_ph !== null && p.runoff_ph !== undefined)
      .map((p) => ({ tsMs: new Date(p.ts).getTime(), val: p.runoff_ph }));
    const inEcPts = (a.ec || [])
      .filter((p) => p.input_ec !== null && p.input_ec !== undefined)
      .map((p) => ({ tsMs: new Date(p.ts).getTime(), val: p.input_ec }));
    const outEcPts = (a.ec || [])
      .filter((p) => p.runoff_ec !== null && p.runoff_ec !== undefined)
      .map((p) => ({ tsMs: new Date(p.ts).getTime(), val: p.runoff_ec }));
    const waterPts = (a.water_volume || []).map((w) => ({
      tsMs: new Date(w.ts).getTime(),
      val: w.volume_ml,
      logType: w.log_type,
    }));

    const ecDelta =
      sm.avg_runoff_ec !== null && sm.avg_runoff_ec !== undefined &&
      sm.avg_input_ec !== null && sm.avg_input_ec !== undefined
        ? Math.round((sm.avg_runoff_ec - sm.avg_input_ec) * 100) / 100
        : null;

    return `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px;">
        <div class="nav-tabs">
          ${[
            [null, "All Time"],
            [30, "30 Days"],
            [14, "14 Days"],
            [7, "7 Days"],
          ]
            .map(
              ([d, lbl]) =>
                `<button class="nav-tab ${this._chartDays === d ? "active" : ""}" data-chart-days="${d ?? ""}">${lbl}</button>`
            )
            .join("")}
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          <span style="font-size:12px;color:var(--igro-text-muted);">Height Unit:</span>
          <button class="btn btn-sm ${!useInches ? "btn-primary" : ""}" data-height-unit="cm">cm</button>
          <button class="btn btn-sm ${useInches ? "btn-primary" : ""}" data-height-unit="in">in</button>
        </div>
      </div>

      <div class="stat-chips" style="grid-template-columns:repeat(auto-fit, minmax(135px, 1fr));margin-bottom:16px;">
        <div class="stat-chip">
          <div class="stat-chip-label">Growth Rate</div>
          <div class="stat-chip-val">${sm.growth_rate_cm_day !== null && sm.growth_rate_cm_day !== undefined ? `${useInches ? (sm.growth_rate_cm_day / 2.54).toFixed(2) : sm.growth_rate_cm_day} ${this._heightUnit}/d` : "—"}</div>
        </div>
        <div class="stat-chip">
          <div class="stat-chip-label">Avg Input / Runoff pH</div>
          <div class="stat-chip-val">${sm.avg_input_ph ?? "—"} / ${sm.avg_runoff_ph ?? "—"}</div>
        </div>
        <div class="stat-chip">
          <div class="stat-chip-label">Avg Input / Runoff EC</div>
          <div class="stat-chip-val">${sm.avg_input_ec ?? "—"} / ${sm.avg_runoff_ec ?? "—"}</div>
        </div>
        <div class="stat-chip">
          <div class="stat-chip-label">Watering Frequency</div>
          <div class="stat-chip-val">${sm.avg_water_interval_days !== null && sm.avg_water_interval_days !== undefined ? `Every ${sm.avg_water_interval_days}d` : "—"}</div>
          <div style="font-size:10px;color:var(--igro-text-muted);">${sm.watering_count ?? 0} logs · ${((sm.total_water_ml || 0) / 1000).toFixed(1)}L total</div>
        </div>
      </div>

      <div class="charts-grid">
        <div class="chart-card">
          <div class="chart-header">
            <h4 class="chart-title">📏 Plant Height (${this._heightUnit})</h4>
            ${sm.latest_height_cm !== null && sm.latest_height_cm !== undefined ? `<span class="badge badge-info">Latest: ${useInches ? (sm.latest_height_cm / 2.54).toFixed(1) : sm.latest_height_cm} ${this._heightUnit}</span>` : ""}
          </div>
          ${renderLineChartSvg({
            series: [{ label: `Height (${this._heightUnit})`, color: "#8b5cf6", points: heightPts }],
            yUnit: this._heightUnit,
            stageMarkers: markers,
            emptyMessage: "Log height measurements via 📏 Measure to chart growth rate.",
          })}
        </div>

        <div class="chart-card">
          <div class="chart-header">
            <h4 class="chart-title">🧪 Input vs. Runoff pH</h4>
            ${sm.avg_input_ph !== null && sm.avg_input_ph !== undefined ? `<span class="badge badge-ok">Avg ${sm.avg_input_ph}</span>` : ""}
          </div>
          ${renderLineChartSvg({
            series: [
              { label: "Input pH", color: "#10b981", points: inPhPts },
              { label: "Runoff pH", color: "#f59e0b", dashed: true, points: outPhPts },
            ],
            yUnit: "pH",
            targetMin: 5.8,
            targetMax: 6.5,
            stageMarkers: markers,
            emptyMessage: "Log pH readings during watering/feeding to track root-zone pH drift.",
          })}
        </div>

        <div class="chart-card">
          <div class="chart-header">
            <h4 class="chart-title">⚡ Input vs. Runoff EC (mS/cm)</h4>
            ${ecDelta !== null ? `<span class="badge ${Math.abs(ecDelta) > 0.4 ? "badge-warn" : "badge-ok"}">Runoff Δ ${ecDelta >= 0 ? "+" : ""}${ecDelta}</span>` : ""}
          </div>
          ${renderLineChartSvg({
            series: [
              { label: "Input EC", color: "#0ea5e9", points: inEcPts },
              { label: "Runoff EC", color: "#ef4444", dashed: true, points: outEcPts },
            ],
            yUnit: "mS/cm",
            stageMarkers: markers,
            emptyMessage: "Log EC readings to monitor feeding strength and salt buildup.",
          })}
        </div>

        <div class="chart-card">
          <div class="chart-header">
            <h4 class="chart-title">💧 Watering &amp; Feeding Volume (mL)</h4>
            ${sm.avg_water_ml !== null && sm.avg_water_ml !== undefined ? `<span class="badge badge-muted">Avg ${sm.avg_water_ml} mL/shot</span>` : ""}
          </div>
          ${renderBarChartSvg({
            points: waterPts,
            yUnit: "mL",
            stageMarkers: markers,
            emptyMessage: "Log water volumes (mL) to view watering volume & frequency history.",
          })}
        </div>
      </div>
    `;
  }

  _renderEnvCard(env, unit, compact = false) {
    const vpd = env.vpd_kpa;
    const vpdPct = vpd !== null && vpd !== undefined ? Math.max(2, Math.min(98, (vpd / 2.2) * 100)) : null;

    return `
      <div class="card">
        <div class="card-body">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
            <div>
              <h3 class="plant-title" style="margin:0;">⛺ ${escapeHtml(env.name)}</h3>
              <div class="plant-subtitle" style="margin:2px 0 0;">
                ${escapeHtml([formatOptionLabel(env.env_type || "tent"), env.dimensions, env.light_schedule ? `☀️ ${env.light_schedule}` : ""].filter(Boolean).join(" · "))}
              </div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end;">
              ${vpdBadgeHtml(env)}
              <button class="btn btn-sm" data-env-climate="${escapeHtml(env.id)}" title="Closed-loop climate control, Day/Night targets & ESPHome MIMO">🌡️ Climate</button>
              <button class="btn btn-sm" data-env-light-control="${escapeHtml(env.id)}" title="Light on/off timer & manual override">💡 Lights</button>
              <button class="btn btn-sm" data-env-history="${escapeHtml(env.id)}" title="Climate history charts (24h / 7d / 30d)">📈 History</button>
              <button class="btn btn-sm" data-edit-env="${escapeHtml(env.id)}" title="Edit environment">✏️ Edit</button>
              ${!compact ? `<button class="btn btn-sm btn-danger" data-delete-env="${escapeHtml(env.id)}" title="Delete environment">🗑</button>` : ""}
            </div>
          </div>

          <div class="env-metrics">
            <div class="env-metric">
              <div class="env-metric-label">Temp</div>
              <div class="env-metric-val" style="color:${env.temp_alert ? "var(--igro-danger)" : "inherit"}">${formatTemp(env.temperature_c, unit)}</div>
              <div class="env-metric-sub">${env.dew_point_c !== null && env.dew_point_c !== undefined ? `DP ${formatTemp(env.dew_point_c, unit)}` : "Not linked"}</div>
            </div>
            <div class="env-metric">
              <div class="env-metric-label">Humidity</div>
              <div class="env-metric-val" style="color:${env.humidity_alert ? "var(--igro-danger)" : "inherit"}">${env.humidity !== null && env.humidity !== undefined ? `${env.humidity}%` : "—"}</div>
              <div class="env-metric-sub">${env.co2 !== null && env.co2 !== undefined ? `CO₂ ${Math.round(env.co2)} ppm` : "RH %"}</div>
            </div>
            <div class="env-metric">
              <div class="env-metric-label">Plants</div>
              <div class="env-metric-val">${env.plant_count ?? 0}</div>
              <div class="env-metric-sub">active</div>
            </div>
          </div>

          <div class="vpd-bar-wrap">
            <div class="vpd-bar-label">
              <span>Leaf VPD (${env.leaf_temp_offset_c ?? -2}°C offset)</span>
              <span>Target: ${env.effective_vpd_min ?? "—"}–${env.effective_vpd_max ?? "—"} kPa</span>
            </div>
            <div class="vpd-bar-track">
              ${vpdPct !== null ? `<div class="vpd-bar-marker" style="left:${vpdPct}%;"></div>` : ""}
            </div>
          </div>

          <div class="meta-row" style="margin-bottom:0;">
            ${(() => {
              const ls = env.light_schedule_state || {};
              const mins = ls.minutes_to_transition;
              const cd =
                mins !== null && mins !== undefined
                  ? `${Math.floor(mins / 60) > 0 ? `${Math.floor(mins / 60)}h ` : ""}${mins % 60}m`
                  : "";
              if (env.light_schedule_enabled) {
                const phaseText =
                  ls.phase === "thermal_cutoff"
                    ? "🔥 Temp Cutoff"
                    : ls.phase === "override_on"
                    ? "⚡ Override ON"
                    : ls.phase === "override_off"
                    ? "⚡ Override OFF"
                    : ls.phase === "paused"
                    ? "⏸ Timer Paused"
                    : ls.phase === "day"
                    ? `☀️ Auto ${ls.photoperiod || env.light_schedule || ""} · ${ls.on_time || "06:00"}–${ls.off_time || "00:00"}${cd ? ` (off in ${cd})` : ""}`
                    : `🌙 Dark ${ls.photoperiod || env.light_schedule || ""} · ${ls.on_time || "06:00"}–${ls.off_time || "00:00"}${cd ? ` (on in ${cd})` : ""}`;
                const badgeCls =
                  ls.phase === "thermal_cutoff"
                    ? "badge-danger"
                    : ls.phase === "day"
                    ? "badge-warn"
                    : ls.override_active
                    ? "badge-info"
                    : "badge-muted";
                return `<span class="badge ${badgeCls}" style="cursor:pointer;" data-env-light-control="${escapeHtml(env.id)}">${escapeHtml(phaseText)}</span>`;
              }
              return env.light_entity_id
                ? `<span class="badge ${env.light_state === "on" ? "badge-warn" : "badge-muted"}" style="cursor:pointer;" data-env-light-control="${escapeHtml(env.id)}">💡 Light: ${escapeHtml(env.light_state || "—")} (Manual)</span>`
                : "";
            })()}
            ${env.light_entity_id && env.light_schedule_enabled ? `<span class="badge ${env.light_state === "on" ? "badge-ok" : "badge-muted"}">🔌 ${escapeHtml(env.light_state || "—")}</span>` : ""}
            ${env.exhaust_entity_id ? `<span class="badge ${env.exhaust_state === "on" ? "badge-ok" : "badge-muted"}">💨 Exhaust: ${escapeHtml(env.exhaust_state || "—")}</span>` : ""}
            ${env.humidifier_entity_id ? `<span class="badge ${env.humidifier_state === "on" ? "badge-info" : "badge-muted"}">🌫 Humidifier: ${escapeHtml(env.humidifier_state || "—")}</span>` : ""}
            ${env.camera_entity_id ? `<span class="badge badge-muted">🎥 Camera linked</span>` : ""}
            ${(env.reservoir_names || []).map((rn) => `<span class="badge badge-info">🛢 ${escapeHtml(rn)}</span>`).join("")}
          </div>
          ${
            (env.power_entity_ids || []).length ||
            (env.energy_entity_ids || []).length ||
            (env.cumulative_energy_kwh || 0) > 0
              ? `<div style="margin-top:10px;padding:8px 10px;border-radius:10px;background:var(--igro-surface-2);border:1px solid var(--igro-border);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;">
                  <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
                    <span>⚡ <strong>${env.power_w !== null && env.power_w !== undefined ? `${env.power_w} W` : "— W"}</strong></span>
                    <span>🔋 <strong>${env.cumulative_energy_kwh ?? 0} kWh</strong>${env.today_energy_kwh > 0 ? ` <span style="color:var(--igro-text-muted);">(${env.today_energy_kwh} today)</span>` : ""}</span>
                    <span>💵 <strong>${escapeHtml(env.currency || "$")}${Number(env.cumulative_energy_cost || 0).toFixed(2)}</strong></span>
                  </div>
                  ${env.effective_tariff_rate !== null && env.effective_tariff_rate !== undefined ? `<span style="color:var(--igro-text-muted);font-size:11px;">@ ${escapeHtml(env.currency || "$")}${env.effective_tariff_rate}/kWh</span>` : ""}
                </div>`
              : ""
          }
          ${(() => {
            const cs = env.climate_state || {};
            const esp = env.esphome_status || {};
            const mode = env.climate_control_mode || "off";
            if (mode === "off" && !esp.configured) return "";
            const mm = CLIMATE_MODE_META[mode] || CLIMATE_MODE_META.off;
            return `
              <div style="margin-top:10px;padding:8px 10px;border-radius:10px;background:var(--igro-surface-2);border:1px solid var(--igro-border);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;">
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                  <span class="badge ${mm.cls}" style="cursor:pointer;" data-env-climate="${escapeHtml(env.id)}">${mm.icon} ${escapeHtml(mm.label)}</span>
                  <span style="color:var(--igro-text-muted);">${cs.phase === "night" ? "🌙" : "☀️"} ${cs.target_vpd ?? "—"}kPa · ${cs.target_temp_c ?? "—"}°C · ${cs.target_rh ?? "—"}%</span>
                  ${cs.failsafe_active ? `<span class="badge badge-danger">🚨 Failsafe</span>` : ""}
                  ${cs.thermal_dimming_active ? `<span class="badge badge-warn">🔥 Dim ${cs.light_target_pct ?? 0}%</span>` : ""}
                  ${cs.exhaust_target_pct !== null && cs.exhaust_target_pct !== undefined ? `<span class="badge badge-muted">💨 ${cs.exhaust_target_pct}%</span>` : ""}
                  ${esp.configured ? `<span class="badge ${esp.online ? "badge-ok" : "badge-danger"}">🤖 ${esp.online ? `MIMO ${escapeHtml(esp.sync_status || "online")}` : "MIMO Offline"}</span>` : ""}
                  ${esp.fan_duty_pct !== null && esp.fan_duty_pct !== undefined ? `<span style="color:var(--igro-text-muted);">Fan ${esp.fan_duty_pct}%</span>` : ""}
                  ${esp.humidifier_duty_pct !== null && esp.humidifier_duty_pct !== undefined ? `<span style="color:var(--igro-text-muted);">Hum ${esp.humidifier_duty_pct}%</span>` : ""}
                  ${esp.light_duty_pct !== null && esp.light_duty_pct !== undefined ? `<span style="color:var(--igro-text-muted);">Light ${esp.light_duty_pct}%</span>` : ""}
                </div>
                ${esp.configured ? `<button class="btn btn-sm" data-quick-sync-esphome="${escapeHtml(env.id)}" title="Push active stage/day-night setpoints to ESPHome MIMO">🔄 Sync</button>` : ""}
              </div>
            `;
          })()}
          ${
            env.light_sensor_entity_id || (env.dli_today_mol || 0) > 0
              ? (() => {
                  const dli = Number(env.dli_today_mol || 0);
                  const dMax = env.effective_dli_max || 45;
                  const pct = dMax > 0 ? Math.min(100, Math.round((dli / dMax) * 100)) : 0;
                  const dStatus = env.dli_status || "unknown";
                  const statusCls =
                    dStatus === "optimal"
                      ? "badge-ok"
                      : dStatus === "high"
                      ? "badge-danger"
                      : dStatus === "low"
                      ? "badge-warn"
                      : "badge-muted";
                  const fillCls = dStatus === "high" ? "empty" : dStatus === "low" ? "low" : "";
                  return `
                    <div style="margin-top:10px;padding:8px 10px;border-radius:10px;background:var(--igro-surface-2);border:1px solid var(--igro-border);font-size:12px;">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px;">
                        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
                          <span>☀️ <strong>${env.ppfd !== null && env.ppfd !== undefined ? `${env.ppfd} µmol/m²/s` : "— PPFD"}</strong></span>
                          <span>📊 DLI: <strong>${dli.toFixed(1)}</strong> / ${env.effective_dli_min ?? "—"}–${env.effective_dli_max ?? "—"} mol</span>
                          ${env.projected_dli_mol !== null && env.projected_dli_mol !== undefined ? `<span style="color:var(--igro-text-muted);">(proj ${env.projected_dli_mol})</span>` : ""}
                          ${env.light_power_w !== null && env.light_power_w !== undefined ? `<span style="color:var(--igro-text-muted);">💡 ${env.light_power_w} W</span>` : ""}
                        </div>
                        <span class="badge ${statusCls}">DLI ${escapeHtml(dStatus)}</span>
                      </div>
                      <div class="stock-bar"><div class="stock-fill ${fillCls}" style="width:${pct}%;"></div></div>
                    </div>
                  `;
                })()
              : ""
          }
          ${
            env.auto_snapshot_enabled && env.camera_entity_id
              ? `<div style="margin-top:8px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:12px;">
                  <span class="badge badge-ok">📸 Daily Auto-Snap @ ${escapeHtml(env.auto_snapshot_status?.target_time || env.auto_snapshot_time || "12:00")}</span>
                  ${env.last_auto_snapshot_date ? `<span style="color:var(--igro-text-muted);">Last: ${escapeHtml(env.last_auto_snapshot_date)}</span>` : ""}
                </div>`
              : ""
          }
          ${
            (env.total_plant_count ?? 0) > 0
              ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--igro-border);display:flex;gap:8px;flex-wrap:wrap;">
                  <button class="btn btn-sm btn-primary" data-env-batch-log="${escapeHtml(env.id)}">💧 Batch Log (${env.plant_count || env.total_plant_count})</button>
                  <button class="btn btn-sm" data-env-batch-stage="${escapeHtml(env.id)}">🔄 Flip Tent Stage</button>
                </div>`
              : ""
          }
        </div>
      </div>
    `;
  }

  _renderEnvironments(unit) {
    const envs = this._state.environments || [];
    return `
      <div class="section-header" style="margin-top:0;">
        <h2 class="section-title">⛺ Grow Environments (${envs.length})</h2>
        <button class="btn btn-primary" id="btn-add-env-2">+ Add Environment</button>
      </div>
      ${
        envs.length
          ? `<div class="grid-cards">${envs.map((e) => this._renderEnvCard(e, unit, false)).join("")}</div>`
          : `<div class="empty-state">
              <div class="empty-state-emoji">⛺</div>
              <h3>No environments configured</h3>
              <p>Add your grow tent, room, or drying space and bind Home Assistant sensors for real-time VPD and climate alerts.</p>
              <button class="btn btn-primary" id="btn-empty-env">+ Create Environment</button>
            </div>`
      }
    `;
  }

  _renderLogItem(log, unit, showDelete = true) {
    const meta = LOG_TYPE_META[log.log_type] || LOG_TYPE_META.note;
    const chips = [];
    if (log.water_volume_ml) chips.push(`💧 ${log.water_volume_ml} mL`);
    if (log.ph !== null && log.ph !== undefined) chips.push(`pH ${log.ph}`);
    if (log.ec !== null && log.ec !== undefined) chips.push(`EC ${log.ec}`);
    if (log.ppm !== null && log.ppm !== undefined) chips.push(`${log.ppm} ppm`);
    if (log.runoff_ph !== null && log.runoff_ph !== undefined) chips.push(`Runoff pH ${log.runoff_ph}`);
    if (log.runoff_ec !== null && log.runoff_ec !== undefined) chips.push(`Runoff EC ${log.runoff_ec}`);
    if (log.height_cm !== null && log.height_cm !== undefined) chips.push(`📏 ${log.height_cm} cm`);
    if (log.training_method) chips.push(`✂️ ${log.training_method}`);
    if (Array.isArray(log.nutrients)) {
      for (const n of log.nutrients) {
        if (n?.name) {
          const dose = n.amount ? ` ${n.amount}${n.unit || ""}` : "";
          const total =
            n.total_amount !== null && n.total_amount !== undefined && n.total_unit && n.total_unit !== n.unit
              ? ` (${n.total_amount} ${n.total_unit})`
              : "";
          chips.push(`🧪 ${n.name}${dose}${total}`);
        }
      }
    }
    if (log.vpd_kpa !== null && log.vpd_kpa !== undefined) {
      chips.push(`🌡 ${formatTemp(log.temp_c, unit)} · ${log.humidity ?? "—"}% · ${log.vpd_kpa} kPa`);
    }

    const isPlanned = log.status === "planned";
    return `
      <div class="log-item" style="${isPlanned ? "border-style:dashed;border-color:var(--igro-info);" : ""}">
        <div class="log-icon" style="background:${meta.color}22;color:${meta.color};">${meta.icon}</div>
        <div class="log-body">
          <div class="log-header">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="log-title">${escapeHtml(log.title || meta.label)}</span>
              ${isPlanned ? `<span class="badge badge-info">📅 Planned</span>` : ""}
              ${log.plant_name ? `<span class="badge badge-muted">🪴 ${escapeHtml(log.plant_name)}</span>` : ""}
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="log-time" title="${escapeHtml(formatDateTime(log.logged_at))}">${formatRelative(log.logged_at)}</span>
              ${isPlanned ? `<button class="btn btn-sm btn-primary" data-complete-log="${escapeHtml(log.id)}" title="Mark completed">✅ Done</button>` : ""}
              ${showDelete ? `<button class="btn btn-sm btn-icon" data-edit-log="${escapeHtml(log.id)}" title="Edit entry">✏️</button>` : ""}
              ${showDelete ? `<button class="btn btn-sm btn-icon btn-danger" data-delete-log="${escapeHtml(log.id)}" title="Delete log">✕</button>` : ""}
            </div>
          </div>
          ${chips.length ? `<div class="log-chips">${chips.map((c) => `<span class="log-chip">${escapeHtml(c)}</span>`).join("")}</div>` : ""}
          ${log.notes ? `<p class="log-notes">${escapeHtml(log.notes)}</p>` : ""}
        </div>
      </div>
    `;
  }

  _renderFeedRecipes() {
    const presets = this._state.nutrient_presets || [];
    const stages = this._state.meta?.stages || Object.keys(STAGE_META);
    const search = (this._filters.recipeSearch || "").trim().toLowerCase();
    const stageFilter = this._filters.recipeStage || "";

    const filtered = presets.filter((pr) => {
      if (stageFilter && pr.stage !== stageFilter) return false;
      if (!search) return true;
      const inName = (pr.name || "").toLowerCase().includes(search);
      const inNotes = (pr.notes || "").toLowerCase().includes(search);
      const inNutrients = (pr.nutrients || []).some((n) =>
        (n.name || "").toLowerCase().includes(search)
      );
      return inName || inNotes || inNutrients;
    });

    return `
      <div class="section-header" style="margin-top:0;">
        <div>
          <h2 class="section-title" style="margin:0;">🧪 Feed Recipes (${presets.length})</h2>
          <div style="font-size:12px;color:var(--igro-text-muted);margin-top:2px;">
            Save reusable nutrient mixes with target pH/EC/PPM, auto-scale for any bucket volume, or attach them to reservoirs for automatic fertigation logs.
          </div>
        </div>
        <button class="btn btn-primary" id="btn-add-preset">+ New Feed Recipe</button>
      </div>

      ${
        presets.length
          ? `
        <div class="filter-bar">
          <input class="input" id="filter-recipe-search" placeholder="Search recipes or ingredients..." value="${escapeHtml(this._filters.recipeSearch || "")}" style="min-width:220px;" />
          <select class="select" id="filter-recipe-stage">
            <option value="">All Stages</option>
            ${stages
              .map(
                (s) =>
                  `<option value="${s}" ${stageFilter === s ? "selected" : ""}>${STAGE_META[s]?.label || formatOptionLabel(s)}</option>`
              )
              .join("")}
          </select>
        </div>
      `
          : ""
      }

      ${
        filtered.length
          ? `<div class="grid-cards">${filtered.map((pr) => this._renderPresetCard(pr)).join("")}</div>`
          : presets.length
          ? `<div class="empty-state">
              <div class="empty-state-emoji">🔍</div>
              <h3>No matching feed recipes</h3>
              <p>Try clearing your search or stage filter.</p>
            </div>`
          : `<div class="empty-state">
              <div class="empty-state-emoji">🧪</div>
              <h3>No feed recipes saved yet</h3>
              <p>Create reusable nutrient mixes (e.g. Veg Week 2-4 Base) with target pH/EC and auto-scale dosages for any bucket volume - or check "Save as Feed Recipe" right inside any Feed Log.</p>
              <button class="btn btn-primary" id="btn-empty-preset">+ Create First Feed Recipe</button>
            </div>`
      }
    `;
  }

  _renderPresetCard(pr) {
    const weekLabel =
      pr.week_start || pr.week_end
        ? `Wk ${pr.week_start ?? 1}${pr.week_end && pr.week_end !== pr.week_start ? `-${pr.week_end}` : ""}`
        : null;
    const nutrients = Array.isArray(pr.nutrients) ? pr.nutrients : [];
    return `
      <div class="card">
        <div class="card-body">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
            <div>
              <h3 class="plant-title" style="margin:0;">🧪 ${escapeHtml(pr.name)}</h3>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
                ${pr.stage ? stageBadgeHtml(pr.stage) : `<span class="badge badge-muted">Any Stage</span>`}
                ${weekLabel ? `<span class="badge badge-info">📅 ${escapeHtml(weekLabel)}</span>` : ""}
              </div>
            </div>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-sm" data-edit-preset="${escapeHtml(pr.id)}" title="Edit feed recipe">✏️</button>
              <button class="btn btn-sm btn-danger" data-delete-preset="${escapeHtml(pr.id)}" title="Delete feed recipe">🗑</button>
            </div>
          </div>

          <div class="stat-chips" style="margin-top:12px;">
            <div class="stat-chip">
              <div class="stat-chip-label">Target pH</div>
              <div class="stat-chip-val">${pr.target_ph ?? "—"}</div>
            </div>
            <div class="stat-chip">
              <div class="stat-chip-label">Target EC</div>
              <div class="stat-chip-val">${pr.target_ec ?? "—"}</div>
            </div>
            <div class="stat-chip">
              <div class="stat-chip-label">Target PPM</div>
              <div class="stat-chip-val">${pr.target_ppm ?? "—"}</div>
            </div>
          </div>

          ${
            nutrients.length
              ? `<div class="log-chips" style="margin-top:12px;">
                  ${nutrients
                    .map(
                      (n) =>
                        `<span class="log-chip">${escapeHtml(n.name)}${n.amount ? ` · <strong>${escapeHtml(n.amount)} ${escapeHtml(n.unit || "")}</strong>` : ""}</span>`
                    )
                    .join("")}
                </div>`
              : `<p style="font-size:12px;color:var(--igro-text-muted);margin:10px 0 0;">No ingredients listed yet.</p>`
          }
          ${pr.notes ? `<p class="log-notes">${escapeHtml(pr.notes)}</p>` : ""}

          <div style="margin-top:14px;display:flex;justify-content:flex-end;">
            <button class="btn btn-primary btn-sm" data-use-preset="${escapeHtml(pr.id)}">🧪 Use in Feed Log</button>
          </div>
        </div>
      </div>
    `;
  }

  _renderReminderItem(rem, compact = false) {
    const meta = REMINDER_ACTION_META[rem.action_type] || REMINDER_ACTION_META.note;
    const isCompleted = rem.status === "completed";
    const isPaused = rem.status === "paused";
    const borderStyle = rem.is_overdue
      ? "border-color:var(--igro-danger);"
      : rem.is_moisture_triggered || rem.is_due_today
      ? "border-color:var(--igro-warn);"
      : isCompleted
      ? "opacity:0.72;"
      : "";

    const chips = [];
    if (rem.recurrence_days) chips.push(`🔁 Every ${rem.recurrence_days}d`);
    if (rem.moisture_threshold !== null && rem.moisture_threshold !== undefined) {
      chips.push(`💧 Moisture < ${rem.moisture_threshold}%`);
    }
    if (rem.preset_name) chips.push(`🧪 ${rem.preset_name}`);
    if (rem.auto_log_on_complete) chips.push("📓 Auto-logs");
    if (rem.environment_name && !rem.plant_name) chips.push(`⛺ ${rem.environment_name}`);

    return `
      <div class="log-item" style="${borderStyle}">
        <div class="log-icon" style="background:${meta.color}22;color:${meta.color};">${meta.icon}</div>
        <div class="log-body">
          <div class="log-header">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="log-title">${escapeHtml(rem.title)}</span>
              ${rem.is_overdue ? `<span class="badge badge-danger">Overdue</span>` : ""}
              ${!rem.is_overdue && rem.is_due_today ? `<span class="badge badge-warn">Due Today</span>` : ""}
              ${rem.is_moisture_triggered ? `<span class="badge badge-danger">💧 Dry Soil</span>` : ""}
              ${isPaused ? `<span class="badge badge-muted">Paused</span>` : ""}
              ${isCompleted ? `<span class="badge badge-ok">Completed</span>` : ""}
              ${rem.plant_name ? `<span class="badge badge-muted">🪴 ${escapeHtml(rem.plant_name)}</span>` : ""}
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="log-time" title="${escapeHtml(formatDateTime(rem.due_at))}">${formatRelative(rem.due_at)}</span>
              ${!isCompleted ? `<button class="btn btn-sm btn-primary" data-complete-reminder="${escapeHtml(rem.id)}" title="Mark completed">✅ Done</button>` : ""}
              ${!compact ? `<button class="btn btn-sm btn-icon" data-edit-reminder="${escapeHtml(rem.id)}" title="Edit reminder">✏️</button>` : ""}
              ${!compact ? `<button class="btn btn-sm btn-icon btn-danger" data-delete-reminder="${escapeHtml(rem.id)}" title="Delete reminder">✕</button>` : ""}
            </div>
          </div>
          ${chips.length ? `<div class="log-chips">${chips.map((c) => `<span class="log-chip">${escapeHtml(c)}</span>`).join("")}</div>` : ""}
          ${rem.notes ? `<p class="log-notes">${escapeHtml(rem.notes)}</p>` : ""}
        </div>
      </div>
    `;
  }

  _renderJournal(unit) {
    const f = this._filters;
    const presets = this._state.nutrient_presets || [];
    const reminders = this._state.reminders || [];
    const activeRemCount = reminders.filter((r) => r.status === "active").length;

    const headerAction =
      this._journalSubTab === "presets"
        ? `<button class="btn btn-primary" id="btn-add-preset">+ New Feed Recipe</button>`
        : this._journalSubTab === "reminders"
        ? `<button class="btn btn-primary" id="btn-add-reminder">+ New Reminder</button>`
        : `<button class="btn btn-primary" id="btn-add-log-2">+ New Entry</button>`;

    let bodyHtml = "";
    if (this._journalSubTab === "presets") {
      bodyHtml = presets.length
        ? `<div class="grid-cards">${presets.map((pr) => this._renderPresetCard(pr)).join("")}</div>`
        : `<div class="empty-state">
            <div class="empty-state-emoji">🧪</div>
            <h3>No feed recipes saved yet</h3>
            <p>Save reusable nutrient recipes (e.g. Veg Week 2-4 Base) with target pH/EC and auto-scale dosages for any bucket volume.</p>
            <button class="btn btn-primary" id="btn-empty-preset">+ Create First Feed Recipe</button>
          </div>`;
    } else if (this._journalSubTab === "reminders") {
      bodyHtml = reminders.length
        ? `<div class="timeline">${reminders.map((r) => this._renderReminderItem(r, false)).join("")}</div>`
        : `<div class="empty-state">
            <div class="empty-state-emoji">⏰</div>
            <h3>No grow reminders yet</h3>
            <p>Create recurring watering, feeding, or curing jar burp schedules. Active reminders sync automatically with Home Assistant Calendar &amp; To-Do lists.</p>
            <button class="btn btn-primary" id="btn-empty-reminder">+ Create First Reminder</button>
          </div>`;
    } else {
      bodyHtml = `
        <div class="filter-bar">
          <select class="select" id="filter-log-plant">
            <option value="">All Plants</option>
            ${(this._state.plants || []).map((p) => `<option value="${escapeHtml(p.id)}" ${f.logPlant === p.id ? "selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
          </select>
          <select class="select" id="filter-log-type">
            <option value="">All Action Types</option>
            ${Object.entries(LOG_TYPE_META).map(([k, v]) => `<option value="${k}" ${f.logType === k ? "selected" : ""}>${v.icon} ${v.label}</option>`).join("")}
          </select>
          <select class="select" id="filter-log-status">
            <option value="">All Statuses</option>
            <option value="completed" ${f.logStatus === "completed" ? "selected" : ""}>✅ Completed</option>
            <option value="planned" ${f.logStatus === "planned" ? "selected" : ""}>📅 Planned</option>
          </select>
        </div>
        ${
          this._journalLogs.length
            ? `<div class="timeline">${this._journalLogs.map((l) => this._renderLogItem(l, unit, true)).join("")}</div>`
            : `<div class="empty-state">
                <div class="empty-state-emoji">📓</div>
                <h3>No journal entries found</h3>
                <p>Log waterings, nutrient mixes with pH & EC, LST/topping sessions, or measurements.</p>
              </div>`
        }
      `;
    }

    return `
      <div class="section-header" style="margin-top:0;">
        <div class="nav-tabs">
          <button class="nav-tab ${this._journalSubTab === "logs" ? "active" : ""}" data-journal-subtab="logs">📓 Activity Log</button>
          <button class="nav-tab ${this._journalSubTab === "reminders" ? "active" : ""}" data-journal-subtab="reminders">⏰ Reminders (${activeRemCount})</button>
          <button class="nav-tab ${this._journalSubTab === "presets" ? "active" : ""}" data-journal-subtab="presets">🧪 Feed Recipes (${presets.length})</button>
        </div>
        ${headerAction}
      </div>
      ${bodyHtml}
    `;
  }

  _renderPhotoCard(ph) {
    return `
      <div class="photo-card" data-open-photo="${escapeHtml(ph.id)}">
        <img class="photo-thumb" src="${escapeHtml(ph.url)}" alt="${escapeHtml(ph.caption || "Grow photo")}" loading="lazy" />
        <div class="photo-meta">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong>${escapeHtml(ph.plant_name || ph.environment_name || "Photo")}</strong>
            ${ph.stage ? stageBadgeHtml(ph.stage) : ""}
          </div>
          <div style="color:var(--igro-text-muted);margin-top:4px;">${formatDate(ph.taken_at)} ${ph.source === "camera" ? "· 🎥" : ""}</div>
          ${ph.caption ? `<div style="margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(ph.caption)}</div>` : ""}
        </div>
      </div>
    `;
  }

  _renderTimelapseCard(tl) {
    const isVideo = tl.output_format === "mp4";
    return `
      <div class="photo-card" style="cursor:default;">
        ${
          isVideo
            ? `<video class="photo-thumb" src="${escapeHtml(tl.url)}" controls loop muted playsinline style="object-fit:cover;background:#000;"></video>`
            : `<img class="photo-thumb" src="${escapeHtml(tl.url)}" alt="${escapeHtml(tl.title)}" loading="lazy" />`
        }
        <div class="photo-meta">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(tl.title)}</strong>
            <span class="badge badge-ok">${escapeHtml((tl.output_format || "gif").toUpperCase())}</span>
          </div>
          <div style="color:var(--igro-text-muted);margin-top:4px;font-size:11px;">
            ${tl.frame_count || 0} frames · ${tl.fps || 4} FPS · ${formatFileSize(tl.file_size_bytes)} · ${formatDate(tl.created_at)}
          </div>
          <div style="display:flex;gap:6px;margin-top:8px;">
            <a class="btn btn-sm btn-primary" href="${escapeHtml(tl.download_url || tl.url)}" download style="text-decoration:none;flex:1;justify-content:center;">⬇️ Download</a>
            <button type="button" class="btn btn-sm btn-danger" data-delete-timelapse="${escapeHtml(tl.id)}" title="Delete timelapse">🗑</button>
          </div>
        </div>
      </div>
    `;
  }

  _renderGallery() {
    const f = this._filters;
    const allTimelapses = this._state.timelapses || [];
    const visibleTimelapses = f.photoPlant
      ? allTimelapses.filter((tl) => tl.plant_id === f.photoPlant)
      : allTimelapses;
    return `
      <div class="section-header" style="margin-top:0;">
        <h2 class="section-title">📷 Photo Journal (${this._galleryPhotos.length})</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn" id="btn-create-timelapse">🎬 Create Timelapse</button>
          <button class="btn" id="btn-snap-photo">🎥 Snap Camera</button>
          <button class="btn btn-primary" id="btn-upload-photo">⬆️ Upload Photo</button>
        </div>
      </div>
      <div class="filter-bar">
        <select class="select" id="filter-photo-plant">
          <option value="">All Plants</option>
          ${(this._state.plants || []).map((p) => `<option value="${escapeHtml(p.id)}" ${f.photoPlant === p.id ? "selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
        </select>
        <select class="select" id="filter-photo-stage">
          <option value="">All Stages</option>
          ${Object.entries(STAGE_META).map(([k, v]) => `<option value="${k}" ${f.photoStage === k ? "selected" : ""}>${v.label}</option>`).join("")}
        </select>
      </div>
      ${
        visibleTimelapses.length
          ? `<div style="margin-bottom:18px;">
              <div class="section-header" style="margin-top:0;margin-bottom:10px;">
                <h3 class="section-title" style="font-size:15px;">🎬 Generated Timelapses (${visibleTimelapses.length})</h3>
              </div>
              <div class="photo-grid">${visibleTimelapses.map((tl) => this._renderTimelapseCard(tl)).join("")}</div>
            </div>`
          : ""
      }
      ${
        this._galleryPhotos.length
          ? `<div class="photo-grid">${this._galleryPhotos.map((ph) => this._renderPhotoCard(ph)).join("")}</div>`
          : `<div class="empty-state">
              <div class="empty-state-emoji">📷</div>
              <h3>No photos yet</h3>
              <p>Upload photos from your phone/desktop or capture snapshots straight from your Home Assistant cameras.</p>
            </div>`
      }
    `;
  }

  _renderFertigation(unit) {
    const reservoirs = this._state.reservoirs || [];
    const channels = this._state.dosing_channels || [];
    const schedules = this._state.fertigation_schedules || [];
    const dosingRuns = this._state.dosing_runs || [];
    const fertEvents = this._state.fertigation_events || [];
    const plants = this._state.plants || [];

    const activeSchedCount = schedules.filter((s) => s.mode !== "off").length;
    const lowBottleCount = channels.filter((c) => c.is_low_bottle).length;
    const safetyAlertCount = reservoirs.filter((r) => r.safety_alert).length;

    const headerAction =
      this._fertSubTab === "schedules"
        ? `<div style="display:flex;gap:8px;align-items:center;">
            ${
              plants.length
                ? `<select class="select" id="fert-pick-plant" style="min-width:160px;">
                    <option value="">+ Configure Plant...</option>
                    ${plants.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("")}
                  </select>`
                : ""
            }
            <button class="btn btn-danger btn-sm" id="btn-global-estop">🛑 E-STOP</button>
          </div>`
        : `<div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn" data-open-recipes-tab="1">🧪 Feed Recipes</button>
            <button class="btn btn-primary" id="btn-add-reservoir">+ Add Reservoir</button>
            <button class="btn btn-danger" id="btn-global-estop">🛑 E-STOP ALL</button>
          </div>`;

    let bodyHtml = "";
    if (this._fertSubTab === "reservoirs") {
      bodyHtml = reservoirs.length
        ? `<div class="grid-cards">${reservoirs
            .map((r) => {
              const rChannels = r.channels || [];
              const isLocked = ["locked_out", "emergency_stop"].includes(r.status);
              const statusCls = isLocked
                ? "badge-danger"
                : r.status === "mixing" || r.status === "trimming"
                ? "badge-warn"
                : "badge-ok";
              return `
                <div class="card" style="${r.safety_alert ? "border-color:var(--igro-danger);" : ""}">
                  <div class="card-body">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                      <div>
                        <h3 class="plant-title" style="margin:0;">🛢 ${escapeHtml(r.name)}</h3>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                          <span class="badge ${statusCls}">${escapeHtml((r.status || "idle").replace("_", " ").toUpperCase())}</span>
                          <span class="badge badge-muted">${r.capacity_l}L</span>
                          ${r.environment_name ? `<span class="badge badge-muted">⛺ ${escapeHtml(r.environment_name)}</span>` : ""}
                          ${r.last_preset_name ? `<span class="badge badge-info">🧪 ${escapeHtml(r.last_preset_name)}</span>` : ""}
                          ${r.auto_trim_enabled ? `<span class="badge badge-info">🎯 Auto-Trim ON</span>` : ""}
                          ${r.leak_detected ? `<span class="badge badge-danger">🚨 LEAK!</span>` : ""}
                          ${r.low_level ? `<span class="badge badge-danger">⚠️ Low Level</span>` : ""}
                        </div>
                      </div>
                      <div style="display:flex;gap:6px;">
                        <button class="btn btn-sm" data-edit-reservoir="${escapeHtml(r.id)}" title="Edit reservoir">✏️</button>
                        <button class="btn btn-sm btn-danger" data-delete-reservoir="${escapeHtml(r.id)}" title="Delete reservoir">🗑</button>
                      </div>
                    </div>

                    ${r.last_error ? `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:rgba(239,68,68,0.12);color:#ef4444;font-size:12px;">⚠️ ${escapeHtml(r.last_error)}</div>` : ""}

                    <div class="stat-chips" style="grid-template-columns:repeat(4, 1fr);margin-top:12px;">
                      <div class="stat-chip">
                        <div class="stat-chip-label">pH</div>
                        <div class="stat-chip-val">${r.ph ?? "—"}</div>
                        <div style="font-size:10px;color:var(--igro-text-muted);">tgt ${r.target_ph ?? "—"}</div>
                      </div>
                      <div class="stat-chip">
                        <div class="stat-chip-label">EC</div>
                        <div class="stat-chip-val">${r.ec ?? "—"}</div>
                        <div style="font-size:10px;color:var(--igro-text-muted);">tgt ${r.target_ec ?? "—"}</div>
                      </div>
                      <div class="stat-chip">
                        <div class="stat-chip-label">Temp</div>
                        <div class="stat-chip-val">${formatTemp(r.water_temp_c, unit)}</div>
                      </div>
                      <div class="stat-chip">
                        <div class="stat-chip-label">Level</div>
                        <div class="stat-chip-val">${r.level_pct !== null && r.level_pct !== undefined ? `${r.level_pct}%` : r.current_volume_l ? `${r.current_volume_l}L` : "—"}</div>
                      </div>
                    </div>

                    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px;">
                      <button class="btn btn-sm btn-primary" data-mix-batch="${escapeHtml(r.id)}">🧪 Mix Batch</button>
                      <button class="btn btn-sm" data-auto-trim="${escapeHtml(r.id)}">🎯 Trim pH/EC</button>
                      <button class="btn btn-sm" data-add-channel="${escapeHtml(r.id)}">+ Dosing Channel</button>
                      ${isLocked ? `<button class="btn btn-sm" style="border-color:var(--igro-accent);color:var(--igro-accent);" data-clear-lockout="${escapeHtml(r.id)}">🔓 Clear Lockout</button>` : ""}
                    </div>

                    <div style="margin-top:14px;">
                      <div style="font-size:12px;font-weight:700;color:var(--igro-text-muted);margin-bottom:8px;">
                        PERISTALTIC DOSING BANK (${rChannels.length} CHANNELS)
                      </div>
                      ${
                        rChannels.length
                          ? `<div style="display:flex;flex-direction:column;gap:8px;">
                              ${rChannels
                                .map((ch) => {
                                  const rm = DOSING_ROLE_META[ch.role] || DOSING_ROLE_META.additive;
                                  const fillCls = ch.is_low_bottle ? "danger" : ch.bottle_pct < 30 ? "warn" : "";
                                  return `
                                    <div class="dosing-channel-row">
                                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                          <strong style="font-size:13px;">${rm.icon} ${escapeHtml(ch.name)}</strong>
                                          <span class="badge badge-muted">#${ch.mix_order}</span>
                                          <span class="badge badge-muted">${ch.flow_rate_ml_s} mL/s</span>
                                          ${ch.is_low_bottle ? `<span class="badge badge-danger">Low Bottle!</span>` : ""}
                                          ${!ch.enabled ? `<span class="badge badge-muted">Disabled</span>` : ""}
                                        </div>
                                        <div style="display:flex;gap:4px;">
                                          <button class="btn btn-sm" data-calibrate-channel="${escapeHtml(ch.id)}" title="Calibrate / Prime / Dose">🎯</button>
                                          <button class="btn btn-sm" data-refill-channel="${escapeHtml(ch.id)}" title="Refill bottle to full">🔄</button>
                                          <button class="btn btn-sm" data-edit-channel="${escapeHtml(ch.id)}" data-res-id="${escapeHtml(r.id)}" title="Edit channel">✏️</button>
                                          <button class="btn btn-sm btn-danger" data-delete-channel="${escapeHtml(ch.id)}" title="Delete channel">✕</button>
                                        </div>
                                      </div>
                                      <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--igro-text-muted);">
                                        <span>Bottle: <strong>${Math.round(ch.bottle_remaining_ml)} / ${Math.round(ch.bottle_capacity_ml)} mL</strong> (${ch.bottle_pct}%)</span>
                                        <span>Today: ${ch.daily_dosed_ml ?? 0} / ${ch.max_daily_dose_ml} mL cap</span>
                                      </div>
                                      <div class="gauge-track"><div class="gauge-fill ${fillCls}" style="width:${Math.max(2, ch.bottle_pct)}%;"></div></div>
                                    </div>
                                  `;
                                })
                                .join("")}
                            </div>`
                          : `<div style="font-size:12px;color:var(--igro-text-muted);padding:8px 0;">No peristaltic channels mapped yet. Click <strong>+ Dosing Channel</strong> to bind Silica, Cal-Mag, Base A/B, or pH Down.</div>`
                      }
                    </div>
                  </div>
                </div>
              `;
            })
            .join("")}</div>`
        : `<div class="empty-state">
            <div class="empty-state-emoji">🛢</div>
            <h3>No reservoirs configured yet</h3>
            <p>Create a managed reservoir to link live pH, EC, water temp &amp; leak sensors, map peristaltic dosing channels, and run one-click ordered batch mixes.</p>
            <button class="btn btn-primary" id="btn-empty-reservoir">+ Create First Reservoir</button>
          </div>`;
    } else if (this._fertSubTab === "schedules") {
      bodyHtml = schedules.length
        ? `<div class="grid-cards">${schedules
            .map((sc) => {
              const fm = FERTIGATION_MODE_META[sc.mode] || FERTIGATION_MODE_META.off;
              const pct = Math.min(
                100,
                Math.round(((sc.daily_volume_ml || 0) / Math.max(1, sc.max_daily_volume_ml || 4000)) * 100)
              );
              const fillCls = pct >= 90 ? "danger" : pct >= 70 ? "warn" : "";
              return `
                <div class="card" style="${sc.leak_detected || sc.reservoir_low ? "border-color:var(--igro-danger);" : ""}">
                  <div class="card-body">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                      <div>
                        <h3 class="plant-title" style="margin:0;">🪴 ${escapeHtml(sc.plant_name)}</h3>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                          <span class="badge ${fm.cls}">${fm.icon} ${fm.label}</span>
                          <span class="badge badge-muted">${escapeHtml((sc.schedule_type || "high_frequency").replace("_", " "))}</span>
                          ${sc.reservoir_name ? `<span class="badge badge-info">🛢 ${escapeHtml(sc.reservoir_name)}</span>` : ""}
                        </div>
                      </div>
                      <div style="display:flex;gap:6px;">
                        <button class="btn btn-sm" data-config-fertigation="${escapeHtml(sc.plant_id)}">⚙️</button>
                        <button class="btn btn-sm btn-danger" data-delete-fertigation="${escapeHtml(sc.plant_id)}">🗑</button>
                      </div>
                    </div>

                    ${sc.last_error ? `<div style="margin-top:8px;font-size:12px;color:#ef4444;">⚠️ ${escapeHtml(sc.last_error)}</div>` : ""}

                    <div class="stat-chips" style="margin-top:12px;">
                      <div class="stat-chip">
                        <div class="stat-chip-label">Shot Size</div>
                        <div class="stat-chip-val">${sc.estimated_shot_ml} mL</div>
                        <div style="font-size:10px;color:var(--igro-text-muted);">${sc.shot_duration_s}s @ ${sc.flow_rate_ml_s} mL/s</div>
                      </div>
                      <div class="stat-chip">
                        <div class="stat-chip-label">Daily Cap</div>
                        <div class="stat-chip-val">${sc.daily_volume_ml ?? 0} mL</div>
                        <div style="font-size:10px;color:var(--igro-text-muted);">of ${sc.max_daily_volume_ml} mL</div>
                      </div>
                      <div class="stat-chip">
                        <div class="stat-chip-label">Next Feed</div>
                        <div class="stat-chip-val" style="font-size:12px;">${sc.next_fertigation_at ? formatRelative(sc.next_fertigation_at) : sc.mode === "moisture_triggered" ? `< ${sc.moisture_threshold_pct}%` : "Paused"}</div>
                      </div>
                    </div>

                    <div class="gauge-track"><div class="gauge-fill ${fillCls}" style="width:${Math.max(2, pct)}%;"></div></div>

                    ${
                      sc.shot_times?.length
                        ? `<div class="log-chips" style="margin-top:10px;">
                            ${sc.shot_times.map((t, idx) => `<span class="log-chip">${idx < (sc.p1_ramp_shots || 0) ? "🌅 P1" : "☀️ P2"} ${escapeHtml(t)}</span>`).join("")}
                          </div>`
                        : ""
                    }

                    <div style="margin-top:14px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
                      <span style="font-size:11px;color:var(--igro-text-muted);">Last fed: ${sc.last_fed_at ? formatRelative(sc.last_fed_at) : "Never"}</span>
                      <button class="btn btn-sm btn-primary" data-run-fert-shot="${escapeHtml(sc.plant_id)}">⚡ Manual Pulse</button>
                    </div>
                  </div>
                </div>
              `;
            })
            .join("")}</div>`
        : `<div class="empty-state">
            <div class="empty-state-emoji">⏱</div>
            <h3>No plant fertigation schedules yet</h3>
            <p>Select a plant from the dropdown above (or from any Plant Detail page) to configure high-frequency P1/P2/P3 crop-steering shots, solenoid valves, or moisture-triggered feeding.</p>
          </div>`;
    } else if (this._fertSubTab === "history") {
      const combined = [
        ...dosingRuns.map((r) => ({ kind: "dosing", ts: r.started_at, item: r })),
        ...fertEvents.map((e) => ({ kind: "fert", ts: e.logged_at, item: e })),
      ].sort((a, b) => (b.ts || "").localeCompare(a.ts || ""));

      bodyHtml = combined.length
        ? `<div class="timeline">${combined
            .map(({ kind, item }) => {
              if (kind === "dosing") {
                const isAbort = item.status === "aborted";
                return `
                  <div class="log-item" style="${isAbort ? "border-color:var(--igro-danger);" : ""}">
                    <div class="log-icon" style="background:rgba(16,185,129,0.16);color:#10b981;">🧪</div>
                    <div class="log-body">
                      <div class="log-header">
                        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                          <span class="log-title">${escapeHtml((item.run_type || "batch_mix").replace(/_/g, " ").toUpperCase())}</span>
                          <span class="badge ${isAbort ? "badge-danger" : "badge-ok"}">${escapeHtml(item.status)}</span>
                          ${item.reservoir_name ? `<span class="badge badge-muted">🛢 ${escapeHtml(item.reservoir_name)}</span>` : ""}
                          ${item.preset_name ? `<span class="badge badge-info">🧪 ${escapeHtml(item.preset_name)}</span>` : ""}
                        </div>
                        <span class="log-time">${formatRelative(item.started_at)}</span>
                      </div>
                      <div class="log-chips">
                        <span class="log-chip">Total: <strong>${item.dosed_ml} mL</strong></span>
                        ${item.target_volume_l ? `<span class="log-chip">Batch: ${item.target_volume_l}L</span>` : ""}
                        ${(item.steps || []).map((st) => `<span class="log-chip">${escapeHtml(st.channel_name || "Ch")}: ${st.dose_ml} mL</span>`).join("")}
                      </div>
                      ${item.abort_reason ? `<p class="log-notes" style="color:#ef4444;">⚠️ ${escapeHtml(item.abort_reason)}</p>` : ""}
                    </div>
                  </div>
                `;
              }
              const isBlocked = item.status === "blocked" || item.status === "aborted";
              return `
                <div class="log-item" style="${isBlocked ? "border-color:var(--igro-danger);" : ""}">
                  <div class="log-icon" style="background:rgba(14,165,233,0.16);color:#0ea5e9;">⚡</div>
                  <div class="log-body">
                    <div class="log-header">
                      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                        <span class="log-title">Fertigation Shot (${escapeHtml(item.trigger_type)})</span>
                        <span class="badge ${isBlocked ? "badge-danger" : "badge-ok"}">${escapeHtml(item.status)}</span>
                        ${item.plant_name ? `<span class="badge badge-muted">🪴 ${escapeHtml(item.plant_name)}</span>` : ""}
                      </div>
                      <span class="log-time">${formatRelative(item.logged_at)}</span>
                    </div>
                    <div class="log-chips">
                      <span class="log-chip">💧 ${item.volume_ml} mL (${item.duration_s}s)</span>
                      ${item.reservoir_ph !== null && item.reservoir_ph !== undefined ? `<span class="log-chip">pH ${item.reservoir_ph}</span>` : ""}
                      ${item.reservoir_ec !== null && item.reservoir_ec !== undefined ? `<span class="log-chip">EC ${item.reservoir_ec}</span>` : ""}
                    </div>
                    ${item.block_reason ? `<p class="log-notes" style="color:#ef4444;">🛡 ${escapeHtml(item.block_reason)}</p>` : ""}
                  </div>
                </div>
              `;
            })
            .join("")}</div>`
        : `<div class="empty-state"><p>No fertigation shots or dosing runs recorded yet.</p></div>`;
    }

    return `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Reservoirs</div>
            <div class="kpi-value">${reservoirs.length}</div>
          </div>
          <span class="kpi-emoji">🛢</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Dosing Channels</div>
            <div class="kpi-value">${channels.length}</div>
          </div>
          <span class="kpi-emoji">🧪</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Active Schedules</div>
            <div class="kpi-value">${activeSchedCount} <span style="font-size:14px;color:var(--igro-text-muted);font-weight:500;">/ ${schedules.length}</span></div>
          </div>
          <span class="kpi-emoji">⏱</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Safety &amp; Low Bottles</div>
            <div class="kpi-value" style="color:${safetyAlertCount + lowBottleCount > 0 ? "var(--igro-danger)" : "var(--igro-accent)"}">${safetyAlertCount + lowBottleCount}</div>
          </div>
          <span class="kpi-emoji">${safetyAlertCount + lowBottleCount > 0 ? "🚨" : "🛡"}</span>
        </div>
      </div>

      <div class="section-header">
        <div class="nav-tabs">
          <button class="nav-tab ${this._fertSubTab === "reservoirs" ? "active" : ""}" data-fert-subtab="reservoirs">🛢 Reservoirs &amp; Dosing (${reservoirs.length})</button>
          <button class="nav-tab ${this._fertSubTab === "schedules" ? "active" : ""}" data-fert-subtab="schedules">⏱ Plant Schedules (${schedules.length})</button>
          <button class="nav-tab ${this._fertSubTab === "history" ? "active" : ""}" data-fert-subtab="history">📜 Run History (${dosingRuns.length + fertEvents.length})</button>
        </div>
        ${headerAction}
      </div>
      ${bodyHtml}
    `;
  }

  _renderBreeding() {
    const crosses = this._state.breeding_crosses || [];
    const hunts = this._state.pheno_hunts || [];
    const pollen = this._state.pollen_batches || [];
    const seeds = this._state.seed_batches || [];

    const headerAction =
      this._breedingSubTab === "pollen"
        ? `<button class="btn btn-primary" id="btn-add-pollen">+ Store Pollen</button>`
        : this._breedingSubTab === "phenos"
        ? `<button class="btn btn-primary" id="btn-add-pheno-hunt">+ New Pheno Hunt</button>`
        : this._breedingSubTab === "seeds"
        ? `<button class="btn" data-breeding-subtab="crosses">🧬 Harvest from Crosses</button>`
        : `<button class="btn btn-primary" id="btn-add-cross">+ New Cross</button>`;

    let bodyHtml = "";
    if (this._breedingSubTab === "crosses") {
      bodyHtml = crosses.length
        ? `<div class="grid-cards">${crosses
            .map((c) => {
              const statusCls =
                c.status === "harvested"
                  ? "badge-ok"
                  : c.status === "failed"
                  ? "badge-danger"
                  : c.status === "planned"
                  ? "badge-muted"
                  : "badge-info";
              const matLabel =
                c.status === "harvested"
                  ? `Harvested ${formatDate(c.seed_harvested_at)}`
                  : c.days_to_maturity !== null && c.days_to_maturity !== undefined
                  ? c.days_to_maturity <= 0
                    ? "Mature / Ready!"
                    : `In ${c.days_to_maturity}d (${formatDate(c.expected_maturity_date)})`
                  : formatDate(c.expected_maturity_date);

              return `
                <div class="card">
                  <div class="card-body">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                      <div>
                        <h3 class="plant-title" style="margin:0;">🧬 ${escapeHtml(c.name)}</h3>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                          <span class="badge badge-info">${escapeHtml(c.generation)}</span>
                          <span class="badge ${statusCls}">${escapeHtml(c.status)}</span>
                          ${c.minted_seed_batch ? `<span class="badge badge-ok">🌰 ${c.seed_count ?? c.minted_seed_batch.seed_count} seeds</span>` : ""}
                        </div>
                      </div>
                      <div style="display:flex;gap:6px;">
                        <button class="btn btn-sm" data-edit-cross="${escapeHtml(c.id)}" title="Edit cross">✏️</button>
                        <button class="btn btn-sm btn-danger" data-delete-cross="${escapeHtml(c.id)}" title="Delete cross">🗑</button>
                      </div>
                    </div>

                    <div class="log-chips" style="margin-top:12px;">
                      <span class="log-chip">♀️ <strong>${escapeHtml(c.mother_display)}</strong></span>
                      <span class="log-chip">×</span>
                      <span class="log-chip">♂️ <strong>${escapeHtml(c.father_display)}</strong></span>
                    </div>

                    <div class="stat-chips" style="margin-top:10px;">
                      <div class="stat-chip">
                        <div class="stat-chip-label">Pollinated</div>
                        <div class="stat-chip-val">${formatDate(c.pollination_date)}</div>
                      </div>
                      <div class="stat-chip">
                        <div class="stat-chip-label">Scope</div>
                        <div class="stat-chip-val">${escapeHtml((c.pollination_scope || "branch").replace("_", " "))}</div>
                      </div>
                      <div class="stat-chip">
                        <div class="stat-chip-label">Maturity</div>
                        <div class="stat-chip-val" style="font-size:12px;">${escapeHtml(matLabel)}</div>
                      </div>
                    </div>

                    ${c.branch_tag ? `<div style="font-size:12px;color:var(--igro-text-muted);margin-top:8px;">🏷 Tag: ${escapeHtml(c.branch_tag)}</div>` : ""}
                    ${c.goals ? `<div style="font-size:12px;color:var(--igro-text-muted);margin-top:4px;">🎯 ${escapeHtml(c.goals)}</div>` : ""}
                    ${c.notes ? `<p class="log-notes">${escapeHtml(c.notes)}</p>` : ""}

                    <div style="margin-top:14px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                      <button class="btn btn-sm" data-view-pedigree="${escapeHtml(c.id)}">🌳 Pedigree Tree</button>
                      <button class="btn btn-sm btn-primary" data-harvest-seeds="${escapeHtml(c.id)}">🌰 ${c.minted_seed_batch ? "Update Seeds" : "Harvest & Mint Seeds"}</button>
                    </div>
                  </div>
                </div>
              `;
            })
            .join("")}</div>`
        : `<div class="empty-state">
            <div class="empty-state-emoji">🧬</div>
            <h3>No breeding crosses yet</h3>
            <p>Track F1/F2/S1/BX1 crosses linking Mother × Pollen Donor, estimate 6-week seed maturity, view multi-generation pedigree trees, and mint harvested seeds straight to your Seedbank.</p>
            <button class="btn btn-primary" id="btn-empty-cross">+ Create First Cross</button>
          </div>`;
    } else if (this._breedingSubTab === "phenos") {
      if (!hunts.length) {
        bodyHtml = `<div class="empty-state">
          <div class="empty-state-emoji">🔍</div>
          <h3>No pheno hunts yet</h3>
          <p>Group sibling plants from a cross or seed pack and compare vigor, stretch, resin, terpene profiles, flowering time, and yield side by side to select keepers &amp; breeders.</p>
          <button class="btn btn-primary" id="btn-empty-pheno-hunt">+ Start First Pheno Hunt</button>
        </div>`;
      } else {
        const activeHunt =
          hunts.find((h) => h.id === this._selectedPhenoHuntId) || hunts[0];
        this._selectedPhenoHuntId = activeHunt.id;
        const scores = activeHunt.scores || [];

        bodyHtml = `
          <div class="filter-bar" style="justify-content:space-between;align-items:center;">
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <select class="select" id="select-pheno-hunt" style="min-width:240px;">
                ${hunts
                  .map(
                    (h) =>
                      `<option value="${escapeHtml(h.id)}" ${h.id === activeHunt.id ? "selected" : ""}>🔍 ${escapeHtml(h.name)} (${h.plant_count} phenos)</option>`
                  )
                  .join("")}
              </select>
              <button class="btn btn-sm" data-edit-pheno-hunt="${escapeHtml(activeHunt.id)}">✏️ Edit Hunt</button>
              <button class="btn btn-sm btn-danger" data-delete-pheno-hunt="${escapeHtml(activeHunt.id)}">🗑</button>
            </div>
            <button class="btn btn-sm btn-primary" data-add-pheno-score="${escapeHtml(activeHunt.id)}">+ Score Sibling Plant</button>
          </div>

          <div class="card" style="margin-bottom:14px;">
            <div class="card-body" style="padding:12px 16px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                <div>
                  <strong>${escapeHtml(activeHunt.name)}</strong>
                  <span style="color:var(--igro-text-muted);font-size:12px;margin-left:8px;">
                    ${escapeHtml([activeHunt.strain, activeHunt.breeder, activeHunt.breeding_cross_name ? `Cross: ${activeHunt.breeding_cross_name}` : ""].filter(Boolean).join(" · "))}
                  </span>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <span class="badge badge-ok">🏆 ${activeHunt.keeper_count} Keepers</span>
                  <span class="badge badge-warn">🧬 ${activeHunt.breeder_count} Breeders</span>
                  <span class="badge badge-danger">❌ ${activeHunt.cull_count} Culls</span>
                </div>
              </div>
              ${activeHunt.selection_goals ? `<div style="font-size:12px;color:var(--igro-text-muted);margin-top:6px;">🎯 Goals: ${escapeHtml(activeHunt.selection_goals)}</div>` : ""}
            </div>
          </div>

          ${
            scores.length
              ? `
            <div class="pheno-table-wrap">
              <table class="pheno-table">
                <thead>
                  <tr>
                    <th>Pheno / Plant</th>
                    <th>Status</th>
                    <th>Overall</th>
                    <th>Vigor</th>
                    <th>Stretch</th>
                    <th>Internode</th>
                    <th>Resin</th>
                    <th>Resist</th>
                    <th>Aroma / Terps</th>
                    <th>Flower</th>
                    <th>Yield</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${scores
                    .map((sc) => {
                      const sm = PHENO_STATUS_META[sc.status] || PHENO_STATUS_META.evaluating;
                      return `
                        <tr>
                          <td>
                            <div style="font-weight:700;">${escapeHtml(sc.pheno_code || "")} ${escapeHtml(sc.plant_name)}</div>
                            ${sc.plant_stage ? `<div style="font-size:11px;color:var(--igro-text-muted);">${escapeHtml(STAGE_META[sc.plant_stage]?.label || sc.plant_stage)}</div>` : ""}
                          </td>
                          <td><span class="badge ${sm.cls}">${sm.icon} ${sm.label}</span></td>
                          <td><strong>${sc.overall_score !== null && sc.overall_score !== undefined ? `${sc.overall_score}/5` : "—"}</strong></td>
                          <td>${sc.vigor ? `${sc.vigor}/5` : "—"}</td>
                          <td>${sc.stretch_factor ? `${sc.stretch_factor}x` : "—"}</td>
                          <td>${sc.internode_spacing ? escapeHtml(sc.internode_spacing) : "—"}</td>
                          <td>${sc.resin_density ? `${sc.resin_density}/5` : "—"}</td>
                          <td>${sc.pest_mold_resistance ? `${sc.pest_mold_resistance}/5` : "—"}</td>
                          <td style="white-space:normal;min-width:140px;">
                            ${sc.aroma_score ? `<strong>${sc.aroma_score}/5</strong> ` : ""}${escapeHtml(sc.terpene_notes || "—")}
                          </td>
                          <td>${sc.flower_days ? `${sc.flower_days}d` : "—"}</td>
                          <td>${sc.effective_yield_g !== null && sc.effective_yield_g !== undefined ? `${sc.effective_yield_g}g` : "—"}</td>
                          <td>
                            <div style="display:flex;gap:4px;">
                              <button class="btn btn-sm btn-icon" data-edit-pheno-score="${escapeHtml(sc.id)}" data-hunt-id="${escapeHtml(activeHunt.id)}" title="Edit score">✏️</button>
                              <button class="btn btn-sm btn-icon btn-danger" data-delete-pheno-score="${escapeHtml(sc.id)}" title="Remove from hunt">✕</button>
                            </div>
                          </td>
                        </tr>
                      `;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>
          `
              : `<div class="empty-state">
                  <p>No sibling plants scored in <strong>${escapeHtml(activeHunt.name)}</strong> yet. Click <strong>+ Score Sibling Plant</strong> above to start comparing phenotypes!</p>
                </div>`
          }
        `;
      }
    } else if (this._breedingSubTab === "pollen") {
      bodyHtml = pollen.length
        ? `<div class="grid-cards">${pollen
            .map((pb) => {
              const dm = POLLEN_DONOR_META[pb.donor_type] || POLLEN_DONOR_META.other;
              const viabCls =
                pb.viability === "high"
                  ? "badge-ok"
                  : pb.viability === "medium"
                  ? "badge-warn"
                  : pb.viability === "low"
                  ? "badge-danger"
                  : "badge-muted";
              return `
                <div class="card">
                  <div class="card-body">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                      <div>
                        <h3 class="plant-title" style="margin:0;">🌼 ${escapeHtml(pb.name)}</h3>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                          <span class="badge ${dm.cls}">${dm.icon} ${dm.label}</span>
                          <span class="badge ${viabCls}">Viability: ${escapeHtml(formatOptionLabel(pb.viability || "high"))}</span>
                        </div>
                      </div>
                      <div style="display:flex;gap:6px;">
                        <button class="btn btn-sm" data-edit-pollen="${escapeHtml(pb.id)}">✏️</button>
                        <button class="btn btn-sm btn-danger" data-delete-pollen="${escapeHtml(pb.id)}">🗑</button>
                      </div>
                    </div>
                    <div class="meta-row" style="margin-top:12px;">
                      ${pb.donor_plant_name ? `<span>🪴 ${escapeHtml(pb.donor_plant_name)}</span>` : ""}
                      ${pb.donor_strain ? `<span>🌱 ${escapeHtml(pb.donor_strain)}</span>` : ""}
                      <span>📅 ${formatDate(pb.collected_at)}</span>
                    </div>
                    ${
                      pb.storage_method || pb.storage_location
                        ? `<div class="log-chips">
                            ${pb.storage_method ? `<span class="log-chip">❄️ ${escapeHtml(pb.storage_method)}</span>` : ""}
                            ${pb.storage_location ? `<span class="log-chip">📍 ${escapeHtml(pb.storage_location)}</span>` : ""}
                          </div>`
                        : ""
                    }
                    ${pb.notes ? `<p class="log-notes">${escapeHtml(pb.notes)}</p>` : ""}
                  </div>
                </div>
              `;
            })
            .join("")}</div>`
        : `<div class="empty-state">
            <div class="empty-state-emoji">🌼</div>
            <h3>Pollen Vault is empty</h3>
            <p>Store male or STS/Colloidal Silver reversed pollen batches with collection dates, freezer locations, and viability status.</p>
            <button class="btn btn-primary" id="btn-empty-pollen">+ Store First Pollen Batch</button>
          </div>`;
    } else if (this._breedingSubTab === "seeds") {
      bodyHtml = seeds.length
        ? `<div class="grid-cards">${seeds
            .map(
              (sb) => `
            <div class="card">
              <div class="card-body">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                  <div>
                    <h3 class="plant-title" style="margin:0;">🌰 ${escapeHtml(sb.name)}</h3>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                      ${sb.generation ? `<span class="badge badge-info">${escapeHtml(sb.generation)}</span>` : ""}
                      <span class="badge ${sb.seed_type === "feminized" ? "badge-ok" : "badge-muted"}">${escapeHtml(sb.seed_type)}</span>
                      <span class="badge badge-warn">${sb.seed_count} seeds</span>
                    </div>
                  </div>
                    <div style="display:flex;gap:6px;">
                      <button class="btn btn-sm btn-primary" data-pop-seed-batch="${escapeHtml(sb.id)}" title="Pop seeds">🌱 Pop</button>
                      <button class="btn btn-sm" data-edit-seed-batch="${escapeHtml(sb.id)}" title="Edit pack">✏️</button>
                      <button class="btn btn-sm btn-danger" data-delete-seed-batch="${escapeHtml(sb.id)}">🗑</button>
                    </div>
                </div>
                ${sb.lineage_summary ? `<div style="font-size:13px;font-weight:600;margin-top:10px;">🧬 ${escapeHtml(sb.lineage_summary)}</div>` : ""}
                <div class="meta-row" style="margin-top:8px;margin-bottom:0;">
                  ${sb.breeder ? `<span>🏷 ${escapeHtml(sb.breeder)}</span>` : ""}
                  ${sb.harvested_at ? `<span>📅 ${formatDate(sb.harvested_at)}</span>` : ""}
                  ${sb.storage_location ? `<span>📍 ${escapeHtml(sb.storage_location)}</span>` : ""}
                </div>
                ${sb.notes ? `<p class="log-notes">${escapeHtml(sb.notes)}</p>` : ""}
              </div>
            </div>
          `
            )
            .join("")}</div>`
        : `<div class="empty-state">
            <div class="empty-state-emoji">🌰</div>
            <h3>No minted seed batches yet</h3>
            <p>Harvest mature seeds from any Breeding Cross to automatically mint a Seedbank batch with full pedigree lineage.</p>
          </div>`;
    }

    return `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Breeding Crosses</div>
            <div class="kpi-value">${crosses.length}</div>
          </div>
          <span class="kpi-emoji">🧬</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Pheno Hunts</div>
            <div class="kpi-value">${hunts.length}</div>
          </div>
          <span class="kpi-emoji">🔍</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Pollen Vault</div>
            <div class="kpi-value">${pollen.length}</div>
          </div>
          <span class="kpi-emoji">🌼</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Minted Seed Batches</div>
            <div class="kpi-value">${seeds.length}</div>
          </div>
          <span class="kpi-emoji">🌰</span>
        </div>
      </div>

      <div class="section-header">
        <div class="nav-tabs">
          <button class="nav-tab ${this._breedingSubTab === "crosses" ? "active" : ""}" data-breeding-subtab="crosses">🧬 Crosses (${crosses.length})</button>
          <button class="nav-tab ${this._breedingSubTab === "phenos" ? "active" : ""}" data-breeding-subtab="phenos">🔍 Pheno Hunts (${hunts.length})</button>
          <button class="nav-tab ${this._breedingSubTab === "pollen" ? "active" : ""}" data-breeding-subtab="pollen">🌼 Pollen Vault (${pollen.length})</button>
          <button class="nav-tab ${this._breedingSubTab === "seeds" ? "active" : ""}" data-breeding-subtab="seeds">🌰 Minted Seeds (${seeds.length})</button>
        </div>
        ${headerAction}
      </div>
      ${bodyHtml}
    `;
  }

  _renderLineageNode(node) {
    const childrenHtml = (node.children || []).length
      ? `<div class="lineage-children">${node.children.map((ch) => this._renderLineageNode(ch)).join("")}</div>`
      : "";

    if (node.node_type === "seed_batch") {
      const typeMeta = SEED_TYPE_META[node.seed_type] || { label: node.seed_type || "Seed", icon: "🌰", cls: "badge-muted" };
      return `
        <div class="lineage-node">
          <div class="lineage-node-card is-seed">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>🌰 ${escapeHtml(node.name)}</strong>
              ${node.breeder ? `<span style="font-size:12px;color:var(--igro-text-muted);">${escapeHtml(node.breeder)}</span>` : ""}
              ${node.generation ? `<span class="badge badge-info">${escapeHtml(node.generation)}</span>` : ""}
              <span class="badge ${typeMeta.cls}">${typeMeta.icon} ${escapeHtml(typeMeta.label)}</span>
              ${node.germination_rate_pct !== null && node.germination_rate_pct !== undefined ? `<span class="badge badge-ok">🌱 ${node.germination_rate_pct}% germ</span>` : ""}
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="badge badge-muted">${node.seed_count ?? 0}${node.pack_size ? ` / ${node.pack_size}` : ""} seeds left</span>
              <button class="btn btn-sm btn-primary" data-pop-seed-batch="${escapeHtml(node.id)}">🌱 Pop</button>
            </div>
          </div>
          ${childrenHtml}
        </div>
      `;
    }

    const isMother = Boolean(node.is_mother || (node.clone_count || 0) > 0);
    const cardCls = isMother ? "is-mother" : node.clone_generation ? "is-clone" : "";
    const genBadge = node.clone_generation
      ? `<span class="badge badge-ok">🌿 G${node.clone_generation}</span>`
      : `<span class="badge badge-muted">🪴 From Seed</span>`;
    const rootBadge =
      node.clone_rooted === 1 || node.clone_rooted === true
        ? `<span class="badge badge-ok">✅${node.rooting_days !== null && node.rooting_days !== undefined ? ` ${node.rooting_days}d` : ""}</span>`
        : node.clone_rooted === 0 || node.clone_rooted === false
        ? `<span class="badge badge-danger">❌ Failed</span>`
        : node.clone_generation
        ? `<span class="badge badge-warn">⏳ Dome</span>`
        : "";

    return `
      <div class="lineage-node">
        <div class="lineage-node-card clickable ${cardCls}" data-open-plant="${escapeHtml(node.id)}">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>${isMother ? "👑 " : ""}${escapeHtml(node.name)}</strong>
            ${stageBadgeHtml(node.stage)}
            ${genBadge}
            ${rootBadge}
            ${node.dry_weight_g !== null && node.dry_weight_g !== undefined ? `<span class="badge badge-info">🌾 ${node.dry_weight_g} g</span>` : ""}
            ${node.is_keeper ? `<span class="badge badge-warn">🏆 Keeper</span>` : ""}
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${
              node.clone_count > 0
                ? `<span style="font-size:12px;color:var(--igro-text-muted);">${node.clone_count} cut${node.clone_count === 1 ? "" : "s"}${node.clone_strike_rate_pct !== null && node.clone_strike_rate_pct !== undefined ? ` · ${node.clone_strike_rate_pct}% strike` : ""}${node.avg_rooting_days !== null && node.avg_rooting_days !== undefined ? ` · ${node.avg_rooting_days}d avg` : ""}</span>`
                : ""
            }
            <button class="btn btn-sm" data-take-clones="${escapeHtml(node.id)}" title="Take clones from this plant">🌿 Clone</button>
          </div>
        </div>
        ${childrenHtml}
      </div>
    `;
  }

  _renderVault() {
    const s = this._state.summary || {};
    const allSeeds = this._state.seed_batches || [];
    const trees = this._state.clone_lineage_trees || [];
    const allBreeders = this._state.breeders || [];
    const allStrains = this._state.strains || [];
    const f = this._filters;

    const totalSeedsRemaining =
      s.total_seeds_remaining ??
      allSeeds.reduce((acc, b) => acc + (Number(b.seed_count) || 0), 0);
    const totalAtt = allSeeds.reduce((acc, b) => acc + (Number(b.germinated_attempted) || 0), 0);
    const totalSucc = allSeeds.reduce((acc, b) => acc + (Number(b.germinated_succeeded) || 0), 0);
    const overallGermPct = totalAtt > 0 ? Math.round((totalSucc / totalAtt) * 1000) / 10 : null;
    const motherCount =
      s.mother_plants ?? (this._state.plants || []).filter((p) => p.is_mother).length;

    let bodyHtml = "";
    if (this._vaultSubTab === "seedbank") {
      const filtered = allSeeds.filter((sb) => {
        if (f.vaultSeedType && sb.seed_type !== f.vaultSeedType) return false;
        if (f.vaultInStockOnly && (sb.seed_count || 0) <= 0) return false;
        if (f.vaultSearch) {
          const q = f.vaultSearch.toLowerCase();
          const hay = `${sb.name || ""} ${sb.breeder || ""} ${sb.lineage_summary || ""} ${sb.storage_location || ""} ${sb.notes || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      bodyHtml = `
        <div class="filter-bar">
          <input class="input" id="filter-vault-search" placeholder="Search strain, breeder, lineage, fridge..." value="${escapeHtml(f.vaultSearch)}" style="min-width:230px;" />
          <select class="select" id="filter-vault-type">
            <option value="">All Seed Types</option>
            ${Object.entries(SEED_TYPE_META).map(([k, m]) => `<option value="${k}" ${f.vaultSeedType === k ? "selected" : ""}>${m.icon} ${m.label}</option>`).join("")}
          </select>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;cursor:pointer;">
            <input type="checkbox" id="filter-vault-instock" ${f.vaultInStockOnly ? "checked" : ""} />
            <span>In Stock Only</span>
          </label>
        </div>

        ${
          filtered.length
            ? `<div class="grid-cards">${filtered
                .map((sb) => {
                  const typeMeta = SEED_TYPE_META[sb.seed_type] || { label: sb.seed_type || "regular", icon: "🌰", cls: "badge-muted" };
                  const packSize = Math.max(sb.pack_size || sb.seed_count || 1, sb.seed_count || 0, 1);
                  const pct = Math.min(100, Math.round(((sb.seed_count || 0) / packSize) * 100));
                  const stockBadge = sb.is_out_of_stock
                    ? `<span class="badge badge-danger">Empty</span>`
                    : sb.is_low_stock
                    ? `<span class="badge badge-warn">Low Stock</span>`
                    : `<span class="badge badge-ok">In Stock</span>`;
                  const fillCls = sb.is_out_of_stock ? "empty" : sb.is_low_stock ? "low" : "";

                  return `
                    <div class="card">
                      <div class="card-body">
                        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                          <div>
                            <h3 class="plant-title" style="margin:0;">🌰 ${escapeHtml(sb.name)}</h3>
                            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                              ${stockBadge}
                              <span class="badge ${typeMeta.cls}">${typeMeta.icon} ${escapeHtml(typeMeta.label)}</span>
                              ${sb.generation ? `<span class="badge badge-info">${escapeHtml(sb.generation)}</span>` : ""}
                              ${sb.expected_flower_days ? `<span class="badge badge-muted">🌸 ~${sb.expected_flower_days}d</span>` : ""}
                            </div>
                          </div>
                          <div style="display:flex;gap:4px;">
                            <button class="btn btn-sm" data-edit-seed-batch="${escapeHtml(sb.id)}" title="Edit pack">✏️</button>
                            <button class="btn btn-sm btn-danger" data-delete-seed-batch="${escapeHtml(sb.id)}" title="Delete pack">🗑</button>
                          </div>
                        </div>

                        <div style="margin-top:12px;">
                          <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px;">
                            <span><strong>${sb.seed_count ?? 0}</strong>${sb.pack_size ? ` / ${sb.pack_size}` : ""} seeds left</span>
                            ${
                              sb.germination_rate_pct !== null && sb.germination_rate_pct !== undefined
                                ? `<span style="color:var(--igro-accent);font-weight:700;">🌱 ${sb.germination_rate_pct}% germ (${sb.germinated_succeeded}/${sb.germinated_attempted})</span>`
                                : `<span style="color:var(--igro-text-muted);">No germ runs yet</span>`
                            }
                          </div>
                          <div class="stock-bar"><div class="stock-fill ${fillCls}" style="width:${pct}%;"></div></div>
                        </div>

                        ${sb.lineage_summary ? `<div style="font-size:12px;font-weight:600;margin-top:10px;">🧬 ${escapeHtml(sb.lineage_summary)}</div>` : ""}
                        <div class="meta-row" style="margin-top:8px;margin-bottom:0;">
                          ${sb.breeder ? `<span>🏷 ${escapeHtml(sb.breeder)}</span>` : ""}
                          ${sb.storage_location ? `<span>📍 ${escapeHtml(sb.storage_location)}</span>` : ""}
                          ${sb.purchased_at ? `<span>📅 ${formatDate(sb.purchased_at)}</span>` : ""}
                          ${sb.popped_plant_count ? `<span>🪴 ${sb.popped_plant_count} plant${sb.popped_plant_count === 1 ? "" : "s"} popped</span>` : ""}
                        </div>
                        ${sb.notes ? `<p class="log-notes">${escapeHtml(sb.notes)}</p>` : ""}

                        <div style="margin-top:14px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                          <button class="btn btn-sm btn-primary" data-pop-seed-batch="${escapeHtml(sb.id)}">🌱 Pop Seeds</button>
                          ${
                            (sb.linked_plant_ids || []).length
                              ? `<button class="btn btn-sm" data-open-plant="${escapeHtml(sb.linked_plant_ids[0])}">🪴 View Plant →</button>`
                              : ""
                          }
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join("")}</div>`
            : `<div class="empty-state">
                <div class="empty-state-emoji">🌰</div>
                <h3>${allSeeds.length ? "No matching seed packs" : "Your Seedbank Vault is empty"}</h3>
                <p>Catalog your seed packs with breeder, seed type, stock count, fridge location, and germination success rates—then pop seeds straight into active Plant cards.</p>
                <button class="btn btn-primary" id="btn-empty-seed-batch">+ Add First Seed Pack</button>
              </div>`
        }
      `;
    } else if (this._vaultSubTab === "catalogue") {
      const cq = (f.catalogueSearch || "").trim().toLowerCase();
      const filteredStrains = cq
        ? allStrains.filter((st) =>
            `${st.name || ""} ${st.breeder_name || ""} ${st.lineage || ""} ${st.plant_type || ""} ${st.notes || ""}`
              .toLowerCase()
              .includes(cq)
          )
        : allStrains;
      const filteredBreeders = cq
        ? allBreeders.filter((b) =>
            `${b.name || ""} ${b.website || ""} ${b.notes || ""}`
              .toLowerCase()
              .includes(cq)
          )
        : allBreeders;

      bodyHtml = `
        <div class="filter-bar">
          <input class="input" id="filter-catalogue-search" placeholder="Search strains, breeders, lineage..." value="${escapeHtml(f.catalogueSearch || "")}" style="min-width:240px;" />
          <div style="display:flex;gap:8px;margin-left:auto;flex-wrap:wrap;">
            <button class="btn" id="btn-add-breeder">+ Add Breeder</button>
            <button class="btn btn-primary" id="btn-add-strain">+ Add Strain</button>
          </div>
        </div>

        <div class="section-header" style="margin-top:6px;">
          <h3 class="section-title" style="font-size:15px;">🌿 Strains (${filteredStrains.length})</h3>
        </div>
        ${
          filteredStrains.length
            ? `<div class="grid-cards">${filteredStrains
                .map(
                  (st) => `
              <div class="card">
                <div class="card-body">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                    <div>
                      <h4 class="plant-title" style="margin:0;">🌿 ${escapeHtml(st.name)}</h4>
                      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                        ${st.breeder_name ? `<span class="badge badge-info">🏷 ${escapeHtml(st.breeder_name)}</span>` : ""}
                        <span class="badge badge-muted">${escapeHtml(formatOptionLabel(st.plant_type || "photoperiod"))}</span>
                        ${st.expected_flower_days ? `<span class="badge badge-muted">🌸 ~${st.expected_flower_days}d</span>` : ""}
                        ${st.plant_count ? `<span class="badge badge-ok">🪴 ${st.plant_count} grown</span>` : ""}
                      </div>
                    </div>
                    <div style="display:flex;gap:4px;">
                      <button class="btn btn-sm" data-edit-strain="${escapeHtml(st.id)}" title="Edit strain">✏️</button>
                      <button class="btn btn-sm btn-danger" data-delete-strain="${escapeHtml(st.id)}" title="Delete strain">🗑</button>
                    </div>
                  </div>
                  ${st.lineage ? `<div style="font-size:12px;margin-top:8px;color:var(--igro-text-muted);">🧬 ${escapeHtml(st.lineage)}</div>` : ""}
                  ${st.notes ? `<p class="log-notes">${escapeHtml(st.notes)}</p>` : ""}
                </div>
              </div>
            `
                )
                .join("")}</div>`
            : `<div class="empty-state"><p>No matching strains in your catalogue.</p></div>`
        }

        <div class="section-header" style="margin-top:20px;">
          <h3 class="section-title" style="font-size:15px;">🏷 Breeders (${filteredBreeders.length})</h3>
        </div>
        ${
          filteredBreeders.length
            ? `<div class="grid-cards">${filteredBreeders
                .map(
                  (b) => `
              <div class="card">
                <div class="card-body">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                    <div>
                      <h4 class="plant-title" style="margin:0;">🏷 ${escapeHtml(b.name)}</h4>
                      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                        <span class="badge badge-muted">🌿 ${b.strain_count || 0} strain${b.strain_count === 1 ? "" : "s"}</span>
                      </div>
                    </div>
                    <div style="display:flex;gap:4px;">
                      <button class="btn btn-sm" data-edit-breeder="${escapeHtml(b.id)}" title="Edit breeder">✏️</button>
                      <button class="btn btn-sm btn-danger" data-delete-breeder="${escapeHtml(b.id)}" title="Delete breeder">🗑</button>
                    </div>
                  </div>
                  ${b.website ? `<div style="font-size:12px;margin-top:6px;color:var(--igro-text-muted);word-break:break-all;">🔗 ${escapeHtml(b.website)}</div>` : ""}
                  ${b.notes ? `<p class="log-notes">${escapeHtml(b.notes)}</p>` : ""}
                </div>
              </div>
            `
                )
                .join("")}</div>`
            : `<div class="empty-state"><p>No matching breeders in your catalogue.</p></div>`
        }
      `;
    } else {
      bodyHtml = trees.length
        ? `
          <div style="font-size:12px;color:var(--igro-text-muted);margin-bottom:12px;">
            Interactive lineage tree connecting <strong>🌰 Seed Packs → 🪴 Seed Plants / 👑 Mothers → 🌿 G1 → 🌿 G2 Clones</strong>. Click any plant node to inspect its grow log, harvest, or take fresh cuts.
          </div>
          <div class="lineage-tree-wrap">
            ${trees.map((t) => `<div class="lineage-tree">${this._renderLineageNode(t)}</div>`).join("")}
          </div>
        `
        : `<div class="empty-state">
            <div class="empty-state-emoji">🌳</div>
            <h3>No clone lineage trees yet</h3>
            <p>Pop seeds from your Vault or click <strong>🌿 Take Clones</strong> on any Plant Detail page to build multi-generation Mother → G1 → G2 clone trees with rooting strike rates.</p>
            <button class="btn btn-primary" data-tab="plants">🪴 Browse Plants</button>
          </div>`;
    }

    return `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Seed Packs</div>
            <div class="kpi-value">${allSeeds.length}</div>
          </div>
          <span class="kpi-emoji">🌰</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Seeds Remaining</div>
            <div class="kpi-value">${totalSeedsRemaining}</div>
          </div>
          <span class="kpi-emoji">🫘</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Avg Germination</div>
            <div class="kpi-value">${overallGermPct !== null ? `${overallGermPct}%` : "—"}</div>
          </div>
          <span class="kpi-emoji">🌱</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Mother Plants</div>
            <div class="kpi-value">${motherCount}</div>
          </div>
          <span class="kpi-emoji">👑</span>
        </div>
      </div>

      <div class="section-header">
        <div class="nav-tabs">
          <button class="nav-tab ${this._vaultSubTab === "seedbank" ? "active" : ""}" data-vault-subtab="seedbank">🌰 Seedbank Inventory (${allSeeds.length})</button>
          <button class="nav-tab ${this._vaultSubTab === "lineage" ? "active" : ""}" data-vault-subtab="lineage">🌳 Clone Lineage Tree (${trees.length})</button>
          <button class="nav-tab ${this._vaultSubTab === "catalogue" ? "active" : ""}" data-vault-subtab="catalogue">📚 Strains &amp; Breeders (${allStrains.length})</button>
        </div>
        ${
          this._vaultSubTab === "catalogue"
            ? `<button class="btn btn-primary" id="btn-add-strain-hdr">+ Add Strain</button>`
            : `<button class="btn btn-primary" id="btn-add-seed-batch">+ Add Seed Pack</button>`
        }
      </div>
      ${bodyHtml}
    `;
  }

  _renderArchive() {
    const s = this._state.summary || {};
    const cycles = this._state.grow_cycles || [];
    const expenses = this._state.grow_expenses || [];
    const f = this._filters;
    const totalDryG = s.total_dry_yield_g || 0;
    const totalDryOz = (totalDryG / 28.349523125).toFixed(2);
    const defaultCur =
      this._state.meta?.currency === "GBP"
        ? "£"
        : this._state.meta?.currency === "EUR"
        ? "€"
        : "$";

    let harvests = [...(this._state.harvests || [])];
    if (f.archiveCycle) {
      harvests = harvests.filter((h) => h.grow_cycle_id === f.archiveCycle);
    }
    if (f.archiveKeepersOnly) {
      harvests = harvests.filter((h) => h.is_keeper);
    }
    if (f.archiveSearch) {
      const q = f.archiveSearch.toLowerCase();
      harvests = harvests.filter((h) =>
        `${h.plant_name || ""} ${h.strain || ""} ${h.breeder || ""} ${h.aroma_notes || ""} ${h.effect_notes || ""}`
          .toLowerCase()
          .includes(q)
      );
    }
    if (f.archiveSort === "yield") {
      harvests.sort((a, b) => (b.dry_weight_g || 0) - (a.dry_weight_g || 0));
    } else if (f.archiveSort === "rating") {
      harvests.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    } else if (f.archiveSort === "cost") {
      harvests.sort(
        (a, b) =>
          (a.energy_cost?.cost_per_gram ?? 999999) -
          (b.energy_cost?.cost_per_gram ?? 999999)
      );
    }

    return `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Harvested Plants</div>
            <div class="kpi-value">${s.total_harvests ?? harvests.length}</div>
          </div>
          <span class="kpi-emoji">🌾</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Total Dry Yield</div>
            <div class="kpi-value">${totalDryG}g <span style="font-size:14px;color:var(--igro-text-muted);font-weight:500;">(${totalDryOz} oz)</span></div>
          </div>
          <span class="kpi-emoji">⚖️</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Total Energy</div>
            <div class="kpi-value">${s.total_energy_kwh ?? 0} <span style="font-size:14px;color:var(--igro-text-muted);font-weight:500;">kWh</span></div>
          </div>
          <span class="kpi-emoji">⚡</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Total Grow Cost</div>
            <div class="kpi-value">${escapeHtml(defaultCur)}${Number(s.total_grow_cost || 0).toFixed(2)}</div>
          </div>
          <span class="kpi-emoji">💵</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Avg Cost / Gram</div>
            <div class="kpi-value">${s.avg_cost_per_gram !== null && s.avg_cost_per_gram !== undefined ? `${escapeHtml(defaultCur)}${Number(s.avg_cost_per_gram).toFixed(2)}` : "—"}</div>
          </div>
          <span class="kpi-emoji">🏷</span>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Keeper Phenos</div>
            <div class="kpi-value">${s.keeper_count ?? 0}</div>
          </div>
          <span class="kpi-emoji">🏆</span>
        </div>
      </div>

      <div class="section-header">
        <h2 class="section-title">🗓 Grow Cycles (${cycles.length})</h2>
        <button class="btn btn-sm btn-primary" id="btn-add-cycle">+ New Grow Cycle</button>
      </div>
      ${
        cycles.length
          ? `<div class="grid-cards" style="margin-bottom:22px;">${cycles
              .map((c) => {
                const ec = c.energy_cost || {};
                return `
              <div class="card">
                <div class="card-body">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                    <div>
                      <h3 class="plant-title" style="margin:0;">🗓 ${escapeHtml(c.name)}</h3>
                      <div class="plant-subtitle" style="margin:3px 0 0;">
                        ${formatDate(c.started_at)}${c.ended_at ? ` → ${formatDate(c.ended_at)}` : " · Ongoing"}
                      </div>
                    </div>
                    <div style="display:flex;gap:6px;align-items:center;">
                      <span class="badge ${c.status === "active" ? "badge-ok" : "badge-muted"}">${escapeHtml(c.status)}</span>
                      <button class="btn btn-sm" data-edit-cycle="${escapeHtml(c.id)}">✏️</button>
                      <button class="btn btn-sm btn-danger" data-delete-cycle="${escapeHtml(c.id)}">🗑</button>
                    </div>
                  </div>
                  <div class="stat-chips" style="margin-top:12px;">
                    <div class="stat-chip">
                      <div class="stat-chip-label">Plants</div>
                      <div class="stat-chip-val">${c.plant_count ?? 0}</div>
                    </div>
                    <div class="stat-chip">
                      <div class="stat-chip-label">Dry Yield</div>
                      <div class="stat-chip-val">${c.total_dry_yield_g ?? 0}g</div>
                    </div>
                    <div class="stat-chip">
                      <div class="stat-chip-label">Cost / kWh</div>
                      <div class="stat-chip-val" style="font-size:12px;">${ec.total_cost > 0 || ec.total_kwh > 0 ? `${escapeHtml(defaultCur)}${Number(ec.total_cost || 0).toFixed(2)} · ${ec.total_kwh || 0}kWh` : "—"}</div>
                    </div>
                  </div>
                  ${ec.cost_per_gram !== null && ec.cost_per_gram !== undefined ? `<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;"><span class="badge badge-ok">🏷 ${escapeHtml(defaultCur)}${Number(ec.cost_per_gram).toFixed(2)}/g</span>${ec.grams_per_kwh !== null && ec.grams_per_kwh !== undefined ? `<span class="badge badge-info">⚡ ${ec.grams_per_kwh} g/kWh</span>` : ""}</div>` : ""}
                  ${c.notes ? `<p class="log-notes">${escapeHtml(c.notes)}</p>` : ""}
                </div>
              </div>
            `;
              })
              .join("")}</div>`
          : `<div class="empty-state" style="padding:24px;margin-bottom:22px;">
              <p style="margin:0;">Group plants into named runs (e.g., <em>Winter 2026 Run</em>) with <strong>+ New Grow Cycle</strong>.</p>
            </div>`
      }

      <div class="section-header">
        <h2 class="section-title">💵 Consumables &amp; Grow Expenses (${expenses.length})</h2>
        <button class="btn btn-sm btn-primary" id="btn-add-expense">+ Log Expense</button>
      </div>
      ${
        expenses.length
          ? `<div class="timeline" style="margin-bottom:22px;">${expenses
              .map((ex) => {
                const cm = EXPENSE_CATEGORY_META[ex.category] || EXPENSE_CATEGORY_META.other;
                const scope = [
                  ex.grow_cycle_name ? `🗓 ${ex.grow_cycle_name}` : "",
                  ex.environment_name ? `⛺ ${ex.environment_name}` : "",
                  ex.plant_name ? `🪴 ${ex.plant_name}` : "",
                ]
                  .filter(Boolean)
                  .join(" · ");
                return `
                  <div class="log-item">
                    <div class="log-icon" style="background:var(--igro-accent-soft);">${cm.icon}</div>
                    <div class="log-body">
                      <div class="log-header">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                          <span class="log-title">${escapeHtml(ex.title)}</span>
                          <span class="badge ${cm.cls}">${escapeHtml(cm.label)}</span>
                          <span class="badge badge-ok">${escapeHtml(ex.currency || defaultCur)}${Number(ex.amount || 0).toFixed(2)}</span>
                        </div>
                        <div style="display:flex;align-items:center;gap:6px;">
                          <span class="log-time">${formatDate(ex.incurred_at)}</span>
                          <button class="btn btn-sm btn-icon" data-edit-expense="${escapeHtml(ex.id)}" title="Edit expense">✏️</button>
                          <button class="btn btn-sm btn-icon btn-danger" data-delete-expense="${escapeHtml(ex.id)}" title="Delete expense">🗑</button>
                        </div>
                      </div>
                      ${scope ? `<div style="font-size:12px;color:var(--igro-text-muted);margin-top:4px;">${escapeHtml(scope)}</div>` : ""}
                      ${ex.notes ? `<p class="log-notes">${escapeHtml(ex.notes)}</p>` : ""}
                    </div>
                  </div>
                `;
              })
              .join("")}</div>`
          : `<div class="empty-state" style="padding:20px;margin-bottom:22px;">
              <p style="margin:0;">Log seeds, substrate, nutrients, or equipment costs to automatically include them in per-plant and per-cycle <strong>Cost / Gram</strong>.</p>
            </div>`
      }

      <div class="section-header">
        <h2 class="section-title">🏆 Harvest Archive &amp; Strain Comparison (${harvests.length})</h2>
      </div>
      <div class="filter-bar">
        <input class="input" id="filter-archive-search" placeholder="Search strain, breeder, aroma, effects..." value="${escapeHtml(f.archiveSearch)}" style="min-width:230px;" />
        <select class="select" id="filter-archive-cycle">
          <option value="">All Grow Cycles</option>
          ${cycles.map((c) => `<option value="${escapeHtml(c.id)}" ${f.archiveCycle === c.id ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("")}
        </select>
        <select class="select" id="filter-archive-sort">
          <option value="newest" ${f.archiveSort === "newest" ? "selected" : ""}>Sort: Newest Harvest</option>
          <option value="yield" ${f.archiveSort === "yield" ? "selected" : ""}>Sort: Highest Dry Yield</option>
          <option value="rating" ${f.archiveSort === "rating" ? "selected" : ""}>Sort: Highest Rating</option>
          <option value="cost" ${f.archiveSort === "cost" ? "selected" : ""}>Sort: Lowest Cost / g</option>
        </select>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;cursor:pointer;">
          <input type="checkbox" id="filter-archive-keepers" ${f.archiveKeepersOnly ? "checked" : ""} />
          <span>🏆 Keepers Only</span>
        </label>
      </div>

      ${
        harvests.length
          ? `<div class="grid-cards">${harvests
              .map((h) => {
                const ec = h.energy_cost || {};
                const hCur = escapeHtml(ec.currency || defaultCur);
                return `
              <div class="card">
                <div class="plant-cover" style="height:130px;">
                  ${
                    h.cover_photo_url
                      ? `<img src="${escapeHtml(h.cover_photo_url)}" alt="${escapeHtml(h.plant_name || "Harvest")}" loading="lazy" />`
                      : `<span class="plant-cover-placeholder">🌾</span>`
                  }
                  <div class="plant-cover-overlay">
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      ${h.is_keeper ? `<span class="badge badge-ok" style="background:rgba(15,23,42,0.82);color:#4ade80;">🏆 Keeper</span>` : ""}
                      ${h.rating ? `<span class="plant-day-pill">${"★".repeat(h.rating)}</span>` : ""}
                    </div>
                    <span class="plant-day-pill">${formatDate(h.harvested_at)}</span>
                  </div>
                </div>
                <div class="card-body">
                  <h3 class="plant-title">${escapeHtml(h.plant_name || "Plant")}</h3>
                  <div class="plant-subtitle">
                    ${escapeHtml([h.strain, h.breeder, h.grow_cycle_name].filter(Boolean).join(" · ") || formatOptionLabel(h.medium || "soil"))}
                  </div>
                  <div class="stat-chips">
                    <div class="stat-chip">
                      <div class="stat-chip-label">Dry Yield</div>
                      <div class="stat-chip-val" style="color:var(--igro-accent);">${h.dry_weight_g !== null && h.dry_weight_g !== undefined ? `${h.dry_weight_g}g` : "—"}</div>
                    </div>
                    <div class="stat-chip">
                      <div class="stat-chip-label">Cost / g</div>
                      <div class="stat-chip-val">${ec.cost_per_gram !== null && ec.cost_per_gram !== undefined ? `${hCur}${Number(ec.cost_per_gram).toFixed(2)}` : "—"}</div>
                    </div>
                    <div class="stat-chip">
                      <div class="stat-chip-label">${ec.grams_per_kwh !== null && ec.grams_per_kwh !== undefined ? "g / kWh" : "g / Watt"}</div>
                      <div class="stat-chip-val">${ec.grams_per_kwh !== null && ec.grams_per_kwh !== undefined ? ec.grams_per_kwh : h.grams_per_watt !== null && h.grams_per_watt !== undefined ? h.grams_per_watt : "—"}</div>
                    </div>
                  </div>
                  ${
                    h.aroma_notes || h.effect_notes
                      ? `<div class="log-chips" style="margin-top:10px;">
                          ${h.aroma_notes ? `<span class="log-chip">👃 ${escapeHtml(h.aroma_notes)}</span>` : ""}
                          ${h.effect_notes ? `<span class="log-chip">✨ ${escapeHtml(h.effect_notes)}</span>` : ""}
                        </div>`
                      : ""
                  }
                  <div style="margin-top:14px;display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                    <button class="btn btn-sm" data-open-plant="${escapeHtml(h.plant_id)}">🪴 Open Plant</button>
                    <div style="display:flex;gap:6px;">
                      <button class="btn btn-sm" data-export-report-md="${escapeHtml(h.plant_id)}">📄 MD</button>
                      <button class="btn btn-sm" data-record-harvest="${escapeHtml(h.plant_id)}">✏️</button>
                    </div>
                  </div>
                </div>
              </div>
            `;
              })
              .join("")}</div>`
          : `<div class="empty-state">
              <div class="empty-state-emoji">🏆</div>
              <h3>No harvested plants yet</h3>
              <p>Open any plant and click <strong>🌾 Record Harvest</strong> to track wet/dry weights, curing jars, and compare strains here.</p>
            </div>`
      }
    `;
  }

  // ------------------------------------------------------------------
  // Event Binding & Actions
  // ------------------------------------------------------------------
  _bindEvents() {
    const root = this.shadowRoot;

    // HA mobile sidebar toggle
    root.getElementById("ha-menu-toggle")?.addEventListener("click", () => {
      this.dispatchEvent(new CustomEvent("hass-toggle-menu", { bubbles: true, composed: true }));
    });

    // Topbar tabs & actions
    root.querySelectorAll("[data-tab]").forEach((el) => {
      el.addEventListener("click", () => this._switchTab(el.dataset.tab));
    });

    root.getElementById("btn-refresh")?.addEventListener("click", async () => {
      await this._loadAll();
      this._showToast("Synced with Home Assistant sensors");
    });

    const openNewPlant = async () => {
      await this._refreshHaEntities();
      this._modal = { type: "plant", data: null };
      this._render();
    };
    const openNewEnv = async () => {
      await this._refreshHaEntities();
      this._modal = { type: "env", data: null };
      this._render();
    };
    const openNewLog = (defaults = {}) => {
      this._modal = { type: "log", data: defaults };
      this._render();
    };

    root.getElementById("btn-add-plant")?.addEventListener("click", openNewPlant);
    root.getElementById("btn-add-plant-2")?.addEventListener("click", openNewPlant);
    root.getElementById("btn-empty-plant")?.addEventListener("click", openNewPlant);
    root.getElementById("btn-add-env")?.addEventListener("click", openNewEnv);
    root.getElementById("btn-add-env-2")?.addEventListener("click", openNewEnv);
    root.getElementById("btn-empty-env")?.addEventListener("click", openNewEnv);
    root.getElementById("btn-quick-log")?.addEventListener("click", () => openNewLog({ plant_id: this._selectedPlantId || "" }));
    root.getElementById("btn-add-log-2")?.addEventListener("click", () => openNewLog({ plant_id: this._filters.logPlant || "" }));

    // Plant cards click
    root.querySelectorAll("[data-open-plant]").forEach((el) => {
      el.addEventListener("click", () => this._openPlantDetail(el.dataset.openPlant));
    });

    // Plant detail actions
    root.getElementById("btn-back-plants")?.addEventListener("click", () => {
      this._selectedPlantId = null;
      this._render();
    });

    root.getElementById("btn-edit-plant")?.addEventListener("click", async () => {
      await this._refreshHaEntities();
      const plant = (this._state.plants || []).find((p) => p.id === this._selectedPlantId);
      if (plant) {
        this._modal = { type: "plant", data: plant };
        this._render();
      }
    });

    root.getElementById("btn-delete-plant")?.addEventListener("click", () => {
      const plant = (this._state.plants || []).find((p) => p.id === this._selectedPlantId);
      if (!plant) return;
      this._openConfirm({
        title: "🗑 Delete Plant",
        message: `Delete "${plant.name}" and all of its journal logs and photos? This cannot be undone.`,
        confirmLabel: "Delete Plant",
        onConfirm: async () => {
          await this._api.deletePlant(plant.id);
          this._selectedPlantId = null;
          await this._refreshState();
          this._showToast(`Deleted ${plant.name}`);
        },
      });
    });

    root.querySelectorAll("[data-set-stage]").forEach((el) => {
      el.addEventListener("click", () => {
        const targetStage = el.dataset.setStage;
        const plant = (this._state.plants || []).find((p) => p.id === this._selectedPlantId);
        if (!plant || plant.stage === targetStage) return;
        this._modal = { type: "stage", data: { plant, targetStage } };
        this._render();
        this.shadowRoot.getElementById("stage-note-input")?.focus();
      });
    });

    root.querySelectorAll("[data-plant-log]").forEach((el) => {
      el.addEventListener("click", () => {
        openNewLog({ plant_id: this._selectedPlantId, log_type: el.dataset.plantLog });
      });
    });

    root.querySelectorAll("[data-apply-plant-preset]").forEach((el) => {
      el.addEventListener("click", () => {
        const pr = (this._state.nutrient_presets || []).find((p) => p.id === el.dataset.applyPlantPreset);
        if (!pr) return;
        openNewLog({
          plant_id: this._selectedPlantId,
          log_type: "feed",
          preset_id: pr.id,
          title: pr.name,
          ph: pr.target_ph,
          ec: pr.target_ec,
          ppm: pr.target_ppm,
          nutrients: (pr.nutrients || []).map((n) => ({ ...n })),
          notes: pr.notes || "",
        });
      });
    });

    // Journal sub-tabs & nutrient preset actions
    root.querySelectorAll("[data-journal-subtab]").forEach((el) => {
      el.addEventListener("click", () => {
        this._journalSubTab = el.dataset.journalSubtab;
        this._render();
      });
    });

    const openNewPreset = () => {
      this._modal = { type: "preset", data: null };
      this._render();
    };
    root.getElementById("btn-add-preset")?.addEventListener("click", openNewPreset);
    root.getElementById("btn-empty-preset")?.addEventListener("click", openNewPreset);

    root.querySelectorAll("[data-edit-preset]").forEach((el) => {
      el.addEventListener("click", () => {
        const pr = (this._state.nutrient_presets || []).find((p) => p.id === el.dataset.editPreset);
        if (pr) {
          this._modal = { type: "preset", data: pr };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-open-recipes-tab]").forEach((el) => {
      el.addEventListener("click", () => {
        this._modal = null;
        this._tab = "recipes";
        this._render();
      });
    });

    root.querySelectorAll("[data-open-new-recipe-from-mix]").forEach((el) => {
      el.addEventListener("click", () => {
        this._modal = { type: "preset", data: null };
        this._render();
      });
    });

    root.getElementById("filter-recipe-search")?.addEventListener("input", (e) => {
      this._filters.recipeSearch = e.target.value;
      this._render();
      const inp = this.shadowRoot.getElementById("filter-recipe-search");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    root.getElementById("filter-recipe-stage")?.addEventListener("change", (e) => {
      this._filters.recipeStage = e.target.value;
      this._render();
    });

    root.querySelectorAll("[data-delete-preset]").forEach((el) => {
      el.addEventListener("click", () => {
        const pr = (this._state.nutrient_presets || []).find((p) => p.id === el.dataset.deletePreset);
        if (!pr) return;
        this._openConfirm({
          title: "🗑 Delete Feed Recipe",
          message: `Delete feed recipe "${pr.name}"?`,
          confirmLabel: "Delete Recipe",
          onConfirm: async () => {
            await this._api.deletePreset(pr.id);
            await this._refreshState();
            this._showToast(`Deleted feed recipe "${pr.name}"`);
          },
        });
      });
    });

    root.querySelectorAll("[data-use-preset]").forEach((el) => {
      el.addEventListener("click", () => {
        const pr = (this._state.nutrient_presets || []).find((p) => p.id === el.dataset.usePreset);
        if (!pr) return;
        openNewLog({
          plant_id: this._filters.logPlant || this._state.plants?.[0]?.id || "",
          log_type: "feed",
          preset_id: pr.id,
          title: pr.name,
          ph: pr.target_ph,
          ec: pr.target_ec,
          ppm: pr.target_ppm,
          nutrients: (pr.nutrients || []).map((n) => ({ ...n })),
          notes: pr.notes || "",
        });
      });
    });

    root.querySelectorAll("[data-plant-subtab]").forEach((el) => {
      el.addEventListener("click", () => {
        this._plantSubTab = el.dataset.plantSubtab;
        this._render();
      });
    });

    root.getElementById("btn-plant-upload-photo")?.addEventListener("click", async () => {
      await this._refreshHaEntities();
      this._modal = { type: "photo", data: { mode: "upload", plant_id: this._selectedPlantId } };
      this._render();
    });

    root.getElementById("btn-plant-timelapse")?.addEventListener("click", () => {
      this._modal = {
        type: "timelapse",
        data: {
          target_type: "plant",
          plant_id: this._selectedPlantId || "",
          capabilities: this._state.meta?.timelapse_capabilities || {},
        },
      };
      this._render();
    });

    root.getElementById("btn-plant-snap-cam")?.addEventListener("click", async () => {
      const plant = (this._state.plants || []).find((p) => p.id === this._selectedPlantId);
      if (!plant?.effective_camera_entity_id) return;
      try {
        await this._api.captureCameraPhoto({
          camera_entity_id: plant.effective_camera_entity_id,
          plant_id: plant.id,
          caption: `Day ${plant.total_days ?? 0} (${STAGE_META[plant.stage]?.label || plant.stage})`,
        });
        await this._refreshState();
        this._showToast("Snapshot captured from camera!");
      } catch (err) {
        this._showToast(`Camera capture failed: ${err.message || err}`, true);
      }
    });

    // Environment actions
    root.querySelectorAll("[data-edit-env]").forEach((el) => {
      el.addEventListener("click", async (e) => {
        e.stopPropagation();
        const envId = el.dataset.editEnv;
        await this._refreshHaEntities();
        const env = (this._state.environments || []).find((item) => item.id === envId);
        if (env) {
          this._modal = { type: "env", data: env };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-delete-env]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const envId = el.dataset.deleteEnv;
        const env = (this._state.environments || []).find((item) => item.id === envId);
        if (!env) return;
        this._openConfirm({
          title: "🗑 Delete Environment",
          message: `Delete environment "${env.name}"? Plants inside will stay intact and become unassigned.`,
          confirmLabel: "Delete Environment",
          onConfirm: async () => {
            await this._api.deleteEnvironment(env.id);
            await this._refreshState();
            this._showToast(`Deleted ${env.name}`);
          },
        });
      });
    });

    // Edit / Complete / Delete log
    const findLogById = (logId) =>
      [...this._journalLogs, ...this._plantLogs, ...(this._state.recent_logs || []), ...(this._state.planned_logs || [])].find(
        (l) => l.id === logId
      );

    root.querySelectorAll("[data-edit-log]").forEach((el) => {
      el.addEventListener("click", () => {
        const lg = findLogById(el.dataset.editLog);
        if (lg) {
          this._modal = { type: "log", data: { ...lg } };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-complete-log]").forEach((el) => {
      el.addEventListener("click", async () => {
        const logId = el.dataset.completeLog;
        try {
          await this._api.completeLog(logId);
          await this._refreshState();
          this._showToast("Marked entry as completed!");
        } catch (err) {
          this._showToast(`Error: ${err.message || err}`, true);
        }
      });
    });

    root.querySelectorAll("[data-delete-log]").forEach((el) => {
      el.addEventListener("click", () => {
        const logId = el.dataset.deleteLog;
        this._openConfirm({
          title: "🗑 Delete Journal Entry",
          message: "Delete this journal entry permanently?",
          confirmLabel: "Delete Entry",
          onConfirm: async () => {
            await this._api.deleteLog(logId);
            await this._refreshState();
            this._showToast("Entry deleted");
          },
        });
      });
    });

    // Retrospective Stage History & Scheduled Stage Transitions
    root.getElementById("btn-add-stage-history")?.addEventListener("click", () => {
      const plant = (this._state.plants || []).find((p) => p.id === this._selectedPlantId);
      if (plant) {
        this._modal = { type: "stage_history", data: { plant, history: null } };
        this._render();
      }
    });

    root.querySelectorAll("[data-edit-stage-history]").forEach((el) => {
      el.addEventListener("click", () => {
        const plant = (this._state.plants || []).find((p) => p.id === this._selectedPlantId);
        const hist = (plant?.stage_history || []).find((h) => h.id === el.dataset.editStageHistory);
        if (plant && hist) {
          this._modal = { type: "stage_history", data: { plant, history: hist } };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-delete-stage-history]").forEach((el) => {
      el.addEventListener("click", () => {
        const histId = el.dataset.deleteStageHistory;
        this._openConfirm({
          title: "🗑 Delete Stage History Entry",
          message: "Remove this stage entry? Remaining stages will automatically re-chain chronologically.",
          confirmLabel: "Delete Stage Entry",
          onConfirm: async () => {
            await this._api.deleteStageHistory(histId);
            await this._refreshState();
            this._showToast("Stage history updated");
          },
        });
      });
    });

    root.querySelectorAll("[data-apply-sched-stage]").forEach((el) => {
      el.addEventListener("click", async () => {
        try {
          await this._api.applyScheduledStageChange(el.dataset.applySchedStage);
          await this._refreshState();
          this._showToast("Scheduled stage transition applied!");
        } catch (err) {
          this._showToast(`Error: ${err.message || err}`, true);
        }
      });
    });

    root.querySelectorAll("[data-cancel-sched-stage]").forEach((el) => {
      el.addEventListener("click", () => {
        const schedId = el.dataset.cancelSchedStage;
        this._openConfirm({
          title: "Cancel Scheduled Stage Change",
          message: "Cancel this upcoming scheduled stage transition?",
          confirmLabel: "Cancel Transition",
          onConfirm: async () => {
            await this._api.cancelScheduledStageChange(schedId);
            await this._refreshState();
            this._showToast("Scheduled transition cancelled");
          },
        });
      });
    });

    // Gallery buttons & photo click
    root.getElementById("btn-create-timelapse")?.addEventListener("click", () => {
      this._modal = {
        type: "timelapse",
        data: {
          target_type: "plant",
          plant_id: this._filters.photoPlant || (this._state.plants || [])[0]?.id || "",
          stage: this._filters.photoStage || "",
          capabilities: this._state.meta?.timelapse_capabilities || {},
        },
      };
      this._render();
    });

    root.querySelectorAll("[data-delete-timelapse]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const tlId = btn.dataset.deleteTimelapse;
        const tl = (this._state.timelapses || []).find((x) => x.id === tlId);
        if (!tl) return;
        this._openConfirm({
          title: "🗑 Delete Timelapse",
          message: `Delete "${tl.title}" (${(tl.output_format || "").toUpperCase()})?`,
          confirmLabel: "Delete Timelapse",
          onConfirm: async () => {
            await this._api.deleteTimelapse(tl.id);
            await this._refreshState();
            this._showToast(`Deleted "${tl.title}"`);
          },
        });
      });
    });

    root.getElementById("btn-upload-photo")?.addEventListener("click", async () => {
      await this._refreshHaEntities();
      this._modal = { type: "photo", data: { mode: "upload", plant_id: this._filters.photoPlant || "" } };
      this._render();
    });
    root.getElementById("btn-snap-photo")?.addEventListener("click", async () => {
      await this._refreshHaEntities();
      this._modal = { type: "photo", data: { mode: "camera", plant_id: this._filters.photoPlant || "" } };
      this._render();
    });

    root.querySelectorAll("[data-open-photo]").forEach((el) => {
      el.addEventListener("click", () => {
        const pid = el.dataset.openPhoto;
        const pool = [...this._galleryPhotos, ...this._plantPhotos, ...(this._state.recent_photos || [])];
        const photo = pool.find((p) => p.id === pid);
        if (photo) {
          this._modal = { type: "lightbox", data: photo };
          this._render();
        }
      });
    });

    // Filters
    root.getElementById("filter-plant-search")?.addEventListener("input", (e) => {
      this._filters.plantSearch = e.target.value;
      this._render();
      const inp = this.shadowRoot.getElementById("filter-plant-search");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    root.getElementById("filter-plant-stage")?.addEventListener("change", (e) => {
      this._filters.plantStage = e.target.value;
      this._render();
    });
    root.getElementById("filter-plant-env")?.addEventListener("change", (e) => {
      this._filters.plantEnv = e.target.value;
      this._render();
    });
    root.getElementById("filter-log-plant")?.addEventListener("change", async (e) => {
      this._filters.logPlant = e.target.value;
      await this._loadJournal();
      this._render();
    });
    root.getElementById("filter-log-type")?.addEventListener("change", async (e) => {
      this._filters.logType = e.target.value;
      await this._loadJournal();
      this._render();
    });
    root.getElementById("filter-log-status")?.addEventListener("change", async (e) => {
      this._filters.logStatus = e.target.value;
      await this._loadJournal();
      this._render();
    });
    root.getElementById("filter-photo-plant")?.addEventListener("change", async (e) => {
      this._filters.photoPlant = e.target.value;
      await this._loadGallery();
      this._render();
    });
    root.getElementById("filter-photo-stage")?.addEventListener("change", async (e) => {
      this._filters.photoStage = e.target.value;
      await this._loadGallery();
      this._render();
    });

    // Archive filters & Grow Cycle / Harvest / Curing / Export actions
    root.getElementById("filter-archive-search")?.addEventListener("input", (e) => {
      this._filters.archiveSearch = e.target.value;
      this._render();
      const inp = this.shadowRoot.getElementById("filter-archive-search");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    root.getElementById("filter-archive-cycle")?.addEventListener("change", (e) => {
      this._filters.archiveCycle = e.target.value;
      this._render();
    });
    root.getElementById("filter-archive-sort")?.addEventListener("change", (e) => {
      this._filters.archiveSort = e.target.value;
      this._render();
    });
    root.getElementById("filter-archive-keepers")?.addEventListener("change", (e) => {
      this._filters.archiveKeepersOnly = e.target.checked;
      this._render();
    });

    root.getElementById("btn-add-cycle")?.addEventListener("click", () => {
      this._modal = { type: "cycle", data: null };
      this._render();
    });

    root.querySelectorAll("[data-edit-cycle]").forEach((el) => {
      el.addEventListener("click", () => {
        const cyc = (this._state.grow_cycles || []).find((c) => c.id === el.dataset.editCycle);
        if (cyc) {
          this._modal = { type: "cycle", data: cyc };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-delete-cycle]").forEach((el) => {
      el.addEventListener("click", () => {
        const cyc = (this._state.grow_cycles || []).find((c) => c.id === el.dataset.deleteCycle);
        if (!cyc) return;
        this._openConfirm({
          title: "🗑 Delete Grow Cycle",
          message: `Delete grow cycle "${cyc.name}"? Plants and harvests inside will remain intact.`,
          confirmLabel: "Delete Cycle",
          onConfirm: async () => {
            await this._api.deleteGrowCycle(cyc.id);
            await this._refreshState();
            this._showToast(`Deleted cycle "${cyc.name}"`);
          },
        });
      });
    });

    root.querySelectorAll("[data-record-harvest]").forEach((el) => {
      el.addEventListener("click", () => {
        const plant = (this._state.plants || []).find((p) => p.id === el.dataset.recordHarvest);
        if (plant) {
          this._modal = { type: "harvest", data: { plant, harvest: plant.harvest || null } };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-delete-harvest]").forEach((el) => {
      el.addEventListener("click", () => {
        const harvestId = el.dataset.deleteHarvest;
        this._openConfirm({
          title: "🗑 Delete Harvest Record",
          message: "Delete this harvest record and its curing jar logs?",
          confirmLabel: "Delete Harvest",
          onConfirm: async () => {
            await this._api.deleteHarvest(harvestId);
            await this._refreshState();
            this._showToast("Harvest record deleted");
          },
        });
      });
    });

    root.querySelectorAll("[data-add-curing]").forEach((el) => {
      el.addEventListener("click", () => {
        const harvestId = el.dataset.addCuring;
        const harvest = (this._state.harvests || []).find((h) => h.id === harvestId);
        this._modal = {
          type: "curing",
          data: { harvest: harvest || { id: harvestId }, plantName: el.dataset.plantName || "" },
        };
        this._render();
      });
    });

    root.querySelectorAll("[data-delete-curing]").forEach((el) => {
      el.addEventListener("click", () => {
        const clogId = el.dataset.deleteCuring;
        this._openConfirm({
          title: "🗑 Delete Curing Entry",
          message: "Delete this jar check / burp log?",
          confirmLabel: "Delete Entry",
          onConfirm: async () => {
            await this._api.deleteCuringLog(clogId);
            await this._refreshState();
            this._showToast("Curing entry deleted");
          },
        });
      });
    });

    root.querySelectorAll("[data-export-report-md]").forEach((el) => {
      el.addEventListener("click", async () => {
        try {
          const res = await this._api.exportPlantReport(el.dataset.exportReportMd);
          downloadTextFile(`${res.filename_base}.md`, res.markdown, "text/markdown;charset=utf-8");
          this._showToast("Downloaded Markdown grow report!");
        } catch (err) {
          this._showToast(`Export error: ${err.message || err}`, true);
        }
      });
    });

    root.querySelectorAll("[data-export-report-json]").forEach((el) => {
      el.addEventListener("click", async () => {
        try {
          const res = await this._api.exportPlantReport(el.dataset.exportReportJson);
          downloadTextFile(
            `${res.filename_base}.json`,
            JSON.stringify(res.json_data, null, 2),
            "application/json;charset=utf-8"
          );
          this._showToast("Downloaded JSON grow report!");
        } catch (err) {
          this._showToast(`Export error: ${err.message || err}`, true);
        }
      });
    });

    // Reminders actions
    const openNewReminder = (defaults = {}) => {
      this._modal = { type: "reminder", data: defaults };
      this._render();
    };
    root.getElementById("btn-add-reminder")?.addEventListener("click", () => openNewReminder());
    root.getElementById("btn-add-reminder-overview")?.addEventListener("click", () => openNewReminder());
    root.getElementById("btn-empty-reminder")?.addEventListener("click", () => openNewReminder());

    root.querySelectorAll("[data-open-reminders-tab]").forEach((el) => {
      el.addEventListener("click", async () => {
        this._journalSubTab = "reminders";
        await this._switchTab("journal");
      });
    });

    root.querySelectorAll("[data-plant-reminder]").forEach((el) => {
      el.addEventListener("click", () => {
        const plant = (this._state.plants || []).find((p) => p.id === el.dataset.plantReminder);
        openNewReminder({
          plant_id: plant?.id || null,
          environment_id: plant?.environment_id || null,
          title: plant ? `Water ${plant.name}` : "",
          action_type: "water",
        });
      });
    });

    root.querySelectorAll("[data-complete-reminder]").forEach((el) => {
      el.addEventListener("click", async () => {
        const remId = el.dataset.completeReminder;
        try {
          const res = await this._api.completeReminder(remId);
          await this._refreshState();
          const msg = res?.created_log
            ? "Task completed & logged to journal!"
            : "Reminder completed!";
          this._showToast(msg);
        } catch (err) {
          this._showToast(`Error: ${err.message || err}`, true);
        }
      });
    });

    root.querySelectorAll("[data-edit-reminder]").forEach((el) => {
      el.addEventListener("click", () => {
        const rem = (this._state.reminders || []).find((r) => r.id === el.dataset.editReminder);
        if (rem) {
          this._modal = { type: "reminder", data: rem };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-delete-reminder]").forEach((el) => {
      el.addEventListener("click", () => {
        const rem = (this._state.reminders || []).find((r) => r.id === el.dataset.deleteReminder);
        if (!rem) return;
        this._openConfirm({
          title: "🗑 Delete Reminder",
          message: `Delete reminder "${rem.title}" permanently?`,
          confirmLabel: "Delete Reminder",
          onConfirm: async () => {
            await this._api.deleteReminder(rem.id);
            await this._refreshState();
            this._showToast(`Deleted "${rem.title}"`);
          },
        });
      });
    });

    // Breeding Program, Pollen Vault & Pheno-Hunt actions
    root.querySelectorAll("[data-breeding-subtab]").forEach((el) => {
      el.addEventListener("click", () => {
        this._breedingSubTab = el.dataset.breedingSubtab;
        this._render();
      });
    });

    const openNewPollen = () => {
      this._modal = { type: "pollen", data: null };
      this._render();
    };
    const openNewCross = () => {
      this._modal = { type: "cross", data: null };
      this._render();
    };
    const openNewPhenoHunt = () => {
      this._modal = { type: "pheno_hunt", data: null };
      this._render();
    };
    root.getElementById("btn-add-pollen")?.addEventListener("click", openNewPollen);
    root.getElementById("btn-empty-pollen")?.addEventListener("click", openNewPollen);
    root.getElementById("btn-add-cross")?.addEventListener("click", openNewCross);
    root.getElementById("btn-empty-cross")?.addEventListener("click", openNewCross);
    root.getElementById("btn-add-pheno-hunt")?.addEventListener("click", openNewPhenoHunt);
    root.getElementById("btn-empty-pheno-hunt")?.addEventListener("click", openNewPhenoHunt);

    root.querySelectorAll("[data-edit-pollen]").forEach((el) => {
      el.addEventListener("click", () => {
        const pb = (this._state.pollen_batches || []).find((p) => p.id === el.dataset.editPollen);
        if (pb) {
          this._modal = { type: "pollen", data: pb };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-delete-pollen]").forEach((el) => {
      el.addEventListener("click", () => {
        const pb = (this._state.pollen_batches || []).find((p) => p.id === el.dataset.deletePollen);
        if (!pb) return;
        this._openConfirm({
          title: "🗑 Delete Pollen Batch",
          message: `Delete pollen batch "${pb.name}" from the vault?`,
          confirmLabel: "Delete Pollen",
          onConfirm: async () => {
            await this._api.deletePollenBatch(pb.id);
            await this._refreshState();
            this._showToast(`Deleted "${pb.name}"`);
          },
        });
      });
    });

    root.querySelectorAll("[data-edit-cross]").forEach((el) => {
      el.addEventListener("click", () => {
        const cr = (this._state.breeding_crosses || []).find((c) => c.id === el.dataset.editCross);
        if (cr) {
          this._modal = { type: "cross", data: cr };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-delete-cross]").forEach((el) => {
      el.addEventListener("click", () => {
        const cr = (this._state.breeding_crosses || []).find((c) => c.id === el.dataset.deleteCross);
        if (!cr) return;
        this._openConfirm({
          title: "🗑 Delete Breeding Cross",
          message: `Delete breeding cross "${cr.name}"?`,
          confirmLabel: "Delete Cross",
          onConfirm: async () => {
            await this._api.deleteBreedingCross(cr.id);
            await this._refreshState();
            this._showToast(`Deleted "${cr.name}"`);
          },
        });
      });
    });

    root.querySelectorAll("[data-harvest-seeds]").forEach((el) => {
      el.addEventListener("click", () => {
        const cr = (this._state.breeding_crosses || []).find((c) => c.id === el.dataset.harvestSeeds);
        if (cr) {
          this._modal = { type: "harvest_seeds", data: cr };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-view-pedigree]").forEach((el) => {
      el.addEventListener("click", () => {
        const cr = (this._state.breeding_crosses || []).find((c) => c.id === el.dataset.viewPedigree);
        if (cr) {
          this._modal = { type: "pedigree", data: cr };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-delete-seed-batch]").forEach((el) => {
      el.addEventListener("click", () => {
        const sb = (this._state.seed_batches || []).find((s) => s.id === el.dataset.deleteSeedBatch);
        if (!sb) return;
        this._openConfirm({
          title: "🗑 Delete Seed Batch",
          message: `Delete minted seed batch "${sb.name}"?`,
          confirmLabel: "Delete Seeds",
          onConfirm: async () => {
            await this._api.deleteSeedBatch(sb.id);
            await this._refreshState();
            this._showToast(`Deleted "${sb.name}"`);
          },
        });
      });
    });

    root.getElementById("select-pheno-hunt")?.addEventListener("change", (e) => {
      this._selectedPhenoHuntId = e.target.value;
      this._render();
    });

    root.querySelectorAll("[data-edit-pheno-hunt]").forEach((el) => {
      el.addEventListener("click", () => {
        const hunt = (this._state.pheno_hunts || []).find((h) => h.id === el.dataset.editPhenoHunt);
        if (hunt) {
          this._modal = { type: "pheno_hunt", data: hunt };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-delete-pheno-hunt]").forEach((el) => {
      el.addEventListener("click", () => {
        const hunt = (this._state.pheno_hunts || []).find((h) => h.id === el.dataset.deletePhenoHunt);
        if (!hunt) return;
        this._openConfirm({
          title: "🗑 Delete Pheno Hunt",
          message: `Delete pheno hunt "${hunt.name}" and all of its trait scorecards?`,
          confirmLabel: "Delete Hunt",
          onConfirm: async () => {
            await this._api.deletePhenoHunt(hunt.id);
            this._selectedPhenoHuntId = null;
            await this._refreshState();
            this._showToast(`Deleted "${hunt.name}"`);
          },
        });
      });
    });

    root.querySelectorAll("[data-add-pheno-score]").forEach((el) => {
      el.addEventListener("click", () => {
        const hunt = (this._state.pheno_hunts || []).find((h) => h.id === el.dataset.addPhenoScore);
        if (hunt) {
          this._modal = { type: "pheno_score", data: { hunt, score: null } };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-edit-pheno-score]").forEach((el) => {
      el.addEventListener("click", () => {
        const hunt = (this._state.pheno_hunts || []).find((h) => h.id === el.dataset.huntId);
        const score = (hunt?.scores || []).find((s) => s.id === el.dataset.editPhenoScore);
        if (hunt && score) {
          this._modal = { type: "pheno_score", data: { hunt, score } };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-delete-pheno-score]").forEach((el) => {
      el.addEventListener("click", () => {
        const scoreId = el.dataset.deletePhenoScore;
        this._openConfirm({
          title: "Remove Plant from Pheno Hunt",
          message: "Remove this plant's phenotype scorecard from the hunt?",
          confirmLabel: "Remove Scorecard",
          onConfirm: async () => {
            await this._api.deletePhenoScore(scoreId);
            await this._refreshState();
            this._showToast("Phenotype scorecard removed");
          },
        });
      });
    });

    // Fertigation & Reservoir Dosing actions
    root.querySelectorAll("[data-fert-subtab]").forEach((el) => {
      el.addEventListener("click", () => {
        this._fertSubTab = el.dataset.fertSubtab;
        this._render();
      });
    });

    const openNewReservoir = async () => {
      await this._refreshHaEntities();
      this._modal = { type: "reservoir", data: null };
      this._render();
    };
    root.getElementById("btn-add-reservoir")?.addEventListener("click", openNewReservoir);
    root.getElementById("btn-empty-reservoir")?.addEventListener("click", openNewReservoir);

    root.getElementById("btn-global-estop")?.addEventListener("click", () => {
      this._openConfirm({
        title: "🛑 Emergency Stop All Pumps & Dosers",
        message: "Immediately turn OFF all feed pumps, solenoid valves, circulation pumps, and dosing relays, and pause automated fertigation?",
        confirmLabel: "🛑 Trigger E-STOP",
        onConfirm: async () => {
          await this._api.emergencyStop("Emergency stop triggered from iGro UI");
          await this._refreshState();
          this._showToast("EMERGENCY STOP executed — all outputs turned OFF", true);
        },
      });
    });

    root.querySelectorAll("[data-edit-reservoir]").forEach((el) => {
      el.addEventListener("click", async () => {
        await this._refreshHaEntities();
        const r = (this._state.reservoirs || []).find((x) => x.id === el.dataset.editReservoir);
        if (r) {
          this._modal = { type: "reservoir", data: r };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-delete-reservoir]").forEach((el) => {
      el.addEventListener("click", () => {
        const r = (this._state.reservoirs || []).find((x) => x.id === el.dataset.deleteReservoir);
        if (!r) return;
        this._openConfirm({
          title: "🗑 Delete Reservoir",
          message: `Delete reservoir "${r.name}" and its peristaltic dosing channels?`,
          confirmLabel: "Delete Reservoir",
          onConfirm: async () => {
            await this._api.deleteReservoir(r.id);
            await this._refreshState();
            this._showToast(`Deleted "${r.name}"`);
          },
        });
      });
    });

    root.querySelectorAll("[data-mix-batch]").forEach((el) => {
      el.addEventListener("click", () => {
        const r = (this._state.reservoirs || []).find((x) => x.id === el.dataset.mixBatch);
        if (r) {
          this._modal = { type: "mix_batch", data: r };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-auto-trim]").forEach((el) => {
      el.addEventListener("click", async () => {
        try {
          const res = await this._api.autoTrimReservoir(el.dataset.autoTrim);
          await this._refreshState();
          this._showToast(
            res?.trimmed ? `Auto-trim dosed (${res.action})` : res?.reason || "Within targets!"
          );
        } catch (err) {
          this._showToast(`Trim aborted: ${err.message || err}`, true);
          await this._refreshState();
        }
      });
    });

    root.querySelectorAll("[data-clear-lockout]").forEach((el) => {
      el.addEventListener("click", async () => {
        await this._api.clearReservoirLockout(el.dataset.clearLockout);
        await this._refreshState();
        this._showToast("Reservoir lockout cleared");
      });
    });

    root.querySelectorAll("[data-add-channel]").forEach((el) => {
      el.addEventListener("click", async () => {
        await this._refreshHaEntities();
        const r = (this._state.reservoirs || []).find((x) => x.id === el.dataset.addChannel);
        if (r) {
          this._modal = { type: "dosing_channel", data: { reservoir: r, channel: null } };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-edit-channel]").forEach((el) => {
      el.addEventListener("click", async () => {
        await this._refreshHaEntities();
        const r = (this._state.reservoirs || []).find((x) => x.id === el.dataset.resId);
        const ch = (this._state.dosing_channels || []).find((c) => c.id === el.dataset.editChannel);
        if (r && ch) {
          this._modal = { type: "dosing_channel", data: { reservoir: r, channel: ch } };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-delete-channel]").forEach((el) => {
      el.addEventListener("click", () => {
        const ch = (this._state.dosing_channels || []).find((c) => c.id === el.dataset.deleteChannel);
        if (!ch) return;
        this._openConfirm({
          title: "🗑 Delete Dosing Channel",
          message: `Delete peristaltic channel "${ch.name}"?`,
          confirmLabel: "Delete Channel",
          onConfirm: async () => {
            await this._api.deleteDosingChannel(ch.id);
            await this._refreshState();
            this._showToast(`Deleted "${ch.name}"`);
          },
        });
      });
    });

    root.querySelectorAll("[data-calibrate-channel]").forEach((el) => {
      el.addEventListener("click", () => {
        const ch = (this._state.dosing_channels || []).find((c) => c.id === el.dataset.calibrateChannel);
        if (ch) {
          this._modal = { type: "calibrate_channel", data: ch };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-refill-channel]").forEach((el) => {
      el.addEventListener("click", async () => {
        await this._api.refillChannel(el.dataset.refillChannel);
        await this._refreshState();
        this._showToast("Bottle marked refilled!");
      });
    });

    const openFertigationForPlant = async (plantId) => {
      await this._refreshHaEntities();
      const plant = (this._state.plants || []).find((p) => p.id === plantId);
      if (!plant) return;
      this._modal = {
        type: "fertigation",
        data: { plant, schedule: plant.fertigation || null },
      };
      this._render();
    };

    root.getElementById("fert-pick-plant")?.addEventListener("change", (e) => {
      if (e.target.value) openFertigationForPlant(e.target.value);
    });

    root.querySelectorAll("[data-config-fertigation]").forEach((el) => {
      el.addEventListener("click", () => openFertigationForPlant(el.dataset.configFertigation));
    });

    root.querySelectorAll("[data-delete-fertigation]").forEach((el) => {
      el.addEventListener("click", () => {
        const pid = el.dataset.deleteFertigation;
        this._openConfirm({
          title: "🗑 Delete Fertigation Schedule",
          message: "Remove this plant's automated fertigation schedule?",
          confirmLabel: "Delete Schedule",
          onConfirm: async () => {
            await this._api.deleteFertigationSchedule(pid);
            await this._refreshState();
            this._showToast("Fertigation schedule removed");
          },
        });
      });
    });

    root.querySelectorAll("[data-run-fert-shot]").forEach((el) => {
      el.addEventListener("click", async () => {
        try {
          const res = await this._api.runFertigationShot(el.dataset.runFertShot);
          await this._refreshState();
          if (res?.blocked) {
            this._showToast(`Blocked by safety interlock: ${res.reason}`, true);
          } else {
            this._showToast(`Fertigation shot delivered (${res?.event?.volume_ml ?? 0} mL) & logged!`);
          }
        } catch (err) {
          this._showToast(`Error: ${err.message || err}`, true);
        }
      });
    });

    // Batch Actions (Multi-Select in Plants + Whole-Tent Quick Actions)
    root.getElementById("btn-toggle-multiselect")?.addEventListener("click", () => {
      this._multiSelectMode = !this._multiSelectMode;
      if (!this._multiSelectMode) this._selectedPlantIds.clear();
      this._render();
    });

    root.querySelectorAll("[data-toggle-select-plant]").forEach((el) => {
      el.addEventListener("click", () => {
        const pid = el.dataset.toggleSelectPlant;
        if (this._selectedPlantIds.has(pid)) {
          this._selectedPlantIds.delete(pid);
        } else {
          this._selectedPlantIds.add(pid);
        }
        this._render();
      });
    });

    root.getElementById("btn-batch-select-all")?.addEventListener("click", () => {
      const f = this._filters;
      (this._state.plants || []).forEach((p) => {
        if (f.plantStage && p.stage !== f.plantStage) return;
        if (f.plantEnv && p.environment_id !== f.plantEnv) return;
        if (f.plantSearch) {
          const hay = `${p.name} ${p.strain || ""} ${p.breeder || ""}`.toLowerCase();
          if (!hay.includes(f.plantSearch.toLowerCase())) return;
        }
        this._selectedPlantIds.add(p.id);
      });
      this._render();
    });

    root.getElementById("btn-batch-clear")?.addEventListener("click", () => {
      this._selectedPlantIds.clear();
      this._render();
    });

    root.getElementById("btn-batch-log")?.addEventListener("click", () => {
      const ids = [...this._selectedPlantIds];
      if (!ids.length) return;
      this._modal = {
        type: "log",
        data: {
          log_type: "water",
          batch_plant_ids: ids,
          batch_label: `${ids.length} selected plants`,
          split_water_volume: false,
        },
      };
      this._render();
    });

    root.getElementById("btn-batch-stage")?.addEventListener("click", () => {
      const ids = [...this._selectedPlantIds];
      if (!ids.length) return;
      this._modal = {
        type: "batch_stage",
        data: {
          plantIds: ids,
          environmentId: null,
          label: `${ids.length} selected plants`,
        },
      };
      this._render();
    });

    root.getElementById("btn-batch-move")?.addEventListener("click", () => {
      const ids = [...this._selectedPlantIds];
      if (!ids.length) return;
      this._modal = {
        type: "batch_move",
        data: {
          plantIds: ids,
          label: `${ids.length} selected plants`,
        },
      };
      this._render();
    });

    root.querySelectorAll("[data-env-batch-log]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const env = (this._state.environments || []).find((x) => x.id === el.dataset.envBatchLog);
        if (!env) return;
        const count = env.plant_count || env.total_plant_count || 0;
        this._modal = {
          type: "log",
          data: {
            log_type: "water",
            batch_environment_id: env.id,
            batch_label: `All active plants in ${env.name} (${count})`,
            split_water_volume: true,
          },
        };
        this._render();
      });
    });

    root.querySelectorAll("[data-env-batch-stage]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const env = (this._state.environments || []).find((x) => x.id === el.dataset.envBatchStage);
        if (!env) return;
        const count = env.plant_count || env.total_plant_count || 0;
        this._modal = {
          type: "batch_stage",
          data: {
            plantIds: null,
            environmentId: env.id,
            label: `All active plants in ${env.name} (${count})`,
            defaultStage: "flowering",
          },
        };
        this._render();
      });
    });

    // Charts & Climate History handlers (Issue #8)
    root.querySelectorAll("[data-env-history]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const env = (this._state.environments || []).find((x) => x.id === el.dataset.envHistory);
        if (env) this._openEnvClimateHistory(env, 24);
      });
    });

    root.querySelectorAll("[data-env-hist-range]").forEach((el) => {
      el.addEventListener("click", () => {
        const hrs = parseInt(el.dataset.envHistRange, 10) || 24;
        const env = this._modal?.data?.env;
        if (env) this._openEnvClimateHistory(env, hrs);
      });
    });

    root.querySelectorAll("[data-chart-days]").forEach((el) => {
      el.addEventListener("click", async () => {
        const raw = el.dataset.chartDays;
        this._chartDays = raw ? parseInt(raw, 10) : null;
        if (this._selectedPlantId) {
          this._plantAnalytics = await this._api
            .getPlantAnalytics(this._selectedPlantId, this._chartDays)
            .catch(() => null);
        }
        this._render();
      });
    });

    root.querySelectorAll("[data-height-unit]").forEach((el) => {
      el.addEventListener("click", () => {
        this._heightUnit = el.dataset.heightUnit === "in" ? "in" : "cm";
        this._render();
      });
    });

    // Modal backdrop / close
    root.querySelectorAll("[data-close-modal]").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target === el) {
          this._modal = null;
          this._render();
        }
      });
    });

    // Modal-specific handlers
    // Vault / Seedbank & Clone Lineage actions (Issue #13)
    root.querySelectorAll("[data-vault-subtab]").forEach((el) => {
      el.addEventListener("click", () => {
        this._vaultSubTab = el.dataset.vaultSubtab;
        this._render();
      });
    });

    const openNewSeedBatch = () => {
      this._modal = { type: "seed_batch", data: null };
      this._render();
    };
    root.getElementById("btn-add-seed-batch")?.addEventListener("click", openNewSeedBatch);
    root.getElementById("btn-empty-seed-batch")?.addEventListener("click", openNewSeedBatch);

    // Catalogue sub-tab actions (Issue #40)
    const openNewStrain = () => {
      this._modal = { type: "strain", data: null };
      this._render();
    };
    root.getElementById("btn-add-strain")?.addEventListener("click", openNewStrain);
    root.getElementById("btn-add-strain-hdr")?.addEventListener("click", openNewStrain);
    root.getElementById("btn-add-breeder")?.addEventListener("click", () => {
      this._modal = { type: "breeder", data: null };
      this._render();
    });
    root.getElementById("filter-catalogue-search")?.addEventListener("input", (e) => {
      this._filters.catalogueSearch = e.target.value;
      this._render();
      const inp = this.shadowRoot.getElementById("filter-catalogue-search");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    root.querySelectorAll("[data-edit-strain]").forEach((el) => {
      el.addEventListener("click", () => {
        const st = (this._state.strains || []).find((x) => x.id === el.dataset.editStrain);
        if (st) {
          this._modal = { type: "strain", data: st };
          this._render();
        }
      });
    });
    root.querySelectorAll("[data-delete-strain]").forEach((el) => {
      el.addEventListener("click", () => {
        const st = (this._state.strains || []).find((x) => x.id === el.dataset.deleteStrain);
        if (!st) return;
        this._openConfirm({
          title: "🗑 Delete Strain",
          message: `Remove "${st.name}" from your Strain Catalogue? Existing plants will keep their strain text.`,
          confirmLabel: "Delete Strain",
          onConfirm: async () => {
            await this._api.deleteStrain(st.id);
            await this._refreshState();
            this._showToast(`Deleted "${st.name}"`);
          },
        });
      });
    });
    root.querySelectorAll("[data-edit-breeder]").forEach((el) => {
      el.addEventListener("click", () => {
        const b = (this._state.breeders || []).find((x) => x.id === el.dataset.editBreeder);
        if (b) {
          this._modal = { type: "breeder", data: b };
          this._render();
        }
      });
    });
    root.querySelectorAll("[data-delete-breeder]").forEach((el) => {
      el.addEventListener("click", () => {
        const b = (this._state.breeders || []).find((x) => x.id === el.dataset.deleteBreeder);
        if (!b) return;
        this._openConfirm({
          title: "🗑 Delete Breeder",
          message: `Remove "${b.name}" from your Breeder Catalogue? Linked strains will remain intact.`,
          confirmLabel: "Delete Breeder",
          onConfirm: async () => {
            await this._api.deleteBreeder(b.id);
            await this._refreshState();
            this._showToast(`Deleted "${b.name}"`);
          },
        });
      });
    });

    root.getElementById("filter-vault-search")?.addEventListener("input", (e) => {
      this._filters.vaultSearch = e.target.value;
      this._render();
      const inp = this.shadowRoot.getElementById("filter-vault-search");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    root.getElementById("filter-vault-type")?.addEventListener("change", (e) => {
      this._filters.vaultSeedType = e.target.value;
      this._render();
    });
    root.getElementById("filter-vault-instock")?.addEventListener("change", (e) => {
      this._filters.vaultInStockOnly = e.target.checked;
      this._render();
    });

    root.querySelectorAll("[data-edit-seed-batch]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const sb = (this._state.seed_batches || []).find((b) => b.id === el.dataset.editSeedBatch);
        if (sb) {
          this._modal = { type: "seed_batch", data: sb };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-pop-seed-batch]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const sb = (this._state.seed_batches || []).find((b) => b.id === el.dataset.popSeedBatch);
        if (sb) {
          this._modal = { type: "pop_seed", data: sb };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-take-clones]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const plant = (this._state.plants || []).find((p) => p.id === el.dataset.takeClones);
        if (plant) {
          this._modal = { type: "take_clones", data: plant };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-toggle-mother]").forEach((el) => {
      el.addEventListener("click", async () => {
        const plant = (this._state.plants || []).find((p) => p.id === el.dataset.toggleMother);
        if (!plant) return;
        const nextVal = !plant.is_mother;
        try {
          await this._api.updatePlant(plant.id, { is_mother: nextVal });
          await this._refreshState();
          this._showToast(nextVal ? `👑 Flagged ${plant.name} as a Mother Plant!` : `Removed Mother flag from ${plant.name}`);
        } catch (err) {
          this._showToast(`Error: ${err.message || err}`, true);
        }
      });
    });

    root.getElementById("btn-view-plant-lineage")?.addEventListener("click", () => {
      this._tab = "vault";
      this._selectedPlantId = null;
      this._vaultSubTab = "lineage";
      this._render();
    });

    root.querySelectorAll("[data-env-light-control]").forEach((el) => {
      el.addEventListener("click", () => {
        const env = (this._state.environments || []).find((x) => x.id === el.dataset.envLightControl);
        if (env) {
          this._modal = { type: "light_control", data: env };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-env-climate]").forEach((el) => {
      el.addEventListener("click", async () => {
        await this._refreshHaEntities();
        const env = (this._state.environments || []).find((x) => x.id === el.dataset.envClimate);
        if (env) {
          this._modal = { type: "climate_control", data: { env, subTab: "control" } };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-quick-sync-esphome]").forEach((el) => {
      el.addEventListener("click", async () => {
        const eid = el.dataset.quickSyncEsphome;
        try {
          const res = await this._api.syncController(eid, true);
          await this._refreshState();
          this._showToast(
            res?.synced
              ? `🤖 Synced ${(res.pushed || []).length} setpoint(s) to ESPHome!`
              : `Sync status: ${res?.error || res?.reason || "check controller"}`,
            !res?.synced
          );
        } catch (err) {
          this._showToast(`Sync error: ${err.message || err}`, true);
        }
      });
    });

    // Grow Expenses / Consumables actions (Issue #12)
    root.getElementById("btn-add-expense")?.addEventListener("click", () => {
      this._modal = { type: "expense", data: null };
      this._render();
    });

    root.querySelectorAll("[data-edit-expense]").forEach((el) => {
      el.addEventListener("click", () => {
        const exp = (this._state.grow_expenses || []).find((x) => x.id === el.dataset.editExpense);
        if (exp) {
          this._modal = { type: "expense", data: exp };
          this._render();
        }
      });
    });

    root.querySelectorAll("[data-delete-expense]").forEach((el) => {
      el.addEventListener("click", () => {
        const exp = (this._state.grow_expenses || []).find((x) => x.id === el.dataset.deleteExpense);
        if (!exp) return;
        this._openConfirm({
          title: "🗑 Delete Expense",
          message: `Delete "${exp.title}"?`,
          confirmLabel: "Delete Expense",
          onConfirm: async () => {
            await this._api.deleteExpense(exp.id);
            await this._refreshState();
            this._showToast(`Deleted "${exp.title}"`);
          },
        });
      });
    });

    this._bindModalForms();
  }

  _bindModalForms() {
    const root = this.shadowRoot;
    if (!this._modal) return;

    // Catalogue dropdown helpers: inline "+ Add new..." reveal & strain -> breeder/defaults auto-fill (Issue #40)
    const resolveCatalogueFields = (data, fields) => {
      const added = {};
      for (const f of fields) {
        const customKey = `${f}_custom`;
        if (data[f] === "__new__") {
          const customVal = (data[customKey] || "").trim();
          data[f] = customVal || null;
          if (customVal) added[f] = customVal;
        }
        delete data[customKey];
      }
      return added;
    };

    const updatePlantAutoPlaceholder = () => {
      const nameInp = root.getElementById("plant-name-input");
      if (!nameInp || this._modal?.data?.id) return;
      const strainSel = root.querySelector("#plant-form [name='strain']");
      const strainCustom = root.querySelector("#plant-form [name='strain_custom']");
      const qtyInp = root.getElementById("plant-quantity-input");
      const startInp = root.getElementById("plant-start-index-input");
      const previewEl = root.getElementById("plant-batch-preview");
      const submitBtn = root.getElementById("plant-submit-btn");

      const effStrain =
        strainSel?.value === "__new__"
          ? (strainCustom?.value || "").trim()
          : (strainSel?.value || "").trim();
      const customBase = (nameInp.value || "").trim();
      const baseForPreview = customBase || effStrain || "Northern Lights";

      nameInp.placeholder = effStrain
        ? `Auto: ${computeNextPlantName(effStrain, this._state.plants || [])}`
        : `Auto: ${computeNextPlantName("Northern Lights", this._state.plants || [])}`;

      const qty = Math.max(1, Math.min(100, parseInt(qtyInp?.value || "1", 10) || 1));
      const startIdx = startInp?.value ? parseInt(startInp.value, 10) : null;
      if (submitBtn) {
        submitBtn.textContent = qty > 1 ? `Create ${qty} Plants` : "Create Plant";
      }
      if (previewEl) {
        if (qty > 1) {
          const names = computeBatchPlantNames(
            baseForPreview,
            qty,
            this._state.plants || [],
            startIdx
          );
          const summary =
            names.length <= 4
              ? names.join(", ")
              : `${names[0]}, ${names[1]} ... ${names[names.length - 1]}`;
          previewEl.textContent = `🌱 Will create ${names.length} plants: ${summary}`;
          previewEl.style.display = "";
        } else {
          previewEl.style.display = "none";
        }
      }
    };

    root.getElementById("plant-name-input")?.addEventListener("input", updatePlantAutoPlaceholder);
    root.getElementById("plant-quantity-input")?.addEventListener("input", updatePlantAutoPlaceholder);
    root.getElementById("plant-start-index-input")?.addEventListener("input", updatePlantAutoPlaceholder);

    root.querySelectorAll("[data-catalogue-select]").forEach((sel) => {
      const customInp = sel.parentElement?.querySelector("[data-catalogue-custom]");

      const syncCustomVisibility = () => {
        const isNew = sel.value === "__new__";
        if (customInp) {
          customInp.style.display = isNew ? "" : "none";
          if (isNew) customInp.focus();
        }
        if (sel.dataset.catalogueSelect === "strain" && !isNew && sel.value) {
          const opt = sel.selectedOptions?.[0];
          const form = sel.closest("form");
          if (opt && form) {
            const linkedBreeder = opt.dataset.breeder || "";
            const breederSel = form.querySelector("[name='breeder']");
            if (linkedBreeder && breederSel && breederSel.value !== "__new__") {
              breederSel.value = linkedBreeder;
            }
            if (!this._modal?.data?.id) {
              const pType = opt.dataset.plantType || "";
              const pTypeSel = form.querySelector("[name='plant_type']");
              if (pType && pTypeSel) pTypeSel.value = pType;
              const fDays = opt.dataset.flowerDays || "";
              const fDaysInp = form.querySelector("[name='expected_flower_days']");
              if (fDays && fDaysInp && !fDaysInp.value) fDaysInp.value = fDays;
            }
          }
        }
        updatePlantAutoPlaceholder();
      };

      sel.addEventListener("change", syncCustomVisibility);
      if (customInp) {
        customInp.addEventListener("input", updatePlantAutoPlaceholder);
      }
    });

    // Plant form submit
    root.getElementById("plant-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      const rawQty = data.quantity;
      const rawStartIdx = data.start_index;
      delete data.quantity;
      delete data.start_index;
      const quantity = Math.max(1, Math.min(100, parseInt(rawQty || "1", 10) || 1));
      const startIndex =
        rawStartIdx !== undefined && rawStartIdx !== "" ? parseInt(rawStartIdx, 10) : null;
      resolveCatalogueFields(data, ["strain", "breeder"]);
      data.is_mother = fd.get("is_mother") !== null;
      data.auto_snapshot_enabled = fd.get("auto_snapshot_enabled") !== null;
      data.auto_snapshot_only_lights_on = fd.get("auto_snapshot_only_lights_on") !== null;
      if (data.clone_rooted === "1") {
        data.clone_rooted = true;
      } else if (data.clone_rooted === "0") {
        data.clone_rooted = false;
      } else {
        data.clone_rooted = null;
      }
      for (const intF of ["expected_flower_days", "rooting_days"]) {
        data[intF] = data[intF] !== undefined && data[intF] !== "" ? parseInt(data[intF], 10) : null;
      }
      for (const k of Object.keys(data)) {
        if (data[k] === "") data[k] = null;
      }
      if (!this._modal.data?.id && !data.name && !data.strain) {
        this._showToast("Please select a Strain or enter a Plant Name", true);
        return;
      }
      try {
        if (this._modal.data?.id) {
          await this._api.updatePlant(this._modal.data.id, data);
          this._showToast("Plant updated");
        } else {
          const res = await this._api.createPlant(data, {
            quantity,
            start_index: startIndex,
          });
          const createdPlants = res?.plants || (res?.plant ? [res.plant] : []);
          if (createdPlants.length > 1) {
            const first = createdPlants[0]?.name || "";
            const last = createdPlants[createdPlants.length - 1]?.name || "";
            this._showToast(`Added ${createdPlants.length} plants (${first} - ${last})!`);
          } else {
            this._showToast(`Added ${createdPlants[0]?.name || "plant"}!`);
          }
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Quick photoperiod preset chips (shared by #env-form & #light-schedule-quick-form)
    const presetHoursMap = { "24/0": 24, "20/4": 20, "18/6": 18, "12/12": 12, "0/24": 0 };
    root.querySelectorAll("[data-light-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = btn.dataset.lightPreset;
        const form = btn.closest("form");
        if (!form || !(preset in presetHoursMap)) return;
        const onInp = form.querySelector("[name='light_on_time']");
        const offInp = form.querySelector("[name='light_off_time']");
        const schedInp = form.querySelector("[name='light_schedule']");
        const onVal = onInp?.value || "06:00";
        const [oh, om] = onVal.split(":").map((x) => parseInt(x, 10) || 0);
        const hrs = presetHoursMap[preset];
        if (offInp) {
          if (hrs === 24 || hrs === 0) {
            offInp.value = `${String(oh).padStart(2, "0")}:${String(om).padStart(2, "0")}`;
          } else {
            const totalMin = (oh * 60 + om + hrs * 60) % 1440;
            offInp.value = `${String(Math.floor(totalMin / 60)).padStart(2, "0")}:${String(totalMin % 60).padStart(2, "0")}`;
          }
        }
        if (schedInp) schedInp.value = preset;
        form.querySelectorAll("[data-light-preset]").forEach((c) => {
          c.classList.toggle("selected", c === btn);
        });
      });
    });

    // Quick Lux -> PPFD conversion factor preset chips
    root.querySelectorAll("[data-lux-factor]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const inp = root.querySelector("#env-form [name='lux_to_ppfd_factor']");
        if (inp) inp.value = btn.dataset.luxFactor;
      });
    });

    // Environment form submit
    root.getElementById("env-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      data.light_schedule_enabled = fd.get("light_schedule_enabled") !== null;
      data.light_auto_stage_flip = fd.get("light_auto_stage_flip") !== null;
      data.auto_snapshot_enabled = fd.get("auto_snapshot_enabled") !== null;
      data.auto_snapshot_only_lights_on = fd.get("auto_snapshot_only_lights_on") !== null;
      data.power_entity_ids = fd.getAll("power_entity_ids").filter(Boolean);
      data.energy_entity_ids = fd.getAll("energy_entity_ids").filter(Boolean);
      const numFields = [
        "light_wattage",
        "light_high_temp_cutoff_c",
        "auto_snapshot_offset_min",
        "lux_to_ppfd_factor",
        "target_dli_min",
        "target_dli_max",
        "electricity_rate",
        "leaf_temp_offset_c",
        "target_vpd_min",
        "target_vpd_max",
        "target_temp_min_c",
        "target_temp_max_c",
        "target_humidity_min",
        "target_humidity_max",
      ];
      for (const k of Object.keys(data)) {
        if (data[k] === "") {
          data[k] = null;
        } else if (numFields.includes(k)) {
          data[k] = parseFloat(data[k]);
        }
      }
      try {
        if (this._modal.data?.id) {
          await this._api.updateEnvironment(this._modal.data.id, data);
          this._showToast("Environment updated");
        } else {
          await this._api.createEnvironment(data);
          this._showToast("Environment created!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    root.querySelectorAll("[data-reset-env-energy]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const eid = btn.dataset.resetEnvEnergy;
        this._openConfirm({
          title: "↺ Reset Energy Counters",
          message: "Reset this environment's cumulative kWh, electricity cost, and daily energy snapshots to 0?",
          confirmLabel: "Reset Counters",
          onConfirm: async () => {
            await this._api.resetEnvironmentEnergy(eid);
            this._modal = null;
            await this._refreshState();
            this._showToast("Energy counters reset to 0");
          },
        });
      });
    });

    // Timelapse modal target switch & submit (Issue #3)
    root.getElementById("tl-target-type")?.addEventListener("change", (e) => {
      const mode = e.target.value;
      const pField = root.getElementById("tl-plant-field");
      const eField = root.getElementById("tl-env-field");
      const incWrap = root.getElementById("tl-include-env-wrap");
      if (pField) pField.style.display = mode === "plant" ? "" : "none";
      if (eField) eField.style.display = mode === "environment" ? "" : "none";
      if (incWrap) incWrap.style.display = mode === "plant" ? "inline-flex" : "none";
    });

    root.getElementById("timelapse-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const targetType = fd.get("target_type") || "plant";
      const payload = {
        plant_id: targetType === "plant" ? (fd.get("plant_id") || null) : null,
        environment_id: targetType === "environment" ? (fd.get("environment_id") || null) : null,
        stage: fd.get("stage") || null,
        start_date: fd.get("start_date") || null,
        end_date: fd.get("end_date") || null,
        output_format: fd.get("output_format") || "auto",
        fps: parseFloat(fd.get("fps") || "4") || 4,
        max_width: parseInt(fd.get("max_width") || "720", 10) || 720,
        show_overlay: fd.get("show_overlay") !== null,
        include_environment_photos:
          targetType === "plant" && fd.get("include_environment_photos") !== null,
        title: (fd.get("title") || "").trim() || null,
      };
      this._modal = {
        type: "timelapse",
        data: {
          ...this._modal.data,
          ...payload,
          target_type: targetType,
          generating: true,
          error: "",
        },
      };
      this._render();
      try {
        const res = await this._api.generateTimelapse(payload);
        await this._refreshState();
        this._modal = {
          type: "timelapse",
          data: {
            ...this._modal.data,
            generating: false,
            error: "",
            capabilities: res.capabilities || this._state.meta?.timelapse_capabilities || {},
            result: res.timelapse || null,
          },
        };
        this._render();
        this._showToast("🎬 Timelapse generated!");
      } catch (err) {
        this._modal = {
          type: "timelapse",
          data: {
            ...this._modal.data,
            generating: false,
            error: err.message || String(err),
          },
        };
        this._render();
      }
    });

    // Grow Expense form submit (Issue #12)
    root.getElementById("expense-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      data.amount = parseFloat(data.amount || "0") || 0;
      for (const k of Object.keys(data)) {
        if (data[k] === "") data[k] = null;
      }
      try {
        if (this._modal.data?.id) {
          await this._api.updateExpense(this._modal.data.id, data);
          this._showToast("Expense updated!");
        } else {
          await this._api.createExpense(data);
          this._showToast("Expense logged!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Climate Control & ESPHome MIMO modal (Issues #5 & #6)
    root.querySelectorAll("[data-climate-subtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this._modal.data = { ...this._modal.data, subTab: btn.dataset.climateSubtab };
        this._render();
      });
    });

    root.getElementById("climate-control-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const env = this._modal?.data?.env;
      if (!env) return;
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      const floatKeys = [
        "day_temp_target_c",
        "night_temp_target_c",
        "day_humidity_target",
        "night_humidity_target",
        "day_vpd_target",
        "night_vpd_target",
        "day_light_intensity_pct",
        "climate_deadband_temp_c",
        "climate_deadband_rh",
        "climate_deadband_vpd",
        "thermal_dim_start_c",
      ];
      const intKeys = [
        "sunrise_sunset_ramp_min",
        "exhaust_min_pct",
        "exhaust_max_pct",
        "exhaust_failsafe_pct",
        "thermal_dim_min_pct",
      ];
      for (const k of Object.keys(data)) {
        if (data[k] === "") {
          data[k] = null;
        } else if (floatKeys.includes(k)) {
          data[k] = parseFloat(data[k]);
        } else if (intKeys.includes(k)) {
          data[k] = parseInt(data[k], 10);
        }
      }
      try {
        await this._api.updateEnvironment(env.id, data);
        await this._refreshState();
        this._showToast("🌡️ Climate control settings saved!");
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    root.getElementById("esphome-mimo-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const env = this._modal?.data?.env;
      if (!env) return;
      const fd = new FormData(e.target);
      const cfg = Object.fromEntries(fd.entries());
      cfg.auto_sync = fd.get("auto_sync") !== null;
      for (const k of Object.keys(cfg)) {
        if (cfg[k] === "") delete cfg[k];
      }
      try {
        await this._api.updateEnvironment(env.id, { esphome_mimo_config: cfg });
        await this._refreshState();
        this._showToast("🤖 ESPHome MIMO bindings saved!");
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    root.getElementById("btn-sync-esphome-now")?.addEventListener("click", async () => {
      const env = this._modal?.data?.env;
      if (!env) return;
      try {
        const res = await this._api.syncController(env.id, true);
        await this._refreshState();
        this._showToast(
          res?.synced
            ? `🤖 Synced ${(res.pushed || []).length} setpoint(s) to ESPHome!`
            : `Sync: ${res?.error || res?.reason || "check entity bindings"}`,
          !res?.synced
        );
      } catch (err) {
        this._showToast(`Sync error: ${err.message || err}`, true);
      }
    });

    root.getElementById("stage-recipes-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const env = this._modal?.data?.env;
      if (!env) return;
      const fd = new FormData(e.target);
      const recipes = {};
      for (const [key, rawVal] of fd.entries()) {
        if (!key.includes("__") || rawVal === "") continue;
        const [st, field] = key.split("__");
        if (!recipes[st]) recipes[st] = {};
        recipes[st][field] = parseFloat(rawVal);
      }
      try {
        await this._api.updateEnvironment(env.id, { stage_climate_recipes: recipes });
        await this._refreshState();
        this._showToast("📋 Stage climate recipes saved!");
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    root.getElementById("btn-reset-stage-recipes")?.addEventListener("click", async () => {
      const env = this._modal?.data?.env;
      if (!env) return;
      try {
        await this._api.updateEnvironment(env.id, { stage_climate_recipes: {} });
        await this._refreshState();
        this._showToast("↺ Stage recipes reset to defaults");
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Light Control modal actions (Issue #30)
    root.getElementById("btn-light-toggle-enabled")?.addEventListener("click", async () => {
      const env = this._modal?.data;
      if (!env) return;
      const liveEnv =
        (this._state.environments || []).find((e) => e.id === env.id) || env;
      const nextVal = !liveEnv.light_schedule_enabled;
      try {
        await this._api.setLightSchedule(env.id, { light_schedule_enabled: nextVal });
        await this._refreshState();
        this._showToast(nextVal ? "💡 Automated light timer enabled!" : "⏹ Automated light timer disabled");
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    root.getElementById("light-schedule-quick-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const env = this._modal?.data;
      if (!env) return;
      const fd = new FormData(e.target);
      const cutoffRaw = fd.get("light_high_temp_cutoff_c");
      const data = {
        light_schedule: fd.get("light_schedule") || "18/6",
        light_on_time: fd.get("light_on_time") || "06:00",
        light_off_time: fd.get("light_off_time") || "00:00",
        light_auto_stage_flip: fd.get("light_auto_stage_flip") !== null,
        light_high_temp_cutoff_c: cutoffRaw !== null && cutoffRaw !== "" ? parseFloat(cutoffRaw) : null,
      };
      try {
        await this._api.setLightSchedule(env.id, data);
        await this._refreshState();
        this._showToast("💡 Light schedule saved!");
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    root.getElementById("light-override-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const env = this._modal?.data;
      if (!env) return;
      const fd = new FormData(e.target);
      const mode = fd.get("mode");
      const dur = fd.get("duration");
      const opts = { mode };
      if (dur === "next_cycle") {
        opts.until_next_cycle = true;
      } else if (dur !== "indefinite") {
        opts.duration_minutes = parseInt(dur, 10) || 60;
      }
      try {
        await this._api.overrideLight(env.id, opts);
        await this._refreshState();
        this._showToast(`⚡ Applied light override: ${mode.replace("_", " ")}`);
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    root.getElementById("btn-light-resume")?.addEventListener("click", async () => {
      const env = this._modal?.data;
      if (!env) return;
      try {
        await this._api.overrideLight(env.id, { mode: null });
        await this._refreshState();
        this._showToast("▶️ Resumed automated light schedule!");
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Helper to collect nutrient rows from either #log-form or #preset-form
    const collectNutrientRows = (container) => {
      const nutrients = [];
      container?.querySelectorAll(".nutrient-row").forEach((row) => {
        const name = row.querySelector("[name='nut_name']")?.value?.trim();
        const amount = row.querySelector("[name='nut_amount']")?.value?.trim();
        const unit = row.querySelector("[name='nut_unit']")?.value?.trim() || "mL/L";
        if (name) nutrients.push({ name, amount, unit });
      });
      return nutrients;
    };

    const updateScaledMixPreview = () => {
      const logForm = root.getElementById("log-form");
      const preview = root.getElementById("scaled-mix-preview");
      if (!logForm || !preview) return;
      const vol = logForm.querySelector("[name='water_volume_ml']")?.value;
      const nutrients = collectNutrientRows(logForm);
      preview.innerHTML = renderScaledMixHtml(nutrients, vol);
    };

    // Log form interactive chips, preset picker & nutrient rows
    root.querySelectorAll("[data-log-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const plantSel = root.querySelector("#log-form [name='plant_id']")?.value || "";
        this._modal.data = {
          ...this._modal.data,
          plant_id: plantSel,
          log_type: btn.dataset.logType,
        };
        this._render();
      });
    });

    root.getElementById("log-preset-select")?.addEventListener("change", (e) => {
      const presetId = e.target.value;
      if (!presetId) return;
      const pr = (this._state.nutrient_presets || []).find((p) => p.id === presetId);
      if (!pr) return;
      const form = root.getElementById("log-form");
      const volVal = form?.querySelector("[name='water_volume_ml']")?.value || "";
      const plantSel = form?.querySelector("[name='plant_id']")?.value || "";
      const dtVal = form?.querySelector("[name='logged_at']")?.value || "";
      const stVal = form?.querySelector("[name='status']")?.value || "completed";
      this._modal.data = {
        ...this._modal.data,
        plant_id: plantSel,
        log_type: "feed",
        preset_id: pr.id,
        title: pr.name,
        logged_at_local: dtVal,
        status: stVal,
        water_volume_ml: volVal !== "" ? parseFloat(volVal) : null,
        ph: pr.target_ph,
        ec: pr.target_ec,
        ppm: pr.target_ppm,
        nutrients: (pr.nutrients || []).map((n) => ({ ...n })),
        notes: pr.notes || "",
        save_as_recipe: false,
      };
      this._render();
    });

    root.getElementById("log-save-as-recipe")?.addEventListener("change", (e) => {
      const box = root.getElementById("save-as-recipe-fields");
      const nameInput = root.getElementById("log-recipe-name");
      if (box) box.style.display = e.target.checked ? "grid" : "none";
      if (e.target.checked && nameInput) {
        nameInput.required = true;
        if (!nameInput.value.trim()) {
          const titleVal = root.querySelector("#log-form [name='title']")?.value?.trim();
          if (titleVal) nameInput.value = titleVal;
        }
      } else if (nameInput) {
        nameInput.required = false;
      }
    });

    root.querySelector("[data-add-nutrient]")?.addEventListener("click", () => {
      const list = root.getElementById("nutrients-list");
      if (!list) return;
      const row = document.createElement("div");
      row.className = "nutrient-row";
      row.innerHTML = `
        <input class="input" name="nut_name" placeholder="Nutrient name" />
        <input class="input" type="number" step="0.1" name="nut_amount" placeholder="Qty" />
        <select class="select" name="nut_unit">${NUTRIENT_UNITS.map((u) => `<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`).join("")}</select>
        <button type="button" class="btn btn-sm btn-danger">✕</button>
      `;
      row.querySelector("button").addEventListener("click", () => {
        row.remove();
        updateScaledMixPreview();
      });
      list.appendChild(row);
    });

    root.querySelectorAll("[data-remove-nutrient]").forEach((btn) => {
      btn.addEventListener("click", () => {
        btn.closest(".nutrient-row")?.remove();
        updateScaledMixPreview();
      });
    });

    // Live auto-scaling mix preview & future-date status sync inside #log-form
    const logFormEl = root.getElementById("log-form");
    if (logFormEl) {
      logFormEl.addEventListener("input", updateScaledMixPreview);
      logFormEl.addEventListener("change", (e) => {
        if (e.target.id === "log-datetime-input") {
          const picked = new Date(e.target.value);
          const statusSel = root.getElementById("log-status-select");
          if (statusSel && !Number.isNaN(picked.getTime())) {
            statusSel.value = picked.getTime() - Date.now() > 300000 ? "planned" : "completed";
          }
        } else if (e.target.name === "plant_id") {
          const volVal = logFormEl.querySelector("[name='water_volume_ml']")?.value || "";
          const dtVal = logFormEl.querySelector("[name='logged_at']")?.value || "";
          const stVal = logFormEl.querySelector("[name='status']")?.value || "completed";
          this._modal.data = {
            ...this._modal.data,
            plant_id: e.target.value,
            logged_at_local: dtVal,
            status: stVal,
            water_volume_ml: volVal !== "" ? parseFloat(volVal) : null,
            nutrients: collectNutrientRows(logFormEl),
          };
          this._render();
        } else {
          updateScaledMixPreview();
        }
      });
    }

    root.getElementById("log-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const fd = new FormData(form);
      const loggedAtIso = fromLocalDatetimeInput(fd.get("logged_at"));
      const data = {
        log_type: fd.get("log_type"),
        plant_id: fd.get("plant_id") || null,
        title: fd.get("title") || null,
        notes: fd.get("notes") || null,
        training_method: fd.get("training_method") || null,
        status: fd.get("status") || "completed",
      };
      if (loggedAtIso) data.logged_at = loggedAtIso;
      for (const nf of ["water_volume_ml", "ph", "ec", "ppm", "runoff_ph", "runoff_ec", "height_cm"]) {
        const val = fd.get(nf);
        if (val !== null && val !== "") {
          data[nf] = parseFloat(val);
        } else if (this._modal.data?.id) {
          data[nf] = null;
        }
      }
      const rawNutrients = collectNutrientRows(form);
      if (rawNutrients.length) {
        data.nutrients = scaleNutrientsForVolume(rawNutrients, data.water_volume_ml);
      } else if (this._modal.data?.id) {
        data.nutrients = [];
      }

      let saveAsRecipe = null;
      if (
        !this._modal.data?.id &&
        data.log_type === "feed" &&
        fd.get("save_as_recipe") !== null
      ) {
        saveAsRecipe = buildInlineFeedRecipePayload({
          recipeName: fd.get("recipe_name"),
          fallbackTitle: data.title,
          stage: fd.get("recipe_stage"),
          weekStart: fd.get("recipe_week_start"),
          weekEnd: fd.get("recipe_week_end"),
          ph: data.ph,
          ec: data.ec,
          ppm: data.ppm,
          nutrients: rawNutrients,
          notes: data.notes,
        });
        if (!saveAsRecipe) {
          this._showToast("Add at least one nutrient ingredient to save a Feed Recipe", true);
          return;
        }
      }

      try {
        if (this._modal.data?.id) {
          await this._api.updateLog(this._modal.data.id, data);
          this._showToast("Journal entry updated!");
        } else if (
          this._modal.data?.batch_plant_ids?.length ||
          this._modal.data?.batch_environment_id
        ) {
          const splitVol = fd.get("split_water_volume") !== null;
          const res = await this._api.createBatchLog(data, {
            plant_ids: this._modal.data.batch_plant_ids || null,
            environment_id: this._modal.data.batch_environment_id || null,
            split_water_volume: splitVol,
            save_as_recipe: saveAsRecipe,
          });
          this._selectedPlantIds.clear();
          this._multiSelectMode = false;
          this._showToast(
            res?.saved_preset
              ? `Logged for ${res?.count ?? 0} plants & saved recipe "${res.saved_preset.name}"!`
              : `Logged action for ${res?.count ?? 0} plants!`
          );
        } else {
          const res = await this._api.createLog(data, { save_as_recipe: saveAsRecipe });
          this._showToast(
            res?.saved_preset
              ? `Journal entry & Feed Recipe "${res.saved_preset.name}" saved!`
              : data.status === "planned"
              ? "Planned entry scheduled!"
              : "Journal entry saved!"
          );
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Feed Recipe (Nutrient Preset) form submit
    root.getElementById("preset-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const fd = new FormData(form);
      const data = {
        name: (fd.get("name") || "").trim(),
        stage: fd.get("stage") || null,
        notes: fd.get("notes") || null,
        nutrients: collectNutrientRows(form),
      };
      for (const intF of ["week_start", "week_end"]) {
        const val = fd.get(intF);
        data[intF] = val !== null && val !== "" ? parseInt(val, 10) : null;
      }
      for (const floatF of ["target_ph", "target_ec", "target_ppm"]) {
        const val = fd.get(floatF);
        data[floatF] = val !== null && val !== "" ? parseFloat(val) : null;
      }

      try {
        if (this._modal.data?.id) {
          await this._api.updatePreset(this._modal.data.id, data);
          this._showToast("Feed recipe updated!");
        } else {
          await this._api.createPreset(data);
          this._showToast("Feed recipe created!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Photo modal mode toggle & submit
    root.querySelectorAll("[data-photo-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const plantSel = root.querySelector("#photo-form [name='plant_id']")?.value || "";
        this._modal.data = {
          ...this._modal.data,
          plant_id: plantSel,
          mode: btn.dataset.photoMode,
        };
        this._render();
      });
    });

    root.getElementById("photo-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const mode = fd.get("mode");
      if (mode === "upload") {
        const rawTaken = fd.get("taken_at");
        if (rawTaken) {
          const iso = fromLocalDatetimeInput(rawTaken);
          if (iso) fd.set("taken_at", iso);
        } else {
          fd.delete("taken_at");
        }
      }
      try {
        if (mode === "upload") {
          await this._api.uploadPhoto(fd);
          this._showToast("Photo uploaded!");
        } else {
          await this._api.captureCameraPhoto({
            camera_entity_id: fd.get("camera_entity_id"),
            plant_id: fd.get("plant_id") || null,
            stage: fd.get("stage") || null,
            caption: fd.get("caption") || null,
          });
          this._showToast("Camera snapshot captured!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Photo error: ${err.message || err}`, true);
      }
    });

    // Lightbox actions
    root.querySelector("[data-set-cover]")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      await this._api.setCoverPhoto(btn.dataset.plantId, btn.dataset.setCover);
      this._modal = null;
      await this._refreshState();
      this._showToast("Cover photo updated!");
    });

    root.querySelector("[data-delete-photo]")?.addEventListener("click", (e) => {
      const photoId = e.currentTarget.dataset.deletePhoto;
      this._openConfirm({
        title: "🗑 Delete Photo",
        message: "Delete this photo permanently from your grow journal?",
        confirmLabel: "Delete Photo",
        onConfirm: async () => {
          await this._api.deletePhoto(photoId);
          await this._refreshState();
          this._showToast("Photo deleted");
        },
      });
    });

    // Stage transition modal (past/now/future scheduling)
    const stageDateInp = root.getElementById("stage-date-input");
    if (stageDateInp) {
      const updateStageModeUi = () => {
        const todayDefault = root.querySelector("#stage-form [name='today_default']")?.value || "";
        const isFuture = Boolean(stageDateInp.value && todayDefault && stageDateInp.value > todayDefault);
        const schedBox = root.getElementById("stage-schedule-options");
        const submitBtn = root.getElementById("stage-submit-btn");
        if (schedBox) schedBox.style.display = isFuture ? "block" : "none";
        if (submitBtn) {
          const lbl = submitBtn.dataset.targetLabel || "Stage";
          submitBtn.textContent = isFuture ? `📅 Schedule Move to ${lbl}` : `Move to ${lbl}`;
        }
      };
      stageDateInp.addEventListener("change", updateStageModeUi);
      updateStageModeUi();
    }

    root.getElementById("stage-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const notes = (fd.get("notes") || "").trim() || null;
      const pickedDate = (fd.get("changed_at") || "").trim();
      const todayDefault = fd.get("today_default") || "";
      const isFuture = Boolean(pickedDate && todayDefault && pickedDate > todayDefault);
      const { plant, targetStage } = this._modal.data;
      try {
        if (isFuture) {
          const autoApply = fd.get("auto_apply") !== null;
          await this._api.scheduleStageChange(plant.id, targetStage, pickedDate, autoApply, notes);
          this._modal = null;
          await this._refreshState();
          this._showToast(`Scheduled ${plant.name} → ${STAGE_META[targetStage]?.label || targetStage} on ${formatDate(pickedDate)}`);
        } else {
          const changedAt = pickedDate && pickedDate !== todayDefault ? pickedDate : null;
          await this._api.setPlantStage(plant.id, targetStage, notes, changedAt);
          this._modal = null;
          await this._refreshState();
          this._showToast(`Moved ${plant.name} to ${STAGE_META[targetStage]?.label || targetStage}`);
        }
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Stage History add/edit form submit
    root.getElementById("stage-history-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const stage = fd.get("stage");
      const startedAt = fd.get("started_at");
      const notes = (fd.get("notes") || "").trim() || null;
      const { plant, history } = this._modal.data;
      try {
        if (history?.id) {
          await this._api.updateStageHistory(history.id, { stage, started_at: startedAt, notes });
          this._showToast("Stage history updated!");
        } else {
          await this._api.addStageHistory(plant.id, stage, startedAt, notes);
          this._showToast("Past stage added!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Confirmation modal action
    root.getElementById("confirm-modal-ok")?.addEventListener("click", async () => {
      const fn = this._modal?.data?.onConfirm;
      this._modal = null;
      this._render();
      if (typeof fn === "function") {
        try {
          await fn();
        } catch (err) {
          this._showToast(`Error: ${err.message || err}`, true);
        }
      }
    });

    // Harvest form submit
    root.getElementById("harvest-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const { plant } = this._modal.data;
      const data = {
        harvested_at: fd.get("harvested_at") || null,
        grow_cycle_id: fd.get("grow_cycle_id") || null,
        cure_start_at: fd.get("cure_start_at") || null,
        aroma_notes: fd.get("aroma_notes") || null,
        effect_notes: fd.get("effect_notes") || null,
        notes: fd.get("notes") || null,
        set_plant_stage: fd.get("set_plant_stage") || null,
        is_keeper: fd.get("is_keeper") !== null,
      };
      for (const ff of ["wet_weight_g", "dry_weight_g", "trim_weight_g", "cure_rh_pct", "light_wattage_override"]) {
        const v = fd.get(ff);
        data[ff] = v !== null && v !== "" ? parseFloat(v) : null;
      }
      for (const intF of ["dry_days", "rating"]) {
        const v = fd.get(intF);
        data[intF] = v !== null && v !== "" ? parseInt(v, 10) : null;
      }
      try {
        await this._api.upsertHarvest(plant.id, data);
        this._modal = null;
        if (this._tab === "plants" && this._selectedPlantId === plant.id) {
          this._plantSubTab = "harvest";
        }
        await this._refreshState();
        this._showToast(`Saved harvest for ${plant.name}!`);
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Curing jar check form submit
    root.getElementById("curing-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const { harvest } = this._modal.data;
      const data = {
        logged_at: fromLocalDatetimeInput(fd.get("logged_at")),
        burped: fd.get("burped") !== null,
        notes: fd.get("notes") || null,
      };
      for (const ff of ["jar_rh_pct", "jar_temp_c"]) {
        const v = fd.get(ff);
        data[ff] = v !== null && v !== "" ? parseFloat(v) : null;
      }
      try {
        await this._api.addCuringLog(harvest.id, data);
        this._modal = null;
        await this._refreshState();
        this._showToast("Jar check logged!");
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Grow Cycle form submit
    root.getElementById("cycle-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = {
        name: (fd.get("name") || "").trim(),
        started_at: fd.get("started_at") || null,
        ended_at: fd.get("ended_at") || null,
        status: fd.get("status") || "active",
        notes: fd.get("notes") || null,
      };
      try {
        if (this._modal.data?.id) {
          await this._api.updateGrowCycle(this._modal.data.id, data);
          this._showToast("Grow cycle updated!");
        } else {
          await this._api.createGrowCycle(data);
          this._showToast("Grow cycle created!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Reminder form submit
    root.getElementById("reminder-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const dueIso = fromLocalDatetimeInput(fd.get("due_at"));
      const recRaw = fd.get("recurrence_days");
      const moistRaw = fd.get("moisture_threshold");
      const data = {
        title: (fd.get("title") || "").trim(),
        action_type: fd.get("action_type") || "water",
        due_at: dueIso,
        plant_id: fd.get("plant_id") || null,
        environment_id: fd.get("environment_id") || null,
        preset_id: fd.get("preset_id") || null,
        recurrence_days: recRaw !== null && recRaw !== "" ? parseInt(recRaw, 10) : null,
        moisture_threshold: moistRaw !== null && moistRaw !== "" ? parseFloat(moistRaw) : null,
        auto_log_on_complete: fd.get("auto_log_on_complete") !== null,
        notes: fd.get("notes") || null,
      };
      const statusVal = fd.get("status");
      if (statusVal) data.status = statusVal;
      try {
        if (this._modal.data?.id) {
          await this._api.updateReminder(this._modal.data.id, data);
          this._showToast("Reminder updated!");
        } else {
          await this._api.createReminder(data);
          this._showToast("Reminder scheduled!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Pollen Vault form submit
    root.getElementById("pollen-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      const added = resolveCatalogueFields(data, ["donor_strain"]);
      for (const k of Object.keys(data)) {
        if (data[k] === "") data[k] = null;
      }
      try {
        if (added.donor_strain) {
          await this._api.createStrain({ name: added.donor_strain });
        }
        if (this._modal.data?.id) {
          await this._api.updatePollenBatch(this._modal.data.id, data);
          this._showToast("Pollen batch updated!");
        } else {
          await this._api.createPollenBatch(data);
          this._showToast("Pollen stored in vault!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Breeding Cross form submit
    root.getElementById("cross-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      for (const k of Object.keys(data)) {
        if (data[k] === "") data[k] = null;
      }
      try {
        if (this._modal.data?.id) {
          await this._api.updateBreedingCross(this._modal.data.id, data);
          this._showToast("Breeding cross updated!");
        } else {
          await this._api.createBreedingCross(data);
          this._showToast("Breeding cross created!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Harvest Seeds & Auto-Mint form submit
    root.getElementById("harvest-seeds-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const cross = this._modal.data;
      const countRaw = fd.get("seed_count");
      const data = {
        harvested_at: fd.get("harvested_at") || null,
        seed_count: countRaw !== null && countRaw !== "" ? parseInt(countRaw, 10) : 0,
        batch_name: (fd.get("batch_name") || "").trim() || cross.name,
        seed_type: fd.get("seed_type") || "regular",
        breeder: fd.get("breeder") || null,
        storage_location: fd.get("storage_location") || null,
        mint_seedbank: fd.get("mint_seedbank") !== null,
        notes: fd.get("notes") || null,
      };
      try {
        const res = await this._api.harvestCrossSeeds(cross.id, data);
        this._modal = null;
        await this._refreshState();
        this._showToast(
          res?.seed_batch
            ? `Harvested ${data.seed_count} seeds & minted Seedbank batch!`
            : "Seed harvest recorded!"
        );
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Pheno Hunt form submit
    root.getElementById("pheno-hunt-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      const added = resolveCatalogueFields(data, ["strain", "breeder"]);
      for (const k of Object.keys(data)) {
        if (data[k] === "") data[k] = null;
      }
      try {
        if (added.breeder) await this._api.createBreeder({ name: added.breeder });
        if (added.strain) {
          await this._api.createStrain({ name: added.strain, breeder: data.breeder });
        }
        if (this._modal.data?.id) {
          await this._api.updatePhenoHunt(this._modal.data.id, data);
          this._showToast("Pheno hunt updated!");
        } else {
          const res = await this._api.createPhenoHunt(data);
          if (res?.pheno_hunt?.id) this._selectedPhenoHuntId = res.pheno_hunt.id;
          this._showToast("Pheno hunt created!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Pheno Score form submit
    root.getElementById("pheno-score-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const { hunt } = this._modal.data;
      const plantId = fd.get("plant_id");
      if (!plantId) {
        this._showToast("Please select a plant first", true);
        return;
      }
      const data = {
        pheno_code: (fd.get("pheno_code") || "").trim() || null,
        status: fd.get("status") || "evaluating",
        internode_spacing: fd.get("internode_spacing") || null,
        terpene_notes: fd.get("terpene_notes") || null,
        notes: fd.get("notes") || null,
      };
      for (const intF of ["vigor", "resin_density", "pest_mold_resistance", "aroma_score", "flower_days"]) {
        const v = fd.get(intF);
        data[intF] = v !== null && v !== "" ? parseInt(v, 10) : null;
      }
      for (const flF of ["stretch_factor", "yield_g"]) {
        const v = fd.get(flF);
        data[flF] = v !== null && v !== "" ? parseFloat(v) : null;
      }
      try {
        await this._api.upsertPhenoScore(hunt.id, plantId, data);
        this._modal = null;
        await this._refreshState();
        this._showToast("Phenotype scorecard saved!");
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Reservoir form submit
    root.getElementById("reservoir-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      data.auto_trim_enabled = fd.get("auto_trim_enabled") !== null;
      for (const k of Object.keys(data)) {
        if (data[k] === "") data[k] = null;
      }
      try {
        if (this._modal.data?.id) {
          await this._api.updateReservoir(this._modal.data.id, data);
          this._showToast("Reservoir updated!");
        } else {
          await this._api.createReservoir(data);
          this._showToast("Reservoir created!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Dosing channel form submit
    root.getElementById("dosing-channel-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const { reservoir, channel } = this._modal.data;
      const data = Object.fromEntries(fd.entries());
      data.reservoir_id = reservoir.id;
      data.enabled = fd.get("enabled") !== null;
      for (const k of Object.keys(data)) {
        if (data[k] === "") data[k] = null;
      }
      try {
        if (channel?.id) {
          await this._api.updateDosingChannel(channel.id, data);
          this._showToast("Dosing channel updated!");
        } else {
          await this._api.createDosingChannel(data);
          this._showToast("Dosing channel added!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Ordered Batch Mix form submit
    root.getElementById("mix-batch-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const reservoir = this._modal.data;
      const presetId = fd.get("preset_id");
      const volL = parseFloat(fd.get("target_volume_l"));
      try {
        const res = await this._api.mixReservoirBatch(reservoir.id, presetId, volL);
        this._modal = null;
        await this._refreshState();
        this._showToast(`Batch mix complete (${res?.run?.dosed_ml ?? 0} mL dosed)!`);
      } catch (err) {
        this._showToast(`Batch mix aborted: ${err.message || err}`, true);
        await this._refreshState();
      }
    });

    // Calibrate / Prime / Manual Dose channel handlers
    root.getElementById("btn-prime-channel")?.addEventListener("click", async () => {
      const ch = this._modal.data;
      const ml = parseFloat(root.getElementById("quick-dose-ml")?.value || "5");
      try {
        await this._api.doseChannel(ch.id, ml, "prime");
        await this._refreshState();
        this._showToast(`Primed ${ch.name} (${ml} mL)`);
      } catch (err) {
        this._showToast(`Prime failed: ${err.message || err}`, true);
      }
    });

    root.getElementById("btn-manual-dose-channel")?.addEventListener("click", async () => {
      const ch = this._modal.data;
      const ml = parseFloat(root.getElementById("quick-dose-ml")?.value || "5");
      try {
        await this._api.doseChannel(ch.id, ml, "manual_dose");
        await this._refreshState();
        this._showToast(`Dosed ${ml} mL on ${ch.name}`);
      } catch (err) {
        this._showToast(`Dose blocked: ${err.message || err}`, true);
      }
    });

    root.getElementById("calibrate-channel-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const ch = this._modal.data;
      const secs = parseFloat(fd.get("test_seconds"));
      const ml = parseFloat(fd.get("measured_ml"));
      if (!(secs > 0 && ml > 0)) return;
      const rate = Math.round((ml / secs) * 1000) / 1000;
      try {
        await this._api.updateDosingChannel(ch.id, { flow_rate_ml_s: rate });
        this._modal = null;
        await this._refreshState();
        this._showToast(`Calibrated ${ch.name} to ${rate} mL/s!`);
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Fertigation Schedule form submit
    root.getElementById("fertigation-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const { plant } = this._modal.data;
      const data = Object.fromEntries(fd.entries());
      data.use_shared_pump = fd.get("use_shared_pump") !== null;
      const rawFixed = (data.fixed_times || "").trim();
      data.fixed_times = rawFixed
        ? rawFixed.split(",").map((s) => s.trim()).filter(Boolean)
        : [];
      for (const k of Object.keys(data)) {
        if (data[k] === "") data[k] = null;
      }
      try {
        await this._api.upsertFertigationSchedule(plant.id, data);
        this._modal = null;
        await this._refreshState();
        this._showToast(`Saved fertigation schedule for ${plant.name}!`);
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Batch Stage transition modal
    const batchDateInp = root.getElementById("batch-stage-date");
    if (batchDateInp) {
      const updateBatchStageUi = () => {
        const todayDefault = root.querySelector("#batch-stage-form [name='today_default']")?.value || "";
        const isFuture = Boolean(batchDateInp.value && todayDefault && batchDateInp.value > todayDefault);
        const box = root.getElementById("batch-stage-schedule-opts");
        const btn = root.getElementById("batch-stage-submit");
        if (box) box.style.display = isFuture ? "block" : "none";
        if (btn) btn.textContent = isFuture ? "📅 Schedule Batch Transition" : "🔄 Update Stages";
      };
      batchDateInp.addEventListener("change", updateBatchStageUi);
      updateBatchStageUi();
    }

    root.getElementById("batch-stage-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const { plantIds, environmentId } = this._modal.data;
      const stage = fd.get("stage");
      const notes = (fd.get("notes") || "").trim() || null;
      const pickedDate = (fd.get("changed_at") || "").trim();
      const todayDefault = fd.get("today_default") || "";
      const changedAt = pickedDate && pickedDate !== todayDefault ? pickedDate : null;
      const autoApply = fd.get("auto_apply") !== null;
      try {
        const res = await this._api.setBatchPlantStage({
          plant_ids: plantIds,
          environment_id: environmentId,
          stage,
          notes,
          changed_at: changedAt,
          auto_apply: autoApply,
        });
        this._modal = null;
        this._selectedPlantIds.clear();
        this._multiSelectMode = false;
        await this._refreshState();
        const cnt = res?.count ?? 0;
        this._showToast(
          res?.scheduled
            ? `Scheduled ${cnt} plants → ${STAGE_META[stage]?.label || stage}`
            : `Moved ${cnt} plants to ${STAGE_META[stage]?.label || stage}!`
        );
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Batch Move plants modal
    root.getElementById("batch-move-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const { plantIds } = this._modal.data;
      const envId = fd.get("environment_id") || null;
      try {
        const res = await this._api.batchMovePlants(plantIds, envId);
        this._modal = null;
        this._selectedPlantIds.clear();
        this._multiSelectMode = false;
        await this._refreshState();
        this._showToast(`Moved ${res?.count ?? 0} plants!`);
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Seedbank Pack create/edit modal (Issue #13 + #40)
    root.getElementById("seed-batch-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      const added = resolveCatalogueFields(data, ["name", "breeder"]);
      for (const intF of [
        "pack_size",
        "seed_count",
        "expected_flower_days",
        "germinated_attempted",
        "germinated_succeeded",
      ]) {
        if (intF in data) {
          data[intF] = data[intF] !== "" ? parseInt(data[intF], 10) : null;
        }
      }
      for (const k of Object.keys(data)) {
        if (data[k] === "") data[k] = null;
      }
      if (!data.name) {
        this._showToast("Please select or enter a Strain name", true);
        return;
      }
      try {
        if (added.breeder) await this._api.createBreeder({ name: added.breeder });
        if (added.name) {
          await this._api.createStrain({
            name: added.name,
            breeder: data.breeder,
            expected_flower_days: data.expected_flower_days,
          });
        }
        if (this._modal.data?.id) {
          await this._api.updateSeedBatch(this._modal.data.id, data);
          this._showToast("Seed pack updated!");
        } else {
          await this._api.createSeedBatch(data);
          this._showToast("Seed pack added to Vault!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Breeder Catalogue create/edit modal (Issue #40)
    root.getElementById("breeder-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      for (const k of Object.keys(data)) {
        if (data[k] === "") data[k] = null;
      }
      try {
        if (this._modal.data?.id) {
          await this._api.updateBreeder(this._modal.data.id, data);
          this._showToast("Breeder updated!");
        } else {
          await this._api.createBreeder(data);
          this._showToast("Breeder added to Catalogue!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Strain Catalogue create/edit modal (Issue #40)
    root.getElementById("strain-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      if (data.expected_flower_days !== undefined && data.expected_flower_days !== "") {
        data.expected_flower_days = parseInt(data.expected_flower_days, 10);
      } else {
        data.expected_flower_days = null;
      }
      for (const k of Object.keys(data)) {
        if (data[k] === "") data[k] = null;
      }
      try {
        if (this._modal.data?.id) {
          await this._api.updateStrain(this._modal.data.id, data);
          this._showToast("Strain updated!");
        } else {
          await this._api.createStrain(data);
          this._showToast("Strain added to Catalogue!");
        }
        this._modal = null;
        await this._refreshState();
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Pop Seeds modal (Issue #13)
    root.getElementById("pop-seed-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const batch = this._modal.data;
      const data = {
        seeds_popped: parseInt(fd.get("seeds_popped") || "1", 10),
        name_prefix: (fd.get("name_prefix") || "").trim() || null,
        environment_id: fd.get("environment_id") || null,
        grow_cycle_id: fd.get("grow_cycle_id") || null,
        medium: fd.get("medium") || "soil",
        started_at: fd.get("started_at") || null,
        create_plants: fd.get("create_plants") !== null,
        notes: (fd.get("notes") || "").trim() || null,
      };
      const spr = fd.get("sprouted_count");
      if (spr !== null && spr !== "") {
        data.sprouted_count = parseInt(spr, 10);
      }
      try {
        const res = await this._api.popSeeds(batch.id, data);
        this._modal = null;
        await this._refreshState();
        const spawned = (res?.plants || []).length;
        this._showToast(
          spawned
            ? `🌱 Popped ${data.seeds_popped} seed${data.seeds_popped === 1 ? "" : "s"} & created ${spawned} plant${spawned === 1 ? "" : "s"}!`
            : `🌱 Recorded germination run for ${batch.name}!`
        );
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });

    // Take Clones modal (Issue #13)
    root.getElementById("take-clones-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const mother = this._modal.data;
      const rootedRaw = fd.get("clone_rooted");
      const data = {
        count: parseInt(fd.get("count") || "1", 10),
        cut_date: fd.get("cut_date") || null,
        name_prefix: (fd.get("name_prefix") || "").trim() || null,
        medium: fd.get("medium") || "rockwool",
        environment_id: fd.get("environment_id") || null,
        grow_cycle_id: fd.get("grow_cycle_id") || null,
        notes: (fd.get("notes") || "").trim() || null,
      };
      const rDays = fd.get("rooting_days");
      if (rDays !== null && rDays !== "") {
        data.rooting_days = parseInt(rDays, 10);
      }
      if (rootedRaw === "1") {
        data.clone_rooted = true;
      } else if (rootedRaw === "0") {
        data.clone_rooted = false;
      }
      try {
        const res = await this._api.takeClones(mother.id, data);
        this._modal = null;
        await this._refreshState();
        const cuts = (res?.clones || []).length;
        this._showToast(`🌿 Took ${cuts} clone${cuts === 1 ? "" : "s"} from ${mother.name}!`);
      } catch (err) {
        this._showToast(`Error: ${err.message || err}`, true);
      }
    });
  }
}

if (!customElements.get("igro-panel")) {
  customElements.define("igro-panel", IGroPanel);
}
