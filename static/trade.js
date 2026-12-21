// Trade check: pick items per side from a paged picture list, POST /api/tradecheck,
// then fill each row from /api/item/{id}.
const $ = (id) => document.getElementById(id);
const ROOT = $("tc");
const SIDES = {give: [], get: []};
let ITEMS = [], BY_ID = new Map();
const PER_PAGE = 30;
const PICK = {target: "give", q: "", sort: "value", dir: "desc", page: 1};
const DEMAND = {"-1": "None", 0: "Terrible", 1: "Low", 2: "Normal", 3: "High", 4: "Amazing"};
const ANALYSIS = new Map();  // id -> analysis promise (one fetch per item per page load)
const LABEL_CLS = {"good for you": "good", "fair": "fair", "bad for you": "bad"};
const SHAPE_TEXT = {
  downgrade: "Downgrade: one item out, several in. You should get an overpay.",
  upgrade: "Upgrade: several items out, one in. You usually pay an overpay.",
  even: "One for one: compared at equal value.",
  mixed: "Several for several: no benchmark, compared at equal value.",
};

const share = (x) => x == null ? "-" : Math.round(x * 100) + "%";
const label = (it) => it.acronym ? `${it.name} (${it.acronym})` : it.name;
const SIDE_NAME = {give: "You give", get: "You get"};

// --- picker: filter, sort and page every limited, click a picture to add it to the chosen side ---
function picked() {
  const q = PICK.q.trim().toLowerCase();
  const rows = q ? ITEMS.filter((it) => it.name.toLowerCase().includes(q) || (it.acronym || "").toLowerCase() === q
                                       || String(it.id) === q) : ITEMS.slice();
  const key = PICK.sort, sign = PICK.dir === "asc" ? 1 : -1;
  rows.sort((a, b) => key === "name" ? sign * a.name.localeCompare(b.name)
    : sign * ((a[key] ?? -2) - (b[key] ?? -2)) || b.value - a.value);
  if (q) {  // an exact acronym or id goes first, so typing "wf" then Enter adds Windforce
    const i = rows.findIndex((it) => (it.acronym || "").toLowerCase() === q || String(it.id) === q);
    if (i > 0) rows.unshift(...rows.splice(i, 1));
  }
  return rows;
}

function pickTile(it) {
  const n = {give: SIDES.give.filter((x) => x === it.id).length, get: SIDES.get.filter((x) => x === it.id).length};
  const inSide = n.give ? `In you give${n.give > 1 ? " x" + n.give : ""}` : n.get ? `In you get${n.get > 1 ? " x" + n.get : ""}` : "";
  return `<button type="button" class="tc-tile${inSide ? " in" : ""}" data-pick="${it.id}"
      title="${esc(label(it))}: add to ${SIDE_NAME[PICK.target].toLowerCase()}">
    <span class="pedestal" data-thumb="${it.id}"><span class="acr">${esc(it.acronym || it.name.slice(0, 2))}</span></span>
    ${inSide ? `<span class="tc-in">${inSide}</span>` : ""}
    <span class="tc-tile-name">${esc(it.name)}</span>
    <span class="tc-tile-nums"><span class="v" title="Value">${it.unvalued ? "-" : short(it.value)}</span>
      <span class="r" title="RAP">${short(it.rap)}</span></span>
  </button>`;
}

function pickPager(total) {
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  PICK.page = Math.min(PICK.page, pages);
  const btn = (p, text, cur) => `<button class="btn" type="button" data-page="${p}"${cur ? ' aria-current="page" disabled' : ""}>${text}</button>`;
  let s = PICK.page > 1 ? btn(PICK.page - 1, "Previous") : "";
  const around = new Set([1, pages, PICK.page - 1, PICK.page, PICK.page + 1].filter((p) => p >= 1 && p <= pages));
  let last = 0;
  for (const p of [...around].sort((a, b) => a - b)) {
    if (p - last > 1) s += `<span class="muted">...</span>`;
    s += btn(p, p, p === PICK.page);
    last = p;
  }
  if (PICK.page < pages) s += btn(PICK.page + 1, "Next");
  $("tc-pick-pager").innerHTML = pages > 1 ? s : "";
}

