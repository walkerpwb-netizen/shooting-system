(() => {
  let pending = false;
  let returning = false;
  let remainingAtSync = null;
  let syncedAt = 0;
  const panel = document.getElementById("countdown-panel");
  const counter = document.getElementById("countdown");
  const message = document.getElementById("status");

  function renderCountdown() {
    if (remainingAtSync === null || returning) return;
    // Use elapsed monotonic time: a wrong or changed device clock cannot reset the timer.
    const seconds = Math.max(0, Math.ceil((remainingAtSync - (performance.now() - syncedAt)) / 1000));
    counter.textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
    if (seconds === 0) {
      message.textContent = "Przywracamy dostęp do serwisu…";
      void check();
    }
  }

  async function check() {
    if (pending || returning || document.visibilityState === "hidden") return;
    pending = true;
    const requestedAt = performance.now();
    try {
      const response = await fetch("/maintenance/status", {
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return;
      const status = await response.json();
      if (status.restricted === 0) {
        returning = true;
        // An API POST may have produced this document. Always navigate with GET.
        if (window.location.pathname.startsWith("/api/")) window.location.replace("/");
        else window.location.replace(window.location.href);
        return;
      }
      if (Number.isFinite(status.expires_at) && status.expires_at > 0 && Number.isFinite(status.server_time)) {
        syncedAt = performance.now();
        remainingAtSync = status.expires_at * 1000 - status.server_time * 1000 - (syncedAt - requestedAt) / 2;
        panel.hidden = false;
        document.getElementById("end-time").textContent = `Powrót o ${new Date(status.expires_at * 1000).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit", timeZoneName: "short" })}`;
        message.textContent = "Możemy zakończyć prace wcześniej. Aplikacja wróci automatycznie.";
        renderCountdown();
      }
    } catch {
      // Keep the maintenance screen during restarts or a temporary network outage.
    } finally {
      pending = false;
    }
  }

  document.getElementById("retry").addEventListener("click", check);
  document.addEventListener("visibilitychange", check);
  window.addEventListener("online", check);
  window.addEventListener("pageshow", check);
  window.setInterval(check, 10000);
  window.setInterval(renderCountdown, 1000);
  void check();
})();
