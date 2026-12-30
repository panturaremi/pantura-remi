// Hitung mundur AFK, rapikan tampilan HP, dan warna biru saat mode Edit.
(() => {
  const style = document.createElement("style");
  style.textContent = `
    .ov .box{grid-template-columns:minmax(0,1fr)}
    .ov .box .brand{flex-direction:column;align-items:center;justify-content:center;min-width:0}
    .ov .box .brand::before{display:none}
    .ov .box .brand-name{font-size:clamp(24px,9vw,40px)}
    .ov .box input,.ov .box button{min-width:0;max-width:100%}
    #tb .hand{grid-template-columns:repeat(7,minmax(0,1fr))}
    #tb .hand .c{min-width:0;width:100%;margin:0}
    #tb.editing .acts button.edit-on{background:#2563eb!important;border-color:#60a5fa!important;color:#fff!important}
    #tb.editing .hand .c{border:3px solid #2563eb!important;border-bottom-width:6px!important}
    #tb.editing .hand .hole{border-color:#60a5fa}
    #tb.editing .hand .c.sel{box-shadow:0 0 0 3px #93c5fd}`;
  document.head.append(style);

  // Tandai meja selama tombol Edit menyala.
  new MutationObserver(() => {
    const table = document.getElementById("tb");
    if (!table) return;
    const button = [...table.querySelectorAll(".acts button")].find((b) => b.textContent.trim() === "Selesai Edit");
    button?.classList.add("edit-on");
    table.classList.toggle("editing", Boolean(button));
  }).observe(document.body, { childList: true, subtree: true });

  let players = [], until = {}, playing = false;
  const send = (event) => {
    const ws = window.panturaWs;
    if (playing && ws instanceof WebSocket && ws.readyState === 1) ws.send(JSON.stringify({ event }));
  };
  document.addEventListener("visibilitychange", () => send(document.hidden ? "away" : "back"));
  // Selama layar game terlihat, beri tahu server bahwa pemain masih ada (juga setelah tersambung ulang).
  setInterval(() => { if (!document.hidden) send("back"); }, 5000);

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
