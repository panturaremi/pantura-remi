// Lapor saat keluar aplikasi, dan tampilkan hitung mundur AFK di kotak pemain.
(() => {
  let players = [], until = {}, playing = false;
  const send = (event) => {
    const ws = window.panturaWs;
    if (playing && ws instanceof WebSocket && ws.readyState === 1) ws.send(JSON.stringify({ event }));
  };
  document.addEventListener("visibilitychange", () => send(document.hidden ? "away" : "back"));

  function paint() {
    document.querySelectorAll("#tb .seat").forEach((seat, i) => {
      const left = Math.ceil(((until[players[i]?.userId] || 0) - Date.now()) / 1000);
      let node = seat.querySelector(":scope > .afk");
      if (left <= 0) return node?.remove();
      if (!node) {
        node = document.createElement("div");
        node.className = "afk";
        node.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#b91c1ccc;color:#fff;font:800 16px system-ui;border-radius:inherit;pointer-events:none";
        seat.style.position = "relative";
        seat.append(node);
      }
      if (node.textContent !== `AFK ${left} dtk`) node.textContent = `AFK ${left} dtk`;
    });
  }
  setInterval(paint, 500);

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "gameState" && data.started) { playing = true; players = data.playersInfo || []; }
    if (event === "gameEndedDelayed" || event === "serverReboot") { playing = false; until = {}; }
    if (event === "afk") {
      until = Object.fromEntries(Object.entries(data).map(([id, ms]) => [id, Date.now() + ms]));
      paint();
    }
  });
})();
