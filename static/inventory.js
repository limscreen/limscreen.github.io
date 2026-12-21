// Inventory: owned items, weak ones, even-value trade ideas.
const $ = (id) => document.getElementById(id);

function render(r) {
  if (r.error) { $("inv-out").innerHTML = `<p class="error">${esc(r.error)}</p>`; return; }
  const items = r.items.map((it) => `<tr><td><span data-thumb="${it.id}" data-cls="thumb"></span></td>
    <td><a href="/item/${it.id}">${esc(it.name)}</a>${it.whatif ? ' <span class="badge">what-if</span>' : ""}</td>
    <td class="n">${it.copies}</td><td class="n v">${fmt(it.value)}</td><td class="n r">${fmt(it.rap)}</td>
    <td class="n">${it.score == null ? "-" : Math.round(it.score)}</td>
    <td>${it.weak ? '<span class="badge proj">weak</span>' : ""}</td><td class="muted">${esc(it.why.join(", ").replaceAll("_", " "))}</td></tr>`).join("");
  const side = (xs) => xs.map((x) => `<a href="/item/${x.id}">${esc(x.name)}</a>`).join(" + ");
  const sugg = r.suggestions.map((s) => `<tr><td>${side(s.give)}</td><td>${side(s.get)}</td>
    <td class="n v">${fmt(s.give_value)}</td><td class="n v">${fmt(s.get_value)}</td>
    <td>${s.diff > 0 ? `you add ${fmt(s.diff)}` : s.diff < 0 ? `they add ${fmt(-s.diff)}` : "even"}</td>
    <td class="n up">+${Math.round(s.gain)}</td></tr>`).join("");
  const notes = [];
  if (r.ignored) notes.push(`${r.ignored} item${r.ignored > 1 ? "s are" : " is"} not a tracked limited and ${r.ignored > 1 ? "were" : "was"} left out.`);
  if (r.skipped && r.skipped.length) notes.push(`${r.skipped.length} item${r.skipped.length > 1 ? "s" : ""} couldn't be loaded and ${r.skipped.length > 1 ? "are" : "is"} missing below and from trade ideas: ` +
    r.skipped.slice(0, 8).map((s) => `${esc(s.name)} (${esc(s.reason)})`).join(", ") + (r.skipped.length > 8 ? ", ..." : "") +
    ". Rolimons may be rate-limiting; try again later.");
  $("inv-out").innerHTML = (notes.length ? `<div class="panel"><p class="error" style="margin:0">${notes.join("<br>")}</p></div>` : "") +
    `<div class="panel"><h2>Your items (${r.items.length})</h2>
      <p class="muted">Scored with the ${esc(r.preset.replaceAll("_", " "))} strategy. Weak means a low score or a warning.</p>
      <table class="data"><thead><tr><th></th><th>Item</th><th>Copies</th><th>Value</th><th>RAP</th><th>Score</th><th></th><th>Why</th></tr></thead><tbody>${items}</tbody></table></div>
    <div class="panel"><h2>Trade ideas</h2>
      <p class="muted">Values within ${Math.round(r.tolerance * 100)}% of each other, swapping into higher-scoring items.</p>
      ${sugg ? `<table class="data"><thead><tr><th>You give</th><th>You get</th><th>Give value</th><th>Get value</th><th>Difference</th><th>Score gain</th></tr></thead><tbody>${sugg}</tbody></table>`
             : `<p class="empty">No even-value trades found. Tick "offer any of my items" to widen the search.</p>`}</div>`;
  loadThumbs(r.items.map((it) => it.id));
}

$("inv-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const user = $("inv-user").value.trim();
  const body = {with: $("inv-with").value.split(",").map((s) => s.trim()).filter(Boolean), give: $("inv-all").checked ? "all" : "weak"};
  const job = await (await fetch(`/api/inventory/${user}`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)})).json();
  $("inv-job").hidden = false;
  $("inv-out").innerHTML = "";
  for (;;) {
    const j = await (await fetch(`/api/jobs/${job.id}`)).json();
    $("inv-msg").textContent = j.message;
    $("inv-bar").style.width = Math.max(5, Math.round(j.progress * 100)) + "%";
    if (j.status !== "running") {
      $("inv-job").hidden = true;
      if (j.status === "done") render(j.result);
      else $("inv-out").innerHTML = `<p class="error">Stopped: ${esc(j.message)}</p>`;
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
});
