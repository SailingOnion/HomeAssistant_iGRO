# Getting Started with iGro

This guide walks you through installing **iGro**, setting up your first grow environment and plant, binding Home Assistant sensors, and navigating the sidebar app.

---

## 1. Installation

### Option A: Home Assistant Marketplace (HA 2026.11+, Recommended)
1. In Home Assistant, go to **Settings -> Marketplace**.
2. Open the top-right menu (`⋮`) and select **Custom repositories**.
3. Add `https://github.com/SailingOnion/HomeAssistant_iGRO` with type **Integration**.
4. Search for **iGro** and click **Install**.
5. Restart Home Assistant.

### Option B: HACS (HA 2026.10 and earlier)
1. Open **HACS -> ⋮ -> Custom repositories**.
2. Add `https://github.com/SailingOnion/HomeAssistant_iGRO` with category **Integration**.
3. Install **iGro** and restart Home Assistant.

### Option C: Manual Install
1. Copy `custom_components/igro/` into your Home Assistant `/config/custom_components/igro/` directory.
2. Restart Home Assistant.

---

## 2. Initial Integration Setup

1. Go to **Settings -> Devices & Services -> + Add Integration**.
2. Search for **iGro** and select it.
3. Configure optional paths and display preferences (defaults work out of the box):
   - **Database path**: `igro.db` (stored in `/config/igro.db` in SQLite WAL mode)
   - **Media folder**: `igro_media` (stored in `/config/igro_media/` for photos and timelapses)
   - **Sidebar title & icon**: `iGro` / `mdi:sprout`
   - **Default Leaf Temp Offset**: `-2.0 °C` (typical for LED canopies)
4. Click **Submit**. **iGro** immediately appears in your Home Assistant sidebar.

---

## 3. First 5 Minutes Checklist

### Step 1: Create Your First Grow Environment
1. Open **iGro** in the sidebar and click the **⛺ Environments** tab.
2. Click **+ Add Environment**.
3. Give it a name (for example, `4x4 Flower Tent`), choose its type (`Tent`, `Room`, `Cabinet`, `Greenhouse`, `Drying tent`), and optionally enter dimensions and **Light Wattage (W)** (used for `g/W` yield tracking).
4. Under **Link Home Assistant Sensors & Devices**, bind any sensors/switches you already have in Home Assistant:
   - **Temperature Sensor** & **Humidity Sensor** (°C or °F are auto-converted)
   - **CO2 Sensor**, **Tent Camera**, **Grow Light Switch**, **Exhaust Fan**, **Humidifier**
5. Click **Create Environment**. iGro immediately calculates real-time **Leaf VPD (kPa)** and **Dew Point**, and dynamically registers native Home Assistant entities for your tent (no restart required).

### Step 2: Add Your First Plant (or a Whole Batch!)
1. Go to the **🪴 Plants** tab and click **+ Add Plant**.
2. Pick a **Strain / Cultivar** from the built-in Catalogue dropdown (or choose `+ Add new strain...` to add your own). Picking a strain automatically fills its linked **Breeder**, default **Plant Type**, and **Expected Flower Days**.
3. Leave **Plant Name** blank to auto-name sequentially (`Northern Lights #1`), or type a custom name.
4. For SOG runs or pheno hunts, set **Quantity (1-100)** to create an entire numbered batch in one click (`Northern Lights #1` ... `Northern Lights #20`).
5. Pick your **Grow Stage**, **Environment / Tent**, **Start Date**, and **Grow Medium**, then click **Create Plant**.

### Step 3: Explore the Sidebar Tabs
- **📊 Overview**: Live KPIs, environment VPD summary, active plants, due reminders, and recent activity.
- **🪴 Plants**: Search/filter plants, enter **☑️ Select** multi-select mode for batch actions, or click any plant card to open its full detail view (Journal, Charts, Photos, Stage History, Harvest).
- **⛺ Environments**: Live climate, VPD, light timer countdown, DLI bar, energy draw, ESPHome MIMO telemetry, and whole-tent quick actions.
- **📓 Journal**: Unified activity log, **⏰ Reminders**, and reusable **🧪 Nutrient Presets** (Feed Recipes).
- **💧 Fertigation**: Managed nutrient reservoirs, peristaltic dosing pumps, and per-plant automated fertigation schedules.
- **📷 Gallery**: All plant/tent photos, camera capture, and the **🎬 Timelapse Generator**.
- **🌰 Vault**: Seedbank Inventory, interactive **🌳 Clone Lineage Tree**, and the **📚 Strains & Breeders Catalogue**.
- **🧬 Breeding**: Crosses & Pedigree Trees, Pheno Hunts, Pollen Vault, and Minted Seeds.
- **🏆 Archive**: Completed harvests, Grow Cycles, Curing logs, Cost-per-Gram analytics, and Markdown/JSON report exports.

---

## Next Guides
- [Plants, Stages, Journal & Charts](plants-and-journal.md)
- [Environments, Light Timers & PPFD / DLI](environments-lighting-dli.md)
- [Closed-Loop Climate Control & ESPHome MIMO](climate-control.md)
- [System Architecture & Mermaid Diagrams](architecture.md)
