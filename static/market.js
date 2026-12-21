// Market: value-change ticker, best to get, RAP movers and a live trade feed (GET /api/market, saved data only).
const $ = (id) => document.getElementById(id);
let MOVERS = {up: [], down: []};
const MOVERS_SHOWN = 5;
let SHOW_ALL = false, LAST_TRADES = [];
let VIEW = "today", WEEK_LOADED = false, WEEK_LOADING = false, WEEK_TIMER = null;
document.addEventListener("click", (e) => {
  if (e.target.id === "mk-more") { SHOW_ALL = !SHOW_ALL; trades(LAST_TRADES, false); return; }
  const btn = e.target.closest("#mk-switch button[data-view]");
  if (btn && btn.dataset.view !== VIEW) setView(btn.dataset.view, true);
});
const SEEN = new Set();  // trades already shown, so new ones can slide in
const tradeKey = (t) => `${t.ts}|${t.a.map((i) => i.id).join(",")}|${t.b.map((i) => i.id).join(",")}`;
const thumb = (it, cls = "mk-thumb") =>
  `<a class="${cls}" href="/item/${it.id}" title="${esc(it.name)}${it.value ? ` (${short(it.value)})` : ""}"><span class="pedestal" data-thumb="${it.id}"><span class="acr">${esc((it.acronym || it.name || "?").slice(0, 3))}</span></span></a>`;

function ticker(values) {
  const track = $("mk-ticker-track");
  if (!values.length) { track.innerHTML = `<span class="muted">No value changes in the last 7 days in the saved pages.</span>`; return; }
  const one = values.map((v) => `<a class="tk ${v.change > 0 ? "up" : "down"}" href="/item/${v.id}">
      <b>${esc(v.acronym || v.name)}</b> ${short(v.old)} <span aria-hidden="true">\u2192</span> ${short(v.new)}
      ${changeChip(v.change)} <span class="muted" data-ts="${v.ts}">${timeAgo(v.ts)}</span></a>`).join("");
  track.innerHTML = `<div class="tk-run">${one}</div><div class="tk-run" aria-hidden="true">${one}</div>`;
  track.style.setProperty("--tk-dur", `${Math.max(40, values.length * 6)}s`);
}

function moverList(dir) {
  const rows = (MOVERS[dir] || []).slice(0, MOVERS_SHOWN);
  $(`mk-${dir}`).innerHTML = rows.length ? rows.map((r, k) => `<li class="mk-row" style="--i:${k}">
      ${thumb(r)}
      <div class="mk-row-main"><a href="/item/${r.id}">${esc(r.name)}</a>
        <div class="mk-nums"><span class="v" title="Value">${r.unvalued ? "no value" : short(r.value)}</span>
          <span class="r" title="RAP now">${short(r.rap)}</span></div></div>
      ${sparkline(r.series.map((p) => p[1]), {w: 90, h: 26})}
      ${changeChip(r.change)}
    </li>`).join("")
    : `<li class="empty">Nothing ${dir === "up" ? "rising" : "falling"} yet today.</li>`;
  return rows.map((r) => r.id);
}

function movers() {
  loadThumbs([...moverList("up"), ...moverList("down")]);
}

function tradeRow(t, fresh) {
  // a side worth nothing at the time can't be compared; an unvalued extra item only makes it approximate
  const unpriced = [...t.a, ...t.b].some((i) => !(i.value > 0));
  const diff = t.a_value > 0 && t.b_value > 0 ? t.b_value / t.a_value - 1 : null;
  const side = (items) => `<span class="mk-side">${items.slice(0, 4).map((i) => thumb(i, "mk-thumb sm")).join("")}${items.length > 4 ? `<span class="muted">+${items.length - 4}</span>` : ""}</span>`;
  const names = (items) => items.map((i) => esc(i.name)).join(", ");
  return `<li class="mk-trade${fresh ? " fresh" : ""}" title="${names(t.a)} for ${names(t.b)}">
    ${side(t.a)}<span class="mk-arrow" aria-label="traded for">\u21C4</span>${side(t.b)}
    <span class="mk-trade-names">${names(t.a)} <span class="muted">for</span> ${names(t.b)}</span>
    <span class="mk-trade-vals"><span class="v">${short(t.a_value)}</span> <span class="muted">vs</span> <span class="v">${short(t.b_value)}</span></span>
    <span class="mk-trade-diff ${diff == null || Math.abs(diff) < 0.03 ? "muted" : diff > 0 ? "up" : "down"}"${unpriced ? ' title="An item in this trade had no Rolimons value at the time, so this is approximate"' : ""}>${diff == null ? "?" : pct(diff) + (unpriced ? "*" : "")}</span>
    <span class="muted mk-trade-time" data-ts="${t.ts}">${timeAgo(t.ts)}</span>
  </li>`;
}

