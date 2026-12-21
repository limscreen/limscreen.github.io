// Best to get: items in a value range ranked by overpay, price and potential (GET /api/best, cache only).
const $ = (id) => document.getElementById(id);
const PER_PAGE = 30;
const params = new URLSearchParams(location.search);
const F = {min: params.get("min") || "100000", max: params.get("max") || "1000000", demand: params.get("demand") || "",
           valued: params.get("valued") === "1", judged: params.get("judged") === "1", page: Math.max(1, Math.floor(+params.get("page")) || 1),
           view: params.get("view") === "table" ? "table" : "cards"};
const RANGES = ["0-10000", "10000-100000", "100000-1000000", "1000000-"];
const rangeKey = () => `${+F.min || 0}-${F.max === "" || F.max == null ? "" : +F.max}`;
let DATA = null, loadSeq = 0;

function query() {
  const p = new URLSearchParams({min: F.min || 0, max: F.max === "" || F.max == null ? 1e12 : F.max});
  if (F.demand) p.set("demand", F.demand);
  if (F.valued) p.set("valued", "1");
  return p;
}

function sync() {
  const p = new URLSearchParams();
  if (F.min !== "100000") p.set("min", F.min);
  if (F.max !== "1000000") p.set("max", F.max ?? "");
  if (F.demand) p.set("demand", F.demand);
  if (F.valued) p.set("valued", "1");
  if (F.judged) p.set("judged", "1");
  if (F.page > 1) p.set("page", F.page);
  if (F.view === "table") p.set("view", "table");
  history.replaceState(null, "", p.toString() ? "?" + p : location.pathname);
}

const bar = (v, title, more = "") => v == null
  ? `<span class="bg-bar none" title="${esc(title)}: not scored">-</span>`
  : `<span class="bg-bar" title="${esc(`${title}: ${Math.round(v)} of 100${more ? "\n" + more : ""}`)}"><i style="width:${Math.max(3, v)}%"></i><b>${Math.round(v)}</b></span>`;

function overpayText(r) {
  if (r.op == null) return `<span class="muted">${r.has_trades ? `${r.n} trades, need ${DATA.min_trades}` : "no trades saved"}</span>`;
  const wk = r.per_week == null ? "" : ` · ${r.per_week.toFixed(r.per_week < 10 ? 1 : 0)}/wk`;
  return `<span class="${r.op_excess >= 0 ? "up" : "down"}">${pct(r.op)}</span> <span class="muted">vs normal ${pct(r.normal_op)}</span>
    <div class="muted">${r.basis === "1-for-many" ? r.n_down : r.n} trades${wk}</div>`;
}

function outlookTitle(r) {
  const s = r.signals || {};
  if (!Object.keys(s).length) return "No Rolimons price history saved in the last 30 days";
  const sells = s.daily_sales_30 == null ? "unknown" : s.daily_sales_30.toFixed(2);
  return [`RAP ${pct(s.rap_chg_30)} in 30 days`, `value ${pct(s.val_chg_30)} in 30 days`,
          `cheapest listing ${pct(s.best_over_value)} vs value`, `RAP ${pct(s.rv)} vs value`,
          `sells ${sells} a day (RAP vs value counts ${s.daily_sales_30 >= 0.5 ? "fully" : s.daily_sales_30 > 0.1 ? "partly" : "not at all"})`,
          s.value_cut_60 ? "value cut in the last 60 days" : ""].filter(Boolean).join("\n");
}
const chg = (x) => x == null ? `<span class="muted">-</span>` : `<span class="${x > 0 ? "up" : x < 0 ? "down" : "muted"}">${pct(x)}</span>`;

