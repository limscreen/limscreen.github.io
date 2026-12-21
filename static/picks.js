// Picks: latest screen results per strategy, and a background re-run.
const $ = (id) => document.getElementById(id);
const HELP = {undervalued: "RAP has sat above value: a value raise may follow.",
  stable_climber: "Steady RAP growth with healthy sales.", dip_buy: "RAP dipped below its usual level while demand held.",
  trade_demand: "More traders asking for it than offering it."};
let DATA = null, TAB = null;

function show() {
  const names = Object.keys(DATA.strategies);
  $("pk-date").textContent = DATA.date ? `From the screen on ${DATA.date}` : "";
  if (!names.length) {
    $("pk-tabs").innerHTML = "";
    $("pk-list").innerHTML = `<p class="empty" style="grid-column:1/-1">No screen results yet. Run a new screen to find picks.</p>`;
    return;
  }
  TAB = TAB && names.includes(TAB) ? TAB : names[0];
  $("pk-tabs").innerHTML = names.map((n) => `<button type="button" role="tab" data-tab="${n}" aria-pressed="${n === TAB}">${esc(n.replaceAll("_", " "))} (${DATA.strategies[n].length})</button>`).join("");
  const rows = DATA.strategies[TAB];
  $("pk-list").innerHTML = `<p class="muted" style="grid-column:1/-1;margin:0">${esc(HELP[TAB] || "")}</p>` + (rows.length ? rows.map((it) => `
    <a class="card" href="/item/${it.id}"><span class="score-chip">${Math.round(it.score)}</span>
      <span class="pedestal" data-thumb="${it.id}"><span class="acr">${esc(it.acronym || it.name.slice(0, 2))}</span></span>
      <span class="name">${esc(it.name)}</span>
      <dl class="kv"><dt>Value</dt><dd class="v">${it.unvalued ? "-" : short(it.value)}</dd><dt>RAP</dt><dd class="r">${short(it.rap)}</dd></dl>
      <span class="badges">${pips(it.demand, it.demand_label)}${trendBadge(it.trend)}${it.flags.length ? `<span class="badge hype" title="${esc(it.flags.join(", "))}">${it.flags.length} warning${it.flags.length > 1 ? "s" : ""}</span>` : ""}</span>
    </a>`).join("") : `<p class="empty" style="grid-column:1/-1">Nothing passed this strategy's filters.</p>`);
  loadThumbs(rows.map((it) => it.id));
}

async function load() {
  DATA = await (await fetch("/api/picks")).json();
  show();
  if (DATA.job) watch(DATA.job.id);
}

async function watch(id) {
  $("pk-job").hidden = false;
  $("pk-refresh").disabled = true;
  for (;;) {
    const j = await (await fetch(`/api/jobs/${id}`)).json();
    $("pk-msg").textContent = j.message;
    $("pk-bar").style.width = Math.max(5, Math.round(j.progress * 100)) + "%";
    if (j.status !== "running") {
      $("pk-refresh").disabled = false;
      if (j.status === "done") { $("pk-job").hidden = true; await load(); }
      else $("pk-msg").innerHTML = `<span class="error">The screen stopped: ${esc(j.message)}</span>`;
      return;
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
}

$("pk-tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) { TAB = b.dataset.tab; show(); } });
$("pk-refresh").addEventListener("click", async () => watch((await (await fetch("/api/picks/refresh", {method: "POST"})).json()).id));
load();
