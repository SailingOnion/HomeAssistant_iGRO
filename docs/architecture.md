# iGro System Architecture

This document outlines the internal architecture, data flow, control loops, and SQLite schema of **iGro** (`v1.7.0`). All diagrams are rendered natively with Mermaid on GitHub.

---

## 1. High-Level System Architecture

iGro runs entirely inside Home Assistant with **zero external pip dependencies** and **zero frontend build tools**. The sidebar panel is served as native ES modules from `/igro_static/`, while all state lives in a dedicated SQLite WAL database (`igro.db`) separate from Home Assistant's recorder database.

```mermaid
flowchart TD
    subgraph UI["Sidebar Web App (Zero-Build ES Modules - /igro_static/)"]
        PANEL["igro-panel.js (igro-panel Custom Element)"]
        MODALS["modals.js (Native Themed Modals)"]
        CHARTS["charts.js (Zero-Dep SVG Charts)"]
        APIJS["api.js (WS Client & Formatters)"]
        STYLES["styles.js (HA Theme Variables)"]
        PANEL --> MODALS
        PANEL --> CHARTS
        PANEL --> APIJS
        PANEL --> STYLES
    end

    subgraph TRANSPORT["Home Assistant Transport Layer"]
        WS["websocket_api.py (igro/* CRUD + igro/subscribe)"]
        HTTP["http_api.py (/api/igro/photos & /api/igro/timelapses)"]
        SVC["services.py (18 HA Services)"]
        BUS["Home Assistant Event Bus (igro_* Events)"]
    end

    subgraph CORE["Core Coordinator & Domain Engines"]
        COORD["IGroCoordinator (30s Poll + Immediate Mutation Refresh + State Listeners)"]
        CALC["calculations.py (VPD, DLI/PPFD, Energy, Light Schedule, Analytics, Naming)"]
        CLIM["climate_control.py (Auto VPD, Auto Climate, Thermal Dimming, ESPHome MIMO)"]
        FERT["fertigation.py (Reservoir Dosing, Auto pH/EC Trim, P1/P2/P3 Crop Steering)"]
        TL["timelapse.py (Pillow / FFmpeg Executor + Daily Auto-Snapshots)"]
        COORD --> CALC
        COORD --> CLIM
        COORD --> FERT
        COORD --> TL
    end

    subgraph STORAGE["Local Persistence (Zero External DB)"]
        DB["database.py -> /config/igro.db (SQLite WAL, Schema v15)"]
        MEDIA["/config/igro_media/ (Photos & timelapses/ with Per-Item Access Tokens)"]
    end

    subgraph HA["Home Assistant Entities & Bound Hardware"]
        ENT["8 Dynamic Entity Platforms (sensor, binary_sensor, switch, select, number, button, calendar, todo)"]
        EXT["Bound External HA Entities (Temp, RH, CO2, Lux/PAR, Power, Energy, Tariff, Lights, Fans, Pumps, Cameras)"]
        ESP["ESPHome MIMO Controllers (Local Real-Time PID / Failsafe)"]
    end

    APIJS <--> WS
    APIJS <--> HTTP
    WS --> COORD
    HTTP --> COORD
    SVC --> COORD
    COORD --> BUS
    COORD <--> DB
    HTTP <--> MEDIA
    TL <--> MEDIA
    COORD --> ENT
    EXT --> COORD
    CLIM --> EXT
    CLIM <--> ESP
    FERT --> EXT
    COORD --> EXT
```

---

## 2. Mutation, Live Push & Control Loop Flows

### Live UI Auto-Refresh & Dynamic Entity Registration

