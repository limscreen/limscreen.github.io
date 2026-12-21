// Item page: analysis on top, charts below.
const root = document.getElementById("item");
const ID = root.dataset.item;
let DATA = null, RANGE = 365;
const S = {owners: "#8FB3FF", premium: "#B39DFF", hoarded: "#F49AC1", copies: "#6B7499", sellers: "#8FB3FF",
  volume: "#8FB3FF", sale: "#F49AC1", one: "#8FB3FF", many: "#B39DFF"};
const cls = (label) => ({"good to trade for": "good", "OK": "ok", "avoid": "bad", "undervalued": "good", "fair": "ok",
  "overpriced": "bad", "likely up": "good", "likely flat": "ok", "at risk of a value cut": "bad"}[label] || "ok");
const list = (xs) => xs && xs.length ? `<ul class="why">${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : "";
const robuxVerdictText = (label) => ({undervalued: "Cheap", fair: "Fair price", overpriced: "Overpriced"}[label] || cap(label));
const tradeVerdictText = (label) => label === "OK" ? "OK" : cap(label);
const signCls = (n) => n == null ? "muted" : n >= 0 ? "up" : "down";

document.getElementById("hero-demand").outerHTML = pips(+document.getElementById("hero-demand").dataset.level,
  document.getElementById("hero-demand").dataset.label);
document.getElementById("hero-trend").outerHTML = trendBadge(+document.getElementById("hero-trend").dataset.trend);
document.querySelectorAll('[data-icon="robux"]').forEach((el) => { el.innerHTML = robuxIcon(); });
document.querySelectorAll('[data-icon="trade"]').forEach((el) => { el.innerHTML = tradeIcon(); });
loadThumbs([ID]);
fetch("/api/usd").then((r) => r.json()).then((m) => {
  const p = m[ID];
  document.getElementById("n-usd").textContent = p ? usdFull(p.usd) : "-";
  if (p && p.basis === "rap") document.getElementById("n-usd-label").textContent = "USD (RoUtility, from RAP)";
}).catch(() => {});

function verdictPanel(a) {
  const v = a.verdict, o = a.outlook;
  const vc = cls(v.label), oc = cls(o.label);
  const box = document.getElementById("verdict");
  box.className = "panel verdict verdict-robux " + vc;
  box.innerHTML = `<div class="panel-head"><h3 class="panel-kicker">${robuxIcon("ic-rap")}<span>Buying with Robux</span></h3></div>
    <div class="verdict-hero label-${vc}">${robuxIcon("ic-verdict")}<span>${esc(robuxVerdictText(v.label))}</span></div>
    <p class="verdict-sub">RAP and the cheapest seller compared with its Rolimons value.</p>
    ${list(v.why)}
    <div class="outlook-box outlook-${oc}">
      <div class="outlook-head">
        <span class="outlook-kicker">Value next month</span>
        <span class="outlook-pill label-${oc}">${esc(cap(o.label))}</span>
      </div>
      ${list(o.why)}
    </div>`;
}

function tradeupPanel(t) {
  const tr = t.trades, b = t.bids, tc = cls(t.label);
  const countWord = (n) => `${n} ${n === 1 ? "trade" : "trades"}`;
  let body = "";
  if (t.skipped) {
    body += `${list(t.why)}<p class="muted trade-state">RoUtility trades skipped.</p>`;
  } else if (t.error) {
    body += `${list(t.why)}<p class="error trade-state">RoUtility trades unavailable: ${esc(t.error)}</p>`;
  } else if (t.totals_only && tr) {
    const several = tr.median_down != null;
    body += `<div class="trade-hero">
        <div class="trade-hero-main">
          <span class="trade-hero-label">${several ? "Median overpay, for several items" : "Median overpay, all trades"}</span>
          <b class="trade-hero-num ${signCls(tr.median)}">${pct(tr.median)}</b>
        </div>
      </div>
      ${list(t.why)}
      <div class="trade-meta">
        <span>Trades used: <b>${tr.n}</b></span>
        <span>About <b>${Math.round(t.per_week)}</b> confirmed trades a week</span>
      </div>
      <p class="muted trade-state">RoUtility is busy, so these are the live job's numbers from
        ${esc(new Date(t.totals_only * 1000).toLocaleString("en-GB", {dateStyle: "medium", timeStyle: "short"}))}.
        The list of trades shows once RoUtility answers again.</p>`;
  } else if (tr && tr.n) {
    body += `<div class="trade-hero">
        <div class="trade-hero-main">
          <span class="trade-hero-label">Median overpay, all trades</span>
          <b class="trade-hero-num ${signCls(tr.median)}">${pct(tr.median)}</b>
        </div>
        <div class="trade-range">
          <span class="trade-range-label">Middle half</span>
          <b class="num">${pct(tr.q1)} to ${pct(tr.q3)}</b>
        </div>
      </div>
      <div class="trade-splits">
        <div class="trade-tile">
          <span class="trade-tile-label">1-for-1 trades</span>
          <div class="trade-tile-row">
            <b class="trade-tile-num ${signCls(tr.median_1for1)}">${pct(tr.median_1for1)}</b>
            <span class="trade-tile-n">${countWord(tr.n_1for1)}</span>
          </div>
        </div>
        <div class="trade-tile">
          <span class="trade-tile-label">For several items</span>
          <div class="trade-tile-row">
            <b class="trade-tile-num ${signCls(tr.median_down)}">${pct(tr.median_down)}</b>
            <span class="trade-tile-n">${countWord(tr.n_down)}</span>
          </div>
        </div>
      </div>
      ${list(t.why)}
      <div class="trade-meta">
        <span>Trades used: <b>${tr.n}</b> (${tr.dropped} outliers ignored)</span>
        <span>Confirmed trades, 30 days: <b>${fmt(t.total)}</b> (about ${Math.round(t.per_week)} a week)</span>
      </div>`;
  } else {
    body += `${list(t.why)}<p class="muted trade-state">No recent confirmed trades with it alone on its side.</p>`;
  }
  body += b ? `<p class="trade-bids">Rolimons ad bids: median <b class="${signCls(b.median)}">${pct(b.median)}</b> over value (${b.n} bids).</p>`
            : `<p class="trade-bids muted">No Rolimons ad bids collected yet (run collect-ads).</p>`;
  return `<div class="panel verdict trade-panel ${tc}">
    <div class="panel-head">
      <h3 class="panel-kicker">${tradeIcon("ic-val")}<span>Getting it in a trade</span></h3>
      <span class="verdict-tag label-${tc}">${esc(tradeVerdictText(t.label))}</span>
    </div>
    ${body}<p class="trade-foot">Hidden Robux or USD adds aren't visible, so overpay counts items only.</p></div>`;
}

