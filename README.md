# 🌱 iGro - Plant Grow Cycle Manager for Home Assistant

**iGro** brings a complete **Grow with Jane**-inspired plant lifecycle, genetics vault, breeding, analytics, light & DLI/PPFD automation, closed-loop climate / ESPHome MIMO control, energy/cost tracking, timelapse generator, and automated fertigation manager directly into Home Assistant - combining a dedicated zero-build sidebar web app with native Home Assistant devices, real-time & historical VPD analytics from your existing sensors, automated light switch timers, PPFD/DLI tracking, power/kWh & cost-per-gram tracking, batch whole-tent actions, reusable nutrient presets, seedbank & clone lineage tracking, harvest & curing archives, HA Calendar & To-Do reminders, breeding/pheno-hunt tracking, daily camera auto-snapshots & timelapse export, and high-frequency fertigation & peristaltic reservoir dosing.

---

## 📚 Documentation Index

Explore the per-module guides and architecture reference under `docs/`:

| Guide | What It Covers |
| --- | --- |
| [Getting Started](docs/getting-started.md) | Installation (Marketplace, HACS, manual), first-run setup, sidebar navigation, and data storage |
| [Plants & Grow Journal](docs/plants-and-journal.md) | Plant lifecycle stages, batch plant creation (1-100), multi-plant actions, Nutrient Presets, and charts |
| [Environments, Lighting & DLI](docs/environments-lighting-dli.md) | Tent sensor bindings, Leaf VPD, automated light switch timers, PPFD/Lux sensors, and persisted DLI |
| [Climate Control](docs/climate-control.md) | Day/Night profiles, stage climate recipes, `auto_vpd` & `auto_climate` closed-loop control, and thermal dimming |
| [ESPHome MIMO Integration](docs/esphome_mimo.md) | Entity contract, setpoint sync, and starter ESPHome YAML for local MCU climate control |
| [Fertigation & Automated Dosing](docs/fertigation-and-dosing.md) | Managed reservoirs, peristaltic pump banks, ordered batch mixing, Auto-pH/EC, P1/P2/P3 crop steering, and safety interlocks |
| [Seedbank, Breeding & Harvest](docs/seedbank-breeding-harvest.md) | Strains & Breeders catalogue, seed vault, Pop Seeds, mother/clone lineage tree, pollen/crosses, pheno-hunts, and harvest archive |
| [Energy & Cost Tracking](docs/energy-and-costs.md) | Power/energy sensors, dynamic tariffs, consumables/expenses log, Cost-per-Gram, and HA Energy Dashboard integration |
| [Photos & Timelapses](docs/photos-and-timelapses.md) | Photo journal uploads, daily lights-on camera auto-snapshots, and on-demand GIF/WebP/MP4 timelapse rendering |
| [Reminders & Automations](docs/reminders-and-automations.md) | Reminders, soil moisture triggers, HA Calendar & To-Do sync, full entities/services/events reference, and YAML recipes |
| [Architecture Overview](docs/architecture.md) | Mermaid system architecture, live UI refresh sequence, automation control loops, and SQLite Schema v14 ER diagram |
| [Testing & CI](docs/testing-and-ci.md) | GitHub Actions workflows, 20-file test suite inventory, local test commands, and repository conventions |

---

## ✨ Features (`v1.7.0`)

### 🪴 Plant & Lifecycle Tracking
- Track plants from **Germination → Seedling → Vegetative → Flowering → Drying → Curing → Harvested → Archived**.
- Store strain, breeder/source, plant type (photoperiod, autoflower, clone, vegetable, herb, houseplant, etc.), grow medium, pot size, grow cycle, and notes.
- Automatic **Total Grow Days**, **Stage Days**, **Stage Week**, and editable chronological **Stage History** timeline.
- **Retrospective & Ahead-of-Time Stage Scheduling**: Backdate past stage transitions (auto re-chains stage history) or schedule future transitions (e.g., flip to Flowering next Monday) with optional automatic application.
- Interactive stage progress stepper with themed native iGro modals (`Escape` to close, zero browser popups) + native Home Assistant `select` entity and automation services.

