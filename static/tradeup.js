// "Getting it in a trade" from an item's RoUtility trades, in the browser: the same math as the app's
// limscreen/tradeup.py and service.tradeup_report, so the online copy can show any item's trades, read live.
(function (root) {
  // numpy's default percentile: linear between the closest ranks
  function pctl(sorted, p) {
    const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  }
  const sortNum = (xs) => [...xs].sort((a, b) => a - b);
  const median = (xs) => (xs.length ? pctl(sortNum(xs), 0.5) : null);
  const PLAUSIBLE_OP = [-0.40, 0.60];  // a single trade outside this is no market price

  function tukey(values, k = 1.5) {
    if (values.length < 4) return [values.slice(), 0];
    const s = sortNum(values), q1 = pctl(s, 0.25), q3 = pctl(s, 0.75);
    const lo = q1 - k * (q3 - q1), hi = q3 + k * (q3 - q1);
    const kept = values.filter((v) => lo <= v && v <= hi);
    return [kept, values.length - kept.length];
  }

  function cleanOps(values, k = 1.5) {
    const sane = values.filter((v) => PLAUSIBLE_OP[0] <= v && v <= PLAUSIBLE_OP[1]);
    const [kept, fenced] = tukey(sane, k);
    return [kept, values.length - sane.length + fenced];
  }

  const valThen = (x) => { const n = Number(x && x.value_then); return Number.isFinite(n) ? n : 0; };
  const intOr0 = (x) => { const n = Math.trunc(Number(x)); return Number.isFinite(n) ? n : 0; };
  const numOrNull = (x) => { if (x === null || x === undefined || x === "") return null; const n = Number(x); return Number.isFinite(n) ? n : null; };
  const live = (t) => t && t.kind === "trade" && !t.inferred && !t.lopsided;

  function tradeOverpays(trades, itemId) {
    const sid = String(itemId), rows = [];
    for (const t of trades || []) {
      if (!live(t)) continue;
      const a = t.side_a_items || [], b = t.side_b_items || [];
      let mine, other;
      if (a.length === 1 && String(a[0].asset_id) === sid) [mine, other] = [a, b];
      else if (b.length === 1 && String(b[0].asset_id) === sid) [mine, other] = [b, a];
      else continue;
      const vals = other.map(valThen);
      if (!other.length || valThen(mine[0]) <= 0 || vals.some((v) => v <= 0)) continue;
      rows.push({op: vals.reduce((x, v) => x + v, 0) / valThen(mine[0]) - 1, n_other: other.length, ts: intOr0(t.ts)});
    }
    return rows;
  }

  function summarize(rows, k) {
    const [kept, dropped] = cleanOps(rows.map((r) => r.op), k);
    const left = kept.slice(), keptRows = [];
    for (const r of rows) {
      const i = left.indexOf(r.op);
      if (i >= 0) { left.splice(i, 1); keptRows.push(r); }
    }
    const one = keptRows.filter((r) => r.n_other === 1).map((r) => r.op);
    const down = keptRows.filter((r) => r.n_other > 1).map((r) => r.op);
    const s = sortNum(kept);
    return {n: kept.length, dropped, median: median(kept), q1: kept.length ? pctl(s, 0.25) : null,
            q3: kept.length ? pctl(s, 0.75) : null, n_1for1: one.length, median_1for1: median(one),
            n_down: down.length, median_down: median(down)};
  }

  // Every confirmed trade with the item, newest first, at values and at RAP (raps: today's RAP by id, for
  // trades that came without the RAP at the time).
  function completedTrades(trades, itemId, kept, raps = {}) {
    const id = Number(itemId), sid = String(itemId), left = kept.slice(), out = [];
    const side = (items) => {
      const rows = [];
      for (const x of items || []) {
        const i = Math.trunc(Number(x && x.asset_id));
        if (!Number.isFinite(i)) continue;
        let rap = numOrNull(x.rap), approx = false;
        if (rap === null && raps[i] != null) { rap = numOrNull(raps[i]); approx = true; }
        rows.push({id: i, name: x.name || "?", value: numOrNull(x.value_then), rap, rap_approx: approx});
      }
      return rows;
    };
    for (const t of trades || []) {
      if (!live(t)) continue;
      const a = side(t.side_a_items), b = side(t.side_b_items);
      let gave, got;
      if (a.some((x) => x.id === id)) [gave, got] = [a, b];
      else if (b.some((x) => x.id === id)) [gave, got] = [b, a];
      else continue;
      const gv = gave.reduce((s, x) => s + (x.value || 0), 0), rv = got.reduce((s, x) => s + (x.value || 0), 0);
      const ok = gv > 0 && rv > 0 && [...gave, ...got].every((x) => x.value);
      const diff = ok ? rv / gv - 1 : null;
      const solo = gave.length === 1 && String(gave[0].id) === sid;
      let used = false, outlier = false;
      if (solo && ok) {
        const i = left.indexOf(diff);
        if (i >= 0) { left.splice(i, 1); used = true; } else outlier = true;
      }
      const gr = gave.reduce((s, x) => s + (x.rap || 0), 0), rr = got.reduce((s, x) => s + (x.rap || 0), 0);
      const rapOk = gr > 0 && rr > 0 && [...gave, ...got].every((x) => x.rap);
      out.push({ts: intOr0(t.ts), gave, got, gave_value: gv, got_value: rv, diff,
                gave_rap: rapOk ? gr : null, got_rap: rapOk ? rr : null, rap_diff: rapOk ? rr / gr - 1 : null,
                rap_approx: rapOk && [...gave, ...got].some((x) => x.rap_approx), solo, used, outlier});
    }
    return out.sort((x, y) => y.ts - x.ts);
  }

  const pct = (x) => `${x * 100 >= 0 ? "+" : "-"}${Math.abs(Math.round(x * 100))}%`;

  function tradeupVerdict(trades, bids, perWeek, flags, T) {
    const why = [];
    const excl = (flags || []).filter((f) => f.action === "exclude").map((f) => f.name);
    const pen = (flags || []).filter((f) => f.action === "penalty").map((f) => f.name);
    let src = null, s = null;
    if (trades && trades.n >= T.min_trades) { src = "completed trades"; s = trades; }
    else if (bids && bids.n >= T.min_trades) {
      src = "ad bids"; s = bids;
      why.push(`not enough clean completed trades; using Rolimons ad bids (${bids.n})`);
    }
    if (excl.length) return ["avoid", [`warning: ${excl.join(", ")}`, ...why]];
    if (!s) {
      return ["OK", [...why, `not enough trades or bids to judge overpay (need ${T.min_trades})`,
                     ...(pen.length ? [`watch: ${pen.join(", ")}`] : [])]];
    }
    let med = s.median;
    if (src === "completed trades" && (s.n_down || 0) >= T.min_trades && s.median_down != null) {
      med = s.median_down; src = "completed trades where it went for several items"; s = {...s, n: s.n_down};
    }
    if (med <= T.bad_overpay) return ["avoid", [...why, `people usually get it for under value in ${src} (median ${pct(med)})`]];
    const held = [];
    if (med < T.good_overpay) held.push(`overpay is small (median ${pct(med)}, want ${pct(T.good_overpay)} or more)`);
    if (perWeek == null) held.push("trade rate unknown (RoUtility not checked)");
    else if (perWeek < T.min_per_week) held.push(`trades slowly (${perWeek.toFixed(1)} confirmed trades/week)`);
    if (pen.length) held.push(`watch: ${pen.join(", ")}`);
    if (held.length) return ["OK", [...why, ...held]];
    const tail = perWeek != null ? `, ${Math.round(perWeek)} trades/week` : "";
    return ["good to trade for", [...why, `gets ${pct(med)} median overpay in ${src} (${s.n})${tail}`]];
  }

  // The item page's tradeup block from a /live/trades answer ({trades, total}); bids and flags from the export.
  function tradeupFrom(page, itemId, {flags = [], bids = null, T, raps = {}} = {}) {
    const rows = tradeOverpays(page.trades, itemId);
    const trades = summarize(rows, T.tukey_k);
    const total = page.total ?? null;
    const perWeek = (total || 0) / 30 * 7;
    const [kept] = cleanOps(rows.map((r) => r.op), T.tukey_k);
    const left = kept.slice(), points = [];
    for (const r of [...rows].sort((x, y) => x.ts - y.ts)) {
      const i = left.indexOf(r.op);
      if (i >= 0) left.splice(i, 1);
      points.push([r.ts, r.op, i >= 0, r.n_other]);
    }
    const [label, why] = tradeupVerdict(trades, bids, perWeek, flags, T);
    return {trades, bids, per_week: perWeek, total, error: null, points,
            recent: completedTrades(page.trades, itemId, kept, raps), skipped: false, label, why};
  }

  // Only the live job's totals ([op, basis, n, n_down, per_week, ts]) when RoUtility can't be read now.
  function tradeupFromTotals(c, {flags = [], bids = null, T} = {}) {
    const [op, basis, n, nDown, perWeek] = c;
    // basis 1: op is the median of the trades where it went for several items; 2: of all its trades
    const trades = {n, dropped: 0, median: op, q1: null, q3: null, n_1for1: null, median_1for1: null,
                    n_down: nDown, median_down: basis === 1 ? op : null};
    const [label, why] = tradeupVerdict(trades, bids, perWeek, flags, T);
    return {trades: n && op != null ? trades : null, bids, per_week: perWeek, total: Math.round(perWeek / 7 * 30), error: null,
            points: [], recent: [], skipped: false, label, why, totals_only: c[5]};
  }

  const api = {tukey, cleanOps, tradeOverpays, summarize, completedTrades, tradeupVerdict, tradeupFrom, tradeupFromTotals};
  root.limscreenTradeup = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