function presetsPanel(a) {
  const rows = Object.entries(a.presets).map(([name, p]) => {
    const score = p.score == null ? null : Math.round(p.score);
    const parts = p.parts.map((x) => `<span title="${esc(x.help)}">${esc(cap(x.name.replaceAll("_", " ")))}${x.not_counted ? " (not counted yet)" : ""}</span>
      <span class="bar" title="${esc(x.why)}"><i style="width:${x.value == null ? 0 : Math.round(x.value)}%"></i></span>
      <span class="num muted">${x.value == null ? "n/a" : Math.round(x.value)} x ${x.weight}</span>`).join("");
    return `<details class="preset-row${p.excluded ? " is-excluded" : ""}"><summary>
      <span class="preset-name">${esc(cap(name.replaceAll("_", " ")))}</span>
      ${p.excluded ? `<span class="badge proj">left out</span>` : ""}
      <span class="preset-meter"><span class="bar"><i style="width:${score == null ? 0 : Math.max(0, Math.min(100, score))}%"></i></span>
      <span class="preset-score num">${score == null ? "-" : score}</span></span></summary>
      <div class="preset-body">${p.excluded ? list(p.reasons) : ""}<div class="parts">${parts}</div></div></details>`;
  }).join("");
  const flags = a.flags.length ? `<div class="preset-flags"><span>Warnings</span><div class="badges">${a.flags.map((f) =>
    `<span class="badge ${f.action === "exclude" ? "proj" : "hype"}">${esc(cap(f.name.replaceAll("_", " ")))}</span>`).join("")}</div></div>` : "";
  return `<div class="panel presets-panel"><div class="panel-head"><h3 class="panel-kicker">Strategy scores</h3></div>
    <p class="muted presets-sub">Open one to see what drives it.</p><div class="preset-list">${rows}</div>${flags}</div>`;
}