function rowHtml(r, rank) {
  const s = r.signals || {};
  return `<tr>
    <td class="n muted">${rank}</td>
    <td><span data-thumb="${r.id}" data-cls="thumb"></span></td>
    <td><a href="/item/${r.id}">${esc(r.name)}</a> <span class="muted">${esc(r.acronym || "")}</span>
      ${r.tags.length ? `<div class="bg-tags">${r.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join("")}</div>` : ""}</td>
    <td class="n v">${r.unvalued ? "-" : short(r.value)}</td>
    <td class="n r">${short(r.rap)}</td>
    <td>${pips(r.demand, r.demand_label)}</td>
    <td>${overpayText(r)}</td>
    <td class="n" title="RAP vs value">${chg(s.rv ?? (r.unvalued || !(r.value > 0) ? null : r.rap / r.value - 1))}</td>
    <td class="n" title="RAP change, last 30 days">${chg(s.rap_chg_30)}</td>
    <td class="n" title="Value change, last 30 days">${chg(s.val_chg_30)}</td>
    <td>${bar(r.parts.overpay, "Overpay")}</td>
    <td>${bar(r.parts.outlook, "Outlook", outlookTitle(r))}</td>
    <td class="n"><span class="bg-total">${Math.round(r.total)}</span></td>
    <td><a class="btn" href="/trade?get=${r.id}" title="Check a trade for ${esc(r.name)}">Check trade</a></td>
  </tr>`;
}

// score ring: a gold arc for 0-100
const ring = (v) => {
  const c = 2 * Math.PI * 17, n = Math.round(v);
  return `<span class="bg-ring" title="Score ${n} of 100"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17"/>` +
    `<circle class="arc" cx="20" cy="20" r="17" stroke-dasharray="${(c * v / 100).toFixed(1)} ${c.toFixed(1)}"/></svg><b>${n}</b></span>`;
};
const meter = (label, v, title) => `<div class="bg-meter" title="${esc(title)}"><span>${label}</span>` +
  `<span class="track"><i style="width:${v == null ? 0 : Math.max(3, v)}%"></i></span><b>${v == null ? "-" : Math.round(v)}</b></div>`;

function chips(r) {
  const s = r.signals || {}, out = [];
  if (r.op != null) {
    const how = r.basis === "1-for-many"
      ? `Median overpay in ${r.n_down} trades where it went out alone for several items`
      : `Median over all ${r.n} trades; ${r.n_down} of them were it alone for several items, so "normal" is scaled down to match`;
    out.push(`<span class="chip ${r.op_excess >= 0 ? "up" : "down"}" title="${esc(how)}, against what's normal for items its size">overpay ${pct(r.op)} <i>vs ${pct(r.normal_op)}</i></span>`);
    if (r.per_week != null) out.push(`<span class="chip" title="Confirmed trades a week (RoUtility)">${r.per_week.toFixed(r.per_week < 10 ? 1 : 0)} trades/wk</span>`);
  } else {
    out.push(`<span class="chip" title="Not enough completed trades saved to measure the overpay">${r.has_trades ? `${r.n} trades, need ${DATA.min_trades}` : "no trades saved"}</span>`);
  }
  if (s.rap_chg_30 != null) out.push(`<span class="chip ${s.rap_chg_30 > 0 ? "up" : s.rap_chg_30 < 0 ? "down" : ""}" title="RAP change, last 30 days">RAP 30d ${pct(s.rap_chg_30)}</span>`);
  return out.join("");
}

// tags the card already shows as a chip or in its price line
const CHIP_SAYS = new Set(["no trades saved", "too few trades", "no value"]);

function cardHtml(r, rank, big) {
  return `<article class="bg-card${big ? " big" : ""}" style="--i:${rank % 30}">
    <a class="bg-card-link" href="/item/${r.id}" aria-label="${esc(r.name)}">
      <span class="bg-rank">${rank}</span>
      <span class="pedestal${big ? " lit" : ""}" data-thumb="${r.id}"><span class="acr">${esc(r.acronym || r.name.slice(0, 3))}</span></span>
    </a>
    <div class="bg-card-body">
      <div class="bg-card-head">
        <div><a class="bg-name" href="/item/${r.id}">${esc(r.name)}</a>
          <div class="bg-prices"><span class="v" title="Value">${r.unvalued ? "no value" : short(r.value)}</span>
            <span class="r" title="RAP">${short(r.rap)}</span>${pips(r.demand, r.demand_label)}</div></div>
        ${ring(r.total)}
      </div>
      ${meter("Overpay", r.parts.overpay, "Overpay: what people add to get it, ranked against the items shown")}
      ${meter("Outlook", r.parts.outlook, "Outlook: " + outlookTitle(r))}
      <div class="bg-chips">${chips(r)}${r.tags.filter((t) => !CHIP_SAYS.has(t)).map((t) => `<span class="badge">${esc(t)}</span>`).join("")}</div>
      <a class="bg-check-trade" href="/trade?get=${r.id}">Check a trade</a>
    </div>
  </article>`;
}

