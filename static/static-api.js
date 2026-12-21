// Online copy only (limscreen/site_export.py loads this): answers the pages' /api/ requests from the saved
// files under /data/, so the same page scripts work without the app. Nothing here contacts Rolimons.
(() => {
  const S = window.LIMSCREEN_STATIC || {};
  const realFetch = window.fetch.bind(window);
  const READ_ONLY = "This is a read-only copy, so it can't download anything new.";
  const reply = (obj, status = 200) =>
    new Response(JSON.stringify(obj), {status, headers: {"Content-Type": "application/json"}});
  const memo = new Map();
  // fresh = files that change every update (asked again each time, so an open page picks up a new copy)
  function file(path, fresh) {
    const url = `/data/${path}?v=${fresh ? Math.floor(Date.now() / 60000) : encodeURIComponent(S.exported || "")}`;
    if (!fresh && memo.has(url)) return memo.get(url);
    const p = realFetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
    if (!fresh) { memo.set(url, p); p.catch(() => memo.delete(url)); }
    return p;
  }
  // ---- live data from the limscreen-live job (worker/live.js) ----
  const LIVE = (S.live || "").replace(/\/$/, "");
  const LIVE_ERROR = {error: "The live job can't be reached right now."};
  const DEMAND = {"-1": "None", 0: "Terrible", 1: "Low", 2: "Normal", 3: "High", 4: "Amazing"};
  const TREND = {"-1": "None", 0: "Lowering", 1: "Unstable", 2: "Stable", 3: "Raising", 4: "Fluctuating"};
  const liveMemo = new Map();
  function live(path, maxAgeMs = 60000, timeoutMs = 5000) {
    if (!LIVE) return Promise.resolve(null);
    const hit = liveMemo.get(path);
    if (hit && Date.now() - hit.t < maxAgeMs) return hit.p;
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
    const p = realFetch(LIVE + path, {signal: ctl.signal}).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .finally(() => clearTimeout(timer));
    liveMemo.set(path, {t: Date.now(), p});
    p.then((data) => {
      if ((!data || data.retry) && liveMemo.get(path)?.p === p) liveMemo.delete(path);
    });
    return p;
  }
  async function catalogLive() {
    const [cat, lp] = await Promise.all([file("catalog.json"), live("/live/prices")]);
    if (!lp || !lp.items) return cat;
    const today = lp.today && Object.keys(lp.today).length ? lp.today : null;
    const items = cat.items.map((r) => {
      const c = lp.items[r.id];
      if (!c) return r;
      const [rap, value, demand, trend, proj, hyped, unv] = c;
      return {...r, rap, value, demand, trend, projected: !!proj, hyped: !!hyped, unvalued: !!unv,
              demand_label: DEMAND[demand] ?? "?", trend_label: TREND[trend] ?? "?",
              rap_vs_value: value > 0 && !unv ? rap / value - 1 : null,
              rap_today: today ? (today[r.id] ?? null) : r.rap_today};
    });
    return {...cat, items, live_ts: lp.ts};
  }
  const tradeKey = (t) => `${t.ts}|${[t.a, t.b].map((s) => s.map((i) => i.id).sort().join(",")).sort().join("|")}`;
  function mergeBy(a, b, key, sort, cap) {
    const seen = new Set(), out = [];
    for (const x of [...a, ...b]) { const k = key(x); if (!seen.has(k)) { seen.add(k); out.push(x); } }
    return out.sort(sort).slice(0, cap);
  }
  // Best to get with the live job's overpay for items the copy has no (or older) trades for; ranked once per update
  let bestMerged = null;
  async function bestLive() {
    const [all, lv, tc] = await Promise.all([file("best.json"), live("/live/overpay", 300000), file("tradecheck.json")]);
    if (!lv || !lv.items) return all;
    if (!bestMerged || bestMerged.ts !== lv.ts) {
      bestMerged = {ts: lv.ts, all: window.limscreenBest.withLiveOverpay(all, lv, tc.cfg.market_margin)};
    }
    return bestMerged.all;
  }
  async function marketLive() {
    const [st, lv] = await Promise.all([file("market.json", true), live("/live/market")]);
    if (!lv) return st;
    const mv = lv.movers && lv.movers.snapshots >= 2 && (lv.movers.up.length || lv.movers.down.length) ? lv.movers : st.movers;
    return {...st, movers: mv,
            values: mergeBy(lv.values || [], st.values || [], (v) => `${v.id}|${v.old}|${v.new}`, (x, y) => y.ts - x.ts, 40),
            trades: mergeBy(lv.trades || [], st.trades || [], tradeKey, (x, y) => y.ts - x.ts, 30)};
  }

  // An item page's trades, read live by the job from RoUtility (an hour at most old) and judged here as the app
  // does; while RoUtility is busy, the job's own totals, unless the copy has the item's trades saved.
  async function itemLive(doc, id) {
    const tu = window.limscreenTradeup;
    if (!LIVE || !tu || !doc || doc.error) return doc;
    const [page, tc] = await Promise.all([live(`/live/trades/${id}`, 3600000, 15000), file("tradecheck.json")]);
    if (!page || !tc.tradeup) return doc;
    const opts = {flags: doc.flags || [], bids: (doc.tradeup && doc.tradeup.bids) || null, T: tc.tradeup};
    if (Array.isArray(page.trades)) return {...doc, tradeup: tu.tradeupFrom(page, id, opts)};
    if (page.totals && !(doc.tradeup && doc.tradeup.trades)) return {...doc, tradeup: tu.tradeupFromTotals(page.totals, opts)};
    return doc;
  }

  const pick = (obj, ids) => Object.fromEntries(ids.filter((i) => i in obj).map((i) => [i, obj[i]]));
  const idsOf = (url) => (url.searchParams.get("ids") || "").split(",").filter((x) => /^\d+$/.test(x));

  async function tradeCheck(init) {
    let body;
    try { body = JSON.parse(init.body || "{}"); } catch (e) { return reply({error: "Bad request."}, 400); }
    const [cat, tc] = await Promise.all([catalogLive(), file("tradecheck.json")]);
    const items = Object.fromEntries(cat.items.map((r) => [r.id, r]));
    try {
      return reply(window.limscreenTradeCheck.checkTrade(body, items, tc));
    } catch (e) {
      return reply({error: e.message}, 400);
    }
  }

  async function route(url, init) {
    const p = url.pathname, post = (init.method || "GET").toUpperCase() === "POST";
    try {
      if (p === "/api/tradecheck" && post) return await tradeCheck(init);
      if (p === "/api/market/refresh-trades") return reply({skipped: true, next_in: 600});
      if (p === "/api/me") return reply({user_id: null});
      const inv = p.match(/^\/api\/finder\/inventory\/(\d+)$/);
      if (inv) return reply((await live(`/live/inventory/${inv[1]}`, 600000, 15000)) || LIVE_ERROR);
      if (p === "/api/ads") return reply((await live("/live/ads", 120000)) || LIVE_ERROR);
      if (p === "/api/tradecheck/data") return reply(await file("tradecheck.json"));
      if (post || p.startsWith("/api/jobs/") || p.startsWith("/api/inventory")) return reply({error: READ_ONLY}, 403);
      if (p === "/api/catalog") return reply(await catalogLive());
      if (p === "/api/market" || p === "/api/market/trades") return reply(await marketLive());
      if (p === "/api/recap") return reply((await live("/live/recap", 300000)) || LIVE_ERROR);
      if (p === "/api/picks") return reply(await file("picks.json"));
      if (p === "/api/usd") return reply(await file("usd.json"));
      if (p === "/api/thumbs") return reply(pick(await file("thumbs.json"), idsOf(url)));
      if (p === "/api/sparks") {
        const [st, lv] = await Promise.all([file("sparks.json"), live("/live/sparks", 600000)]);
        const ids = idsOf(url), out = pick(st, ids);
        for (const i of ids) if (lv && lv[i] && lv[i].length >= 8) out[i] = lv[i];  // a month of our own daily RAP wins
        return reply(out);
      }
      if (p === "/api/status") {
        const ls = await live("/live/status", 20000);
        if (ls && ls.bulk_ts) {
          return reply({rolimons_blocked: ls.blocked_s || 0, bulk_age_s: Date.now() / 1000 - ls.bulk_ts, live: true});
        }
        const s = await file("status.json", true);
        return reply({rolimons_blocked: 0, bulk_age_s: s.bulk_ts ? Date.now() / 1000 - s.bulk_ts : null,
                      exported: s.exported});
      }
      if (p === "/api/best") {
        const q = url.searchParams;
        const f = {min: q.get("min") || 0, max: q.get("max"), demand: q.get("demand") || "", valued: q.get("valued") === "1"};
        return reply({...window.limscreenBest.bestReport(await bestLive(), f), job: null});
      }
      const m = p.match(/^\/api\/item\/(\d+)$/);
      if (m) {
        let doc;
        try { doc = await file(`item/${m[1]}.json`); } catch (e) {
          return reply({error: "This read-only copy only has details for items with a saved Rolimons page. " +
                               "Values, RAP and demand above are current as of the last update."}, 404);
        }
        return reply(await itemLive(doc, m[1]));
      }
    } catch (e) {
      return reply({error: "Couldn't load this part of the copy. Try reloading the page."}, 503);
    }
    return reply({error: "Not in the read-only copy."}, 404);
  }

  window.fetch = (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    if (url.origin === location.origin && url.pathname.startsWith("/api/")) return route(url, init);
    return realFetch(input, init);
  };

  // A newer copy was published since this page was saved by the browser (Pages lets browsers keep pages for
  // 10 minutes): reload once, which asks for the page again. sessionStorage stops a reload loop; the key is per
  // page, since every page the browser kept is stale on its own.
  async function checkNewer() {
    try {
      const st = await file("status.json", true);
      const key = "limscreen-reloaded-for:" + location.pathname;
      if (st.exported && S.exported && st.exported > S.exported && sessionStorage.getItem(key) !== st.exported) {
        sessionStorage.setItem(key, st.exported);
        location.reload();
      }
    } catch (e) { /* offline: keep the page */ }
  }
  checkNewer();
  setInterval(checkNewer, 5 * 60000);

  // Item pages: the big Value and RAP numbers come from the export; show today's live ones instead.
  const art = document.getElementById("item");
  if (art && LIVE) {
    live("/live/prices").then((lp) => {
      const c = lp && lp.items && lp.items[art.dataset.item];
      if (!c) return;
      setTimeout(() => {  // after the page's own count-up
        const v = art.querySelector("b.v[data-count]"), r = art.querySelector("b.r[data-count]");
        if (v && !c[6]) { v.dataset.count = c[1]; v.textContent = c[1].toLocaleString("en-US"); }
        if (r) { r.dataset.count = c[0]; r.textContent = c[0].toLocaleString("en-US"); }
      }, 900);
    });
  }

  // The top search box went to the app's /go; here it is answered from the item list.
  document.addEventListener("submit", async (e) => {
    const form = e.target.closest("form.search");
    if (!form) return;
    e.preventDefault();
    const q = String(new FormData(form).get("q") || "").trim();
    if (!q) return;
    let to = `/catalog/?q=${encodeURIComponent(q)}`;
    try {
      const items = (await file("catalog.json")).items, ql = q.toLowerCase();
      const one = (xs) => (xs.length === 1 ? xs[0] : null);
      const hit = (/^\d+$/.test(q) && items.find((r) => String(r.id) === q)) ||
        one(items.filter((r) => r.acronym && r.acronym.toLowerCase() === ql)) ||
        one(items.filter((r) => r.name.toLowerCase() === ql)) ||
        one(items.filter((r) => r.name.toLowerCase().includes(ql)));
      if (hit) to = `/item/${hit.id}/`;
    } catch (err) { /* fall back to the catalog search */ }
    location.href = to;
  });
})();