function renderPicker() {
  const rows = picked();
  $("tc-pick-count").textContent = `${rows.length.toLocaleString("en-US")} item${rows.length === 1 ? "" : "s"}`;
  pickPager(rows.length);
  const page = rows.slice((PICK.page - 1) * PER_PAGE, PICK.page * PER_PAGE);
  $("tc-pick-grid").innerHTML = page.length ? page.map(pickTile).join("")
    : `<p class="empty" style="grid-column:1/-1">No limited matches "${esc(PICK.q)}". Try part of the name.</p>`;
  $("tc-pick-dir").textContent = PICK.dir === "desc" ? (PICK.sort === "name" ? "Z to A" : "High to low")
    : (PICK.sort === "name" ? "A to Z" : "Low to high");
  loadThumbs(page.map((it) => it.id));
}

function setTarget(side) {
  PICK.target = side;
  document.querySelectorAll("[data-target]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.target === side)));
  document.querySelectorAll(".tc-side").forEach((el) => el.classList.toggle("tc-target", el.dataset.side === side));
  renderPicker();
}

function msg(side, text, ok = false) {
  const el = $(`tc-${side}-msg`);
  el.hidden = !text;
  el.className = ok ? "muted tc-msg" : "error tc-msg";
  el.textContent = text || "";
}

function add(side, it) {
  if (SIDES[side].length >= 4) return msg(side, "Roblox trades take at most 4 items per side.");
  SIDES[side].push(it.id);
  msg(side, `Added ${label(it)}.`, true);
  render();
  renderPicker();
}

function itemRow(side, id, idx) {
  const it = BY_ID.get(id);
  if (!it) return "";
  return `<li class="tc-item" data-id="${id}">
    <a class="pedestal tc-thumb" href="/item/${id}" data-thumb="${id}" aria-hidden="true" tabindex="-1"><span class="acr">${esc(it.acronym || it.name.slice(0, 2))}</span></a>
    <div class="tc-main">
      <a href="/item/${id}">${esc(it.name)}</a>
      <div class="tc-nums"><span class="v" title="Value">${it.unvalued ? "no value" : fmt(it.value)}</span>
        <span class="r" title="RAP">${fmt(it.rap)}</span>${pips(it.demand, DEMAND[it.demand])}</div>
      <div class="tc-more muted" data-more="${id}">Loading analysis...</div>
    </div>
    <button class="btn tc-remove" type="button" data-side="${side}" data-idx="${idx}" aria-label="Remove ${esc(it.name)}">Remove</button>
  </li>`;
}

function loadMore(id) {
  if (!ANALYSIS.has(id)) ANALYSIS.set(id, fetch(`/api/item/${id}?cache_only=1`).then((r) => r.json()).catch(() => ({error: "network"})));
  ANALYSIS.get(id).then((a) => {
    document.querySelectorAll(`[data-more="${id}"]`).forEach((el) => {
      if (a.error) { el.textContent = a.error; return; }  // saved pages only: adding items never asks Rolimons
      const t = a.tradeup || {};
      const bits = [];
      if (t.per_week != null) bits.push(`${t.per_week.toFixed(t.per_week < 10 ? 1 : 0)} trades/week`);
      if (a.verdict) bits.push(a.verdict.label);
      if (a.outlook) bits.push(a.outlook.label);
      const warn = (a.flags || []).map((f) => f.name.replace(/_/g, " "));
      el.innerHTML = esc(bits.join(" · ")) + (warn.length ? ` <span class="tc-warn">${esc(warn.join(", "))}</span>` : "");
    });
  });
}

function writeUrl() {
  const p = new URLSearchParams();
  for (const s of ["give", "get"]) {
    if (SIDES[s].length) p.set(s, SIDES[s].join(","));
    const rb = +$(`tc-${s}-robux`).value || 0;
    if (rb) p.set(s + "_robux", rb);
  }
  history.replaceState(null, "", "/trade" + (p.toString() ? "?" + p : ""));
}

function render() {
  for (const s of ["give", "get"]) {
    $(`tc-${s}-items`).innerHTML = SIDES[s].map((id, i) => itemRow(s, id, i)).join("");
    $(`tc-${s}-empty`).hidden = SIDES[s].length > 0;
    SIDES[s].forEach(loadMore);
  }
  loadThumbs([...SIDES.give, ...SIDES.get]);
  writeUrl();
  check();
}

// Warnings for what you'd get, as the trade helper extension shows them (extension/core.js).
function getWarnings(ids) {
  const out = [];
  for (const id of new Set(ids)) {
    const it = BY_ID.get(id);
    if (!it) continue;
    if (it.projected) out.push(`${it.name} is projected: its RAP is pushed up, so its value may not hold.`);
    if (it.hyped) out.push(`${it.name} is hyped: demand may not last.`);
    if (it.unvalued) out.push(`${it.name} has no Rolimons value, so it counts at its RAP.`);
    else if (it.demand >= 0 && it.demand <= 1) out.push(`${it.name} has low demand: harder to trade away again.`);
  }
  return out;
}

let seq = 0;
async function check() {
  const box = $("tc-result");
  const body = {give: SIDES.give, get: SIDES.get, give_robux: +$("tc-give-robux").value || 0,
                get_robux: +$("tc-get-robux").value || 0};
  const ready = (body.give.length || body.give_robux) && (body.get.length || body.get_robux);
  for (const s of ["give", "get"]) $(`tc-${s}-total`).textContent = "";
  if (!ready) { box.hidden = true; return; }
  const my = ++seq;
  box.hidden = false;
  box.innerHTML = `<p class="muted">Checking...</p>`;
  let r;
  try {
    const res = await fetch("/api/tradecheck", {method: "POST", headers: {"Content-Type": "application/json"},
                                                body: JSON.stringify(body)});
    r = await res.json();
  } catch (e) { r = {error: "Could not reach the app. Is it still running?"}; }
  if (my !== seq) return;
  if (r.error) { box.innerHTML = `<p class="error">${esc(r.error)}</p>`; return; }
  for (const s of ["give", "get"]) $(`tc-${s}-total`).textContent = fmt(r[s].value);
  const m = r.margin, op = r.get.value - r.give.value, warn = getWarnings(body.get);
  const single = m.single_id ? BY_ID.get(m.single_id) : null;
  const src = m.source === "item" ? `${esc(single ? single.name : "this item")}'s own ${m.n} trades`
    : m.source === "size" ? `items worth about as much as ${esc(single ? single.name : "the single item")}` : "";
  const bench = m.source === "none" ? "0% (no benchmark)"
    : `${pct(r.expected)} for you <span class="muted">(the many side usually adds ${pct(m.m)}, from ${src})</span>`;
  const row = (name, g, t, cls = "") => `<tr><th scope="row">${name}</th><td class="n ${cls}">${g}</td><td class="n ${cls}">${t}</td></tr>`;
  box.innerHTML = `
    <div class="tc-verdict ${LABEL_CLS[r.label]}"><b>${esc(r.label[0].toUpperCase() + r.label.slice(1))}</b>
      <span><b class="${op >= 0 ? "up" : "down"}">${op >= 0 ? "+" : ""}${fmt(op)}</b> (${pct(r.diff)}) by value, ${pct(r.edge)} in all</span></div>
    <p>${SHAPE_TEXT[r.shape]}</p>
    ${r.shape === "downgrade" ? `<p>The price benchmark is <b class="v">${fmt(r.give.value * (1 + r.expected))}</b>. You get <b class="v">${fmt(r.get.value)}</b>.</p>` : ""}
    ${r.to_fair > 0 ? `<p class="tc-fair">To be fair they'd need to add about <b class="v">${fmt(r.to_fair)}</b> in value.</p>` : ""}
    <table class="data tc-totals"><thead><tr><th></th><th class="n">You give</th><th class="n">You get</th></tr></thead><tbody>
      ${row("Value", fmt(r.give.value), fmt(r.get.value), "v")}
      ${row("RAP", fmt(r.give.rap), fmt(r.get.rap), "r")}
      ${r.give.robux_value || r.get.robux_value ? row("Robux (after 30%)", fmt(r.give.robux_value), fmt(r.get.robux_value)) : ""}
      ${row("Hard to trade", share(r.give.hard_share), share(r.get.hard_share))}
    </tbody></table>
    <p>Difference: <b>${pct(r.diff)}</b> by value, ${pct(r.diff_rap)} by RAP. Benchmark: ${bench}.</p>
    <p>Price ${pct(r.price_edge)} against the benchmark, outlook ${pct(r.outlook.adj)}${r.projected_adj ? `, projected ${pct(r.projected_adj)}` : ""}: <b>${pct(r.edge)}</b> in all.</p>
    ${r.margin_note ? `<p class="muted">${esc(r.margin_note)}</p>` : ""}
    ${r.why.length ? `<ul class="why">${r.why.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
    ${warn.length ? `<ul class="why tc-warn">${warn.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}`;
}

ROOT.addEventListener("click", (e) => {
  const b = e.target.closest(".tc-remove");
  if (b) {
    SIDES[b.dataset.side].splice(+b.dataset.idx, 1);
    msg(b.dataset.side, "");
    render();
    renderPicker();
    return;
  }
  const panel = e.target.closest(".tc-side");  // clicking a side's empty space makes it the one items go to
  if (panel && !e.target.closest("a, button, input")) setTarget(panel.dataset.side);
});
document.querySelectorAll("[data-target]").forEach((b) => b.addEventListener("click", () => setTarget(b.dataset.target)));
$("tc-pick-grid").addEventListener("click", (e) => {
  const t = e.target.closest("[data-pick]");
  if (t) add(PICK.target, BY_ID.get(+t.dataset.pick));
});
$("tc-pick-pager").addEventListener("click", (e) => {
  const p = e.target.closest("[data-page]");
  if (!p) return;
  PICK.page = +p.dataset.page;
  renderPicker();
  $("tc-pick-h").scrollIntoView({block: "start"});
});
let qTimer;
$("tc-pick-q").addEventListener("input", (e) => {
  clearTimeout(qTimer);
  qTimer = setTimeout(() => { PICK.q = e.target.value; PICK.page = 1; renderPicker(); }, 150);
});
$("tc-pick-q").addEventListener("keydown", (e) => {  // Enter adds the first match
  if (e.key !== "Enter") return;
  e.preventDefault();
  PICK.q = e.target.value;
  const first = picked()[0];
  if (first && PICK.q.trim()) { add(PICK.target, first); e.target.select(); }
});
$("tc-pick-sort").addEventListener("change", (e) => {
  PICK.sort = e.target.value;
  PICK.dir = PICK.sort === "name" ? "asc" : "desc";
  PICK.page = 1;
  renderPicker();
});
$("tc-pick-dir").addEventListener("click", () => { PICK.dir = PICK.dir === "desc" ? "asc" : "desc"; PICK.page = 1; renderPicker(); });
let timer;
for (const s of ["give", "get"]) $(`tc-${s}-robux`).addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(() => { writeUrl(); check(); }, 300);
});

fetch("/api/catalog").then((r) => r.json()).then((d) => {
  ITEMS = d.items;
  for (const it of ITEMS) BY_ID.set(it.id, it);
  const p = new URLSearchParams(location.search);
  for (const s of ["give", "get"]) {
    (p.get(s) || ROOT.dataset[s] || "").split(",").map((x) => +x).filter((x) => BY_ID.has(x)).slice(0, 4)
      .forEach((id) => SIDES[s].push(id));
    if (p.get(s + "_robux")) $(`tc-${s}-robux`).value = p.get(s + "_robux");
  }
  render();
  setTarget(SIDES.give.length && !SIDES.get.length ? "get" : "give");  // from an item page: you give it, now pick what you get
}).catch(() => { $("tc-result").hidden = false; $("tc-result").innerHTML = `<p class="error">Could not load the item list.</p>`; });