### ☑️ Batch Actions, Batch Plant Creation & Whole-Tent Operations
- **Batch Plant Creation (1-100 Plants)**: Set a **Quantity** (and optional starting number) right inside the **+ Add Plant** modal (or `igro.create_plant`) to spawn a whole SOG run or pheno-hunt in one step with automatic sequential numbering (`Northern Lights #1` ... `Northern Lights #20`) and a live naming preview.
- **Multi-Plant Selection Mode**: Toggle `☑️ Select` in the Plants view to bulk-log watering, feeding, training, defoliation, or flushes, bulk-transition stages (immediate, backdated, or scheduled ahead), or bulk-move plants between tents.
- **Whole-Tent Quick Actions**: Run **📓 Batch Log** or **🔄 Flip Stage** for every active plant in a tent directly from any Environment card.
- **Smart Volume Splitting**: Optional **"Split total volume evenly across N plants"** toggle automatically divides a mixed reservoir/bucket volume per plant and rescales nutrient totals cleanly.
- Native HA automation services (`igro.log_action` and `igro.set_stage`) accept a single plant, a `plants` list, or a whole `environment_id` for zero-friction batch automations.

### 📈 Charts & Analytics (Zero-Dependency SVG)
- **Plant Detail `📈 Charts` Sub-Tab**: Interactive hover-tooltip SVG graphs with configurable time windows (`14D`, `30D`, `90D`, `All`) and dashed vertical **Stage Boundary Markers** (`Veg → Flower`, etc.):
  - **Growth Height** (`cm` / `in` toggle) with average daily stretch/growth rate (`cm/day`).
  - **Input vs. Runoff pH** & **Input vs. Runoff EC (`mS/cm`)** dual-series comparison with average KPIs.
  - **Watering & Feeding Volume (`mL`)** bar chart with total volume and average watering interval.
- **Environment `📈 History` Modal**: Pulls live Home Assistant recorder history (`24h`, `7d`, `30d`) to chart **Leaf VPD (kPa)**, **Temperature**, and **Relative Humidity** with shaded optimal target bands and time-weighted **`% Time in Optimal VPD`** stats.

### 🌰 Seedbank / Genetics Vault, 📚 Strain & Breeder Catalogue & Clone Lineage Tree
- **Strains & Breeders Catalogue (`🌰 Vault -> 📚 Strains & Breeders`)**: Built-in starter catalogue of popular breeders and classic cultivars (auto-importing any existing strains/breeders on upgrade), fully editable with default plant type, expected flowering days, and lineage.
- **Catalogue Dropdowns & Auto Plant Naming**: Select strains and breeders from clean dropdowns across Plant, Seed Pack, Pollen, and Pheno-Hunt modals (with inline `+ Add new...` quick-add and automatic breeder/flower-day fill). Leaving **Plant Name** blank when adding a plant automatically names it `<Strain> #<N>` (for example, `Northern Lights #1`, `Northern Lights #2`).
- **Seedbank Inventory (`🌰 Vault` Tab)**: Catalog purchased or self-bred seed packs with breeder, seed type (`Feminized`, `Regular`, `Autoflower`, `Fast Version`, `CBD`, `Landrace`), filial generation (`F1`-`F4`, `S1`, `BX1`, etc.), expected flowering days, fridge/storage location, lineage summary, and visual stock gauges (`In Stock` / `Low Stock` / `Empty`).
- **One-Click `🌱 Pop Seeds`**: Decrements pack stock, updates cumulative **Germination Success Rate %**, and automatically spawns linked Plant cards inheriting strain, breeder, lineage, and expected flower days.
- **Mother Plants & Multi-Generation Cloning**: Flag keeper plants as `👑 Mother Plants`, take **G1 / G2 / ... Clones** in bulk (`🌿 Take Clones`), and track clone rooting status (`Rooting in Dome` / `Rooted` / `Failed`), **Rooting Strike Rate %**, and **Avg Rooting Days**.
- **Interactive `🌳 Clone Lineage Tree`**: Visual recursive tree connecting **🌰 Seed Packs → 🪴 Seed Plants / 👑 Mothers → 🌿 G1 → 🌿 G2 Clones** with stage, rooting, dry yield, and keeper badges, plus one-click navigation or fresh cut creation.

