// Layar menghubungkan, label menyerah VS AI, dan jeda 1 detik untuk Lewat.
(() => {
  const DELAY = 1000;
  const offline = () => window.panturaWs && !(window.panturaWs instanceof WebSocket);

  // Sudah pernah login: tutup halaman login sampai sesi tersambung lagi.
  let session = {};
  try { session = JSON.parse(localStorage.getItem("pantura_session")) || {}; } catch {}
  let cover = null;
  const uncover = () => { cover?.remove(); cover = null; };
  if (session.username) {
    cover = document.createElement("div");
    cover.style.cssText = "position:fixed;inset:0;z-index:200;display:flex;align-items:center;justify-content:center;background:#06150e;color:#ffd21a;font:800 22px system-ui";
    cover.textContent = "Menghubungkan...";
    document.body.append(cover);
    // Kalau server tidak menjawab, buka lagi halaman di bawahnya.
    setTimeout(uncover, 10000);
  }

  // VS AI tidak memotong kredit.
  new MutationObserver(() => {
    if (!offline()) return;
    for (const b of document.querySelectorAll("#tb button")) {
      if (b.textContent.includes("(-5 kredit)")) b.textContent = "Yakin? Tekan lagi";
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });

  // Lewat baru bisa 1 detik setelah giliran mulai, termasuk Auto Skip.
  let turn = "", turnAt = 0;
  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (["authSuccess", "authError", "accountBanned"].includes(event)) uncover();
    if (event !== "gameState" || !data.started) return;
    const key = `${data.turnUserId}:${data.turnDeadline}`;
    if (key !== turn) { turn = key; turnAt = Date.now(); }
    hold(window.panturaWs);
  }, true);

  function hold(ws) {
    if (!ws || ws.held) return;
    ws.held = true;
    const send = ws.send.bind(ws);
    ws.send = (text) => {
      const wait = turnAt + DELAY - Date.now();
      if (wait <= 0 || !String(text).includes('"passTurn"')) return send(text);
      const mine = turn;
      setTimeout(() => { if (turn === mine) send(text); }, wait);
    };
  }
})();