Every user mutation from the sidebar panel executes an **immediate** coordinator refresh (bypassing Home Assistant's 10-second `async_request_refresh` debouncer) and pushes a live notification over `igro/subscribe` to all connected clients. Structural changes (adding/deleting Environments, Plants, or Reservoirs) also dispatch `igro_entities_changed` so Home Assistant registers or removes devices immediately without restarting.

```mermaid
sequenceDiagram
    participant UI as iGro Sidebar Panel
    participant WS as websocket_api.py
    participant DB as SQLite (igro.db)
    participant COORD as IGroCoordinator
    participant HA as HA Entity Platforms

    UI->>WS: callWS("igro/reservoirs/create", data)
    WS->>DB: async_create_reservoir() (executor thread)
    DB-->>WS: created record
    WS->>COORD: async_notify_structure_changed()
    COORD->>DB: async_get_snapshot()
    COORD->>HA: dispatch SIGNAL_ENTITIES_CHANGED
    COORD-->>WS: coordinator.data updated
    COORD-->>UI: igro/subscribe live push event
    WS-->>UI: result { reservoir }
    UI->>WS: callWS("igro/get_state")
    WS-->>UI: fresh snapshot (instant re-render)
```

### Closed-Loop Climate, Lighting/DLI, Energy & Fertigation Pipelines

```mermaid
flowchart LR
    subgraph SENSORS["Live HA Sensors"]
        S1["Temp & RH Sensors"]
        S2["PAR / Lux Sensor"]
        S3["Power (W) / Energy (kWh) & Tariff"]
        S4["Res pH / EC / Level / Leak & Soil Moisture"]
    end

    subgraph ENGINE["30s Coordinator Tick & State-Change Listener"]
        L1["Light Schedule Evaluator (Photoperiod, Overrides, Auto-Flip, High-Temp Cutoff)"]
        L2["PPFD -> DLI Integrator (Midnight Rollover + Stage Bands)"]
        L3["Energy & Cost Allocator (Delta kWh + Riemann Fallback + Active-Day Split)"]
        L4["Climate Controller (Day/Night Recipes, VPD-Priority, Failsafe, ESPHome MIMO Sync)"]
        L5["Fertigation & Dosing Safety Engine (Probe Sanity, Leak/Low-Level Kill, Mix Order, P1/P2/P3)"]
        L6["Daily Auto-Snapshot Scheduler (Lights-On Offset / Fixed Time)"]
    end

    subgraph ACTUATORS["HA Actuators & Storage"]
        A1["Grow Light Switch / Dimmer"]
        A2["Exhaust, Humidifier, Dehumidifier, Heater, Cooler, ESPHome MIMO"]
        A3["Peristaltic Dosers, Feed Pumps, Solenoid Valves"]
        A4["HA Cameras -> /config/igro_media/"]
        A5["SQLite Snapshots & Auto Journal Logs"]
    end

    S1 --> L1
    S1 --> L4
    S2 --> L2
    S3 --> L3
    S4 --> L5

    L1 --> A1
    L1 --> L4
    L1 --> L6
    L2 --> A5
    L3 --> A5
    L4 --> A2
    L5 --> A3
    L5 --> A5
    L6 --> A4
```

---

## 3. SQLite Database Schema (`igro.db`, Schema v15)

All tables use additive migrations in `IGroDatabase._initialize_sync()` so upgrading from any older iGro version preserves user data safely.

```mermaid
erDiagram
    environments ||--o{ plants : "houses"
    environments ||--o{ logs : "environment_id"
    environments ||--o{ photos : "environment_id"
    environments ||--o{ timelapses : "environment_id"
    environments ||--o{ reservoirs : "serves"
    environments ||--o{ energy_snapshots : "daily kWh & cost"
    environments ||--o{ dli_snapshots : "daily DLI & PPFD"
    environments ||--o{ grow_expenses : "allocated"

    grow_cycles ||--o{ plants : "groups"
    grow_cycles ||--o{ harvests : "groups"
    grow_cycles ||--o{ grow_expenses : "tracks"

    breeders ||--o{ strains : "bred"
    seed_batches ||--o{ plants : "popped"
    plants ||--o{ plants : "mother_plant_id (clones)"

    plants ||--o{ stage_history : "lifecycle timeline"
    plants ||--o{ scheduled_stage_changes : "future flips"
    plants ||--o{ logs : "journal entries"
    plants ||--o{ photos : "photo journal"
    plants ||--o{ timelapses : "rendered videos/GIFs"
    plants ||--o| harvests : "yield & rating"
    plants ||--o{ reminders : "tasks"
    plants ||--o| fertigation_schedules : "auto feed config"
    plants ||--o{ fertigation_events : "shot history"
    plants ||--o{ pheno_scores : "scored in hunt"

    harvests ||--o{ curing_logs : "jar RH & burps"
    nutrient_presets ||--o{ reminders : "auto-log recipe"
    nutrient_presets ||--o{ reservoirs : "active feed recipe"

    pollen_batches ||--o{ breeding_crosses : "pollen donor"
    breeding_crosses ||--o{ pheno_hunts : "evaluated by"
    pheno_hunts ||--o{ pheno_scores : "scorecards"

    reservoirs ||--o{ dosing_channels : "peristaltic pumps"
    reservoirs ||--o{ dosing_runs : "batch & trim runs"
    reservoirs ||--o{ fertigation_schedules : "feeds"
```

---

## 4. Key Architectural Decisions

- **Dedicated SQLite WAL Database (`igro.db`)**: Keeps grow journals, climate snapshots, and dosing logs completely isolated from `home-assistant_v2.db`, avoiding recorder lock contention and purge loss.
- **Executor Isolation**: All SQLite queries, photo file I/O, and Pillow/FFmpeg timelapse rendering run in worker threads (`asyncio.to_thread`), never blocking Home Assistant's asyncio event loop.
- **Tokenized Media Serving**: Photos and timelapses in `/config/igro_media/` are served through authenticated or per-file unguessable token URLs (`/api/igro/photos/{id}?token=...`, `/api/igro/timelapses/{id}?token=...`), preventing path traversal and unauthenticated access.
- **Zero-Build Frontend**: Native browser ES modules with synchronized `?v=X.Y.Z` cache-busting query strings mean zero Node/webpack build steps are required to install or hack on iGro.
