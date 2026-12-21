// Trade check in the browser, for the online copy (same rules as limscreen/tradecheck.py and
// service.trade_check_report; tests/test_site.py checks the two agree).
// items: {id: {name, value, rap, demand, unvalued, projected}}; tc: {cfg: config.yaml "tradecheck", min_trades,
// margins: {id: {n_down, median_down}}, outlook: {id: [score, rap_range_60]}}. Older copies omit outlook.
(function (root) {
  function shapeOf(nGive, nGet) {
    if (nGive === 1 && nGet >= 2) return "downgrade";
    if (nGive >= 2 && nGet === 1) return "upgrade";
    if (nGive === 1 && nGet === 1) return "even";
    return "mixed";
  }
  function marketMargin(T, value) {
    for (const [upper, m] of T.market_margin) if (upper == null || value < upper) return +m;
    return 0;
  }
  function expectedDiff(shape, m) {
    if (shape === "downgrade") return m;
    if (shape === "upgrade") return 1 / (1 + m) - 1;
    return 0;
  }
  function manySideHigher(singleDemand, many) {
    const rated = many.filter(([d, v]) => d >= 0 && v > 0);
    if (singleDemand < 0 || !rated.length) return null;
    const w = rated.reduce((a, [, v]) => a + v, 0);
    return rated.reduce((a, [d, v]) => a + d * v, 0) / w >= singleDemand + 0.5;
  }
  function demandMargin(T, value, higher) {
    if (higher == null) return null;
    for (const [upper, mh, mo] of T.demand_split || []) if (value < upper) return +(higher ? mh : mo);
    return null;
  }
  function side(ids, robux, items, T) {
    let hardValue = 0;
    const list = ids.map((i) => {
      const b = items[i], v = +b.value, hard = !!b.unvalued || b.demand <= T.hard_demand_max;
      if (hard) hardValue += v;
      return {id: i, name: b.name, value: v, rap: +b.rap, demand: b.demand, unvalued: !!b.unvalued, hard};
    });
    const rv = +robux * T.robux_rate;
    const value = list.reduce((a, x) => a + x.value, 0) + rv;
    return {items: list, robux: +robux, robux_value: rv, value, rap: list.reduce((a, x) => a + x.rap, 0) + rv,
            hard_share: value > 0 ? hardValue / value : 0};
  }
  function validate(give, get, items, T, giveRobux, getRobux) {
    for (const [name, ids, robux] of [["You give", give, giveRobux], ["You get", get, getRobux]]) {
      if (!Number.isFinite(robux) || robux < 0) throw new Error(`${name}: Robux must be a number of 0 or more.`);
      if (!ids.length && !robux) throw new Error(`${name}: Add at least one item or Robux.`);
      if (ids.length > T.max_items) throw new Error(`${name}: Roblox trades take at most ${T.max_items} items per side.`);
      for (const i of ids) {
        if (!items[i]) throw new Error(`${name}: item ${i} is not a tracked limited.`);
        if (!(items[i].value > 0)) throw new Error(`${name}: ${items[i].name} has no value or RAP to compare.`);
      }
    }
    const both = give.filter((i) => get.includes(i));
    if (both.length) throw new Error(`${items[Math.min(...both)].name} is on both sides.`);
  }

  function sideOutlook(side, data) {
    let weight = side.robux_value, total = weight * 50;
    for (const x of side.items) {
      const score = data[x.id]?.[0];
      if (score == null) continue;
      weight += x.value;
      total += x.value * score;
    }
    return weight > 0 ? total / weight : null;
  }

  // Match Python's rounding of halfway values in the explanations.
  const whole = (x) => x % 1 === 0.5 ? 2 * Math.round(x / 2) : Math.round(x);

  function adjustments(g, r, items, tc, why) {
    const T = tc.cfg, data = tc.outlook;
    if (data == null) {
      return {outlook: {give: null, get: null, adj: 0, capped: false, missing: []}, projected_adj: 0};
    }
    const give = sideOutlook(g, data), get = sideOutlook(r, data);
    const raw = give != null && get != null ? T.outlook_per_point * (get - give) : 0;
    const adj = Math.max(-T.outlook_cap, Math.min(T.outlook_cap, raw)), capped = adj !== raw;
    if (adj) {
      const limit = capped ? `, capped at ${whole(T.outlook_cap * 100)}%` : "";
      why.push(`You get items with an outlook of ${whole(get)} against ${whole(give)} for what you give: ` +
        `${adj > 0 ? "+" : ""}${(adj * 100).toFixed(1)}% to the verdict${limit}.`);
    }
    const ids = new Set([...g.items, ...r.items].map((x) => x.id));
    const missing = [...ids].filter((i) => data[i]?.[0] == null);
    if (missing.length) {
      const names = missing.map((i) => items[i].name).join(", ");
      why.push(`No outlook for ${names} (no saved price history), so only price counts for them.`);
    }
    function cut(side, suffix) {
      const projected = side.items.filter((x) => x.unvalued && items[x.id].projected);
      const rate = T.projected_unvalued_cut;
      for (const i of new Set(projected.map((x) => x.id))) {
        why.push(`${items[i].name} is projected with no Rolimons value: counted ${(rate * 100).toFixed(1)}% lower${suffix}.`);
      }
      return rate * projected.reduce((sum, x) => sum + x.value, 0);
    }
    const cutGive = cut(g, ", which helps you"), cutGet = cut(r, "");
    const projected_adj = g.value > 0 ? (cutGive - cutGet) / g.value : 0;
    for (const i of new Set(r.items.map((x) => x.id))) {
      const spread = data[i]?.[1];
      if (spread != null && spread >= T.choppy_range) {
        why.push(`${items[i].name}'s RAP moved ${whole(spread * 100)}% in the last 60 days. Items that choppy ` +
          "drop 10% or more within a month about 1 in 4 times (1 in 16 for steady ones).");
      }
    }
    return {outlook: {give, get, adj, capped, missing}, projected_adj};
  }

  function checkTrade(body, items, tc) {
    const T = tc.cfg;
    const give = (body.give || []).map(Number), get = (body.get || []).map(Number);
    const giveRobux = +(body.give_robux || 0), getRobux = +(body.get_robux || 0);
    validate(give, get, items, T, giveRobux, getRobux);
    const shape = shapeOf(give.length, get.length);
    let note = null, itemMargin = null;
    if (shape === "downgrade" || shape === "upgrade") {
      const single = shape === "downgrade" ? give[0] : get[0];
      const s = tc.margins[single];
      if (!s) {
        note = `No saved RoUtility trades for ${items[single].name}, so the margin comes from items of similar value.`;
      } else if (s.n_down >= tc.min_trades && s.median_down != null) {
        itemMargin = {m: s.median_down, n: s.n_down};
      } else {
        note = `${items[single].name} has ${s.n_down || 0} clean 1-for-many trades on RoUtility in 30 days ` +
          `(need ${tc.min_trades}), so the margin comes from items of similar value.`;
      }
    }
    const g = side(give, giveRobux, items, T), r = side(get, getRobux, items, T);
    const why = [];
    let margin;
    if (shape === "downgrade" || shape === "upgrade") {
      const single = shape === "downgrade" ? give[0] : get[0];
      if (itemMargin) {
        margin = {m: +itemMargin.m, source: "item", n: itemMargin.n, single_id: single, demand: null};
      } else {
        const s = items[single], many = shape === "downgrade" ? get : give;
        const higher = manySideHigher(s.demand, many.map((i) => [items[i].demand, +items[i].value]));
        const dm = demandMargin(T, s.value, higher);
        margin = {m: dm != null ? dm : marketMargin(T, s.value), source: "size", n: null, single_id: single,
                  demand: dm == null ? null : (higher ? "higher" : "not higher")};
        if (margin.demand === "higher") {
          why.push(`The several items are in higher demand than ${s.name}, so a smaller overpay is normal for items this size.`);
        } else if (margin.demand === "not higher") {
          why.push(`The several items aren't in higher demand than ${s.name}, so items this size usually come with a bigger overpay.`);
        }
      }
    } else {
      margin = {m: 0, source: "none", n: null, single_id: null, demand: null};
    }
    const exp = expectedDiff(shape, margin.m);
    const diff = g.value > 0 ? r.value / g.value - 1 : 0;
    const diffRap = g.rap > 0 ? r.rap / g.rap - 1 : 0;
    const price_edge = diff - exp, band = T.fair_band;
    const {outlook, projected_adj} = adjustments(g, r, items, tc, why);
    const edge = price_edge + outlook.adj + projected_adj;
    const label = edge < -band ? "bad for you" : edge > band ? "good for you" : "fair";
    const target = g.value * (1 + exp - outlook.adj - projected_adj);
    const toFair = label === "bad for you" ? Math.max(0, target - r.value) : 0;
    if (shape === "mixed") why.push("No benchmark for this shape: compared at equal value.");
    if (r.hard_share >= 0.25) why.push(`${(r.hard_share * 100).toFixed(0)}% of what you get is hard to trade (low demand or no value).`);
    if (g.hard_share >= 0.25) why.push(`${(g.hard_share * 100).toFixed(0)}% of what you give is hard to trade, which helps you.`);
    return {give: g, get: r, shape, diff, diff_rap: diffRap, margin, expected: exp, price_edge, outlook, projected_adj,
            edge, label, to_fair: toFair, why, margin_note: note};
  }

  root.limscreenTradeCheck = {checkTrade};
  if (typeof module !== "undefined") module.exports = {checkTrade};
})(typeof window !== "undefined" ? window : globalThis);
