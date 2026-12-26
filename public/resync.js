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