function cardsHtml(page, start) {
  if (start === 0 && page.length) {
    const top = page.slice(0, 3), rest = page.slice(3);
    return `<div class="bg-podium">${top.map((r, k) => cardHtml(r, k + 1, true)).join("")}</div>` +
      `<div class="bg-grid">${rest.map((r, k) => cardHtml(r, k + 4, false)).join("")}</div>`;
  }
  return `<div class="bg-grid">${page.map((r, k) => cardHtml(r, start + k + 1, false)).join("")}</div>`;
}

function syncControls() {
  const key = rangeKey(), preset = RANGES.includes(key);
  document.querySelectorAll("[data-range]").forEach((b) => b.setAttribute("aria-pressed",
    String(b.dataset.range === key || (b.dataset.range === "custom" && (!preset || CUSTOM)))));
  $("bg-custom").hidden = preset && !CUSTOM;
  document.querySelectorAll("[data-demand]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.demand === F.demand)));
  document.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === F.view)));
}
let CUSTOM = false;

function pager(total) {
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  F.page = Math.min(F.page, pages);
  const btn = (p, t, cur) => `<button class="btn" type="button" data-page="${p}"${cur ? ' aria-current="page" disabled' : ""}>${t}</button>`;
  let s = F.page > 1 ? btn(F.page - 1, "Previous") : "";
  const around = new Set([1, pages, F.page - 1, F.page, F.page + 1].filter((p) => p >= 1 && p <= pages));
  let last = 0;
  for (const p of [...around].sort((a, b) => a - b)) {
    if (p - last > 1) s += `<span class="muted">...</span>`;
    s += btn(p, p, p === F.page);
    last = p;
  }
  if (F.page < pages) s += btn(F.page + 1, "Next");
  $("bg-pager").innerHTML = pages > 1 ? s : "";
}

function show() {
  if (!DATA) return;
  const rows = F.judged ? DATA.rows.filter((r) => r.op != null) : DATA.rows;
  $("bg-count").textContent = `${rows.length.toLocaleString("en-US")} item${rows.length === 1 ? "" : "s"}`;
  const when = DATA.trades_from ? (DATA.trades_from === DATA.trades_to ? DATA.trades_from : `${DATA.trades_from} to ${DATA.trades_to}`) : null;
  $("bg-data").textContent = `Trades saved for ${DATA.with_trades} of ${DATA.count} items${when ? ` (downloaded ${when})` : ""}. ` +
    `Price history saved for ${DATA.with_history}.` +
    (DATA.hidden_flagged ? ` ${DATA.hidden_flagged} projected, hyped, RAP-spiked or demand-dropped item${DATA.hidden_flagged === 1 ? " is" : "s are"} left out.` : "") +
    (DATA.with_trades < DATA.count && !window.LIMSCREEN_STATIC ? " Download today's trades to score the rest." : "");
  pager(rows.length);
  const start = (F.page - 1) * PER_PAGE, page = rows.slice(start, start + PER_PAGE);
  syncControls();
// keep the filter bar just under the top bar, whose height changes when the menu wraps
const stick = () => { const t = document.querySelector(".topbar"); document.querySelector(".bg-filters").style.top = (t ? t.offsetHeight : 0) + "px"; };
stick();
addEventListener("resize", stick);
  $("bg-list").innerHTML = !page.length
    ? `<p class="empty">No items match. Widen the value range or lower the demand filter.</p>`
    : F.view === "cards" ? cardsHtml(page, start)
    : `<div class="table-wrap"><table class="data bg-table"><thead><tr><th class="n">#</th><th></th><th>Item</th>
        <th class="n">Value</th><th class="n">RAP</th><th>Demand</th><th>Overpay people add</th><th class="n">RAP vs value</th>
        <th class="n">RAP 30d</th><th class="n">Value 30d</th><th>Overpay</th><th>Outlook</th><th class="n">Score</th><th></th></tr></thead>
        <tbody>${page.map((r, k) => rowHtml(r, start + k + 1)).join("")}</tbody></table></div>`;
  sync();
  loadThumbs(page.map((r) => r.id));
}