function trades(list, animate) {
  const box = $("mk-trades");
  if (!list.length) { box.innerHTML = `<li class="empty">No trades saved yet. Open Best to get and download today's trades.</li>`; return; }
  const fresh = new Set(animate ? list.filter((t) => !SEEN.has(tradeKey(t))).map(tradeKey) : []);
  list.forEach((t) => SEEN.add(tradeKey(t)));
  const shown = SHOW_ALL ? 25 : 12;
  box.innerHTML = list.slice(0, shown).map((t) => tradeRow(t, fresh.has(tradeKey(t)))).join("") +
    (list.length > 12 ? `<li class="mk-more"><button type="button" class="btn ghost" id="mk-more">${SHOW_ALL ? "Show fewer" : `Show ${Math.min(25, list.length) - 12} more`}</button></li>` : "");
  LAST_TRADES = list;
  loadThumbs([...new Set(list.slice(0, 25).flatMap((t) => [...t.a, ...t.b].map((i) => i.id)))]);
}

function best(rows) {
  const top = rows.slice(0, 5);
  $("mk-best").innerHTML = top.length ? top.map((r, k) => `<a class="mk-pick" href="/item/${r.id}" style="--i:${k}">
      <span class="mk-rank">${k + 1}</span>
      <span class="pedestal lit" data-thumb="${r.id}"><span class="acr">${esc(r.acronym || r.name.slice(0, 3))}</span></span>
      <span class="mk-pick-name">${esc(r.name)}</span>
      <span class="mk-pick-nums"><span class="v">${short(r.value)}</span>
        <span class="muted">overpay</span> <span class="${(r.op_excess || 0) >= 0 ? "up" : "down"}">${pct(r.op)}</span></span>
      <span class="mk-score" title="Best to get score">${Math.round(r.total)}</span>
    </a>`).join("")
    : `<p class="empty" style="grid-column:1/-1">No ranking yet. Open Best to get and download today's trades.</p>`;
  loadThumbs(top.map((r) => r.id));
}

function stamp() { $("mk-clock").textContent = `Updated ${new Date().toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"})}`; }

async function loadAll(first) {
  try {
    const d = await (await fetch("/api/market")).json();
    ticker(d.values || []);
    MOVERS = d.movers || {up: [], down: []};
    $("mk-movers-note").textContent = MOVERS.snapshots >= 2
      ? `RAP change across ${MOVERS.snapshots} saved price lists since ${new Date(MOVERS.since).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"})}.`
      : "Needs at least two saved price lists from the last 24 hours.";
    movers();
    trades(d.trades || [], !first);
    stamp();
  } catch (e) {
    $("mk-trades").innerHTML = `<li class="empty error">Couldn't load the market. Is the app still running?</li>`;
  }
}

async function refreshTrades() {  // asks the server to refresh RoUtility trades for the busiest items (rate-limited there)
  try { await fetch("/api/market/refresh-trades", {method: "POST"}); } catch (e) { /* next round */ }
}
async function pollTrades() {
  try {
    const d = await (await fetch("/api/market/trades")).json();
    trades(d.trades || [], true);
    stamp();
  } catch (e) { /* keep what is shown */ }
}

loadAll(true);
fetch("/api/best?min=100000&max=1000000").then((r) => r.json()).then((d) => best(d.rows || [])).catch(() => best([]));
refreshTrades();
setInterval(pollTrades, 60_000);
setInterval(refreshTrades, 5 * 60_000);
setInterval(() => loadAll(false), 5 * 60_000);

// --- This week recap (GET /api/recap) ---
function fmtSince(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return iso || "";
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return new Intl.DateTimeFormat("en-GB", {day: "numeric", month: "short", timeZone: "UTC"}).format(dt);
}