### ⛺ Environments & Live VPD Monitoring
- Create grow tents, rooms, cabinets, greenhouses, or drying tents with optional **Light Wattage (W)** for automatic **g/W** yield efficiency calculations.
- Bind **existing Home Assistant sensors & devices**:
  - Temperature & Humidity sensors (°C or °F auto-converted)
  - CO₂ sensors & plant-level Soil Moisture sensors
  - Grow Lights, Exhaust Fans, Humidifiers, and Cameras
- Real-time **Leaf VPD (kPa)** & **Dew Point** calculations with configurable leaf temperature offset (default `-2.0 °C` for LED canopies).
- **Stage-aware VPD targets** (or custom per-tent min/max overrides for VPD, Temp, and Humidity) with native `binary_sensor` alert entities for instant HA notifications or climate automations.

### 💡 Automated Light On/Off Schedule Control
- Automatically toggles each Environment's linked Home Assistant `switch.*`, `light.*`, or `input_boolean.*` grow light entity according to your local photoperiod schedule.
- Quick photoperiod presets (**24/0**, **20/4**, **18/6**, **12/12**, **0/24**) plus custom daytime and **midnight-crossing overnight windows** (e.g., `20:00 → 08:00` for off-peak power).
- **Startup & Power-Loss Reconciliation**: Checks every 30 seconds and on HA state changes so lights recover cleanly after power outages or Home Assistant restarts.
- **Quick Light Timer & Manual Override Modal (`💡 Lights`)**: View live switch state and countdown to next on/off transition on Environment cards, pause the timer, or force lights ON/OFF temporarily (`30m`, `1h`, `2h`, `Until next transition`, or `Indefinite`) - with a **⚠️ Flowering Dark-Period Warning** during flower dark hours.
- Optional **Stage-Aware Auto-Flip** (`18/6` Veg ↔ `12/12` Flower) and **High-Temp Safety Cutoff (°C)** with `2 °C` hysteresis.

### ☀️ Lighting Intensity - PPFD / PAR & Daily Light Integral (DLI)
- Bind a Home Assistant **PPFD / PAR (`µmol/m²/s`)** or **Lux / kLux (`lx`)** sensor per Environment with configurable **Lux → PPFD conversion factor** (quick presets for Full-Spectrum LED, Cool LED, HPS, and Sunlight) plus an optional dedicated Light Power (`W`) sensor.
- **Real-Time Persisted DLI (`mol/m²/day`)**: Integrates PPFD into daily mol/m² persisted across Home Assistant restarts with automatic local-midnight rollover, projected full-day DLI, and stage-aware DLI target bands (`Seedling 12-18`, `Veg 25-40`, `Flower 40-55 mol/m²/d`) or custom overrides.
- Native `sensor.<env>_ppfd`, `sensor.<env>_dli`, and `binary_sensor.<env>_dli_alert` entities + live PPFD/DLI progress bar on Environment cards.

