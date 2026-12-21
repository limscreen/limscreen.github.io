// Small SVG time-series charts with a hover readout. No libraries.
const SVGNS = "http://www.w3.org/2000/svg";
const DAY = 86400;

function niceTicks(lo, hi, n = 4) {
  if (!(hi > lo)) { hi = lo + 1; }
  const raw = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

function inRange(points, from, step) {
  if (!from) return points;
  const i = points.findIndex((p) => p[0] >= from);
  if (i === -1) return step && points.length ? [[from, points[points.length - 1][1]]] : [];
  if (step && i > 0) return [[from, points[i - 1][1]], ...points.slice(i)];
  return points.slice(i);
}

function valueAt(points, t, step) {
  let lo = 0, hi = points.length - 1, best = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (points[m][0] <= t) { best = m; lo = m + 1; } else hi = m - 1; }
  if (best === -1) return null;
  if (!step && best + 1 < points.length && Math.abs(points[best + 1][0] - t) < Math.abs(points[best][0] - t)) best++;
  return points[best];
}

function el(tag, attrs, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

/**
 * spec: {title, height, fmtY, fmtY2, series: [{name, color, points, kind: line|step|bar|dots, axis: 1|2, dashed}],
 *        zeroLine, note}
 */
function drawChart(host, spec, rangeDays) {
  host.innerHTML = "";
  const box = document.createElement("div");
  box.className = "chart";
  const legend = spec.series.filter((s) => s.points && s.points.length)
    .map((s) => `<span><b style="background:${s.color}"></b>${esc(s.name)}</span>`).join("");
  box.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:1rem">
      <h3 style="margin:0">${esc(spec.title)}</h3><div class="legend">${legend}</div></div>
    ${spec.note ? `<p class="muted" style="margin:.2rem 0 0;font-size:.85rem">${spec.note}</p>` : ""}`;
  host.appendChild(box);
  const all = spec.series.flatMap((s) => s.points || []);
  if (!all.length) {
    box.insertAdjacentHTML("beforeend", `<p class="empty">No data for this chart.</p>`);
    return;
  }
  const tMax = Math.max(...all.map((p) => p[0]));
  const from = rangeDays ? tMax - rangeDays * DAY : 0;
  const series = spec.series.map((s) => ({...s, pts: inRange(s.points || [], from, s.kind === "step")}));
  const shown = series.flatMap((s) => s.pts);
  if (!shown.length) {
    box.insertAdjacentHTML("beforeend", `<p class="empty">Nothing in this range. Try a longer one.</p>`);
    return;
  }
  const W = 1000, H = spec.height || 260, L = 64, R = series.some((s) => s.axis === 2) ? 64 : 14, T = 12, B = 26;
  const t0 = rangeDays ? from : Math.min(...shown.map((p) => p[0])), t1 = tMax;
  const x = (t) => L + (t - t0) / Math.max(1, t1 - t0) * (W - L - R);
  const scale = (axis) => {
    const v = series.filter((s) => (s.axis || 1) === axis).flatMap((s) => s.pts.map((p) => p[1])).filter((n) => n != null);
    if (!v.length) return null;
    let lo = Math.min(...v), hi = Math.max(...v);
    if (series.some((s) => (s.axis || 1) === axis && s.kind === "bar") || spec.zeroLine) lo = Math.min(lo, 0);
    const padv = (hi - lo) * 0.08 || Math.abs(hi) * 0.1 || 1;
    if (lo !== 0) lo -= padv;
    hi += padv;
    return {lo, hi, y: (n) => T + (1 - (n - lo) / (hi - lo)) * (H - T - B)};
  };
  const s1 = scale(1), s2 = scale(2);
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": spec.title});
  const grid = el("g", {}, svg);
  if (s1) for (const v of niceTicks(s1.lo, s1.hi)) {
    el("line", {x1: L, x2: W - R, y1: s1.y(v), y2: s1.y(v), stroke: "#343D66", "stroke-width": 1}, grid);
    el("text", {x: L - 8, y: s1.y(v) + 4, "text-anchor": "end", fill: "#9AA3C7", "font-size": 12, "font-family": "Bahnschrift, sans-serif"}, grid)
      .textContent = (spec.fmtY || short)(v);
  }
  if (s2) for (const v of niceTicks(s2.lo, s2.hi)) {
    el("text", {x: W - R + 8, y: s2.y(v) + 4, fill: "#6B7499", "font-size": 12, "font-family": "Bahnschrift, sans-serif"}, grid)
      .textContent = (spec.fmtY2 || short)(v);
  }
  if (spec.zeroLine && s1) el("line", {x1: L, x2: W - R, y1: s1.y(0), y2: s1.y(0), stroke: "#9AA3C7", "stroke-dasharray": "4 4"}, grid);
  const span = t1 - t0, fmtDate = (t) => new Date(t * 1000).toLocaleDateString("en-GB",
    span > 400 * DAY ? {month: "short", year: "numeric"} : {day: "numeric", month: "short"});
  for (let i = 0; i <= 5; i++) {
    const t = t0 + span * i / 5;
    el("text", {x: x(t), y: H - 6, "text-anchor": i === 0 ? "start" : i === 5 ? "end" : "middle", fill: "#6B7499", "font-size": 12}, grid)
      .textContent = fmtDate(t);
  }
  for (const s of series) {
    const sc = (s.axis || 1) === 2 ? s2 : s1;
    if (!sc || !s.pts.length) continue;
    if (s.kind === "bar") {
      const bw = Math.max(1, (W - L - R) / Math.max(30, s.pts.length) * 0.7);
      const g = el("g", {fill: s.color, opacity: 0.55}, svg);
      for (const [t, v] of s.pts) if (v) el("rect", {x: x(t) - bw / 2, y: sc.y(v), width: bw, height: sc.y(0) - sc.y(v)}, g);
    } else if (s.kind === "dots") {
      const g = el("g", {}, svg);
      for (const p of s.pts) {
        const kept = p[2] !== false;
        el("circle", {cx: x(p[0]), cy: sc.y(p[1]), r: kept ? 4.5 : 4, fill: kept ? (p[3] > 1 ? s.color2 || s.color : s.color) : "none",
          stroke: kept ? "none" : "#6B7499", "stroke-width": 1.5, opacity: kept ? 0.9 : 0.8}, g);
      }
    } else {
      let d = "", open = false;
      s.pts.forEach(([t, v]) => {
        const X = x(t);
        if (v == null) {  // gap: e.g. Rolimons removed the value
          if (open && s.kind === "step") d += `H${X}`;
          open = false;
          return;
        }
        const Y = sc.y(v);
        if (!open) d += `M${X},${Y}`;
        else d += s.kind === "step" ? `H${X}V${Y}` : `L${X},${Y}`;
        open = true;
      });
      if (s.kind === "step" && open) d += `H${x(t1)}`;
      el("path", {d, fill: "none", stroke: s.color, "stroke-width": s.width || 2, "stroke-linejoin": "round",
        "stroke-dasharray": s.dashed ? "5 4" : "none"}, svg);
    }
  }
  const cursor = el("line", {y1: T, y2: H - B, stroke: "#9AA3C7", "stroke-width": 1, visibility: "hidden"}, svg);
  const hit = el("rect", {x: L, y: T, width: W - L - R, height: H - T - B, fill: "transparent"}, svg);
  box.appendChild(svg);
  const tip = document.createElement("div");
  tip.className = "tip";
  box.appendChild(tip);
  const move = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = (ev.clientX - r.left) / r.width * W;
    const t = t0 + (px - L) / (W - L - R) * span;
    cursor.setAttribute("x1", px); cursor.setAttribute("x2", px); cursor.setAttribute("visibility", "visible");
    const rows = [];
    let when = null;
    for (const s of series) {
      if (!s.pts.length || s.kind === "dots") continue;
      const p = valueAt(s.pts, t, s.kind === "step");
      if (!p || p[1] == null) continue;
      when = when || p[0];
      rows.push(`<div><b style="color:${s.color}">${esc(s.name)}</b> ${((s.axis || 1) === 2 ? spec.fmtY2 : spec.fmtTip) ? ((s.axis || 1) === 2 ? (spec.fmtTip2 || fmt) : spec.fmtTip)(p[1]) : fmt(p[1])}</div>`);
    }
    const dots = series.find((s) => s.kind === "dots" && s.pts.length);
    if (dots) {
      const p = valueAt(dots.pts, t, false);
      if (p) { when = p[0]; rows.push(`<div>${pct(p[1])} overpay${p[2] === false ? " (outlier, ignored)" : ""}, for ${p[3]} item${p[3] > 1 ? "s" : ""}</div>`); }
    }
    if (!rows.length) { tip.style.display = "none"; return; }
    tip.innerHTML = `<div class="muted">${new Date((when || t) * 1000).toLocaleString("en-GB", {dateStyle: "medium"})}</div>` + rows.join("");
    tip.style.display = "block";
    const bx = box.getBoundingClientRect();
    const left = ev.clientX - bx.left + 14;
    tip.style.left = Math.min(left, bx.width - tip.offsetWidth - 8) + "px";
    tip.style.top = (ev.clientY - bx.top + 10) + "px";
  };
  hit.addEventListener("mousemove", move);
  hit.addEventListener("mouseleave", () => { tip.style.display = "none"; cursor.setAttribute("visibility", "hidden"); });
}
