# Testing, Quality Checks & CI Reference

iGro uses an automated GitHub Actions CI suite covering Python backend logic, Home Assistant platform registration, SQLite schema migrations, zero-build frontend ES modules, Hassfest compliance, and HACS / Marketplace packaging.

---

## 1. GitHub Actions Workflows (4 Required Checks)

Three workflow files under `.github/workflows/` define the 4 checks that run automatically on every push to `main`, every pull request targeting `main`, and manual `workflow_dispatch` triggers (plus nightly cron runs for Hassfest and HACS validation):

| Workflow File | Check Name | Runtime | What It Verifies |
| --- | --- | --- | --- |
| `.github/workflows/tests.yml` | **Python Tests & Ruff Lint** | Python 3.13 (Ubuntu) | `ruff check custom_components tests`, JSON/YAML syntax parsing across the repo, FFmpeg availability for timelapse tests, and full `pytest -v` test suite |
| `.github/workflows/tests.yml` | **Frontend JS Syntax Check** | Node.js 22 (Ubuntu) | `node --input-type=module --check` syntax validation on every `custom_components/igro/frontend/*.js` file + `node --test tests/frontend.test.mjs` |
| `.github/workflows/hassfest.yml` | **Validate with Hassfest** | Official `home-assistant/actions/hassfest` | Validates `manifest.json`, `services.yaml`, `strings.json`, `translations/en.json`, `config_flow.py`, and Home Assistant integration requirements |
| `.github/workflows/validate.yml` | **Validate HACS / Marketplace structure** | Official `hacs/action` (`category: integration`, `ignore: brands`) | Validates `hacs.json`, repository layout, README, and HACS / Marketplace metadata |

> **Why are there 4 checks for 3 workflow files?**
> `.github/workflows/tests.yml` defines two parallel jobs: `python-tests` (**Python Tests & Ruff Lint**) and `frontend-check` (**Frontend JS Syntax Check**), while `hassfest.yml` and `validate.yml` each define one job.

---

## 2. Test Suite Inventory (20 Test Files)

All automated tests live under `tests/` and use `pytest` (with `pytest-asyncio` configured in `pyproject.toml`) for Python tests and Node 22's built-in `node:test` runner for zero-dependency frontend JS tests.

### Python Backend & Integration Tests (`pytest`)

| Test File | Domain Covered |
| --- | --- |
| `tests/test_database.py` | Core SQLite CRUD, WAL setup, plants, environments, logs, photos, cascade deletes, and query helpers |
| `tests/test_platforms_and_migrations.py` | End-to-end smoke tests across all 8 Home Assistant entity platforms (`sensor`, `binary_sensor`, `button`, `select`, `number`, `switch`, `calendar`, `todo`) plus legacy pre-v6 SQLite database migration up to the latest schema |
| `tests/test_calculations.py` | VPD, Leaf VPD, dew point, temperature unit conversion, stage-aware optimal VPD bands, and status classification |
| `tests/test_analytics.py` | Growth height curves, pH/EC input-vs-runoff series, watering volume intervals, and recorder history VPD statistics |
| `tests/test_batch_actions.py` | Whole-tent batch logging, smart water volume splitting, multi-plant stage transitions, and bulk environment moves |
| `tests/test_catalogue.py` | Schema v14 Strains & Breeders catalogue seeding, CRUD, deduplication, auto-naming (`<Strain> #<N>`), and atomic batch plant creation (`1-100` plants, `start_index`) |
| `tests/test_climate_esphome.py` | Closed-loop VPD-priority (`auto_vpd`) and Temp/RH band (`auto_climate`) control, Day/Night recipes, thermal light dimming, sensor-fault failsafe, and ESPHome MIMO setpoint sync |
| `tests/test_energy_cost.py` | Cumulative `kWh` delta tracking, smart-plug counter resets, Riemann power-to-kWh fallback, dynamic tariffs, consumables/expenses, and Cost-per-Gram / `g/kWh` allocation |
| `tests/test_fertigation_dosing.py` | Reservoir management, ordered peristaltic batch mixing, Auto-pH/Auto-EC micro-dosing caps, P1/P2/P3 crop steering, valve/pump sequencing, leak & dry-run interlocks, and emergency stop |
| `tests/test_harvest_archive.py` | Harvest yield metrics (`g/W`, wet-to-dry retention %, dry oz), curing & burp logs, grow cycles, archive filtering, and Markdown/JSON report exports |
| `tests/test_light_schedule.py` | Photoperiod presets, midnight-crossing overnight windows, power-loss reconciliation, timed/manual overrides, stage-aware auto-flip, and high-temp safety cutoff |
| `tests/test_lighting_dli.py` | PPFD / Lux-to-PPFD conversion factors, persisted DLI integration across restarts, midnight rollover, projected DLI, and stage-aware DLI alert thresholds |
| `tests/test_presets.py` | Reusable Nutrient Presets, stage/week matching recommendations, dosage unit auto-scaling, and journal integration |
| `tests/test_reminders.py` | One-time and recurring reminders, soil moisture early triggers, `igro_reminder_due` deduplication, auto-logging on completion, HA Calendar, and bidirectional HA To-Do sync |
| `tests/test_seedbank_clones.py` | Seedbank inventory stock gauges, Pop Seeds germination rate updates, mother plant flags, multi-generation clones, rooting strike rate, and recursive Clone Lineage Tree |
| `tests/test_breeding.py` | Pollen Vault batches, breeding crosses, seed maturity countdown, Auto-Mint Seedbank batches, cycle-safe multi-generation Pedigree Tree, and Pheno-Hunt comparison matrix |
| `tests/test_timelapse.py` | Daily lights-on auto-snapshot scheduling, frame filtering, Pillow overlay rendering, GIF/WebP/MP4 (FFmpeg H.264) encoding, graceful encoder fallback, and HTTP serving |
| `tests/test_timeline_scheduling.py` | Backdated stage transitions, stage history re-chaining, recalculating current stage from chronological history, future scheduled stage auto-apply, and planned journal entries |
| `tests/test_ui_refresh_and_labels.py` | Immediate `async_refresh()` on mutation handlers, `async_notify_structure_changed()` on reservoir create/delete, live `igro/subscribe` WebSocket push notifications, and dropdown capitalization helpers |