### 🌡️ Closed-Loop Environment Climate Control & 🤖 ESPHome MIMO Sync
- **Day / Night Target Profiles & Stage Climate Recipes**: Separate Lights-On (Day) and Lights-Off (Night) target profiles for Temperature, Humidity, Leaf VPD, and Light Intensity %, plus editable per-stage climate recipes (`Germination → Seedling → Veg → Flower → Drying → Curing`) that activate automatically on stage transitions.
- **Multi-Actuator Closed-Loop Modes**:
  - **VPD-Priority Mode (`auto_vpd`)**: Coordinates proportional exhaust fan speed (clamped to min/max % for negative pressure & odor control) with anti-fighting humidifier/dehumidifier and heater/cooler interlocks.
  - **Temp / RH Band Mode (`auto_climate`)**: Independent temperature and humidity bands with configurable deadbands and hysteresis.
  - **Thermal Light Dimming & Sensor-Fault Failsafe**: Progressively dims dimmable `light.*` entities above a thermal threshold (with emergency shutoff failsafe) and drops to a safe fallback exhaust speed + `binary_sensor.<env>_climate_failsafe` alert if sensors go unavailable.
- **ESPHome MIMO Controller Integration (`esphome_mimo`)**:
  - Automatically syncs active stage & Day/Night setpoints (`target_vpd`, `target_temp`, `target_rh`, `leaf_offset`, `max_light_pct`, `ramp_minutes`, controller `mode`) to custom ESPHome MIMO controllers via `number.set_value` / `select.select_option`, keeping real-time control fast and failsafe locally on the MCU.
  - Displays live MIMO online status, sync indicator, manual override badge, and fan/humidifier/light duty cycles directly on Environment cards with one-click **🔄 Sync** and `igro.sync_controller`.
  - See [docs/esphome_mimo.md](docs/esphome_mimo.md) for the full ESPHome entity contract & starter YAML snippet.

### ⚡ Grow Energy & Cost-Per-Gram Tracking
- Bind one or more Home Assistant **Power (`W`/`kW`)** and/or **Cumulative Energy (`kWh`/`Wh`)** sensors per Environment - tracks exact cumulative `kWh` deltas (safely handling smart-plug counter resets) with automatic **Riemann wattage-to-kWh integration** fallback if only power sensors are bound.
- **Fixed & Dynamic Time-of-Use Tariffs**: Configure a fixed electricity rate or bind a live Home Assistant tariff sensor (auto-normalizing `p/kWh` / `c/kWh` rates like Octopus Agile to main currency).
- **Consumables & Expenses Log**: Track seeds, substrate, nutrients, equipment, and utility costs linked to a Plant, Grow Cycle, or Environment.
- **Automatic Cost-Per-Gram & Yield Efficiency**: Allocates daily tent energy across active plants by active days and computes **allocated kWh**, **electricity cost**, **consumables cost**, **total grow cost**, **Cost / Gram**, and **g / kWh** on Environment cards, Plant profiles, Harvest Archive cards, Grow Cycles, and exported Markdown/JSON reports.
- Native `sensor.<env>_energy` (`total_increasing`, `kWh`) is directly compatible with the **Home Assistant Energy Dashboard**.

### 📓 Grow Journal, 🧪 Feed Recipes & Auto-Scaling
- **Dedicated `🧪 Feed Recipes` Tab & Inline Save-as-Recipe**: Manage reusable feeding recipes with search and stage filters directly from the top navigation bar (and quick links in Fertigation and Log Feed modals), or check **💾 Save these ingredients as a reusable Feed Recipe** inside any Feed Log modal to capture your mix on the fly.
- Log **Watering**, **Feeding (Nutrients)**, **Training (LST, Topping, FIM, SCROG, Mainlining, etc.)**, **Defoliation**, **Measurements (Height)**, **Transplant**, **Flush**, **Pest/Issue**, **Pollination**, **Reversal (STS/CS)**, and **Notes**.
- **Backdated & Planned Entries**: Log retrospective entries with custom timestamps or schedule upcoming planned actions with one-tap **Done** completion.
- **Stage/Week Recommendations & Auto-Scaling**: Scope Feed Recipes by stage & week range (with target pH/EC/PPM and mixing notes), get `⭐` recommendations per plant, and auto-scale dosages (`mL/L`, `mL/gal`, `g/L`, `g/gal`, `tsp/gal`) live for any bucket volume.
- Automatically snapshots the tent's live Temperature, Humidity, and VPD onto current journal entries.

