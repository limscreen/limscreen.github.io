// Best to get ranking in the browser, for the online copy (same rules as limscreen/bestget.rank_items;
// tests/test_site.py checks the two agree). The copy ships every item's raw numbers; this ranks any range.
(function (root) {
  const OVERPAY_WEIGHT = 0.7, LIQUIDITY_WEIGHT = 0.3;

  function percentileRanks(values) {
    const have = values.filter((v) => v != null);
    if (!have.length) return values.map(() => null);
    if (have.length === 1) return values.map((v) => (v == null ? null : 50));
    return values.map((v) => {
      if (v == null) return null;
      let below = 0, equal = 0;
      for (const x of have) { if (x < v) below += 1; else if (x === v) equal += 1; }
      return 100 * (below + (equal - 1) / 2) / (have.length - 1);
    });
  }

  function rankItems(rows) {
    if (!rows.length) return [];
    const opKey = rows.map((r) => (r.op_excess != null ? r.op_excess : r.op));
    const pOp = percentileRanks(opKey.map((v, k) => (rows[k].op != null ? v : null)));
    const pWk = percentileRanks(rows.map((r) => (r.op != null ? (r.per_week ?? null) : null)));
    const pOut = percentileRanks(rows.map((r) => (r.at_risk ? null : (r.outlook ?? null))));
    const out = rows.map((r, k) => {
      const tags = [];
      let overpay, outlook;
      if (pOp[k] == null) {
        overpay = 0;
        tags.push(r.has_trades === false ? "no trades saved" : "too few trades");
      } else {
        overpay = OVERPAY_WEIGHT * pOp[k] + LIQUIDITY_WEIGHT * (pWk[k] != null ? pWk[k] : 0);
      }
      if (r.at_risk) { outlook = 0; tags.push("value cut risk"); }
      else if (pOut[k] == null) { outlook = 0; tags.push("no price history"); }
      else outlook = pOut[k];
      if (r.unvalued) tags.push("no value");
      return {...r, parts: {overpay, outlook}, total: (overpay + outlook) / 2, tags, scored: pOp[k] != null};
    });
    // items whose overpay could be measured come first: a good outlook alone isn't a pick
    return out.map((r, k) => [r, k])
      .sort((a, b) => (b[0].scored - a[0].scored) || (b[0].total - a[0].total) || (a[1] - b[1]))
      .map(([r]) => { const {scored, ...rest} = r; return rest; });
  }

  // all = {rows (unranked, every item), hidden: [[value, demand, unvalued], ...], min_trades}
  function bestReport(all, f) {
    const lo = +f.min || 0, hi = f.max == null || f.max === "" ? Infinity : +f.max;
    const d = f.demand === "" || f.demand == null ? null : +f.demand, valued = !!f.valued;
    const keep = (value, demand, unvalued) => value >= lo && value <= hi && (d == null || demand >= d) && !(valued && unvalued);
    // every item is ranked once, against all items; the filters only choose which show
    if (!all._ranked) all._ranked = rankItems(all.rows);
    const rows = all._ranked.filter((r) => keep(r.value, r.demand, r.unvalued));
    const days = rows.map((r) => r.trades_day).filter(Boolean).sort();
    return {rows, count: rows.length, with_trades: rows.filter((r) => r.has_trades).length,
            with_history: rows.filter((r) => r.has_history).length,
            trades_from: days[0] || null, trades_to: days[days.length - 1] || null, min_trades: all.min_trades,
            hidden_flagged: all.hidden.filter(([v, dm, u]) => keep(v, dm, !!u)).length};
  }

  // Typical overpay for an item of this value (the app's tradecheck.market_margin table).
  function marketMargin(margins, value) {
    for (const [upper, m] of margins || []) if (upper == null || value < upper) return +m;
    return 0;
  }

  // Overpay measured by the live job (worker/live.js, /live/overpay) for items the copy has no trades for, or
  // older ones. Same day: the copy's own wins, since it reads up to 200 trades an item and the job 50.
  const BASIS = [null, "1-for-many", "all trades"];
  function withLiveOverpay(all, lv, margins) {
    if (!lv || !lv.items) return all;
    const rows = all.rows.map((r) => {
      const c = lv.items[r.id];
      if (!c) return r;
      const day = new Date(c[5] * 1000).toISOString().slice(0, 10);
      if (r.trades_day && r.trades_day >= day) return r;
      const [op, b, n, nDown, perWeek] = c, basis = BASIS[b] ?? null;
      let normal = marketMargin(margins, r.value);
      if (basis === "all trades" && n) normal *= nDown / n;  // 1-for-1 trades carry no normal overpay
      return {...r, op, basis, n, n_down: nDown, per_week: perWeek, normal_op: normal,
              op_excess: op == null ? null : op - normal, has_trades: true, trades_day: day};
    });
    return {...all, rows};
  }

  root.limscreenBest = {rankItems, bestReport, percentileRanks, withLiveOverpay};
  if (typeof module !== "undefined") module.exports = root.limscreenBest;
})(typeof window !== "undefined" ? window : globalThis);