let TRADE_FILTER = "all", TRADE_SHOW_ALL = false;
const TRADES_PAGE = 10;
function completedTrades(t) {
  const box = document.getElementById("completed");
  const rec = t.recent || [];
  if (!rec.length) { box.hidden = true; return; }
  box.hidden = false;
  const soloCount = rec.filter((r) => r.solo).length;
  const rows = rec.filter((r) => TRADE_FILTER === "all" || r.solo);
  const shown = TRADE_SHOW_ALL ? rows : rows.slice(0, TRADES_PAGE);
  const hiddenCount = rows.length - shown.length;
  // each item as a small picture with its name under it; this item is marked instead of linked
  const tile = (x) => {
    const me = x.id === +ID, inner = `<span class="pedestal" data-thumb="${x.id}"><span class="acr">${esc(x.name.slice(0, 2))}</span></span>
      <span class="tt-name">${esc(x.name)}</span>`;
    return me ? `<span class="tt me" title="${esc(x.name)} (this item)">${inner}</span>`
      : `<a class="tt" href="/item/${x.id}" title="${esc(x.name)}">${inner}</a>`;
  };
  // RAP from trades saved before RAP at the time was kept: today's RAP instead, marked ≈
  const approx = (r) => r.rap_approx ? "≈" : "";
  const APPROX = "Today's RAP: this trade was saved before RAP at the time of the trade was kept";
  const sideBox = (label, items, val, rap, r) => {
    const valHtml = val == null ? `<span class="muted num">-</span>` : `<span class="v num">${fmt(val)}</span>`;
    const rapHtml = rap == null ? `<span class="muted num">-</span>`
      : `<span class="r num num-ic"${r.rap_approx ? ` title="${APPROX}"` : ""}>${robuxIcon()}<span>${approx(r) + fmt(rap)}</span></span>`;
    return `<div class="ct-side-box">
      <div class="ct-side-head"><span class="ct-side-label">${label}</span><span class="ct-totals">${valHtml}<span class="ct-sep" aria-hidden="true">/</span>${rapHtml}</span></div>
      <div class="tt-side ct-items">${items.map(tile).join("")}</div>
    </div>`;
  };
  const dCls = (d) => d == null ? "muted" : d >= 0 ? "up" : "down";
  const diffs = (r) => {
    const vTip = r.diff == null ? "An item in this trade has no Rolimons value, so there is no value comparison" : "Difference at Rolimons values";
    const rTip = r.rap_diff == null ? "An item in this trade has no RAP, so there is no RAP comparison"
      : r.rap_approx ? APPROX : "Difference at RAP";
    return `<div class="ct-diff">
      <span class="ct-diff-main ${dCls(r.diff)}" title="${vTip}"><b class="num">${pct(r.diff)}</b><small class="v">value</small></span>
      <span class="ct-diff-rap ${dCls(r.rap_diff)}" title="${rTip}"><b class="num">${r.rap_diff == null ? "-" : approx(r) + pct(r.rap_diff)}</b><small class="r num-ic">${robuxIcon()}<span>RAP</span></small></span>
    </div>`;
  };
  const tag = (r) => r.used ? `<span class="badge ct-tag-used" title="Counted in the median overpay">counted</span>`
    : r.outlier ? `<span class="badge ct-tag-outlier" title="Left out of the median: beyond -40% / +60% (no real market price) or too far from the rest">outlier</span>`
    : !r.solo ? `<span class="badge ct-tag-multi" title="Other items went with it, so the overpay isn't all its own">with other items</span>` : "";
  const cards = shown.length
    ? `<ol class="ct-list">${shown.map((r) => `<li class="ct-card${r.outlier ? " outlier" : ""}">
        <div class="ct-meta">
          <time class="ct-time" title="${new Date(r.ts * 1000).toLocaleString("en-GB")}"><span data-ts="${r.ts}">${timeAgo(r.ts)}</span></time>
          <span class="ct-meta-end">${tag(r)}<a class="ct-proof" href="https://routility.io/catalog/${ID}/trades" target="_blank" rel="noopener"
            title="RoUtility's list of this item's trades, newest first: this one is from ${new Date(r.ts * 1000).toLocaleString("en-GB")}">Proof on RoUtility <span aria-hidden="true">&#8599;</span></a></span>
        </div>
        <div class="ct-body">
          ${sideBox("Went", r.gave, r.gave_value, r.gave_rap, r)}
          <span class="ct-arrow" aria-hidden="true">&#8594;</span>
          ${sideBox("Came back", r.got, r.got_value, r.got_rap, r)}
          ${diffs(r)}
        </div>
      </li>`).join("")}</ol>`
    : `<p class="muted ct-empty">No completed trades with this item alone on its side.</p>`;
  const moreBtn = rows.length > TRADES_PAGE
    ? `<div class="ct-more-wrap"><button type="button" class="btn ct-more" data-tmore>${TRADE_SHOW_ALL ? "Show fewer" : `Show ${hiddenCount} more`}</button></div>`
    : "";
  box.innerHTML = `<div class="toolbar ct-head">
      <h2>Completed trades, last 30 days</h2>
      <div class="seg" role="group" aria-label="Which trades">
        <button type="button" data-tf="all" aria-pressed="${TRADE_FILTER === "all"}">All (${rec.length})</button>
        <button type="button" data-tf="solo" aria-pressed="${TRADE_FILTER === "solo"}">Alone on its side (${soloCount})</button>
      </div></div>
    <p class="muted ct-intro">Confirmed RoUtility trades, newest first (lopsided ones already hidden). Difference compares what came back vs. what went at <span class="v">Rolimons values</span> and <span class="r">RAP</span> at the time; hidden Robux or USD adds aren't visible.</p>
    ${cards}${moreBtn}`;
  box.querySelectorAll("[data-tf]").forEach((b) => b.addEventListener("click", () => {
    TRADE_FILTER = b.dataset.tf;
    TRADE_SHOW_ALL = false;
    completedTrades(t);
  }));
  const more = box.querySelector("[data-tmore]");
  if (more) more.addEventListener("click", () => { TRADE_SHOW_ALL = !TRADE_SHOW_ALL; completedTrades(t); });
  loadThumbs([...new Set(shown.flatMap((r) => [...r.gave, ...r.got].map((x) => x.id)))]);
}

