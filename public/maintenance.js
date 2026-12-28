// Server atau database mati: keluarkan pemain dan tutup halaman dengan layar maintenance.
(() => {
  let down = false, fails = 0, timer;
  const cover = document.createElement("div");
  cover.style.cssText = "display:none;position:fixed;inset:0;z-index:100000;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;background:#06150e;color:#fff;font:600 16px system-ui";
  const line = (tag, text, css = "") => Object.assign(document.createElement(tag), { textContent: text, style: css });
  cover.append(line("div", "🛠️", "font-size:64px"), line("h2", "Server sedang maintenance!!!", "margin:0;color:#ffd21a"),
    line("div", "Semua permainan dihentikan. Halaman ini kembali sendiri setelah server normal."));
  // Jalan ke Mode Cadangan selagi server utama mati.
  const backup = line("button", "🛟 Main di Mode Cadangan", "padding:12px 18px;border:0;border-radius:12px;background:#eab308;color:#0b1524;font-weight:800");
  backup.onclick = () => {
    const open = [...document.querySelectorAll("button")].find((b) => b !== backup && b.textContent.includes("Mode Cadangan"));
    if (open) { cover.style.display = "none"; open.click(); }
  };
  cover.append(backup);
  document.body.append(cover);

  function shut() {
    if (down) return;
    down = true;
    cover.style.display = "flex";
    // Permainan VS AI di HP juga dihentikan.
    const ws = window.panturaWs;
    if (ws && !(ws instanceof WebSocket)) ws.send(JSON.stringify({ event: "surrenderAndLeave" }));
    document.getElementById("tb")?.classList.add("hidden");
    window.speechSynthesis?.cancel();
    schedule(15000);
  }

  const request = (url, options) => {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 9000);
    return fetch(url, { cache: "no-store", signal: stop.signal, ...options });
  };

  async function check() {
    // Internet HP putus bukan berarti server mati.
    if (document.hidden || navigator.onLine === false) return schedule(15000);
    try {
      const res = await request("/api/health");
      if (!res.ok) throw new Error(res.status);
      if ((await res.json()).ok === false) return down ? schedule(15000) : shut();
      if (down) return location.reload();
      fails = 0;
    } catch {
      // Pastikan internetnya memang tersambung sebelum menyalahkan server.
      try { await request("https://www.gstatic.com/generate_204", { mode: "no-cors" }); fails++; } catch {}
      if (fails >= 2) shut();
      if (down) return schedule(15000);
    }
    // Saat tersambung cukup dicek tiap 2 menit supaya kuota Worker hemat.
    schedule(fails || window.panturaWs?.readyState !== 1 ? 15000 : 120000);
  }
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(check, ms); }

  window.addEventListener("pantura:ws-event", (e) => {
    if (e.detail.event === "maintenance") shut();
  });
  check();
})();
