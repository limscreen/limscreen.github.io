// Catalog: client-side filter, sort and paging over every limited.
const PER_PAGE = 60;
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const state = {
  q: $("cat-q").value || "", sort: params.get("sort") || "value", dir: params.get("dir") || "desc",
  demand: params.get("demand") || "", show: params.get("show") || "all", min: params.get("min") || "",
  max: params.get("max") || "", view: params.get("view") || "grid", page: +(params.get("page") || 1),
};
let ITEMS = [];

function sync() {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(state)) {
    if (v !== "" && !(k === "page" && v === 1) && !(k === "view" && v === "grid") && !(k === "sort" && v === "value")
        && !(k === "dir" && v === "desc") && !(k === "show" && v === "all")) p.set(k, v);
  }
  history.replaceState(null, "", p.toString() ? "?" + p : location.pathname);
}

function filtered() {
  const q = state.q.trim().toLowerCase();
  const min = state.min ? +state.min : null, max = state.max ? +state.max : null;
  let rows = ITEMS.filter((it) => {
    if (q && !(it.name.toLowerCase().includes(q) || (it.acronym || "").toLowerCase() === q || String(it.id) === q)) return false;
    if (state.demand !== "" && !(it.demand >= +state.demand)) return false;
    if (state.show === "valued" && it.unvalued) return false;
    if (state.show === "noproj" && it.projected) return false;
    if (state.show === "scored" && it.score == null) return false;
    if (min != null && it.value < min) return false;
    if (max != null && it.value > max) return false;
    return true;
  });
  const key = state.sort, sign = state.dir === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    const x = a[key], y = b[key];
    if (key === "name") return sign * a.name.localeCompare(b.name);
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return sign * (x - y) || b.value - a.value;
  });
  return rows;
}

function tile(it, cls) {
  return `<span class="pedestal" data-thumb="${it.id}" data-cls="${cls || ""}"><span class="acr">${esc(it.acronym || it.name.slice(0, 2))}</span></span>`;
}

function card(it) {
  const rv = it.rap_vs_value;
  return `<a class="card" href="/item/${it.id}">
    ${it.score != null ? `<span class="score-chip" title="Best strategy score from today's screen">${Math.round(it.score)}</span>` : ""}
    ${it.rap_today != null ? `<span class="today" title="RAP change across today's saved price lists">${changeChip(it.rap_today)}</span>` : ""}
    ${tile(it)}
    <span class="name">${esc(it.name)}</span>
    <dl class="kv">
      <dt>Value</dt><dd class="v">${it.unvalued ? "-" : short(it.value)}</dd>
      <dt>RAP</dt><dd class="r">${short(it.rap)}</dd>
      <dt>USD</dt><dd class="usd" title="${it.usd_basis === "rap" ? "RoUtility price, based on RAP" : "RoUtility price"}">${usd(it.usd)}${it.usd_basis === "rap" ? "*" : ""}</dd>
      <dt>RAP vs value</dt><dd class="${rv == null ? "" : rv >= 0 ? "up" : "down"}">${pct(rv)}</dd>
    </dl>
    <span class="spark-slot" data-spark="${it.id}" title="RAP, last 30 days"></span>
    <span class="badges">${pips(it.demand, it.demand_label)}${trendBadge(it.trend)}${flagBadges(it)}</span>
  </a>`;
}

function table(rows) {
  const head = [["", null], ["Name", "name"], ["Value", "value"], ["RAP", "rap"], ["USD", "usd"], ["RAP vs value", "rap_vs_value"],
    ["Demand", "demand"], ["Trend", null], ["Score", "score"], ["", null]];
  return `<table class="data"><thead><tr>${head.map(([h, k]) => `<th${k ? ` data-sort="${k}"` : ""}>${h}</th>`).join("")}</tr></thead><tbody>` +
    rows.map((it) => `<tr>
      <td><span data-thumb="${it.id}" data-cls="thumb"></span></td>
      <td><a href="/item/${it.id}">${esc(it.name)}</a> <span class="muted">${esc(it.acronym || "")}</span></td>
      <td class="n v">${it.unvalued ? "-" : fmt(it.value)}</td><td class="n r">${fmt(it.rap)}</td>
      <td class="n usd">${usdFull(it.usd)}${it.usd_basis === "rap" ? "*" : ""}</td>
      <td class="n ${it.rap_vs_value == null ? "" : it.rap_vs_value >= 0 ? "up" : "down"}">${pct(it.rap_vs_value)}</td>
      <td>${pips(it.demand, it.demand_label)}</td><td>${trendBadge(it.trend)}</td>
      <td class="n">${it.score == null ? "" : Math.round(it.score)}</td><td>${flagBadges(it)}</td></tr>`).join("") +
    "</tbody></table>";
}