async function load() {
  const my = ++loadSeq;
  $("bg-list").innerHTML = `<div class="skeleton"></div>`;
  try {
    const d = await (await fetch("/api/best?" + query())).json();
    if (my !== loadSeq) return;
    DATA = d;
    show();
    if (d.job) watch(d.job.id);
  } catch (e) {
    if (my === loadSeq) $("bg-list").innerHTML = `<p class="empty error">Couldn't load the list. Is the app still running?</p>`;
  }
}

let watching = null;
async function watch(id) {
  if (watching === id) return;
  watching = id;
  $("bg-job").hidden = false;
  $("bg-refresh").disabled = true;
  try {
    for (;;) {
      const j = await (await fetch(`/api/jobs/${id}`)).json();
      $("bg-msg").textContent = j.message;
      $("bg-bar").style.width = Math.max(2, Math.round(j.progress * 100)) + "%";
      if (j.status === "running") { await new Promise((r) => setTimeout(r, 3000)); continue; }
      if (j.status === "done") {
        const res = j.result || {};
        $("bg-job").hidden = !res.failed;
        if (res.failed) $("bg-msg").textContent = `Downloaded trades for ${res.done} of ${res.total} items; ${res.failed} failed. Try again later for those.`;
      } else {
        $("bg-msg").innerHTML = `<span class="error">The download stopped: ${esc(j.message)}</span>`;
      }
      break;
    }
  } catch (e) {
    $("bg-msg").innerHTML = `<span class="error">Lost contact with the app. Reload the page to see the download's progress.</span>`;
  } finally {
    watching = null;
    $("bg-refresh").disabled = false;
  }
  await load();
}

$("bg-min").value = F.min;
$("bg-max").value = F.max;
$("bg-valued").checked = F.valued;
$("bg-judged").checked = F.judged;
let t;
for (const id of ["bg-min", "bg-max"]) {
  // both boxes are read when the pause ends, so a quick edit of one doesn't drop the other's
  $(id).addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { F.min = $("bg-min").value; F.max = $("bg-max").value; F.page = 1; load(); }, 400); });
}
document.querySelectorAll("[data-range]").forEach((b) => b.addEventListener("click", () => {
  if (b.dataset.range === "custom") { CUSTOM = true; syncControls(); $("bg-min").focus(); return; }
  CUSTOM = false;
  [F.min, F.max] = b.dataset.range.split("-");
  $("bg-min").value = F.min;
  $("bg-max").value = F.max;
  F.page = 1;
  load();
}));
document.querySelectorAll("[data-demand]").forEach((b) => b.addEventListener("click", () => {
  F.demand = b.dataset.demand;
  F.page = 1;
  load();
}));
document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => { F.view = b.dataset.view; show(); }));
syncControls();
$("bg-valued").addEventListener("change", (e) => { F.valued = e.target.checked; F.page = 1; load(); });
$("bg-judged").addEventListener("change", (e) => { F.judged = e.target.checked; F.page = 1; show(); });
$("bg-pager").addEventListener("click", (e) => {
  const p = e.target.closest("[data-page]");
  if (p) { F.page = +p.dataset.page; show(); window.scrollTo({top: 0}); }
});
$("bg-refresh").addEventListener("click", async () => {
  try {
    const j = await (await fetch("/api/best/refresh?" + query(), {method: "POST"})).json();
    if (j.id) watch(j.id);
  } catch (e) {
    $("bg-job").hidden = false;
    $("bg-msg").innerHTML = `<span class="error">Couldn't start the download. Is the app still running?</span>`;
  }
});
load();
