# Plants, Lifecycle Stages, Journal & Charts

This guide covers day-to-day plant tracking, stage management (including backdating and future scheduling), batch actions, journal logging, reusable nutrient presets, and interactive plant analytics.

---

## 1. Adding Plants (Single & Batch Creation)

Open **🪴 Plants -> + Add Plant**:
- **Strain & Breeder Dropdowns**: Choose from the pre-seeded + custom Catalogue (managed under **🌰 Vault -> 📚 Strains & Breeders**). Choose `+ Add new strain...` or `+ Add new breeder...` inline to add new genetics on the fly - they are automatically saved to the Catalogue.
- **Auto Plant Naming**: Leave **Plant Name** blank when adding a plant and iGro names it sequentially based on the chosen strain (`Northern Lights #1`, `Northern Lights #2`, etc.).
- **Batch Creation (1-100 Plants)**: Set **Quantity** greater than `1` (and an optional **Starting #**) to spawn an entire batch in one atomic transaction. A live preview banner shows the exact names that will be created before you submit.
- **Optional Links**: Bind a **Soil Moisture Sensor**, **Dedicated Camera** (or inherit the tent camera), **Grow Cycle**, **Seed Pack**, or **Mother Plant** (for clones).

---

## 2. Lifecycle Stages, Backdating & Future Scheduling

Plants progress through 8 stages:
`Germination -> Seedling -> Vegetative -> Flowering -> Drying -> Curing -> Harvested -> Archived`

### Changing Stages
Open any plant card and click any step on the **Stage Stepper**:
- **Immediate Transition**: Leave the date on today and click **Move to ...**.
- **Backdating a Past Transition**: Pick an earlier date in the **Transition Date** picker. iGro automatically updates the active stage, re-chains `stage_history`, cleans up any later-dated `"Initial stage"` placeholder, and pulls `started_at` back so **Total Age** and **Stage Days** are accurate.
- **Scheduling a Future Transition**: Pick a future date (for example, flipping to `Flowering` next Monday). Enable **Auto-apply stage transition automatically on this date** to let iGro flip the plant automatically when the date arrives (and show it on `calendar.igro_grow_schedule`).

### Editing Stage History Retrospectively
Open a plant's **📅 History** sub-tab to:
- Click **+ Add Past Stage** to backfill earlier stages (for example, adding Germination and Seedling dates after importing a plant that was already in Vegetative).
- Click **✏️** or **✕** on any stage history row to adjust dates or notes. The entire timeline automatically re-sorts and re-chains.

---

## 3. Multi-Plant & Whole-Tent Batch Actions

### From the Plants Tab
1. Click **☑️ Select** in the **🪴 Plants** tab header.
2. Click plant cards to select them (or click **Select All Filtered**).
3. Use the batch action bar to:
   - **💧 Batch Log**: Log watering, feeding, training, defoliation, or flushes across all selected plants at once. Toggle **Split total water volume evenly across N plants** to divide a single mixed bucket/reservoir volume per plant and automatically rescale nutrient dosages.
   - **🔄 Batch Stage**: Transition all selected plants immediately, backdated, or scheduled ahead.
   - **⛺ Move Tent**: Move all selected plants to a new Environment in one step.

### From Any Environment Card
Every Environment card with plants displays quick **💧 Batch Log (N)** and **🔄 Flip Tent Stage** buttons targeting every active plant in that tent.

---

## 4. Grow Journal & Nutrient Presets (Feed Recipes)

### Logging Actions
Log entries from a Plant card's quick action bar (`💧 Water`, `🧪 Feed`, `✂️ Train`, `📏 Measure`, `📝 Note`) or **📓 Journal -> + Add Log**:
- Supported types: `water`, `feed`, `training`, `defoliation`, `measurement`, `transplant`, `flush`, `pest_issue`, `pollination`, `reversal`, `stage_change`, `note`.
- **Automatic Climate Snapshot**: Entries logged near the current time automatically capture the tent's live Temperature, Humidity, and Leaf VPD.
- **Backdated & Planned Entries**: Pick a past timestamp to log retrospectively, or a future timestamp to schedule a **Planned** entry (check it off with one tap on **Done** when completed).

### Creating & Using Feed Recipes
1. Open the top-level **🧪 Feed Recipes** tab (also accessible from **📓 Journal -> 🧪 Feed Recipes**, the **💧 Fertigation** header, or the **📚 Manage Feed Recipes** button inside the Log Feed modal) and click **+ New Feed Recipe**.
2. Enter a recipe name (for example, `Veg Week 3 Base`), optional stage & week range (so iGro recommends it automatically on matching plants), target pH / EC / PPM, and each nutrient ingredient with its dose rate (`mL/L`, `mL/gal`, `g/L`, `g/gal`, `tsp/gal`, `mL`, `g`).
3. Alternatively, save a recipe on the fly while logging any manual or batch **Feed**: enter your ingredients once, check **💾 Save these ingredients as a reusable Feed Recipe**, give it a name, and submit - iGro saves both the scaled journal entry and the reusable per-liter/per-gallon recipe in one step.
4. When logging a **Feed** entry later:
   - Pick the recipe from the **🧪 Apply Feed Recipe** dropdown (stage/week-matched recipes appear at the top with a `⭐`).
   - Enter your **Water Volume (mL)** - iGro automatically scales every per-liter / per-gallon ingredient live and shows the exact total mL/g to mix.

---

## 5. Plant Analytics Charts (`📈 Charts` Sub-Tab)

Inside any Plant Detail view, open **📈 Charts** to inspect zero-dependency SVG graphs with hover tooltips, time window toggles (`14D`, `30D`, `90D`, `All`), and dashed vertical **Stage Boundary Markers**:
- **Growth Height (`cm` / `in` toggle)** with average daily growth/stretch rate (`cm/day`)
- **Input vs. Runoff pH** with average pH KPIs
- **Input vs. Runoff EC (`mS/cm`)** with average EC KPIs
- **Watering & Feeding Volume (`mL`)** bar chart with total volume and average watering interval