### ⏰ Reminders & Schedules (HA Calendar & To-Do Integration)
- Schedule one-time or recurring tasks (watering, feeding, defoliation, flushing, curing jar burps, etc.) with optional **linked Nutrient Preset** auto-logging on completion.
- **Soil Moisture Early Trigger**: Mark a plant's watering reminder due early whenever its linked soil moisture sensor drops below a configured threshold.
- Native **Home Assistant Calendar** (`calendar.igro_grow_schedule`) exposing active reminders (with projected recurring occurrences), scheduled stage transitions, and planned journal entries.
- Native **Home Assistant To-Do List** (`todo.igro_grow_tasks`) with bidirectional create, edit, delete, and check-off sync from HA dashboards and voice assistants.
- Fires `igro_reminder_due` events once per due cycle for mobile push or TTS automations, alongside an Overview **Due Today & Upcoming Tasks** widget.

### 💧 High-Frequency Fertigation & Automated Reservoir Dosing
- **Managed Nutrient Reservoirs**:
  - Bind live HA sensors & safety hardware: **pH**, **EC**, **Water Temp**, **Water Level (%)**, **Low-Level Float Interlock**, **Leak Detector Kill-Switch**, **RO Top-Off Valve**, **Circulation Pump**, and **Shared Master Feed Pump**.
  - **Peristaltic Dosing Pump Bank**: Map 4-8+ channels (`switch.*`, ESPHome `number.*` mL, or custom ESPHome service) to *Silica*, *Cal-Mag*, *Base A*, *Base B*, *Bloom/PK*, *Additives*, *pH Down*, and *pH Up* with a **Calibration & Prime Wizard** (`mL/s`) and **bottle level gauges** with low-bottle alerts.
  - **Ordered Batch Mixing**: Select any saved Nutrient Preset + target volume (L) to dose channels strictly in chemical mix order (`Silica → Cal-Mag → Base A → Base B → Bloom/PK → Additives`) with circulation pump control and stir delays to prevent nutrient precipitation/lockout.
  - **Closed-Loop Auto-pH & Auto-EC Trimming**: Proportional micro-dosing with mandatory settle delays, probe sanity bounds checks, and strict per-cycle & daily dose caps.
- **Per-Plant High-Frequency Fertigation**:
  - Supports **Dedicated Per-Plant Pumps**, **Shared Master Pump + Per-Plant Solenoid Valves** (safe valve-open-before-pump / pump-off-before-valve-close sequencing), and **ESPHome max-on hardware watchdog** sync.
  - **Crop Steering (P1 / P2 / P3)** high-frequency scheduling (P1 morning ramp shots, P2 daytime maintenance spacing, P3 overnight dryback cutoff), **Interval**, **Fixed Clock Times**, and **Soil Moisture Trigger** (with cooldown).
  - **Flood & Hardware Safety Interlocks**: Max single-shot duration cap, max daily total volume cap, low-level dry-run protection, leak-detector kill-switch, and global **🛑 Emergency Stop** button & service.
  - Automatically logs every completed automated feed shot to the plant's Grow Journal with calculated mL, live reservoir pH/EC, and volume-scaled nutrient ingredients from the reservoir's active/last-mixed Feed Recipe.

