// Trade finder: ads that want an inventory's items, and offers worth making for target items. Scores everything
// with Trade check (tradecheck.js, loaded first). Used by the app and the online copy; tested in tests/js.
// items: {id: {name, value, rap, demand, unvalued, projected, hyped, potential, trades_wk, trade_op, has_trades}}.
// mine: {id: copies}; tc: tradecheck.json.
// ads: [ad_id, ts, user_id, offer_items, offer_robux, request_items, request_tags] (worker/live.js keepAds).
(function (root) {
  const TC = () => root.limscreenTradeCheck;
  const known = (items, id) => items[id] && items[id].value > 0;
  const flagged = (it) => it.projected || it.hyped === true;
  // Over +60% for you is no market price (the overpay limit in limscreen/tradeup.py): what's offered is unvalued,
  // projected or unwanted, so its numbers overstate it.
  const MAX_GAIN = 0.60;
  // Never suggest getting this much hard-to-trade value (Trade check warns from here).
  const HARD_MAX = 0.25;
  // Gain 10 potential with enough trade backing and an ad can be 3% under the usual overpay.
  const POT_STEP = 10, POT_UNDER = 0.03;
  const SLOW_WK = 2, SLOW_MAX = 0.25, BACKED_MIN = 0.75, BACKED_OP = -0.03;
  const counts = (ids) => ids.reduce((m, i) => (m[i] = (m[i] || 0) + 1, m), {});

  function tradable(mine, holds) {
    const available = {};
    for (const [id, count] of Object.entries(mine)) {
      const left = count - (holds?.[id] || 0);
      if (left > 0) available[id] = left;
    }
    return available;
  }

  function tryCheck(body, items, tc) {
    try { return TC().checkTrade(body, items, tc); } catch (e) { return null; }
  }

  // Every way to pick 1 to 4 of these ids (positions in the list, so repeated items work).
  function subsets(ids) {
    const out = [], n = Math.min(ids.length, 8);
    for (let mask = 1; mask < 1 << n; mask++) {
      const pick = ids.slice(0, n).filter((_, j) => mask & (1 << j));
      if (pick.length <= 4) out.push(pick);
    }
    return out;
  }

  // Weight each copy's Best to get score by its value. Round only the difference between the two sides.
  function averagePotential(ids, items) {
    let total = 0, weighted = 0;
    for (const id of ids) {
      const item = items[id];
      if (item?.potential == null) return null;
      total += item.value;
      weighted += item.potential * item.value;
    }
    return total > 0 ? weighted / total : null;
  }

  function roundedGain(from, to) {
    return from == null || to == null ? null : Math.round(to - from);
  }

  function potentialGain(give, get, items) {
    return roundedGain(averagePotential(give, items), averagePotential(get, items));
  }

  const slow = (it) => it.has_trades === true && it.trades_wk != null && it.trades_wk < SLOW_WK;

  // Count every copy, including items without saved trades in the total value.
  function completedTrades(get, items, total) {
    let slowValue = 0, backedValue = 0, rate = null;
    for (const id of get) {
      const it = items[id];
      if (it.has_trades !== true || it.trades_wk == null) continue;
      if (rate == null || it.trades_wk < rate) rate = it.trades_wk;
      if (slow(it)) slowValue += it.value;
      if (it.trades_wk >= SLOW_WK && (it.trade_op == null || it.trade_op > BACKED_OP)) {
        backedValue += it.value;
      }
    }
    return {slowShare: slowValue / total, allowUnder: backedValue / total >= BACKED_MIN, rate};
  }

  // The card shows the full verdict. Use price alone for the lead since we already compare potential.
  // Within an ad and across a trader's ads, prefer more potential, then a bigger price lead, then fewer items.
  function betterAd(a, b) {
    if (!b) return true;
    const ga = a.gain ?? -Infinity, gb = b.gain ?? -Infinity;
    if (ga !== gb) return ga > gb;
    const edge = a.check.price_edge - b.check.price_edge;
    if (Math.abs(edge) > 1e-9) return edge > 0;
    return a.give.length + a.get.length < b.give.length + b.get.length;
  }

  // Give the requested items you own for some of what the trader offers. Flat trades (including missing scores)
  // still need a 1% price lead. Show the best trade per trader, newest ads first.
  function adsForYou(mine, ads, items, tc, limit = 30) {
    const best = new Map(), band = tc.cfg.fair_band;
    for (const [adId, ts, uid, offer, , req, tags] of ads || []) {
      const left = {...mine}, give = [];
      for (const i of req) if ((left[i] || 0) > 0 && known(items, i)) { give.push(i); left[i] -= 1; }
      const pool = offer.filter((i) => known(items, i) && !give.includes(i) && !flagged(items[i]));
      if (!give.length || give.length > 4 || !pool.length) continue;
      let pick = null;
      for (const get of subsets(pool)) {
        const check = tryCheck({give, get}, items, tc);
        if (!check || check.price_edge > band || check.diff > MAX_GAIN) continue;
        if (check.get.hard_share >= HARD_MAX) continue;
        const gain = potentialGain(give, get, items);
        if (gain != null && gain < -POT_STEP) continue;
        const {slowShare, allowUnder, rate} = completedTrades(get, items, check.get.value);
        if (slowShare >= SLOW_MAX) continue;
        const gaining = gain != null && gain >= POT_STEP;
        const why = !gaining ? "flat" : allowUnder ? "gain" : "gain-held";
        // Trade check can round an exact 1% lead or 3% shortfall just below the floor.
        const floor = (gaining && allowUnder ? -POT_UNDER : 0.01) - 1e-9;
        if (check.price_edge < floor) continue;
        const trade = {give, get, check, gain, why, rate};
        if (betterAd(trade, pick)) pick = trade;
      }
      if (pick && betterAd(pick, best.get(uid))) {
        best.set(uid, {ad_id: adId, ts, user_id: uid, ...pick, get_robux: 0, asked: req, tags});
      }
    }
    return [...best.values()].sort((a, b) => b.ts - a.ts || b.check.price_edge - a.check.price_edge).slice(0, limit);
  }

  // Different traders whose ads offer this item.
  function sellers(ads, id) {
    return new Set((ads || []).filter((a) => a[3].includes(Number(id))).map((a) => a[2])).size;
  }

  // The 1 to 4 of your items to offer for one target, as close to equal value as possible: never under the target's
  // value (so they don't lose) and at most OFFER_OVER above it. A long shot (under) is the other way: a bit under
  // equal value (up to LONG_SHOT_UNDER), the closest first. Break ties by giving fewer items, then weaker ones.
  const OFFER_OVER = 0.05, LONG_SHOT_UNDER = 0.08;
  function offerFor(mine, target, items, tc, under = false) {
    const tv = items[target].value, hi = under ? tv : tv * (1 + OFFER_OVER), lo = under ? tv * (1 - LONG_SHOT_UNDER) : tv;
    const units = [];
    for (const [id, n] of Object.entries(mine)) {
      const i = Number(id);
      if (i === target || !known(items, i)) continue;
      const v = items[i].value;
      if (v > hi || v < tv * 0.03) continue;
      for (let k = 0; k < Math.min(n, 2); k++) units.push([i, v]);
    }
    units.sort((a, b) => b[1] - a[1]);
    const pool = units.slice(0, 18), n = pool.length;
    let best = null;
    const consider = (idx) => {
      const sum = idx.reduce((a, j) => a + pool[j][1], 0);
      if (sum < lo || sum > hi || (under && sum >= tv)) return;
      if (best && (under ? sum < best.sum : sum > best.sum)) return;
      const sameValue = best && sum === best.sum;
      if (sameValue && idx.length > best.give.length) return;
      const give = idx.map((j) => pool[j][0]);
      const potential = averagePotential(give, items);
      const gain = roundedGain(potential, items[target].potential);
      if (gain != null && gain < -POT_STEP) return;
      if (sameValue && give.length === best.give.length && (potential ?? Infinity) >= (best.potential ?? Infinity)) return;
      best = {sum, give, potential, gain};
    };
    for (let a = 0; a < n; a++) {
      consider([a]);
      for (let b = a + 1; b < n; b++) {
        consider([a, b]);
        for (let c = b + 1; c < n; c++) {
          consider([a, b, c]);
          for (let d = c + 1; d < n; d++) consider([a, b, c, d]);
        }
      }
    }
    if (!best) return null;
    const {give, gain} = best;
    const check = tryCheck({give, get: [target]}, items, tc);
    return check && {give, check, gain};
  }

  // Offers for targets you don't own, with how many traders advertise each. Tries the targets in order, then shows
  // valued targets first and, among them, the biggest Best to get potential gain. {under: true} for long shots.
  function offersFor(mine, targets, items, tc, ads, limit = 15, {under = false} = {}) {
    const found = [];
    for (const t of targets) {
      const id = Number(t);
      if (found.length >= limit * 3) break;
      if (mine[id] || !known(items, id)) continue;
      if (flagged(items[id])) continue;
      if (slow(items[id])) continue;  // the target is the entire get side
      const o = offerFor(mine, id, items, tc, under);
      if (!o) continue;
      found.push({target: id, ...o, sellers: sellers(ads, id), order: found.length});
    }
    const g = (o) => (o.gain == null ? -Infinity : o.gain);
    return found.sort((a, b) => (items[a.target].unvalued ? 1 : 0) - (items[b.target].unvalued ? 1 : 0)
                                || g(b) - g(a) || a.order - b.order)
      .slice(0, limit).map(({order, ...o}) => o);
  }

  // Any limited worth min..max that you don't own and isn't flagged, in the order to try: valued ones first, then
  // Best to get's order (bestOrder: ids, best first), then higher demand, then higher value.
  function rankTargets(items, mine, min, max, bestOrder = []) {
    const rank = new Map(bestOrder.map((id, k) => [Number(id), k]));
    const ids = Object.keys(items).map(Number).filter((id) => {
      const it = items[id];
      return it && it.value >= min && it.value <= max && !mine[id] && !flagged(it);
    });
    const key = (id) => [items[id].unvalued ? 1 : 0, rank.has(id) ? rank.get(id) : Infinity, -(items[id].demand ?? -1), -items[id].value];
    return ids.sort((a, b) => {
      const x = key(a), y = key(b);
      for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1;
      return a - b;
    });
  }

  const api = {adsForYou, offersFor, rankTargets, sellers, potentialGain, tradable};
  root.limscreenFinder = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
