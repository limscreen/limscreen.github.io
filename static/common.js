// Shared helpers: number formatting, badges, thumbnails.
const fmt = (n) => n == null ? "-" : Math.round(n).toLocaleString("en-US");
const short = (n) => {
  if (n == null) return "-";
  const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toFixed(a >= 1e10 ? 0 : 1) + "B";
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, "") + "M";
  if (a >= 1e3) return (n / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, "") + "K";
  return String(Math.round(n));
};
const usd = (x) => x == null ? "-" : "$" + (x >= 1e6 ? (x / 1e6).toFixed(x >= 1e7 ? 1 : 2).replace(/\.?0+$/, "") + "M"
  : x >= 1e4 ? (x / 1e3).toFixed(x >= 1e5 ? 0 : 1).replace(/\.0$/, "") + "K" : Math.round(x).toLocaleString("en-US"));
const usdFull = (x) => x == null ? "-" : "$" + Math.round(x).toLocaleString("en-US");
const pct = (x) => x == null ? "-" : (x >= 0 ? "+" : "") + (x * 100).toFixed(Math.abs(x) < 0.1 ? 1 : 0) + "%";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const TREND = {"-1": "No trend", 0: "Lowering", 1: "Unstable", 2: "Stable", 3: "Raising", 4: "Fluctuating"};
const TREND_ICON = {0: "\u2198", 1: "\u2195", 2: "\u2192", 3: "\u2197", 4: "\u219D"};
function pips(level, label) {
  if (level == null || level < 0) return `<span class="badge" title="No demand rating">no demand</span>`;
  return `<span class="pips" data-level="${level}" title="Demand: ${esc(label)}" aria-label="Demand: ${esc(label)}">` +
    "<i></i>".repeat(5) + "</span>";
}
function trendBadge(t) {
  if (t == null || t < 0) return "";
  return `<span class="trend t${t}" title="Trend: ${TREND[t]}">${TREND_ICON[t] || ""} ${TREND[t]}</span>`;
}
function flagBadges(it) {
  let s = "";
  if (it.projected) s += `<span class="badge proj" title="Projected: RAP is being pushed above its real value">Projected</span>`;
  if (it.hyped) s += `<span class="badge hype" title="Hyped: price driven by short-term hype">Hyped</span>`;
  if (it.rare) s += `<span class="badge rare" title="Rare: few copies exist">Rare</span>`;
  if (it.unvalued) s += `<span class="badge unv" title="No Rolimons value; RAP is used instead">Unvalued</span>`;
  return s;
}
function robuxIcon(cls = "") {
  return `<svg class="ic ic-robux${cls ? " " + cls : ""}" viewBox="0 0 24 24" width="1em" height="1em" fill="none" aria-hidden="true" focusable="false">` +
    `<path d="M12 2.5 20.2 7.25v9.5L12 21.5 3.8 16.75v-9.5Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>` +
    `<rect x="8.8" y="8.8" width="6.4" height="6.4" rx="1.4" fill="currentColor"/></svg>`;
}
function tradeIcon(cls = "") {
  return `<svg class="ic ic-trade${cls ? " " + cls : ""}" viewBox="0 0 24 24" width="1em" height="1em" fill="none" aria-hidden="true" focusable="false">` +
    `<path d="M4 8.5h15.5m-4-4 4 4-4 4M20 15.5H4.5m4-4-4 4 4 4" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
async function loadThumbs(ids) {
  if (!ids.length) return;
  for (let i = 0; i < ids.length; i += 100) {
    try {
      const r = await fetch("/api/thumbs?ids=" + ids.slice(i, i + 100).join(","));
      const map = await r.json();
      for (const [id, url] of Object.entries(map)) {
        document.querySelectorAll(`[data-thumb="${id}"]`).forEach((el) => {
          const img = new Image();
          img.alt = "";
          img.src = url;
          img.className = el.dataset.cls || "";
          img.onload = () => el.replaceChildren(img);
        });
      }
    } catch (e) { /* thumbnails are decoration; acronym tiles stay */ }
  }
}

// --- live helpers: relative times that keep ticking, mini RAP lines, count-up numbers ---
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function timeAgo(ts) {  // ts in seconds
  const s = Math.max(0, Date.now() / 1000 - ts);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}
function tickTimes() {
  document.querySelectorAll("[data-ts]").forEach((el) => { el.textContent = timeAgo(+el.dataset.ts); });
}
setInterval(tickTimes, 20000);

function sparkline(values, {w = 96, h = 28, cls = ""} = {}) {
  if (!values || values.length < 2) return "";
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1) * (w - 2) + 1).toFixed(1)},${(h - 2 - (v - lo) / span * (h - 4)).toFixed(1)}`);
  const dir = values[values.length - 1] > values[0] ? "up" : values[values.length - 1] < values[0] ? "down" : "flat";
  return `<svg class="spark ${dir} ${cls}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">` +
    `<polyline points="${pts.join(" ")}" fill="none" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

function countUp(el, to, format = fmt, ms = 700) {
  if (to == null || reduceMotion()) { el.textContent = format(to); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms), eased = 1 - Math.pow(1 - k, 3);
    el.textContent = format(to * eased);
    if (k < 1) requestAnimationFrame(step); else el.textContent = format(to);
  };
  requestAnimationFrame(step);
}

const changeChip = (x) => x == null ? "" :
  `<span class="chip ${x > 0 ? "up" : x < 0 ? "down" : ""}">${x > 0 ? "\u25B2" : x < 0 ? "\u25BC" : ""} ${pct(Math.abs(x)).replace("+", "")}</span>`;
