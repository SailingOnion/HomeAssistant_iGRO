# Environments, VPD, Light Timers & PPFD / DLI

This guide covers configuring grow environments, real-time Leaf VPD monitoring, automated grow-light on/off schedules, and PPFD/DLI light intensity tracking.

---

## 1. Environment Setup & Leaf VPD

Open **⛺ Environments -> + Add Environment** (or click **✏️** on an existing tent):
- **Temperature & Humidity Sensors**: Bind any Home Assistant temperature (`°C` or `°F`) and humidity (`%`) sensors.
- **Leaf Temp Offset (`°C`)**: Defaults to `-2.0 °C` (LED canopies typically run ~1.5-2.5 °C cooler than ambient air). Adjust toward `0 °C` or `+1 °C` for HPS/CMH fixtures.
- **Stage-Aware VPD Targets**: Leave **Min/Max VPD** blank to let iGro automatically adapt target VPD bands to the most demanding active plant stage in the tent:
  - Germination / Seedling: `0.4 - 0.8 kPa`
  - Vegetative: `0.8 - 1.2 kPa`
  - Flowering: `1.2 - 1.6 kPa`
  - Drying: `0.7 - 1.0 kPa`
  - Curing: `0.6 - 0.9 kPa`
- **Custom Target Overrides**: Optionally set explicit Min/Max VPD, Temperature, and Humidity bounds to trigger native `binary_sensor.<env>_vpd_alert`, `_temperature_alert`, and `_humidity_alert` entities.
- **Historical Climate Charts**: Click **📈 History** on any Environment card to pull Home Assistant recorder history (`24h`, `7d`, `30d`) and chart **Leaf VPD**, **Temperature**, and **Humidity** with shaded target bands and **`% Time in Optimal VPD`**.

---

## 2. Automated Light On/Off Schedule Control

iGro can automatically toggle your tent's bound Home Assistant grow light entity (`switch.*`, `light.*`, or `input_boolean.*`) on a schedule without writing Home Assistant YAML automations.

### Setup
1. Edit the Environment and select your **Grow Light Switch / Entity**.
2. Check **Enable automated light switch timer**.
3. Pick a photoperiod preset (`24/0`, `20/4`, `18/6`, `12/12`, `0/24`) or set custom **Lights On Time** and **Lights Off Time** (supports midnight-crossing overnight schedules like `20:00 -> 08:00` for off-peak power!).
4. Optional safety & convenience options:
   - **Auto-flip photoperiod by plant stage**: Automatically switches between `18/6` (Veg) and `12/12` (Flower) when active plants transition stages.
   - **High-Temp Safety Cutoff (`°C`)**: Turns the grow light OFF if tent temperature reaches the cutoff, and keeps it off until temperature drops `2.0 °C` below the cutoff (hysteresis prevents rapid cycling).

### Startup & Power-Loss Reconciliation
Every 30 seconds (and whenever the bound light entity changes state), iGro checks the actual switch state against the expected schedule and reconciles it automatically - ensuring lights recover cleanly after power outages or Home Assistant restarts.

### Quick Overrides (`💡 Lights` Modal)
Click **💡 Lights** on any Environment card to:
- View live switch state, active photoperiod, and countdown to next on/off transition.
- Apply temporary manual overrides: **Force Lights ON**, **Force Lights OFF**, or **Pause Schedule** for `30m`, `1h`, `2h`, `Until next on/off transition`, or `Indefinite`.
- During flowering dark hours, iGro displays a **⚠️ Flowering Dark-Period Warning** so you don't accidentally interrupt dark periods.
- You can also toggle the schedule via `switch.<env>_light_schedule` or automate it with `igro.set_light_schedule` and `igro.override_light`.

---

## 3. Lighting Intensity: PPFD / PAR & Daily Light Integral (DLI)

Track instantaneous canopy light intensity (`µmol/m²/s`) and cumulative Daily Light Integral (`mol/m²/day`):

### Setup
1. Edit the Environment and scroll to **☀️ Lighting Intensity - PPFD / PAR & DLI Tracking**.
2. Select a **PPFD / PAR or Lux Light Sensor**:
   - If your sensor reports `µmol/m²/s` (PAR/PPFD), iGro uses the reading directly.
   - If your sensor reports `lx` / `lux` or `klx`, iGro converts it using **Lux -> PPFD Conversion Factor**. Use the one-click spectrum presets:
     - **Full-Spectrum LED**: `0.015`
     - **Cool White LED**: `0.014`
     - **HPS**: `0.012`
     - **Sunlight**: `0.0185`
3. Optionally bind a dedicated **Light Power Sensor (`W`)** and custom **Min / Max DLI Targets** (leave blank for automatic stage targets: Seedling `12-18`, Veg `25-40`, Flower `40-55 mol/m²/day`).

### How DLI Integration Works
- iGro integrates PPFD over elapsed time into `dli_today_mol` and persists it in SQLite (`dli_snapshots`) so values survive Home Assistant restarts.
- At local midnight, the daily accumulator resets cleanly while preserving historical daily DLI, average PPFD, and peak PPFD.
- While lights are on, `binary_sensor.<env>_dli_alert` evaluates **Projected Full-Day DLI** (for under-lit alerts) and **Actual DLI** (for over-lit alerts), preventing false low-DLI alerts early in the morning.
- Entities created: `sensor.<env>_ppfd`, `sensor.<env>_dli`, and `binary_sensor.<env>_dli_alert`.
