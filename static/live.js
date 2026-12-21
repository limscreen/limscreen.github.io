// Top-bar status pill: Rolimons OK or blocked (with a countdown) and how fresh the saved item list is.
(() => {
  const pill = document.getElementById("status-pill");
  if (!pill) return;
  const text = pill.querySelector(".status-text");
  let blockedUntil = 0, bulkAt = null;
  const ago = (s) => s < 90 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`;
  function paint() {
    const left = blockedUntil - Date.now() / 1000;
    if (left > 0) {
      pill.dataset.state = "blocked";
      const m = Math.floor(left / 60), s = Math.floor(left % 60);
      text.textContent = `Rolimons paused ${m}:${String(s).padStart(2, "0")}`;
      pill.title = "Rolimons is rate-limiting this computer. The app uses saved data until the pause ends.";
    } else {
      pill.dataset.state = "ok";
      text.textContent = bulkAt == null ? "Rolimons OK" : `Prices ${ago(Date.now() / 1000 - bulkAt)}`;
      pill.title = window.LIMSCREEN_STATIC ? "Read-only copy. The time is how old its prices are."
        : "Rolimons is answering. The time is how old the saved item list is.";
    }
  }
  async function poll() {
    try {
      const s = await (await fetch("/api/status")).json();
      blockedUntil = Date.now() / 1000 + (s.rolimons_blocked || 0);
      bulkAt = s.bulk_age_s == null ? null : Date.now() / 1000 - s.bulk_age_s;
    } catch (e) { pill.dataset.state = "unknown"; text.textContent = "App offline?"; return; }
    paint();
  }
  poll();
  setInterval(poll, 30000);
  setInterval(paint, 1000);
})();
