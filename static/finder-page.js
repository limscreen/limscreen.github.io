// Trade finder: score ads first, then look for offers while the ads are already visible.
(() => {
  const $ = (id) => document.getElementById(id);
  const user = $("tf-user"), partner = $("tf-with"), status = $("tf-status");
  const onlyTradable = $("tf-tradable");
  const finder = window.limscreenFinder;
  let search = 0;

  // Progress: which step of how many, shown as a bar with the step's name.
  function progress(step, total, label) {
    const pct = Math.round(100 * step / total);
    $("tf-progress").hidden = false;
    $("tf-bar-fill").style.width = `${Math.max(pct, 4)}%`;
    $("tf-progress").querySelector("[role=progressbar]").setAttribute("aria-valuenow", pct);
    $("tf-step").textContent = `${label} (step ${step + 1} of ${total})`;
  }
  const doneLoading = () => { $("tf-progress").hidden = true; };

  function saved(key) {
    try { return localStorage.getItem("limscreen-finder-" + key); } catch (e) { return null; }
  }

  function remember(id, other) {
    try {
      localStorage.setItem("limscreen-finder-user", id);
      localStorage.setItem("limscreen-finder-with", other);
    } catch (e) { /* storage disabled */ }
    const url = new URL(location.href);
    url.searchParams.set("user", id);
    if (other) url.searchParams.set("with", other);
    else url.searchParams.delete("with");
    history.replaceState(null, "", url);
  }

  async function read(path, fallback) {
    try {
      const res = await fetch(path);
      const data = await res.json();
      if (res.ok || data.error) return data;
    } catch (e) { /* use the same message for offline and unreadable responses */ }
    return {error: fallback};
  }

  async function inventory(id, seq) {
    const ask = () => read(`/api/finder/inventory/${id}`, "Couldn't read this inventory. Try again later.");
    const data = await ask();
    if (!data.retry || seq !== search) return data;
    await new Promise((resolve) => setTimeout(resolve, 3000));
    return seq === search ? ask() : data;
  }

  function item(id, it, incoming) {
    let flags = "";
    if (incoming) {
      flags = flagBadges(it);
      if (it.demand === 0 || it.demand === 1) flags += '<span class="badge tf-warning">Low demand</span>';
    }
    if (it.potential != null) flags += `<span class="badge" title="Best to get score, 0 to 100">Potential ${esc(it.potential)}</span>`;
    return `<div class="tf-item">
      <span class="pedestal" data-thumb="${esc(id)}" data-cls="thumb" aria-hidden="true">
        <span class="acr">${esc(it.acronym || it.name.slice(0, 2))}</span></span>
      <div><a href="/item/${esc(id)}">${esc(it.name)}</a>${flags ? `<div class="badges">${flags}</div>` : ""}</div>
    </div>`;
  }

  const received = (row) => row.get || [row.target];

  function side(key, row, items) {
    const incoming = key === "get", ids = incoming ? received(row) : row.give;
    const totals = row.check[key];
    return `<div class="tf-side">
      <div class="tf-totals"><span class="muted">${incoming ? "You get" : "You give"}</span>
        <b class="num v" title="Value">${esc(fmt(totals.value))}</b>
        <span class="num r">${esc(fmt(totals.rap))} RAP</span>
      </div>
      ${ids.map((id) => item(id, items[id], incoming)).join("")}
      ${incoming && row.get_robux > 0 ? `<span class="num num-ic">${robuxIcon()}${esc(fmt(row.get_robux))} Robux</span>` : ""}
    </div>`;
  }

  function meta(row, adsAvailable, items) {
    if (row.ts != null) {
      const asked = (row.asked || []).filter((i) => items[i]).map((i) => esc(items[i].name));
      const rate = row.rate == null ? "" : ` · ${esc(Math.round(row.rate))} trades/wk`;
      const why = row.why === "gain" ? `<span>You gain +${esc(row.gain)} potential${rate}</span>`
        : row.why === "gain-held" ? `<span>You gain +${esc(row.gain)} potential · few saved trades</span>`
        : row.why === "flat" ? `<span>Potential about the same${rate}</span>` : "";
      return `<span>Ad posted <span data-ts="${esc(row.ts)}">${esc(timeAgo(row.ts))}</span></span>
        ${asked.length ? `<span>Their ad asks for ${asked.join(", ")}${row.tags && row.tags.length ? " and more" : ""}</span>` : ""}
        ${why}`;
    }
    const gain = row.gain == null ? "" : `<span title="Best to get score of what you get minus what you give">Potential gain ${row.gain >= 0 ? "+" : ""}${esc(row.gain)}</span>`;
    const ads = !adsAvailable ? "Ad count unavailable" : !row.sellers ? "No ads offer it right now"
      : row.sellers === 1 ? "1 ad offers it now" : `${esc(fmt(row.sellers))} ads offer it now`;
    return `${gain}<span>${ads}</span>`;
  }

  function card(row, items, other, adsAvailable) {
    const {give, check} = row, get = received(row);
    const trader = row.user_id || other;
    const diff = check.get.value - check.give.value;
    const verdict = {"good for you": ["up", "Good"], "bad for you": ["down", "Bad"], fair: ["tf-fair", "Fair"]};
    const [cls, label] = verdict[check.label];
    let url = `/trade?give=${give.join(",")}&get=${get.join(",")}`;
    if (row.get_robux > 0) url += `&get_robux=${row.get_robux}`;
    return `<article class="tf-card">
      <div class="tf-head">
        ${row.longShot ? '<span class="chip tf-warning">Long shot</span>'
          : `<span class="chip ${cls}">${label}</span>`}
        <b class="num ${diff >= 0 ? "up" : "down"}">${diff >= 0 ? "+" : ""}${esc(fmt(diff))} (${esc(pct(check.diff))})</b>
        <small class="num muted">RAP ${esc(pct(check.diff_rap))}</small>
      </div>
      ${side("give", row, items)}
      ${side("get", row, items)}
      <div class="tf-meta muted">${meta(row, adsAvailable, items)}</div>
      <div class="tf-links">
        <a href="${esc(url)}">Open in Trade check</a>
        ${trader ? `<a href="https://www.roblox.com/users/${esc(trader)}/trade"
          target="_blank" rel="noopener noreferrer">Trade on Roblox</a>` : ""}
      </div>
    </article>`;
  }

  function show(section, rows, empty, items, other, adsAvailable) {
    const list = $(section + "-list");
    if (rows.length) {
      list.innerHTML = rows.map((row) => card(row, items, other, adsAvailable)).join("");
      const ids = rows.flatMap((row) => [...row.give, ...received(row)]);
      loadThumbs([...new Set(ids)]);
    } else list.textContent = empty;
    $(section).hidden = false;
  }

  function available(inv, filter) {
    if (!filter) return {copies: inv.items, omitted: 0};
    const copies = finder.tradable(inv.items, inv.holds);
    let omitted = 0;
    for (const [id, n] of Object.entries(inv.items)) omitted += n - (copies[id] || 0);
    return {copies, omitted};
  }

  function holdNote(n, other = false) {
    if (!n) return "";
    return ` ${fmt(n)} ${n === 1 ? "copy" : "copies"} on hold left out${other ? " from the other player's inventory" : ""}.`;
  }

  function summarize(mine, items) {
    let count = 0, total = 0;
    const values = [];
    for (const [id, n] of Object.entries(mine)) {
      const value = items[id].value;
      count += n;
      total += n * value;
      for (let i = 0; i < Math.min(n, 4); i++) values.push(value);
    }
    values.sort((a, b) => b - a);
    const min = Math.round(values[0] * 0.9), max = values.slice(0, 4).reduce((a, b) => a + b, 0);
    const summary = `${fmt(count)} limited${count === 1 ? "" : "s"} worth ${fmt(total)} in total.`;
    return {summary, min, max};
  }

  async function find(submitted) {
    const seq = ++search, id = user.value, other = partner.value, filter = onlyTradable.checked;
    $("tf-ads").hidden = $("tf-offers").hidden = $("tf-long").hidden = true;
    if (!/^\d+$/.test(id) || (other && !/^\d+$/.test(other))) {
      doneLoading();
      status.textContent = "Enter a Roblox user id. Use digits only for both ids.";
      return;
    }
    if (submitted) remember(id, other);
    const steps = 2 + (other ? 1 : 0);
    status.textContent = "";
    progress(0, steps, "Reading this player's items, prices, ads and Best to get (the first time after a restart, up to a minute)");
    const [inv, catalog, tc, feed, best] = await Promise.all([
      inventory(id, seq), read("/api/catalog", "Couldn't load the item list."),
      read("/api/tradecheck/data", "Couldn't load Trade check settings."),
      read("/api/ads", "Couldn't load trade ads. Try again later."),
      read("/api/best?min=0&max=1000000000000", "")  // every item's score: its potential, and the order to try targets
    ]);
    if (seq !== search) return;
    const error = inv.error || catalog.error || tc.error;
    if (error) { doneLoading(); status.textContent = error; return; }
    progress(1, steps, "Scoring trade ads and finding offers");
    const items = Object.fromEntries(catalog.items.filter((it) => it.value > 0).map((it) => [it.id, it]));
    const bestOrder = (best.rows || []).map((row) => row.id);
    for (const row of best.rows || []) {
      if (!items[row.id]) continue;
      if (row.total != null) items[row.id].potential = Math.round(row.total);
      items[row.id].trades_wk = row.per_week ?? null;
      items[row.id].trade_op = row.op ?? null;
      items[row.id].has_trades = row.has_trades === true;
    }
    const {copies, omitted} = available(inv, filter);
    const mine = Object.fromEntries(Object.entries(copies).filter(([id]) => items[id]));
    if (!Object.keys(mine).length) {
      doneLoading();
      status.textContent = omitted ? "No tracked limiteds available to trade." + holdNote(omitted)
        : "This player has no tracked limiteds, or Rolimons hasn't scanned their inventory yet.";
      return;
    }

    const {summary, min, max} = summarize(mine, items);
    const ads = feed.ads || [];
    show("tf-ads", finder.adsForYou(mine, ads, items, tc),
      feed.error || "No ad in the last 3 hours asks for these items with something fair to offer. Try again later.", items);

    status.textContent = summary + holdNote(omitted);
    const note = $("tf-offers-note");
    let targets;
    if (other) {
      progress(2, steps, "Reading the other player's items from Rolimons (can take about 20 seconds)");
      const theirs = await inventory(other, seq);
      if (seq !== search) return;
      if (theirs.error) {
        doneLoading();
        status.textContent += ` Couldn't load the other player's items. ${theirs.error}`;
        return;
      }
      const partnerItems = available(theirs, filter);
      status.textContent += holdNote(partnerItems.omitted, true);
      const theirItems = Object.fromEntries(Object.keys(partnerItems.copies).filter((i) => items[i]).map((i) => [i, items[i]]));
      targets = finder.rankTargets(theirItems, mine, 0, Infinity, bestOrder);
      note.textContent = "From the items that player has. Each offer is as close to equal value as your items allow, never under it and at most 5% over. Valued items first, then the biggest Best to get potential gain. Projected items are left out.";
    } else {
      targets = finder.rankTargets(items, mine, min, max, bestOrder);
      note.textContent = `Any limited worth ${fmt(min)} to ${fmt(max)}, the range these items can reach in a trade (1 for 1 up to 4 into 1). Each offer is as close to equal value as your items allow, never under it and at most 5% over. Valued items first, then the biggest Best to get potential gain. Projected items are left out.`;
    }
    doneLoading();
    const offers = finder.offersFor(mine, targets, items, tc, ads, 15);
    show("tf-offers", offers, "No fair offers found for these items.", items, other, !feed.error);
    const long = finder.offersFor(mine, targets, items, tc, ads, 8, {under: true}).map((o) => ({...o, longShot: true}));
    show("tf-long", long, "No long shots found for these items.", items, other, !feed.error);
  }

  $("tf-form").addEventListener("submit", (e) => {
    e.preventDefault();
    find(true);
  });

  const query = new URLSearchParams(location.search);
  user.value = query.get("user") ?? saved("user") ?? "";
  partner.value = query.get("with") ?? saved("with") ?? "";
  onlyTradable.checked = saved("tradable") !== "false";
  onlyTradable.addEventListener("change", () => {
    try { localStorage.setItem("limscreen-finder-tradable", String(onlyTradable.checked)); } catch (e) { /* storage disabled */ }
    if (user.value || search) find(false);
  });
  read("/api/me").then((me) => {
    if (search) return;
    if (!user.value) user.value = me.user_id || "";
    if (user.value) find(false);
  });
})();
