# Closed-Loop Climate Control & ESPHome MIMO Sync

iGro supports both **native Home Assistant closed-loop climate control** and **supervisory setpoint syncing to custom ESPHome MIMO controllers**.

For the full ESPHome entity contract and starter ESP32 YAML firmware snippet, see **[ESPHome MIMO Controller Integration](esphome_mimo.md)**.

---

## 1. Climate Control Modes

Open any Environment card and click **🌡️ Climate** (or use `select.<env>_climate_control_mode` / `igro.set_climate_mode`) to pick a mode:

| Mode | Behavior |
| --- | --- |
| **`off`** | Monitor-only. Computes VPD and fires alerts, sends zero actuator commands. |
| **`manual`** | Preserves Day/Night target visibility without automatic actuator control. |
| **`auto_vpd`** | **VPD-Priority Closed-Loop**: Coordinates proportional exhaust fan speed (clamped to min/max %) with humidifier/dehumidifier and heater/cooler interlocks to hit your active Leaf VPD target. |
| **`auto_climate`** | **Temp / RH Band Closed-Loop**: Independently controls heating/cooling and humidifying/dehumidifying against Day/Night temperature and humidity targets with configurable deadbands. |
| **`esphome_mimo`** | **Supervisory ESPHome Sync**: Pushes active stage and Day/Night setpoints to an ESPHome MIMO controller while the ESP32 handles fast local PID & hardware failsafes. |

---

## 2. Day / Night Target Profiles & Stage Climate Recipes

iGro detects whether an environment is in its **Day (Lights-On)** or **Night (Lights-Off)** phase automatically from the bound grow light entity and light schedule.

- **Stage Climate Recipes (`📋 Stage Recipes` tab in the Climate modal)**:
  - Edit Day/Night Temperature, Humidity, Leaf VPD, and Light Intensity % for every stage (`Germination`, `Seedling`, `Vegetative`, `Flowering`, `Drying`, `Curing`).
  - Whenever plants in a tent transition to a new stage, the matching recipe activates automatically.
- **Manual Target Overrides**:
  - Set explicit Day/Night targets in the **🎛️ Closed-Loop Control** tab, or tweak active targets live via Home Assistant `number.<env>_target_vpd`, `number.<env>_target_temperature`, and `number.<env>_target_humidity`.

---

## 3. Actuators, Anti-Fighting Interlocks & Safety Failsafes

Bind actuators in the Climate modal (`Exhaust Fan`, `Humidifier`, `Dehumidifier`, `Heater`, `Cooler`, `Circulation Fan`, and dimmable `Grow Light`):

- **Proportional Exhaust Clamps**: Set **Exhaust Min %** (default `20%`) and **Exhaust Max %** (default `100%`) to maintain constant negative pressure and carbon-filter odor control even when VPD is optimal.
- **Anti-Fighting Interlocks**: iGro will never run Humidifier + Dehumidifier simultaneously or Heater + Cooler simultaneously, using configurable deadbands (`Temp 0.5 °C`, `RH 3.0%`, `VPD 0.08 kPa`) to prevent short-cycling.
- **Thermal Light Dimming**: Configure **Thermal Dim Start (°C)** and **Min Dim %** (default `30%`) to progressively dim dimmable `light.*` fixtures before hitting emergency thermal cutoff.
- **Sensor-Fault Failsafe**: If your tent's Temperature or Humidity sensor becomes `unavailable` or `unknown`, iGro immediately activates failsafe mode: sets exhaust fan to **Failsafe %** (default `50%`), shuts off humidifiers/heaters/dehumidifiers to prevent runaway conditions, and turns ON `binary_sensor.<env>_climate_failsafe`.

---

## 4. ESPHome MIMO Supervisory Sync

1. Open **🌡️ Climate -> 🤖 ESPHome MIMO** on your Environment.
2. Bind your ESPHome setpoint `number.*` / `select.*` entities (`Target VPD`, `Target Temp`, `Target RH`, `Leaf Offset`, `Max Light %`, `Sunrise/Sunset Ramp`, `Mode`) and optional read-only telemetry entities (`Status`, `Manual Override`, `Fan Duty %`, `Humidifier Duty %`, `Light Duty %`).
3. Switch mode to **`esphome_mimo`**. iGro automatically syncs setpoints on Day/Night transitions and stage changes, and respects manual override switches on the ESPHome controller.
4. Click **🔄 Sync** on the Environment card (or press `button.<env>_sync_esphome_controller` / call `igro.sync_controller`) anytime to force an immediate resync.
