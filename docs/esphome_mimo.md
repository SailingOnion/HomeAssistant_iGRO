# 🤖 iGro ↔ ESPHome MIMO Controller Integration Contract

iGro acts as the **supervisory lifecycle & recipe brain** inside Home Assistant while an **ESPHome ESP32/ESP32-S3 MIMO (Multi-Input Multi-Output) grow controller** executes fast, coupled hardware-level control locally (PWM exhaust, humidifier, dehumidifier, heater, circulation, and 0-10V/PWM light dimming) - remaining completely failsafe even if Home Assistant reboots or Wi-Fi drops.

---

## 1. How Setpoint Sync Works

Whenever any of the following occur for an Environment with ESPHome MIMO entities bound:
1. A plant in the tent transitions growth stage (e.g., **Vegetative → Flowering → Drying**)
2. The tent switches between **Day (Lights On)** and **Night (Lights Off)**
3. You edit Day/Night targets or **Stage Climate Recipes** in iGro
4. You press **🔄 Sync Setpoints Now**, press `button.<env>_sync_esphome_controller`, or call `igro.sync_controller`

iGro resolves the active targets and pushes them via `number.set_value` and `select.select_option` to your bound ESPHome entities, firing `igro_esphome_synced` on the Home Assistant event bus.

---

## 2. Standard ESPHome Entity Contract

You can bind any entity ID in **iGro → Environments → 🌡️ Climate → 🤖 ESPHome MIMO**, or follow these recommended naming conventions:

### Writable Setpoint Entities (iGro → ESPHome)
| Role | HA Domain | Recommended Suffix | Unit / Range | Description |
| --- | --- | --- | --- | --- |
| **Target Leaf VPD** | `number` | `_target_vpd` | `kPa` (`0.2-2.5`) | Active Day/Night Leaf VPD target |
| **Target Temperature** | `number` | `_target_temp` | `°C` (`10-38`) | Active Day/Night canopy temperature target |
| **Target Humidity** | `number` | `_target_rh` | `%` (`20-90`) | Active Day/Night relative humidity target |
| **Leaf Temp Offset** | `number` | `_leaf_temp_offset` | `°C` (`-6..+3`) | IR canopy leaf temperature offset for VPD |
| **Max Light Intensity** | `number` | `_max_light_pct` | `%` (`0-100`) | Active photoperiod max light dimming percentage |
| **Sunrise / Sunset Ramp** | `number` | `_ramp_minutes` | `min` (`0-120`) | Dimming ramp duration at lights-on/off |
| **Controller Mode** | `select` | `_mimo_mode` | `vpd`, `climate`, `manual`, `off` | Active hardware control mode |

### Read-Only Telemetry Entities (ESPHome → iGro)
| Role | HA Domain | Recommended Suffix | Unit / Values | Description |
| --- | --- | --- | --- | --- |
| **Controller Online Status** | `binary_sensor` / `sensor` | `_status` | `on` / `off` | Hardware heartbeat / availability |
| **Exhaust Fan Duty** | `sensor` | `_fan_duty` | `%` (`0-100`) | Live MIMO exhaust PWM output |
| **Humidifier Duty** | `sensor` | `_humidifier_duty` | `%` (`0-100`) | Live humidifier / fogger duty cycle |
| **Light Dimmer Duty** | `sensor` | `_light_duty` | `%` (`0-100`) | Live 0-10V / PWM grow light output |
| **Manual Override Flag** | `binary_sensor` / `switch` | `_manual_override` | `on` / `off` | Indicates local physical knob/override active |

---

## 3. Minimal ESPHome Reference Snippet

```yaml
esphome:
  name: tent-mimo-controller

api:

binary_sensor:
  - platform: status
    name: "Tent MIMO Status"

number:
  - platform: template
    id: mimo_target_vpd
    name: "Tent Target VPD"
    unit_of_measurement: "kPa"
    min_value: 0.2
    max_value: 2.5
    step: 0.05
    optimistic: true
    restore_value: true
    initial_value: 1.0

  - platform: template
    id: mimo_target_temp
    name: "Tent Target Temp"
    unit_of_measurement: "°C"
    min_value: 10
    max_value: 38
    step: 0.5
    optimistic: true
    restore_value: true
    initial_value: 25.0

  - platform: template
    id: mimo_target_rh
    name: "Tent Target RH"
    unit_of_measurement: "%"
    min_value: 20
    max_value: 90
    step: 1
    optimistic: true
    restore_value: true
    initial_value: 60

  - platform: template
    id: mimo_leaf_offset
    name: "Tent Leaf Temp Offset"
    unit_of_measurement: "°C"
    min_value: -6.0
    max_value: 3.0
    step: 0.5
    optimistic: true
    restore_value: true
    initial_value: -2.0

  - platform: template
    id: mimo_max_light
    name: "Tent Max Light Pct"
    unit_of_measurement: "%"
    min_value: 0
    max_value: 100
    step: 1
    optimistic: true
    restore_value: true
    initial_value: 80

  - platform: template
    id: mimo_ramp_min
    name: "Tent Ramp Minutes"
    unit_of_measurement: "min"
    min_value: 0
    max_value: 120
    step: 1
    optimistic: true
    restore_value: true
    initial_value: 15

select:
  - platform: template
    id: mimo_mode
    name: "Tent MIMO Mode"
    options:
      - "vpd"
      - "climate"
      - "manual"
      - "off"
    initial_option: "vpd"
    optimistic: true
    restore_value: true
```

---

## 4. Home Assistant Automation Example

```yaml
alias: "iGro - Force Sync ESPHome MIMO on Stage Change"
trigger:
  - platform: event
    event_type: igro_stage_changed
action:
  - service: igro.sync_controller
    data:
      environment: "4x4 Flower Tent"
      force: true
```