### Frontend JavaScript Tests (`node --test`)

| Test File | What It Verifies |
| --- | --- |
| `tests/frontend.test.mjs` | Zero-dependency Node 22 test suite verifying: (1) `manifest.json` version matches every `?v=X.Y.Z` cache-busting query string in `__init__.py` and all `frontend/*.js` files; (2) every relative ES module named `import { ... } from './file.js'` resolves to an actual `export`; (3) unit tests for `api.js`, `charts.js`, dropdown label formatting, and batch plant naming preview logic |

---

## 3. Running Checks Locally

### Prerequisites
- Python 3.12+ (CI runs Python 3.13)
- Node.js 22+
- Optional: `ffmpeg` on `PATH` (enables MP4 timelapse encoding tests; GIF/WebP tests run even without FFmpeg)

### Install Python Dev Dependencies
```bash
python -m pip install -r requirements-dev.txt
```

### Run Python Linting & Tests
```bash
# Lint with Ruff (rules configured in pyproject.toml)
ruff check custom_components tests

# Run the full pytest suite
pytest -v

# Run a single test module
pytest -v tests/test_catalogue.py
```

### Run Frontend Syntax & Unit Tests
```bash
# Syntax-check every frontend ES module
for f in custom_components/igro/frontend/*.js; do
  node --input-type=module --check < "$f"
done

# Run frontend integrity & unit tests
node --test tests/frontend.test.mjs
```

### Validate JSON & YAML Files
```bash
python -c "
import json, pathlib, yaml
for p in pathlib.Path('.').rglob('*.json'):
    json.loads(p.read_text(encoding='utf-8'))
for p in pathlib.Path('custom_components').rglob('*.yaml'):
    yaml.safe_load(p.read_text(encoding='utf-8'))
print('All JSON and YAML files are valid.')
"
```

---

## 4. Repository Conventions & Common CI Pitfalls

Keeping these rules in mind prevents CI failures before you even push:

### 1. Keep `?v=X.Y.Z` Cache-Busting Versions Synchronized
When bumping `version` in `custom_components/igro/manifest.json`, update **every** `?v=X.Y.Z` import string in:
- `custom_components/igro/__init__.py` (panel module URL)
- `custom_components/igro/frontend/*.js` (all relative ES module imports)

`tests/frontend.test.mjs` explicitly fails CI if any file drifts from `manifest.json`.

### 2. Ruff Lint & Import Sorting (`pyproject.toml`)
Ruff enforces `E`, `F`, `W`, `I`, `UP`, and `B` rules (with `E501` ignored) and strict `isort` settings:
- `force-sort-within-sections = true`
- `combine-as-imports = true`
- `known-first-party = ["custom_components.igro"]`

Run `ruff check custom_components tests` (or `ruff check --fix`) before committing.

### 3. YAML 1.1 Boolean Quoting in `services.yaml`
Home Assistant's Hassfest validator parses `services.yaml` using YAML 1.1 rules, where bare `off`, `on`, `yes`, or `no` are parsed as booleans instead of strings. Always quote string option values like `"off"` (for example in `set_climate_mode`).

### 4. Zero-Build Frontend & Zero Extra Python Dependencies
- Do not add npm build steps or third-party JS bundlers; all frontend files in `custom_components/igro/frontend/` must remain plain browser-native ES modules.
- Keep `"requirements": []` in `custom_components/igro/manifest.json` so iGro installs cleanly without extra pip downloads. Optional capabilities (such as Pillow and FFmpeg for timelapses) must always be detected dynamically at runtime with graceful fallbacks.

### 5. Documentation Style
- Use standard ASCII hyphens (`-`) rather than em dashes or en dashes across all markdown docs, release notes, and commit messages.
- When adding Mermaid diagrams, wrap node labels containing parentheses, slashes, or special characters in double quotes (`id["Label (Detail)"]`) so GitHub renders them without syntax errors.

---

## Related Guides
- [Architecture Overview](architecture.md)
- [Getting Started](getting-started.md)
- [Reminders, Calendar, To-Do & Automations](reminders-and-automations.md)