function renderWeek(d) {
  const box = $("mk-week");
  if (!d || d.error) {
    box.innerHTML = `<p class="muted wk-error">${esc(d?.error || "Couldn't load this week's recap.")}</p>`;
    return;
  }
  const sum = d.summary || {};
  const changes = sum.changes ?? 0;
  const raises = sum.raises ?? 0;
  const cuts = sum.cuts ?? 0;
  const totalMove = raises + cuts;
  const raiseShare = totalMove > 0 ? Math.round((raises / totalMove) * 100) : 0;
  const typical = sum.typical_rap;
  const typicalCls = typical == null ? "muted" : typical >= 0 ? "up" : "down";

  const summaryHtml = `<section class="panel wk-summary" aria-label="Weekly summary">
    <div class="wk-sum-main">
      <p class="wk-sum-headline"><b class="num v">${fmt(changes)}</b> value ${changes === 1 ? "change" : "changes"} this week</p>
      <p class="wk-sum-split"><span class="up num">${fmt(raises)} ${raises === 1 ? "raise" : "raises"}</span><span class="muted">, </span><span class="down num">${fmt(cuts)} ${cuts === 1 ? "cut" : "cuts"}</span></p>
      ${totalMove > 0 ? `<div class="wk-ratio" aria-hidden="true"><i class="up" style="width:${raiseShare}%"></i><i class="down" style="width:${100 - raiseShare}%"></i></div>` : ""}
    </div>
    ${typical != null ? `<div class="wk-sum-rap"><span class="muted wk-sum-label">Typical RAP change</span><b class="num ${typicalCls}">${pct(typical)}</b></div>` : ""}
  </section>`;

  const valUp = (d.value_up || []).slice(0, 8);
  const valDown = (d.value_down || []).slice(0, 8);
  const valRow = (r, k) => `<li class="mk-row wk-row" style="--i:${k}">
    ${thumb({...r, value: r.new})}
    <div class="mk-row-main">
      <a href="/item/${r.id}">${esc(r.name)}</a>
      <div class="wk-sub">
        <span class="wk-move v num">${short(r.old)} <span class="wk-arrow" aria-hidden="true">\u2192</span> ${short(r.new)}</span>
        <span class="muted wk-when" data-ts="${r.ts}">${timeAgo(r.ts)}</span>
      </div>
    </div>
    ${changeChip(r.change)}
  </li>`;

  const valHtml = `<div class="mk-cols wk-cols">
    <section class="panel mk-movers" aria-labelledby="wk-vup-h">
      <div class="mk-section-head"><h2 id="wk-vup-h">Value raises</h2></div>
      <ol class="mk-list">${valUp.length ? valUp.map(valRow).join("") : `<li class="empty wk-empty">No value raises this week.</li>`}</ol>
    </section>
    <section class="panel mk-movers" aria-labelledby="wk-vdown-h">
      <div class="mk-section-head"><h2 id="wk-vdown-h">Value cuts</h2></div>
      <ol class="mk-list">${valDown.length ? valDown.map(valRow).join("") : `<li class="empty wk-empty">No value cuts this week.</li>`}</ol>
    </section>
  </div>`;

  const rapUp = (d.rap_up || []).slice(0, 8);
  const rapDown = (d.rap_down || []).slice(0, 8);
  const rapRow = (r, k) => `<li class="mk-row wk-row" style="--i:${k}">
    ${thumb(r)}
    <div class="mk-row-main">
      <a href="/item/${r.id}">${esc(r.name)}</a>
      <div class="wk-sub">
        <span class="wk-move r num"><span class="num-ic">${robuxIcon()}${short(r.old_rap)}</span> <span class="wk-arrow" aria-hidden="true">\u2192</span> <span>${short(r.rap)}</span></span>
      </div>
    </div>
    ${changeChip(r.change)}
  </li>`;

  const rapNote = !d.since
    ? "RAP history is still filling up; risers and fallers appear once it has a full day. Items valued 50k+."
    : (d.days ?? 0) < 7
      ? `RAP change since ${fmtSince(d.since)}. A full week of history by about 27 Dec. Items valued 50k+.`
      : "RAP change over the last 7 days. Items valued 50k+.";
  const rapEmptyUp = !d.since ? "Waiting for a full day of RAP history." : "No RAP risers in this period.";
  const rapEmptyDown = !d.since ? "Waiting for a full day of RAP history." : "No RAP fallers in this period.";

  const rapHtml = `<div class="mk-cols wk-cols">
    <section class="panel mk-movers" aria-labelledby="wk-rup-h">
      <div class="mk-section-head"><h2 id="wk-rup-h">RAP risers</h2></div>
      <ol class="mk-list">${rapUp.length ? rapUp.map(rapRow).join("") : `<li class="empty wk-empty">${rapEmptyUp}</li>`}</ol>
    </section>
    <section class="panel mk-movers" aria-labelledby="wk-rdown-h">
      <div class="mk-section-head"><h2 id="wk-rdown-h">RAP fallers</h2></div>
      <ol class="mk-list">${rapDown.length ? rapDown.map(rapRow).join("") : `<li class="empty wk-empty">${rapEmptyDown}</li>`}</ol>
    </section>
  </div>
  <p class="muted mk-note wk-note">${esc(rapNote)}</p>`;

  const traded = (d.most_traded || []).slice(0, 10);
  const tradedRow = (r, k) => {
    const opHtml = r.op != null
      ? `<span class="wk-t-op num ${r.op >= 0 ? "up" : "down"}"${r.basis ? ` title="Median overpay (${esc(r.basis)})"` : ""}><span class="wk-m-label">overpay </span>${pct(r.op)}</span>`
      : `<span class="wk-t-op num muted" title="Not enough trades to measure"><span class="wk-m-label">overpay </span>-</span>`;
    return `<li class="wk-t-row" style="--i:${k}">
      <span class="wk-t-rank num muted">${k + 1}</span>
      ${thumb(r)}
      <a class="wk-t-name" href="/item/${r.id}">${esc(r.name)}</a>
      <div class="wk-t-stats">
        <span class="wk-t-val v num">${short(r.value)}</span>
        <span class="wk-t-vol num muted">about ${fmt(Math.round(r.per_week || 0))} a week</span>
        ${opHtml}
      </div>
    </li>`;
  };

  const tradedHtml = `<section class="panel wk-traded" aria-labelledby="wk-traded-h">
    <div class="mk-section-head"><h2 id="wk-traded-h">Most traded</h2><span class="muted mk-note" style="margin:0">Items valued 50k+</span></div>
    ${traded.length ? `<div class="wk-t-head" aria-hidden="true"><span></span><span></span><span>Item</span><div class="wk-t-stats"><span>Value</span><span>Activity</span><span>Overpay</span></div></div>
    <ol class="wk-t-list">${traded.map(tradedRow).join("")}</ol>`
    : `<p class="empty wk-empty">No trade activity saved for this week yet.</p>`}
  </section>`;

  box.innerHTML = summaryHtml + valHtml + rapHtml + tradedHtml;
  const ids = [...new Set([...valUp, ...valDown, ...rapUp, ...rapDown, ...traded].map((r) => r.id))];
  loadThumbs(ids);
}