### 🧬 Breeding Program, Pollen Vault, Pedigree Tree & Pheno-Hunts
- **Pollen Vault**: Track stored male and STS/Colloidal Silver reversed pollen batches with donor plant/strain, collection date, freezer storage method & location, and viability status.
- **Breeding Crosses & Auto-Mint Seeds**: Link **Mother × Pollen Donor / Parent Cross** with generation notation (`F1`, `F2`, `F3`, `S1`, `BX1`, `IX`, `Polyhybrid`, etc.), pollination scope & branch tag, and automatic 6-week seed maturity countdown. Harvest mature seeds in one click to **auto-mint a Seedbank batch** with full pedigree lineage and inferred feminized/regular type.
- **Interactive Multi-Generation Pedigree Tree**: Cycle-safe visual ancestor diagram tracing crosses across multiple generations plus clickable descendant navigation.
- **Pheno-Hunt Comparison Matrix**: Group sibling plants into a Pheno Hunt and compare **Vigor**, **Stretch Factor**, **Internode Spacing**, **Resin Density**, **Pest/Mold Resistance**, **Aroma/Terpene Notes**, **Flowering Time**, **Dry Yield**, **Overall Score**, and status (`Evaluating`, `🏆 Keeper`, `🧬 Breeder`, `❌ Cull`) side by side.

### 🌾 Harvest, Curing & Historical Grow Archive
- Record **Wet Weight**, **Dry Flower Weight**, **Trim/Larf Weight**, drying days, curing start date, jar RH %, 1-5★ rating, aroma & smoke/effect notes, and **🏆 Keeper Phenotype** flags.
- Automatic **Wet → Dry Retention %**, **Dry Yield (oz)**, **Grams per Watt (g/W)**, and **Curing Days** calculations.
- Dedicated **Curing & Burping Log** per harvest tracking jar humidity, temperature, and burp checks.
- Group runs into named **Grow Cycles**, search/filter/sort past harvests in the **🏆 Archive** tab, and export complete plant grow reports in **Markdown (`.md`)** or **JSON (`.json`)**.

### 📷 Photo Journal, Camera Integration & 🎬 Timelapse Generator
- Upload progress photos (with optional custom backdated timestamp) from your phone or computer via the Home Assistant app/browser - live Temp/RH/VPD is automatically stamped onto new photos.
- **One-click camera capture & Built-In Daily Auto-Snapshots**: Snap manually from any Home Assistant `camera.*` entity (ESP32-CAM, Reolink, UniFi, Wyze, Frigate, etc.), or enable **Daily Lights-On Auto-Snapshots** per Environment (configurable lights-on offset or fixed time, with lights-on guard) or per Plant - zero manual YAML required.
- **On-Demand Timelapse Video / GIF / WebP Generator**: Compile any plant's or tent's photo journal into an animated **GIF**, **Animated WebP**, or **MP4 (H.264)** video directly inside Home Assistant (`🎬 Create Timelapse` in the Gallery or Plant Photos tab, or via `igro.generate_timelapse`).
- Filter frames by **stage** and **date range**, customize **FPS** & **resolution width**, optionally burn a translucent **Day # · Stage · Date · VPD** overlay bar onto each frame, and preview or download saved timelapses right in the Gallery.
- Gracefully detects **Pillow** and **FFmpeg** availability at runtime so iGro keeps zero extra pip requirements.
- Filter gallery by plant or grow stage, set cover photos, and inspect in a full-screen lightbox.

### 💾 SQLite Persistence (Zero Extra Dependencies)
- Uses Python's built-in `sqlite3` in WAL mode, stored as a dedicated `igro.db` inside your Home Assistant `/config/` folder alongside `home-assistant_v2.db` (keeping HA's recorder lock-free and safe from schema/purge conflicts).
- Photos are stored safely in `/config/igro_media/` with per-photo access tokens.

---

## 📦 Installation

### Option 1: Home Assistant Marketplace (HA 2026.11+, Recommended)
*(Make sure the GitHub repository is **Public** - Marketplace custom repositories require public repos.)*
1. In Home Assistant, go to **Settings → Marketplace** (accept the community notice if opening for the first time).
2. Click the three-dot menu (`⋮`) in the top right → **Custom repositories**.
3. Sign in with GitHub if prompted.
4. Add `https://github.com/SailingOnion/HomeAssistant_iGRO` with type **Integration**.
5. Search for **iGro** in Marketplace and click **Install**.
6. Restart Home Assistant.
7. Go to **Settings → Devices & Services → + Add Integration** and search for **iGro**.

