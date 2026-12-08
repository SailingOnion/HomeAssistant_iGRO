/**
 * Zero-dependency responsive SVG charting helpers for iGro analytics.
 */

import { STAGE_META, escapeHtml } from "./api.js?v=1.5.0";

function fmtTickDate(tsMs, spanMs) {
  const d = new Date(tsMs);
  if (Number.isNaN(d.getTime())) return "";
  if (spanMs <= 36 * 3600 * 1000) {
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function fmtTooltipTime(tsMs) {
  const d = new Date(tsMs);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function downsample(points, maxPoints = 220) {
  if (points.length <= maxPoints) return points;
  const step = Math.ceil(points.length / maxPoints);
  const out = [];
  for (let i = 0; i < points.length; i += step) {
    out.push(points[i]);
  }
  if (out[out.length - 1] !== points[points.length - 1]) {
    out.push(points[points.length - 1]);
  }
  return out;
}

/**
 * Parse Home Assistant `history/history_during_period` minimal or full response
 * into sorted numeric `[{ tsMs, val }]` points.
 */
export function parseHaHistorySeries(rawList = [], { transformVal = null } = {}) {
  const pts = [];
  for (const item of rawList || []) {
    const rawState = item.s ?? item.state;
    if (rawState === undefined || rawState === null || rawState === "unknown" || rawState === "unavailable") {
      continue;
    }
    const num = parseFloat(rawState);
    if (!Number.isFinite(num)) continue;
    let tsMs = null;
    if (typeof item.lu === "number") {
      tsMs = item.lu * 1000;
    } else if (typeof item.lc === "number") {
      tsMs = item.lc * 1000;
    } else if (item.last_updated || item.last_changed) {
      tsMs = new Date(item.last_updated || item.last_changed).getTime();
    }
    if (!tsMs || Number.isNaN(tsMs)) continue;
    const val = transformVal ? transformVal(num) : num;
    if (Number.isFinite(val)) {
      pts.push({ tsMs, val: Math.round(val * 100) / 100 });
    }
  }
  pts.sort((a, b) => a.tsMs - b.tsMs);
  return downsample(pts, 220);
}

/**
 * Fallback Leaf VPD history calculator from Temperature (°C) & RH (%) points.
 */
export function computeLeafVpdHistory(tempCPoints = [], rhPoints = [], leafOffsetC = -2.0) {
  if (!tempCPoints.length || !rhPoints.length) return [];
  const out = [];
  let rIdx = 0;
  for (const tp of tempCPoints) {
    while (rIdx + 1 < rhPoints.length && rhPoints[rIdx + 1].tsMs <= tp.tsMs) {
      rIdx += 1;
    }
    const rh = rhPoints[rIdx]?.val;
    if (rh === undefined || rh === null || rh <= 0 || rh > 100) continue;
    const airC = tp.val;
    const leafC = airC + leafOffsetC;
    const svpAir = 0.61078 * Math.exp((17.27 * airC) / (airC + 237.3));
    const svpLeaf = 0.61078 * Math.exp((17.27 * leafC) / (leafC + 237.3));
    const avp = svpAir * (rh / 100.0);
    const vpd = Math.max(0, Math.round((svpLeaf - avp) * 100) / 100);
    out.push({ tsMs: tp.tsMs, val: vpd });
  }
  return downsample(out, 220);
}

/**
 * Compute time-weighted % of time within [targetMin, targetMax] plus min/avg/max.
 */
export function computeOptimalRangeStats(points = [], targetMin = null, targetMax = null) {
  if (!points.length) {
    return { count: 0, min: null, max: null, avg: null, optimalPct: null };
  }
  const vals = points.map((p) => p.val);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const avgVal = vals.reduce((a, b) => a + b, 0) / vals.length;
  const inRange = (v) =>
    (targetMin === null || targetMin === undefined || v >= targetMin) &&
    (targetMax === null || targetMax === undefined || v <= targetMax);

  let optimalPct = null;
  if (targetMin !== null || targetMax !== null) {
    if (points.length === 1) {
      optimalPct = inRange(points[0].val) ? 100 : 0;
    } else {
      let totalDt = 0;
      let optDt = 0;
      for (let i = 0; i < points.length - 1; i += 1) {
        const dt = Math.max(0, points[i + 1].tsMs - points[i].tsMs);
        totalDt += dt;
        if (inRange(points[i].val)) optDt += dt;
      }
      if (totalDt > 0) {
        optimalPct = Math.round((optDt / totalDt) * 1000) / 10;
      } else {
        const hits = vals.filter(inRange).length;
        optimalPct = Math.round((hits / vals.length) * 1000) / 10;
      }
    }
  }
  return {
    count: points.length,
    min: Math.round(minVal * 100) / 100,
    max: Math.round(maxVal * 100) / 100,
    avg: Math.round(avgVal * 100) / 100,
    optimalPct,
  };
}

function renderStageMarkersSvg(stageMarkers, xMin, xMax, padL, plotW, padT, plotH) {
  if (!Array.isArray(stageMarkers) || !stageMarkers.length || xMax <= xMin) return "";
  const items = [];
  for (const mk of stageMarkers) {
    const tsMs = new Date(mk.ts).getTime();
    if (Number.isNaN(tsMs) || tsMs < xMin || tsMs > xMax) continue;
    const x = padL + ((tsMs - xMin) / (xMax - xMin)) * plotW;
    const meta = STAGE_META[mk.stage] || { label: mk.label || mk.stage, color: "#94a3b8", icon: "🌱" };
    items.push(`
      <line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT + plotH}" stroke="${meta.color}" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.75" />
      <text x="${(x + 3).toFixed(1)}" y="${padT + 11}" fill="${meta.color}" font-size="9.5" font-weight="700">${escapeHtml(meta.label)}</text>
    `);
  }
  return items.join("");
}

/**
 * Render a responsive multi-series SVG line chart with optional shaded optimal
 * target band and stage boundary markers.
 */
export function renderLineChartSvg({
  series = [],
  yUnit = "",
  targetMin = null,
  targetMax = null,
  stageMarkers = [],
  height = 220,
  emptyMessage = "No data logged in this timeframe yet.",
}) {
  const nonEmpty = series.filter((s) => Array.isArray(s.points) && s.points.length > 0);
  if (!nonEmpty.length) {
    return `<div class="chart-empty">${escapeHtml(emptyMessage)}</div>`;
  }

  const allPts = nonEmpty.flatMap((s) => s.points);
  let xMin = Math.min(...allPts.map((p) => p.tsMs));
  let xMax = Math.max(...allPts.map((p) => p.tsMs));
  if (xMax <= xMin) {
    xMin -= 3600 * 1000;
    xMax += 3600 * 1000;
  }

  const yVals = allPts.map((p) => p.val);
  if (targetMin !== null && targetMin !== undefined) yVals.push(targetMin);
  if (targetMax !== null && targetMax !== undefined) yVals.push(targetMax);
  let yMin = Math.min(...yVals);
  let yMax = Math.max(...yVals);
  const yPad = (yMax - yMin) * 0.14 || Math.max(0.5, Math.abs(yMax) * 0.15);
  yMin = Math.max(0, yMin - yPad);
  yMax = yMax + yPad;

  const W = 640;
  const H = height;
  const padL = 48;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const mapX = (tsMs) => padL + ((tsMs - xMin) / (xMax - xMin)) * plotW;
  const mapY = (val) => padT + plotH - ((val - yMin) / (yMax - yMin)) * plotH;

  // Horizontal gridlines + Y labels
  const gridLines = [];
  for (let i = 0; i <= 4; i += 1) {
    const frac = i / 4;
    const val = yMin + (yMax - yMin) * (1 - frac);
    const y = padT + plotH * frac;
    gridLines.push(`
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--igro-border)" stroke-width="1" />
      <text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--igro-text-muted)" font-size="10">${val.toFixed(val < 10 ? 2 : 1)}</text>
    `);
  }

  // X-axis labels (4 ticks)
  const xTicks = [];
  const spanMs = xMax - xMin;
  for (let i = 0; i <= 3; i += 1) {
    const tsMs = xMin + (spanMs * i) / 3;
    const x = mapX(tsMs);
    const anchor = i === 0 ? "start" : i === 3 ? "end" : "middle";
    xTicks.push(
      `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" fill="var(--igro-text-muted)" font-size="10">${escapeHtml(fmtTickDate(tsMs, spanMs))}</text>`
    );
  }

  // Shaded optimal target band
  let bandSvg = "";
  if (targetMin !== null && targetMin !== undefined && targetMax !== null && targetMax !== undefined) {
    const yTop = Math.max(padT, mapY(targetMax));
    const yBot = Math.min(padT + plotH, mapY(targetMin));
    if (yBot > yTop) {
      bandSvg = `
        <rect x="${padL}" y="${yTop.toFixed(1)}" width="${plotW}" height="${(yBot - yTop).toFixed(1)}" fill="rgba(22, 163, 74, 0.14)" />
        <line x1="${padL}" y1="${yTop.toFixed(1)}" x2="${W - padR}" y2="${yTop.toFixed(1)}" stroke="rgba(22, 163, 74, 0.45)" stroke-dasharray="3 3" stroke-width="1" />
        <line x1="${padL}" y1="${yBot.toFixed(1)}" x2="${W - padR}" y2="${yBot.toFixed(1)}" stroke="rgba(22, 163, 74, 0.45)" stroke-dasharray="3 3" stroke-width="1" />
      `;
    }
  }

  const stageSvg = renderStageMarkersSvg(stageMarkers, xMin, xMax, padL, plotW, padT, plotH);

  // Series paths & dots
  const seriesSvg = nonEmpty
    .map((s) => {
      const coords = s.points.map((p) => `${mapX(p.tsMs).toFixed(1)},${mapY(p.val).toFixed(1)}`).join(" ");
      const showDots = s.points.length <= 45;
      const dots = showDots
        ? s.points
            .map((p) => {
              const tip = `${s.label}: ${p.val}${yUnit ? ` ${yUnit}` : ""} · ${fmtTooltipTime(p.tsMs)}`;
              return `<circle cx="${mapX(p.tsMs).toFixed(1)}" cy="${mapY(p.val).toFixed(1)}" r="3.4" fill="${s.color}" stroke="var(--igro-surface)" stroke-width="1.2"><title>${escapeHtml(tip)}</title></circle>`;
            })
            .join("")
        : "";
      return `
        <polyline fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" ${s.dashed ? 'stroke-dasharray="5 4"' : ""} points="${coords}" />
        ${dots}
      `;
    })
    .join("");

  const legendHtml = `
    <div class="chart-legend">
      ${nonEmpty
        .map(
          (s) =>
            `<span class="chart-legend-item"><span class="chart-swatch" style="background:${s.color};"></span>${escapeHtml(s.label)}</span>`
        )
        .join("")}
      ${
        targetMin !== null && targetMax !== null
          ? `<span class="chart-legend-item"><span class="chart-swatch" style="background:rgba(22,163,74,0.35);border:1px solid #16a34a;"></span>Optimal (${targetMin}–${targetMax}${yUnit ? ` ${escapeHtml(yUnit)}` : ""})</span>`
          : ""
      }
    </div>
  `;

  return `
    ${legendHtml}
    <svg class="igro-svg-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
      ${gridLines.join("")}
      ${bandSvg}
      ${stageSvg}
      ${seriesSvg}
      ${xTicks.join("")}
    </svg>
  `;
}

/**
 * Render a responsive SVG bar chart (ideal for watering/feeding volume history).
 */
export function renderBarChartSvg({
  points = [],
  yUnit = "mL",
  stageMarkers = [],
  height = 200,
  emptyMessage = "No watering volumes logged in this timeframe yet.",
}) {
  if (!points.length) {
    return `<div class="chart-empty">${escapeHtml(emptyMessage)}</div>`;
  }

  let xMin = Math.min(...points.map((p) => p.tsMs));
  let xMax = Math.max(...points.map((p) => p.tsMs));
  if (xMax <= xMin) {
    xMin -= 12 * 3600 * 1000;
    xMax += 12 * 3600 * 1000;
  } else {
    const padX = (xMax - xMin) * 0.05;
    xMin -= padX;
    xMax += padX;
  }

  const maxVal = Math.max(...points.map((p) => p.val), 100) * 1.15;
  const W = 640;
  const H = height;
  const padL = 52;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const barW = Math.max(6, Math.min(22, plotW / Math.max(points.length * 1.6, 6)));

  const mapX = (tsMs) => padL + ((tsMs - xMin) / (xMax - xMin)) * plotW;
  const mapY = (val) => padT + plotH - (val / maxVal) * plotH;

  const gridLines = [];
  for (let i = 0; i <= 4; i += 1) {
    const frac = i / 4;
    const val = maxVal * (1 - frac);
    const y = padT + plotH * frac;
    gridLines.push(`
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--igro-border)" stroke-width="1" />
      <text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--igro-text-muted)" font-size="10">${Math.round(val)}</text>
    `);
  }

  const xTicks = [];
  const spanMs = xMax - xMin;
  for (let i = 0; i <= 3; i += 1) {
    const tsMs = xMin + (spanMs * i) / 3;
    const x = mapX(tsMs);
    const anchor = i === 0 ? "start" : i === 3 ? "end" : "middle";
    xTicks.push(
      `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" fill="var(--igro-text-muted)" font-size="10">${escapeHtml(fmtTickDate(tsMs, spanMs))}</text>`
    );
  }

  const stageSvg = renderStageMarkersSvg(stageMarkers, xMin, xMax, padL, plotW, padT, plotH);

  const barsSvg = points
    .map((p) => {
      const cx = mapX(p.tsMs);
      const top = mapY(p.val);
      const bh = Math.max(2, padT + plotH - top);
      const color =
        p.logType === "feed" ? "#10b981" : p.logType === "flush" ? "#06b6d4" : "#0ea5e9";
      const tip = `${p.logType || "water"}: ${p.val} ${yUnit} · ${fmtTooltipTime(p.tsMs)}`;
      return `<rect x="${(cx - barW / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${color}" opacity="0.88"><title>${escapeHtml(tip)}</title></rect>`;
    })
    .join("");

  return `
    <div class="chart-legend">
      <span class="chart-legend-item"><span class="chart-swatch" style="background:#0ea5e9;"></span>Water</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:#10b981;"></span>Feed</span>
      <span class="chart-legend-item"><span class="chart-swatch" style="background:#06b6d4;"></span>Flush</span>
    </div>
    <svg class="igro-svg-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
      ${gridLines.join("")}
      ${stageSvg}
      ${barsSvg}
      ${xTicks.join("")}
    </svg>
  `;
}
