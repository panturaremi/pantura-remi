// Kalau room sudah dihapus saat pemain pergi, kembalikan ke menu tanpa perlu refresh.
(() => {
  let inGame = false, mode = "", hiddenAt = 0, timer;
  const emit = (event, data) => window.dispatchEvent(new CustomEvent("pantura:ws-event", { detail: { event, data } }));

  function backToMenu() {
    inGame = false;
    emit("serverReboot", {});
    for (const node of document.querySelectorAll(".table, #tb, #customRoomOverlay")) node.classList.add("hidden");
    const note = document.createElement("div");
    note.textContent = "Room sudah ditutup karena Anda terlalu lama pergi.";
    note.style.cssText = "position:fixed;top:12px;left:12px;right:12px;z-index:95;background:#eab308;color:#111;border-radius:12px;padding:12px;text-align:center;font-weight:700";
    document.body.append(note);
    setTimeout(() => note.remove(), 5000);
  }

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "gameState" && data.started) { inGame = true; mode = data.mode; clearTimeout(timer); }
    if (event === "gameEndedDelayed" || event === "serverReboot") { inGame = false; clearTimeout(timer); }
    // Setelah tersambung lagi, server mengirim gameState kalau room masih ada.
    if (event === "authSuccess" && inGame && mode !== "vsai") {
      clearTimeout(timer);
      timer = setTimeout(backToMenu, 3000);
    }
  });

  // Sambungan lama di HP sering sudah mati tanpa ketahuan, jadi disambung ulang.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (inGame && mode !== "vsai" && hiddenAt && Date.now() - hiddenAt >= 25000) window.panturaWs?.close?.();
  });
})();

// Tab Bot Pro di leaderboard dan peringatan kredit skor.
(() => {
  const el = (tag, className = "", text = "", ...kids) => { const n = document.createElement(tag); n.className = className; n.textContent = text; n.append(...kids); return n; };
  const btn = (text, fn, className = "") => { const b = el("button", className, text); b.type = "button"; b.onclick = fn; return b; };
  let wrap = null, players = null, botButton = null;

  function addTabs() {
    const title = [...document.querySelectorAll(".pm h2")].find((h) => h.textContent.includes("Leaderboard Rank"));
    const box = title?.parentElement;
    if (!box || box.dataset.tabs || !box.querySelector(".pm-wrap")) return;
    box.dataset.tabs = "1";
    wrap = box.querySelector(".pm-wrap");
    players = wrap.firstChild;
    const mine = btn("Player", () => { mine.className = "btn-gold"; botButton.className = ""; wrap.replaceChildren(players); }, "btn-gold");
    botButton = btn("Bot Pro", () => {
      botButton.className = "btn-gold"; mine.className = "";
      wrap.replaceChildren(el("div", "", "Memuat..."));
      const ws = window.panturaWs;
      if (ws?.readyState === 1) ws.send(JSON.stringify({ event: "getBotTop" }));
    });
    const tabs = el("div", "", "", mine, botButton);
    tabs.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:6px";
    title.after(tabs);
  }
  new MutationObserver(addTabs).observe(document.body, { childList: true, subtree: true });

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "botTop" && wrap && botButton?.className === "btn-gold") {
      const row = (values, tag) => el("tr", "", "", ...values.map((v) => el(tag, "", String(v))));
      const table = el("table", "", "", row(["Bot", "Poin", "Kalahkan pemain", "Beruntun"], "th"),
        ...data.map((b) => row([b.name, b.points, `${b.wins}×`, `${b.streak} (terbaik ${b.best})`], "td")));
      wrap.replaceChildren(data.length ? table : el("div", "", "Belum ada Bot Pro."));
    }
    if (event !== "creditWarning") return;
    const layer = el("div", "pm-layer");
    layer.style.cssText = "display:block;z-index:250";
    layer.append(el("div", "pm", "", el("h2", "", "⚠️ Pelanggaran aturan"), el("div", "", data), btn("Saya mengerti", () => layer.remove(), "btn-gold")));
    document.body.append(layer);
  });
})();
