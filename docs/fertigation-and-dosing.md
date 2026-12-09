# High-Frequency Fertigation & Automated Reservoir Dosing

iGro includes a complete safety-interlocked nutrient reservoir, peristaltic dosing pump bank, and per-plant high-frequency crop-steering fertigation system under the **💧 Fertigation** tab.

---

## 1. Setting Up a Managed Nutrient Reservoir

1. Go to **💧 Fertigation -> 🛢 Reservoirs -> + Add Reservoir**.
2. Name your reservoir (for example, `Main Flower Reservoir`), set **Capacity (L)**, and optionally link it to an Environment.
3. Bind live Home Assistant sensors & relays:
   - **Probes**: `pH Sensor`, `EC Sensor (mS/cm)`, `Water Temp Sensor`, `Water Level (%)`
   - **Safety Sensors**: `Low-Level Float / Binary Sensor` (prevents pump dry-run), `Leak Detector Binary Sensor` (instant kill-switch)
   - **Actuators**: `RO Top-Off Valve`, `Circulation / Mixing Pump`, and optional `Shared Master Feed Pump` (for manifold setups with per-plant solenoid valves)
4. Configure **Target pH / EC**, tolerances, **Settle Delay (s)** (default `180s` between auto-trim micro-doses), and **Probe Sanity Bounds** (`pH 3.5-9.5`, `EC <= 5.0 mS/cm`).

---

## 2. Peristaltic Dosing Channels & Calibration

Inside any Reservoir card, click **+ Channel** to map each dosing pump (4-8+ channels):

### Chemical Mix Order (Automatic Anti-Lockout Sequencing)
Each role carries a default mix order so reactive concentrates are never mixed out of sequence:
1. `Silica` (order 10)
2. `Cal-Mag` (order 20)
3. `Base A` (order 30)
4. `Base B` (order 40)
5. `Bloom / PK` (order 50)
6. `Additive` (order 60)
7. `pH Down` (order 90) / `pH Up` (order 95)

### Supported Control Backends
- **Timed Switch Relay (`switch.*`)**: iGro turns the pump ON for `dose_ml / flow_rate_ml_s` seconds and always turns it OFF in a guaranteed `finally:` block.
- **ESPHome mL Number (`number.*`)**: Sends the exact target mL directly to an ESPHome dosing controller.
- **ESPHome Custom Service**: Calls a custom service such as `esphome.doser_dispense`.

### Calibration, Prime & Bottle Tracking
- Click **⚖️ Calibrate** on any channel to run a timed prime/test shot, enter the measured mL caught in a graduated cylinder, and automatically save the calibrated `mL/s` flow rate.
- Set **Bottle Capacity (mL)** and **Low-Bottle Alert (mL)** to monitor remaining concentrate levels with visual gauges and one-click **Refill**.
- Set strict **Max Dose Per Cycle (mL)** and **Max Daily Dose (mL)** caps on every channel.

### Ordered Batch Mixing & Auto-pH / EC Trimming
- Click **🧪 Mix Batch** on a Reservoir, pick any saved **Nutrient Preset** and **Target Volume (L)**, and iGro doses each matching channel in chemical mix order with circulation pump stirring and **Stir Delay (s)** pauses between additions.
- Enable **Auto pH / EC Trim** (or click **⚖️ Auto-Trim**) to perform proportional micro-doses whenever live probes drift outside tolerance, subject to probe sanity checks, settle delays, and daily dose limits.

---

## 3. Per-Plant High-Frequency Fertigation

Go to **💧 Fertigation -> ⏱ Plant Schedules** and select a plant from **+ Configure Plant...**:

### Hardware Topologies
- **Dedicated Pump per Plant**: Bind a `Pump Entity` (`switch.*`).
- **Shared Master Pump + Solenoid Valve**: Link the plant to a Reservoir with a `Master Feed Pump`, check **Use Shared Master Pump**, and bind the plant's `Solenoid Valve` (`valve.*` or `switch.*`). iGro enforces safe hydraulic sequencing: **open valve -> start master pump -> stop master pump -> close valve**.
- **ESPHome Hardware Watchdog**: Optionally bind an ESPHome max-on timeout `number.*` entity so the MCU cuts power autonomously if Wi-Fi drops mid-shot.

### Scheduling Modes
- **High-Frequency (P1 / P2 / P3 Crop Steering)**:
  - **P1 (Morning Ramp)**: Delivers `p1_ramp_shots` closely spaced shots (`p1_interval_min` apart) starting at `window_start` to reach field capacity/runoff.
  - **P2 (Daytime Maintenance)**: Evenly spaces remaining `feeds_per_day` shots across the day.
  - **P3 (Overnight Dryback Cutoff)**: Stops feeding `p3_dryback_cutoff_min` before `window_end` to promote overnight root dryback.
- **Interval**: Feeds every `N` hours within the active window.
- **Fixed Clock Times**: Comma-separated list of exact local times (for example, `08:00, 12:00, 16:00`).
- **Moisture Triggered**: Triggers a shot whenever the plant's bound soil moisture sensor drops below `moisture_threshold_pct` (with a `moisture_cooldown_min` lockout).

Every completed fertigation shot automatically logs a `feed` (or `water`) entry in the plant's Grow Journal with calculated volume (`mL`), live reservoir pH/EC, and live tent climate. When the parent reservoir has an **Active Feed Recipe** (set automatically after **Ordered Batch Mix** or selected manually in the Reservoir modal for hand-mixed tanks), iGro also attaches the recipe name and volume-scaled nutrient ingredients (`total_amount` mL/g) to every automated feed log and pushes the update live to open UI sessions.

---

## 4. Safety Interlocks & Global Emergency Stop

Before every pump or doser activation, iGro checks:
- Leak detector state (both plant-level and reservoir-level)
- Reservoir low-level float switch
- Probe sanity bounds (for dosing/trimming)
- Max single-shot duration cap & max daily volume cap
- Active reservoir lockout / Emergency Stop state

If anything goes wrong, click the red **🛑 Emergency Stop** button (in the Fertigation tab, on `button.<res>_emergency_stop`, or via `igro.emergency_stop`). It immediately shuts off **every** pump, valve, circulation pump, RO fill valve, and dosing relay, pauses automated fertigation, locks out reservoirs, and fires `igro_fertigation_emergency_stop`.
