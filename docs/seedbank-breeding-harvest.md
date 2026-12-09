# Seedbank Vault, Catalogue, Breeding & Harvest Archive

This guide covers managing your genetics library (Strains & Breeders Catalogue + Seedbank Vault), tracking Mother plants and multi-generation clones, running breeding projects and pheno hunts, and archiving harvests with curing logs.

---

## 1. Strains & Breeders Catalogue (`🌰 Vault -> 📚 Strains & Breeders`)

iGro ships with a built-in starter catalogue (18 popular breeders and 24 classic cultivars) and automatically imports any strains/breeders already present on your plants or seed packs when upgrading.

- **Manage Entries**: Open **🌰 Vault -> 📚 Strains & Breeders** to search, add, edit, or remove breeders (name, website, notes) and strains (linked breeder, default plant type, expected flower days, lineage, notes).
- **Dropdowns Everywhere**: Plant, Seed Pack, Pollen Batch, and Pheno Hunt modals use Catalogue dropdowns instead of free text, with inline **`+ Add new strain...`** / **`+ Add new breeder...`** options so custom crosses are saved automatically.
- **Auto-Fill & Auto-Naming**: Picking a strain automatically fills its breeder and defaults (plant type & expected flower days), and leaving **Plant Name** blank when adding plants auto-names them sequentially (`Northern Lights #1`, `#2`, ...).

---

## 2. Seedbank Inventory & Popping Seeds (`🌰 Vault -> 🌰 Seedbank Inventory`)

1. Click **+ Add Seed Pack** to catalog purchased or self-bred seed packs (strain, breeder, seed type, filial generation `F1`/`S1`/`BX1`/etc., expected flower days, pack size, remaining seed count, storage/fridge location, purchase date, lineage).
2. Watch visual stock bars (`In Stock`, `Low Stock`, `Empty`) and cumulative **Germination Rate %**.
3. Click **🌱 Pop Seeds** on any pack:
   - Enter how many seeds you popped (and optionally how many sprouted).
   - Enable **Create linked plant cards** to automatically spawn active Plant cards inheriting strain, breeder, lineage, and expected flower days while decrementing your pack stock.

---

## 3. Mother Plants & Multi-Generation Clone Lineage (`🌰 Vault -> 🌳 Clone Lineage Tree`)

- **Flag a Mother Plant**: Check **👑 Flag as Mother Plant** in a plant's Edit modal (or toggle it on the Plant Detail header).
- **Take Clones in Bulk**: Click **🌿 Take Clones** on any Plant Detail page (or lineage node) to spawn multiple `G1`, `G2`, ... clone cuts linked to that mother, tracking cut date, medium (`Rockwool`, `Coco`, etc.), rooting status (`Rooting in Dome`, `Rooted`, `Failed`), and rooting days.
- **Lineage Tree**: Open **🌳 Clone Lineage Tree** to visualize recursive trees connecting **Seed Packs -> Seed Plants / Mothers -> G1 -> G2 Clones**, complete with strike rate %, avg rooting days, dry yield, and keeper badges.

---

## 4. Breeding Program (`🧬 Breeding` Tab)

### Pollen Vault (`🌼 Pollen Vault`)
Store male or reversed (`STS` / `Colloidal Silver`) pollen batches with donor plant/strain, collection date, freezer storage method & location, and viability status (`High`, `Medium`, `Low`, `Depleted`).

### Breeding Crosses & Pedigree Trees (`🧬 Crosses`)
1. Click **+ New Cross** and link **Seed Parent (Mother)** x **Pollen Donor (Pollen Batch / Live Plant / Parent Cross)** with generation notation (`F1`-`F4`, `S1`, `BX1`, `BX2`, `IX`, `Polyhybrid`, `Landrace`).
2. Track pollination scope (`Tagged Branch`, `Whole Plant`, `Open Pollination`) and the automatic **6-week seed maturity countdown**.
3. Click **🌳 Pedigree** on any cross to view its cycle-safe multi-generation ancestor tree and descendants.
4. When seeds are mature, click **🌰 Harvest Seeds** to record seed count and **auto-mint a linked Seedbank Pack** with inferred feminized/regular seed type and full lineage summary.

### Pheno Hunts (`🔍 Pheno Hunts`)
Group sibling plants into a Pheno Hunt and score each phenotype on **Vigor**, **Stretch Factor**, **Internode Spacing**, **Resin Density**, **Pest/Mold Resistance**, **Aroma Score**, terpene notes, flowering days, and dry yield. Compare **Overall Score** side by side and mark keepers as `Evaluating`, `🏆 Keeper`, `🧬 Breeder`, or `❌ Cull`.

---

## 5. Harvest, Curing & Grow Archive (`🏆 Archive` Tab)

- **Record Harvest**: From a Plant Detail page -> **🌾 Harvest** sub-tab, log **Wet Weight (g)**, **Dry Flower Weight (g)**, **Trim/Larf Weight (g)**, drying days, curing start date, jar RH %, 1-5 star rating, aroma/effect notes, and **🏆 Keeper** status.
- **Automatic Yield Metrics**: iGro computes **Wet -> Dry Retention %**, **Dry Yield (oz)**, **Grams per Watt (g/W)** (split across plants in the tent), **Cost per Gram**, and **g / kWh**.
- **Curing & Burping Log**: Add jar RH/temp and burp logs per harvest to track cure stability.
- **Grow Cycles & Reports**: Group runs into named **Grow Cycles**, filter/sort your Archive by newest, yield, rating, or lowest cost/g, and export complete plant reports as **Markdown (`.md`)** or **JSON (`.json`)**.