*(On Home Assistant 2026.10 or earlier, use **HACS → ⋮ → Custom repositories** with the same URL and category **Integration**.)*

### Option 2: Manual Installation
1. Copy `custom_components/igro` into your Home Assistant `/config/custom_components/igro` directory.
   > **Note:** `local_apps` is for containerized **Apps** (formerly Add-ons). Custom Python integrations like iGro still go inside `/config/custom_components/`.
2. Restart Home Assistant.
3. Go to **Settings → Devices & Services → + Add Integration → iGro**.

After setup, **iGro** appears directly in your Home Assistant sidebar (`mdi:sprout`).

---

## 🏠 Home Assistant Entities Created

Each **Environment**, **Plant**, and **Reservoir** is dynamically registered as its own Home Assistant Device (no restart needed when adding or removing items):

| Scope | Platform | Entities |
| --- | --- | --- |
| **Global Hub** | `sensor` | Active Plants, Environments, Active Alerts, Total Dry Yield, Due Reminders |
| **Global Hub** | `calendar` | Grow Schedule (active reminders, recurring projections, scheduled stage transitions, planned logs) |
| **Global Hub** | `todo` | Grow Tasks (bidirectional HA To-Do list synced with iGro reminders) |
| **Environment** | `sensor` | Temperature, Humidity, VPD (kPa), VPD Status, Active Plants, Photoperiod, PPFD (`µmol/m²/s`), DLI (`mol/m²/d`), Power (`W`), Energy (`kWh`, Energy Dashboard compatible), Electricity Cost, Climate Controller |
| **Environment** | `binary_sensor` | VPD Alert, Temperature Alert, Humidity Alert, DLI Alert, Climate Failsafe |
| **Environment** | `switch` | Light Schedule (enable/disable automated light switch timer) |
| **Environment** | `select` | Climate Control Mode (`off` / `manual` / `auto_vpd` / `auto_climate` / `esphome_mimo`) |
| **Environment** | `number` | Target VPD (`kPa`), Target Temperature (`°C`), Target Humidity (`%`) |
| **Environment** | `button` | Sync ESPHome Controller |
| **Plant** | `sensor` | Grow Stage, Total Grow Days, Stage Days, Days Since Watered, Last pH, Last EC, Soil Moisture, Height, Harvest Dry Yield, Next Feed, Daily Fertigation Volume |
| **Plant** | `select` | Stage, Fertigation Mode (`off` / `scheduled` / `moisture_triggered`) |
| **Plant** | `number` | Feeds Per Day (`1-24`), Feed Shot Duration (`1-300 s`) |
| **Plant** | `button` | Log Watering, Capture Photo, Manual Pulse Feed |
| **Reservoir** | `sensor` | pH, EC (`mS/cm`), Water Temperature, Water Level (`%`), Status |
| **Reservoir** | `binary_sensor` | Safety Interlock (leak, low-level, probe fault, or lockout) |
| **Reservoir** | `button` | Emergency Stop |

---

## 🛠️ Services & Events

