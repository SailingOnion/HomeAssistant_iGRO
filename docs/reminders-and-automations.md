# Reminders, Calendar, To-Do & Home Assistant Automations

iGro integrates tightly with Home Assistant so you can manage recurring grow chores from native HA dashboards, voice assistants, and push notifications, and automate nearly any grow action using Home Assistant services and events.

---

## 1. Grow Reminders

Create one-time or recurring tasks from the **Overview** tab (**Due Today & Upcoming Tasks** widget), a Plant's detail view, or the `igro.create_reminder` service.

### Supported Reminder Fields
- **Title**: Short task label (for example, `Water Northern Lights #1` or `Burp curing jars`).
- **Linked Plant (optional)**: Associate the task with a specific plant so it appears on that plant's timeline and inherits its linked soil moisture sensor.
- **Action Type**: `water`, `feed`, `training`, `defoliation`, `measurement`, `flush`, `burp_jars`, `stage_change`, or `note`.
- **Due Date & Time**: Exact date/time when the task should become due.
- **Recurrence (`recurrence_days`)**: Optional repeat interval (1-365 days). When you complete a recurring reminder, iGro automatically advances `due_at` by `recurrence_days`.
- **Linked Nutrient Preset**: Optional saved preset for `feed` reminders so completing the reminder can automatically log the recipe.
- **Auto-Log on Complete**: When enabled (default), checking off a reminder automatically creates a corresponding Grow Journal entry for the linked plant.

### Soil Moisture Early Trigger
For watering or feeding reminders linked to a plant with a Home Assistant **Soil Moisture (`%`)** sensor:
1. Set a **Soil Moisture Trigger (%)** (for example, `30%`) on the reminder.
2. Whenever the coordinator refreshes and sees the plant's moisture reading drop below that threshold, iGro marks the reminder due immediately (even if its calendar `due_at` date is still days away) and fires `igro_reminder_due`.

---

## 2. Native Home Assistant Calendar & To-Do Entities

When iGro is set up, two global hub entities are automatically created:

### `calendar.igro_grow_schedule`
Exposes a unified schedule across your entire grow room:
- **Active reminders** plus projected future occurrences for recurring reminders.
- **Scheduled future stage transitions** (for example, a planned flip to Flowering next Monday).
- **Planned journal entries** with future timestamps.

You can display `calendar.igro_grow_schedule` directly on any Home Assistant dashboard Calendar card or trigger HA Calendar automations with offsets (for example, 1 hour before a scheduled light flip).

