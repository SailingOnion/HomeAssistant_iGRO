# Grow Energy & Cost-Per-Gram Tracking

iGro tracks real-time tent power draw, cumulative electricity usage (Home Assistant Energy Dashboard compatible), dynamic time-of-use electricity tariffs, grow consumables/expenses, and per-plant **Cost per Gram** & **g / kWh** efficiency.

---

## 1. Binding Power, Energy & Tariff Sensors

Open **⛺ Environments -> Edit Environment** and scroll to **⚡ Energy, Power & Electricity Cost Tracking**:

1. **Cumulative Energy Sensors (`kWh` / `Wh`, Preferred)**:
   - Check one or more smart plug or energy meter `kWh`/`Wh` sensors powering the tent (grow light, exhaust fan, dehumidifier, heater, etc.).
   - iGro tracks exact positive deltas between readings and safely handles smart-plug counter resets without losing historical totals.
2. **Power Sensors (`W` / `kW`)**:
   - Check one or more live wattage sensors to show real-time power draw (`sensor.<env>_power`).
   - If you only bind Power sensors (no `kWh` sensor), iGro automatically integrates `W` over time using **Riemann trapezoidal/step integration** to compute `kWh`!
3. **Electricity Rate / Dynamic Tariff**:
   - **Fixed Rate**: Enter your rate per `kWh` (for example, `0.28`) and currency symbol (`$`, `£`, `€`).
   - **Dynamic Time-of-Use Tariff Sensor** (optional): Bind a live HA tariff sensor (such as **Octopus Agile**, Nord Pool, or Amber Electric). iGro automatically normalizes sub-unit rates (`p/kWh`, `c/kWh`, `pence/kWh`, `cent/kWh`) by dividing by 100 into your main currency!

---

## 2. Adding iGro to the Home Assistant Energy Dashboard

Each Environment with bound power/energy sensors exposes:
- `sensor.<env>_power` (`W`, `device_class: power`)
- `sensor.<env>_energy` (`kWh`, `device_class: energy`, `state_class: total_increasing`)
- `sensor.<env>_electricity_cost` (total cumulative electricity cost)

To display your grow tent in Home Assistant's built-in **Energy Dashboard**:
1. Go to **Settings -> Dashboards -> Energy**.
2. Under **Individual Devices**, click **Add Device** and select `sensor.<env>_energy`.

---

## 3. Logging Consumables & Grow Expenses

Track non-electricity costs (seeds, substrate/pots, nutrients, equipment, utilities):
- Go to **🏆 Archive -> 💵 Expenses & Consumables -> + Log Expense** (or call `igro.log_expense`).
- Pick a **Category** (`Seeds / Clones`, `Substrate / Pots`, `Nutrients`, `Equipment`, `Electricity`, `Other`), enter the amount and date, and link it to a specific **Plant**, **Environment**, or **Grow Cycle**.
- Expenses linked to an Environment or Grow Cycle are automatically split evenly across the plants in that tent/cycle.

---

## 4. How Cost-Per-Gram & g/kWh Are Calculated

For every active or harvested plant:
1. **Daily Active-Day Energy Allocation**: Each day's tent `kWh` and electricity cost (`energy_snapshots`) is split evenly across only the plants actively growing in that tent on that calendar date.
2. **Total Plant Grow Cost**: `Allocated Electricity Cost + Direct Plant Expenses + Shared Tent/Cycle Expense Share`.
3. **Yield Efficiency Metrics** (shown on Plant Detail, Harvest Archive cards, Grow Cycles, and Markdown/JSON reports):
   - **Cost / Gram** = `Total Plant Grow Cost / Dry Weight (g)`
   - **g / kWh** = `Dry Weight (g) / Allocated kWh`
   - **g / W** = `Dry Weight (g) / (Tent Light Wattage / Tent Plant Count)`

You can reset an Environment's cumulative energy counters anytime from **Edit Environment -> ↺ Reset Counters**.