### Services
- `igro.log_action` - Record or schedule a Grow Journal entry for one plant, a list of plants, or a whole environment (with optional Nutrient Preset auto-scaling & water volume splitting)
- `igro.set_stage` / `igro.advance_stage` - Move one plant, multiple plants, or an entire tent to a target growth stage (immediate, backdated, or scheduled ahead)
- `igro.capture_photo` - Capture a snapshot from a Home Assistant camera into the Photo Journal
- `igro.generate_timelapse` - Compile a plant's or environment's photo journal into an animated GIF, WebP, or MP4 timelapse with optional Day/Stage/Date/VPD overlay
- `igro.create_plant` - Create one or a sequentially numbered batch of plants (`quantity: 1-100`, auto-naming `<Strain> #<N>` if `name` is omitted)
- `igro.record_harvest` - Record wet/dry/trim weights, rating, keeper status, and tasting notes
- `igro.create_reminder` / `igro.complete_reminder` - Schedule or complete recurring/one-time grow reminders
- `igro.fertigate_plant` - Trigger a safety-interlocked manual fertigation pulse shot
- `igro.mix_reservoir_batch` - Execute an ordered dosing batch mix from a saved Nutrient Preset
- `igro.dose_channel` - Dispense a calibrated mL volume on a single peristaltic channel
- `igro.emergency_stop` - Immediately shut off all pumps, valves, and dosing relays and pause automated fertigation
- `igro.set_light_schedule` / `igro.override_light` - Configure automated light on/off schedules or apply timed/manual light overrides
- `igro.set_climate_mode` / `igro.sync_controller` - Switch closed-loop climate control mode or force-sync active setpoints to an ESPHome MIMO controller
- `igro.log_expense` - Record a seeds, substrate, nutrients, or equipment expense for cost-per-gram calculations

### Home Assistant Events
`igro_log_created`, `igro_stage_changed`, `igro_photo_added`, `igro_timelapse_generated`, `igro_harvest_recorded`, `igro_reminder_due`, `igro_light_schedule_toggled`, `igro_climate_action`, `igro_esphome_synced`, `igro_fertigation_shot`, `igro_fertigation_emergency_stop`, `igro_dosing_run_completed`, `igro_dosing_safety_abort`.

---

## 🤖 Automation Examples

### Notify on Due Grow Reminders
```yaml
alias: "iGro - Reminder Due Notification"
trigger:
  - platform: event
    event_type: igro_reminder_due
action:
  - service: notify.mobile_app_phone
    data:
      title: "⏰ iGro Task Due"
      message: "{{ trigger.event.data.title }}"
```

### Weekly Automated Timelapse Export (or On-Demand via UI)
*(Tip: Daily lights-on camera snapshots can be enabled directly in any Environment or Plant modal - no YAML automation needed!)*
```yaml
alias: "iGro - Weekly Flowering Timelapse"
trigger:
  - platform: time
    at: "20:00:00"
condition:
  - condition: time
    weekday:
      - sun
action:
  - service: igro.generate_timelapse
    data:
      plant: "Northern Lights #1"
      stage: flowering
      output_format: auto
      fps: 6
      show_overlay: true
```

### Alert When VPD Leaves Optimal Range
```yaml
alias: "iGro - Flower Tent VPD Alert"
trigger:
  - platform: state
    entity_id: binary_sensor.4x4_flower_tent_vpd_alert
    to: "on"
    for:
      minutes: 15
action:
  - service: notify.mobile_app_phone
    data:
      title: "⚠️ Flower Tent VPD Alert"
      message: >
        VPD is {{ states('sensor.4x4_flower_tent_vpd') }} kPa
        ({{ state_attr('sensor.4x4_flower_tent_vpd', 'status') }}).
```

### Critical Push Alert on Fertigation Emergency Stop
```yaml
alias: "iGro - Emergency Stop Alert"
trigger:
  - platform: event
    event_type: igro_fertigation_emergency_stop
action:
  - service: notify.mobile_app_phone
    data:
      title: "🚨 iGro EMERGENCY STOP"
      message: "All pumps & dosers halted: {{ trigger.event.data.reason }}"
```

---

## 🗺️ Roadmap & Feedback
iGro **`v1.7.0`** ships the full v1.x feature set, Strains & Breeders Catalogue, Batch Plant Creation, and the prominent Feed Recipes & recipe-enriched auto-fertigation workflow! Found a bug or have an idea for a new feature? Open an issue on [GitHub Issues](https://github.com/SailingOnion/HomeAssistant_iGRO/issues).