### `todo.igro_grow_tasks`
A bidirectional Home Assistant To-Do list synced with your iGro reminders:
- **View due and upcoming tasks** in the Home Assistant To-Do sidebar, Lovelace To-Do cards, or Assist / voice assistants.
- **Check off a task** in HA To-Do to complete it in iGro (advancing recurring schedules and optionally auto-logging to the plant's Grow Journal).
- **Add, rename, or delete** items directly from Home Assistant To-Do and see the changes reflected immediately in the iGro sidebar.

---

## 3. Home Assistant Entities Reference

Each **Environment**, **Plant**, and **Reservoir** is dynamically registered as its own Home Assistant Device (no restart required when adding or deleting records).

| Scope | Platform | Entities |
| --- | --- | --- |
| **Global Hub** | `sensor` | Active Plants, Environments, Active Alerts, Total Dry Yield, Due Reminders |
| **Global Hub** | `calendar` | `calendar.igro_grow_schedule` |
| **Global Hub** | `todo` | `todo.igro_grow_tasks` |
| **Environment** | `sensor` | Temperature, Humidity, VPD (`kPa`), VPD Status, Active Plants, Photoperiod, PPFD (`umol/m2/s`), DLI (`mol/m2/d`), Power (`W`), Energy (`kWh`, Energy Dashboard compatible), Electricity Cost, Climate Controller |
| **Environment** | `binary_sensor` | VPD Alert, Temperature Alert, Humidity Alert, DLI Alert, Climate Failsafe |
| **Environment** | `switch` | Light Schedule (enable/disable automated light switch timer) |
| **Environment** | `select` | Climate Control Mode (`off`, `manual`, `auto_vpd`, `auto_climate`, `esphome_mimo`) |
| **Environment** | `number` | Target VPD (`kPa`), Target Temperature (`C`), Target Humidity (`%`) |
| **Environment** | `button` | Sync ESPHome Controller |
| **Plant** | `sensor` | Grow Stage, Total Grow Days, Stage Days, Days Since Watered, Last pH, Last EC, Soil Moisture, Height, Harvest Dry Yield, Next Feed, Daily Fertigation Volume |
| **Plant** | `select` | Stage, Fertigation Mode (`off`, `scheduled`, `moisture_triggered`) |
| **Plant** | `number` | Feeds Per Day (`1-24`), Feed Shot Duration (`1-300 s`) |
| **Plant** | `button` | Log Watering, Capture Photo, Manual Pulse Feed |
| **Reservoir** | `sensor` | pH, EC (`mS/cm`), Water Temperature, Water Level (`%`), Status |
| **Reservoir** | `binary_sensor` | Safety Interlock (leak, low-level, probe fault, or lockout) |
| **Reservoir** | `button` | Emergency Stop |

---

## 4. Home Assistant Services Reference

All services live under the `igro` domain and can be tested from **Developer Tools -> Actions** in Home Assistant.

| Service | Purpose |
| --- | --- |
| `igro.create_plant` | Create 1 to 100 plants (`quantity`, optional `start_index`), auto-naming `<Strain> #<N>` if `name` is omitted |
| `igro.log_action` | Record or schedule a Grow Journal entry for one plant, a list of plants, or a whole `environment_id` (supports `preset` and `split_water_volume`) |
| `igro.set_stage` | Set stage for one plant or a whole `environment_id` (immediate, backdated, or future-scheduled with `auto_apply`) |
| `igro.advance_stage` | Move a plant to the next lifecycle stage in sequence |
| `igro.record_harvest` | Record or update wet/dry/trim weights, rating, keeper flag, aroma/effect notes, and optional stage update |
| `igro.capture_photo` | Capture a snapshot from a linked or explicit HA `camera.*` entity into the Photo Journal |
| `igro.generate_timelapse` | Compile a plant's or environment's photo journal into GIF, animated WebP, or MP4 with optional metadata overlay |
| `igro.create_reminder` | Schedule a one-time, recurring, or soil-moisture-triggered grow reminder |
| `igro.complete_reminder` | Mark a reminder complete (advances recurring dates and optionally creates a journal log) |
| `igro.set_light_schedule` | Configure photoperiod preset, on/off times, auto stage flip, and high-temp cutoff for an environment |
| `igro.override_light` | Temporarily `force_on`, `force_off`, `pause`, or `resume` an environment's light timer |
| `igro.set_climate_mode` | Switch closed-loop climate control between `off`, `manual`, `auto_vpd`, `auto_climate`, and `esphome_mimo` |
| `igro.sync_controller` | Force-push active stage and Day/Night climate setpoints to a bound ESPHome MIMO controller |
| `igro.fertigate_plant` | Trigger a safety-interlocked manual fertigation pulse shot for a plant |
| `igro.mix_reservoir_batch` | Run an ordered dosing batch mix from a saved Nutrient Preset |
| `igro.dose_channel` | Dispense a calibrated `mL` volume on a single peristaltic channel |
| `igro.emergency_stop` | Immediately shut off all pumps, solenoid valves, and dosing channels and pause automated fertigation |
| `igro.log_expense` | Log a seeds, substrate, nutrients, equipment, or electricity expense for cost-per-gram calculations |

---

## 5. Home Assistant Events Reference

iGro fires native Home Assistant bus events whenever important grow or safety actions happen:

| Event Type | Fired When |
| --- | --- |
| `igro_log_created` | A Grow Journal entry is created via UI, service, reminder auto-log, or automated fertigation |
| `igro_stage_changed` | A plant changes lifecycle stage (manual, batch, scheduled auto-apply, or service) |
| `igro_photo_added` | A photo is uploaded or captured from a camera |
| `igro_timelapse_generated` | A GIF, WebP, or MP4 timelapse finishes rendering |
| `igro_harvest_recorded` | Harvest weights/notes are recorded for a plant |
| `igro_reminder_due` | A reminder reaches its due time or trips its soil moisture early trigger (fired once per due cycle) |
| `igro_light_schedule_toggled` | The light scheduler turns an environment's grow light on or off (including high-temp cutoff) |
| `igro_climate_action` | The closed-loop climate controller adjusts exhaust, humidification, heating/cooling, dimming, or enters failsafe |
| `igro_esphome_synced` | Active setpoints are synced to an ESPHome MIMO controller |
| `igro_fertigation_shot` | A plant fertigation pulse shot completes |
| `igro_fertigation_emergency_stop` | Emergency stop is triggered manually or by a leak/hardware interlock |
| `igro_dosing_run_completed` | A peristaltic dosing channel run or batch mix finishes |
| `igro_dosing_safety_abort` | A dosing run is aborted due to safety cap, probe fault, low level, or leak detection |

---

## 6. Copy-Paste Automation Recipes

### Mobile Push Notification When a Reminder Is Due
```yaml
alias: "iGro - Reminder Due Notification"
trigger:
  - platform: event
    event_type: igro_reminder_due
action:
  - service: notify.mobile_app_phone
    data:
      title: "iGro Task Due"
      message: "{{ trigger.event.data.title }}"
```

### Whole-Tent Batch Feed Using a Saved Nutrient Preset
```yaml
alias: "iGro - Sunday Flower Tent Feed"
trigger:
  - platform: time
    at: "10:00:00"
condition:
  - condition: time
    weekday:
      - sun
action:
  - service: igro.log_action
    data:
      environment_id: "4x4 Flower Tent"
      log_type: feed
      preset: "Flower Week 4 Bloom"
      water_volume_ml: 8000
      split_water_volume: true
      notes: "Weekly hand feed from 8L bucket"
```

### VPD Out-of-Range Alert (With 15-Minute Debounce)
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
      title: "Flower Tent VPD Alert"
      message: >
        VPD is {{ states('sensor.4x4_flower_tent_vpd') }} kPa
        ({{ state_attr('sensor.4x4_flower_tent_vpd', 'status') }}).
```

### Critical Alert on Fertigation Emergency Stop or Dosing Safety Abort
```yaml
alias: "iGro - Fertigation Safety Alert"
trigger:
  - platform: event
    event_type: igro_fertigation_emergency_stop
  - platform: event
    event_type: igro_dosing_safety_abort
action:
  - service: notify.mobile_app_phone
    data:
      title: "iGro Safety Interlock Triggered"
      message: "{{ trigger.event.event_type }}: {{ trigger.event.data.reason | default('Check reservoir immediately') }}"
```

### Weekly Automated Timelapse Render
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
      environment: "4x4 Flower Tent"
      stage: flowering
      output_format: auto
      fps: 6
      show_overlay: true
```

---

## Related Guides
- [Getting Started](getting-started.md)
- [Plants & Grow Journal](plants-and-journal.md)
- [Fertigation & Automated Dosing](fertigation-and-dosing.md)
- [Photos & Timelapses](photos-and-timelapses.md)
- [Architecture Overview](architecture.md)