function pager(total) {
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  state.page = Math.min(state.page, pages);
  const btn = (p, label, cur) => `<button class="btn" data-page="${p}"${cur ? ' aria-current="page" disabled' : ""}>${label}</button>`;
  let s = state.page > 1 ? btn(state.page - 1, "Previous") : "";
  const around = new Set([1, pages, state.page - 1, state.page, state.page + 1].filter((p) => p >= 1 && p <= pages));
  let last = 0;
  for (const p of [...around].sort((a, b) => a - b)) {
    if (p - last > 1) s += `<span class="muted">...</span>`;
    s += btn(p, p, p === state.page);
    last = p;
  }
  if (state.page < pages) s += btn(state.page + 1, "Next");
  $("cat-pager").innerHTML = pages > 1 ? s : "";
}

function render() {
  const rows = filtered();
  $("cat-count").textContent = `${rows.length.toLocaleString("en-US")} items`;
  pager(rows.length);
  const page = rows.slice((state.page - 1) * PER_PAGE, state.page * PER_PAGE);
  const grid = state.view === "grid";
  $("cat-grid").hidden = !grid;
  $("cat-table").hidden = grid;
  if (!rows.length) {
    $("cat-grid").hidden = false;
    $("cat-grid").innerHTML = `<p class="empty" style="grid-column:1/-1">No items match. Clear the filters or try another name.</p>`;
    $("cat-table").hidden = true;
  } else if (grid) {
    $("cat-grid").innerHTML = page.map(card).join("");
  } else {
    $("cat-table").innerHTML = table(page);
  }
  document.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === state.view)));
  $("cat-dir").textContent = state.dir === "desc" ? "High to low" : "Low to high";
  sync();
  loadThumbs(page.map((it) => it.id));
  if (grid && page.length) loadSparks(page.map((it) => it.id));
}

async function loadSparks(ids) {  // 30-day RAP lines from saved Rolimons pages (items without one get none)
  try {
    const m = await (await fetch("/api/sparks?ids=" + ids.join(","))).json();
    for (const [id, vals] of Object.entries(m)) {
      document.querySelectorAll(`[data-spark="${id}"]`).forEach((el) => { el.innerHTML = sparkline(vals, {w: 156, h: 30}); });
    }
  } catch (e) { /* decoration only */ }
}

function bind() {
  $("cat-sort").value = state.sort;
  $("cat-demand").value = state.demand;
  $("cat-show").value = state.show;
  $("cat-min").value = state.min;
  $("cat-max").value = state.max;
  let t;
  $("cat-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { state.q = e.target.value; state.page = 1; render(); }, 150); });
  for (const [id, key] of [["cat-sort", "sort"], ["cat-demand", "demand"], ["cat-show", "show"], ["cat-min", "min"], ["cat-max", "max"]]) {
    $(id).addEventListener("change", (e) => { state[key] = e.target.value; state.page = 1; render(); });
  }
  $("cat-dir").addEventListener("click", () => { state.dir = state.dir === "desc" ? "asc" : "desc"; render(); });
  document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => { state.view = b.dataset.view; render(); }));
  $("cat-pager").addEventListener("click", (e) => {
    const p = e.target.closest("[data-page]");
    if (p) { state.page = +p.dataset.page; render(); window.scrollTo({top: 0}); }
  });
  $("cat-table").addEventListener("click", (e) => {
    const th = e.target.closest("th[data-sort]");
    if (!th) return;
    if (state.sort === th.dataset.sort) state.dir = state.dir === "desc" ? "asc" : "desc";
    else { state.sort = th.dataset.sort; state.dir = th.dataset.sort === "name" ? "asc" : "desc"; }
    $("cat-sort").value = state.sort;
    render();
  });
}

bind();
fetch("/api/catalog").then((r) => r.json()).then((d) => {
  ITEMS = d.items;
  render();
  // USD prices come from RoUtility; the first load of the day takes about half a minute.
  fetch("/api/usd").then((r) => r.json()).then((m) => {
    for (const it of ITEMS) { const p = m[it.id]; it.usd = p ? p.usd : null; it.usd_basis = p ? p.basis : null; }
    render();
  }).catch(() => {});
})
  .catch(() => { $("cat-grid").innerHTML = `<p class="empty error" style="grid-column:1/-1">Couldn't load the item list from Rolimons. Check your connection and reload.</p>`; });