async function loadWeek() {
  if (WEEK_LOADING) return;
  WEEK_LOADING = true;
  try {
    const d = await (await fetch("/api/recap")).json();
    WEEK_LOADED = true;
    renderWeek(d);
  } catch (e) {
    if (!WEEK_LOADED) renderWeek({error: "Couldn't load this week's recap. Is the app still running?"});
  } finally {
    WEEK_LOADING = false;
  }
}

function setView(view, updateUrl = true) {
  const next = view === "week" ? "week" : "today";
  VIEW = next;
  $("mk-today").hidden = next !== "today";
  $("mk-week").hidden = next !== "week";
  document.querySelectorAll("#mk-switch button[data-view]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.view === next));
  });
  if (updateUrl) {
    const url = new URL(location.href);
    if (next === "week") url.searchParams.set("view", "week");
    else url.searchParams.delete("view");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  if (next === "week") {
    if (!WEEK_LOADED && !WEEK_LOADING) loadWeek();
    if (!WEEK_TIMER) WEEK_TIMER = setInterval(() => { if (VIEW === "week") loadWeek(); }, 10 * 60_000);
  } else if (WEEK_TIMER) {
    clearInterval(WEEK_TIMER);
    WEEK_TIMER = null;
  }
}

if (new URLSearchParams(location.search).get("view") === "week") setView("week", false);