function charts() {
  const c = DATA.charts, area = document.getElementById("chart-area");
  area.innerHTML = "";
  const add = (spec) => { const d = document.createElement("div"); area.appendChild(d); drawChart(d, spec, spec.fixedRange ?? RANGE); };
  add({title: "Value and RAP", height: 300, series: [
    {name: "Value", color: "#F2C14E", points: c.value, kind: "step", width: 2.5},
    {name: "RAP", color: "#4FD1C5", points: c.rap},
    {name: "Best price", color: "#B39DFF", points: c.best_price, width: 1.2, dashed: true}]});
  if (DATA.tradeup && DATA.tradeup.points && DATA.tradeup.points.length) {
    add({title: "Overpay in completed trades, last 30 days (RoUtility)", height: 220, zeroLine: true, fmtY: pct, fixedRange: 0,
      note: "Each dot is one trade where it was alone on its side. Blue: traded 1-for-1. Violet: for several items. Hollow: outlier, ignored.",
      series: [{name: "Trade", color: S.one, color2: S.many, points: DATA.tradeup.points, kind: "dots"}]});
  }
  add({title: "Sales", height: 220, fmtY2: short, series: [
    {name: "Average sale price", color: S.sale, points: c.sales_price},
    {name: "Sales a day", color: S.volume, points: c.sales_volume, kind: "bar", axis: 2}]});
  add({title: "Copies and owners", height: 240, series: [
    {name: "Owners", color: S.owners, points: c.owners},
    {name: "Premium copies", color: S.premium, points: c.bc_copies},
    {name: "Hoarded copies", color: S.hoarded, points: c.hoarded},
    {name: "All copies", color: S.copies, points: c.copies, dashed: true, width: 1.2}]});
  add({title: "Sellers", height: 180, series: [{name: "Sellers", color: S.sellers, points: c.sellers}]});
}

document.getElementById("ranges").addEventListener("click", (e) => {
  const b = e.target.closest("[data-range]");
  if (!b) return;
  RANGE = +b.dataset.range;
  document.querySelectorAll("#ranges button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  if (DATA && DATA.charts) charts();
});

fetch(`/api/item/${ID}`).then((r) => r.json()).then((a) => {
  DATA = a;
  if (a.error) {
    document.getElementById("verdict").innerHTML = `<p class="error">${esc(a.error)}</p>`;
    document.getElementById("charts").hidden = true;
    return;
  }
  const f = a.features;
  document.getElementById("n-best").textContent = fmt(f.best_price);
  const bestIc = document.getElementById("n-best-ic");
  if (bestIc) bestIc.hidden = f.best_price == null;
  document.getElementById("n-copies").textContent = fmt(f.copies);
  document.getElementById("n-premium").textContent = fmt(f.premium_copies);
  document.getElementById("n-owners").textContent = fmt(f.owners);
  document.getElementById("n-sales").textContent = f.daily_sales_30 == null ? "-" : f.daily_sales_30.toFixed(2);
  verdictPanel(a);
  if (a.note) document.getElementById("verdict").insertAdjacentHTML("afterbegin", `<p class="muted">${esc(a.note)}</p>`);
  document.getElementById("analysis").innerHTML = tradeupPanel(a.tradeup) + presetsPanel(a);
  completedTrades(a.tradeup);
  charts();
}).catch(() => {
  document.getElementById("verdict").innerHTML = `<p class="error">Couldn't load the analysis. Check that the app is still running and reload.</p>`;
});

document.querySelectorAll("[data-count]").forEach((el) => countUp(el, +el.dataset.count));
