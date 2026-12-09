/**
 * Zero-dependency Node.js tests for iGro frontend ES modules (Issue #45).
 * Runs with Node 22 built-in `node --test`.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const IGRO_DIR = path.join(REPO_ROOT, "custom_components", "igro");
const FRONTEND_DIR = path.join(IGRO_DIR, "frontend");

test("manifest version matches all frontend ?v= asset query strings", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(IGRO_DIR, "manifest.json"), "utf8")
  );
  const expectedVersion = manifest.version;
  assert.match(expectedVersion, /^\d+\.\d+\.\d+$/);

  const filesToScan = [
    path.join(IGRO_DIR, "__init__.py"),
    ...fs
      .readdirSync(FRONTEND_DIR)
      .filter((f) => f.endsWith(".js"))
      .map((f) => path.join(FRONTEND_DIR, f)),
  ];

  const foundVersions = [];
  for (const filePath of filesToScan) {
    const content = fs.readFileSync(filePath, "utf8");
    for (const match of content.matchAll(/\?v=([0-9]+\.[0-9]+\.[0-9]+)/g)) {
      foundVersions.push({ file: path.basename(filePath), version: match[1] });
      assert.equal(
        match[1],
        expectedVersion,
        `Asset version drift in ${path.basename(filePath)}: found ?v=${match[1]}, expected ?v=${expectedVersion}`
      );
    }
  }
  assert.ok(
    foundVersions.length >= 6,
    `Expected at least 6 versioned asset imports, found ${foundVersions.length}`
  );
});

test("all relative ES module named imports resolve to real exports", () => {
  const jsFiles = fs
    .readdirSync(FRONTEND_DIR)
    .filter((f) => f.endsWith(".js"));

  const exportMap = new Map();
  for (const filename of jsFiles) {
    const text = fs.readFileSync(path.join(FRONTEND_DIR, filename), "utf8");
    const exports = new Set();
    for (const m of text.matchAll(
      /\bexport\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g
    )) {
      exports.add(m[1]);
    }
    exportMap.set(filename, exports);
  }

  for (const filename of jsFiles) {
    const text = fs.readFileSync(path.join(FRONTEND_DIR, filename), "utf8");
    for (const m of text.matchAll(
      /import\s*\{([\s\S]*?)\}\s*from\s*["']\.\/([^"'?]+\.js)(?:\?[^"']*)?["']/g
    )) {
      const importedBlock = m[1];
      const targetFile = m[2];
      assert.ok(
        exportMap.has(targetFile),
        `${filename} imports from missing frontend module ./${targetFile}`
      );
      const targetExports = exportMap.get(targetFile);
      const names = importedBlock
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => part.split(/\s+as\s+/)[0].trim());

      for (const name of names) {
        assert.ok(
          targetExports.has(name),
          `${filename} imports '${name}' from ./${targetFile}, which does not export it`
        );
      }
    }
  }
});

test("api.js formatting and nutrient scaling helpers work accurately", async () => {
  const api = await import(pathToFileURL(path.join(FRONTEND_DIR, "api.js")).href);

  // formatOptionLabel (Issue #39)
  assert.equal(api.formatOptionLabel("photoperiod"), "Photoperiod");
  assert.equal(api.formatOptionLabel("living_soil"), "Living soil");
  assert.equal(api.formatOptionLabel("drying_tent"), "Drying tent");
  assert.equal(api.formatOptionLabel("dwc"), "DWC");
  assert.equal(api.formatOptionLabel("high"), "High");
  assert.equal(api.formatOptionLabel("pollinated"), "Pollinated");
  assert.equal(api.formatOptionLabel(""), "");

  // escapeHtml
  assert.equal(
    api.escapeHtml(`<script>"a" & 'b'</script>`),
    "&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/script&gt;"
  );

  // formatTemp & formatFileSize
  assert.equal(api.formatTemp(25.0, "°C"), "25.0°C");
  assert.equal(api.formatTemp(25.0, "°F"), "77.0°F");
  assert.equal(api.formatTemp(null, "°C"), "—");
  assert.equal(api.formatFileSize(512), "512 B");
  assert.equal(api.formatFileSize(2048), "2.0 KB");
  assert.equal(api.formatFileSize(2 * 1024 * 1024), "2.00 MB");

  // computeNextPlantName & computeBatchPlantNames (Issues #38 & #40)
  assert.equal(api.computeNextPlantName("Northern Lights", []), "Northern Lights #1");
  assert.equal(
    api.computeNextPlantName("Northern Lights", [
      { name: "Northern Lights #1" },
      { name: "Northern Lights #2" },
    ]),
    "Northern Lights #3"
  );
  assert.deepEqual(api.computeBatchPlantNames("Northern Lights", 3, []), [
    "Northern Lights #1",
    "Northern Lights #2",
    "Northern Lights #3",
  ]);
  assert.deepEqual(
    api.computeBatchPlantNames("Northern Lights", 2, [{ name: "Northern Lights #5" }]),
    ["Northern Lights #6", "Northern Lights #7"]
  );
  assert.deepEqual(
    api.computeBatchPlantNames("Northern Lights", 2, [], 10),
    ["Northern Lights #10", "Northern Lights #11"]
  );

  // scaleNutrientsForVolume
  const scaled = api.scaleNutrientsForVolume(
    [
      { name: "Base A", amount: 2.0, unit: "mL/L" },
      { name: "Cal-Mag", amount: 5.0, unit: "mL/gal" },
      { name: "Silica", amount: 3.0, unit: "mL" },
    ],
    10000
  );
  assert.equal(scaled[0].total_amount, 20);
  assert.equal(scaled[0].total_unit, "mL");
  assert.ok(scaled[1].total_amount > 13.0 && scaled[1].total_amount < 13.4);
  assert.equal(scaled[2].total_amount, 3);

  // buildInlineFeedRecipePayload (Issue #42)
  const recipe = api.buildInlineFeedRecipePayload({
    recipeName: "  Flower Wk 4  ",
    fallbackTitle: "Ignored Title",
    stage: "flowering",
    weekStart: "4",
    weekEnd: "6",
    ph: "6.0",
    ec: "1.8",
    ppm: "900",
    nutrients: [
      { name: "Base A", amount: "2.5", unit: "mL/L" },
      { name: "   ", amount: "1", unit: "mL/L" },
    ],
    notes: "Mix Base A first",
  });
  assert.equal(recipe.name, "Flower Wk 4");
  assert.equal(recipe.stage, "flowering");
  assert.equal(recipe.week_start, 4);
  assert.equal(recipe.week_end, 6);
  assert.equal(recipe.target_ph, 6.0);
  assert.equal(recipe.target_ec, 1.8);
  assert.equal(recipe.target_ppm, 900);
  assert.equal(recipe.nutrients.length, 1);
  assert.equal(recipe.nutrients[0].name, "Base A");
  assert.equal(recipe.nutrients[0].amount, "2.5");
  assert.equal(
    api.buildInlineFeedRecipePayload({ recipeName: "Empty", nutrients: [] }),
    null
  );
});

test("charts.js history parsing, VPD math, optimal stats, and SVG rendering work", async () => {
  const charts = await import(
    pathToFileURL(path.join(FRONTEND_DIR, "charts.js")).href
  );

  const t0 = 1700000000;
  const temps = charts.parseHaHistorySeries([
    { s: "25.0", lu: t0 },
    { s: "unavailable", lu: t0 + 1800 },
    { s: "26.0", lu: t0 + 3600 },
  ]);
  const rhs = charts.parseHaHistorySeries([
    { s: "60.0", lu: t0 },
    { s: "55.0", lu: t0 + 3600 },
  ]);
  assert.equal(temps.length, 2);
  assert.equal(rhs.length, 2);

  const vpds = charts.computeLeafVpdHistory(temps, rhs, -2.0);
  assert.equal(vpds.length, 2);
  assert.ok(vpds[0].val > 0.6 && vpds[0].val < 1.3);
  assert.ok(vpds[1].val > vpds[0].val);

  const stats = charts.computeOptimalRangeStats(
    [
      { tsMs: 0, val: 1.0 },
      { tsMs: 1000, val: 1.5 },
      { tsMs: 2000, val: 1.0 },
    ],
    0.8,
    1.2
  );
  assert.equal(stats.count, 3);
  assert.equal(stats.min, 1.0);
  assert.equal(stats.max, 1.5);
  assert.equal(stats.optimalPct, 50);

  const lineSvg = charts.renderLineChartSvg({
    series: [{ name: "VPD", color: "#22c55e", points: vpds }],
    unit: "kPa",
  });
  assert.ok(lineSvg.includes("<svg") && lineSvg.includes("</svg>"));

  const barSvg = charts.renderBarChartSvg({
    points: [
      { tsMs: t0 * 1000, val: 1500 },
      { tsMs: (t0 + 86400) * 1000, val: 2000 },
    ],
    unit: "mL",
  });
  assert.ok(barSvg.includes("<svg") && barSvg.includes("</svg>"));
});
