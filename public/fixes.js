// Layar menghubungkan, label menyerah VS AI, jeda Lewat, suara hitung mundur, dan ping.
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
    if (event === "gameEndedDelayed" || event === "serverReboot") leave();
    if (event === "pong" && sentAt) {
      myPing = Date.now() - sentAt; sentAt = 0;
      if (inMatch && !offline()) window.panturaWs.send(JSON.stringify({ event: "myPing", data: { ms: myPing } }));
      paint();
    }
    if (event === "authSuccess") myId = data.profile.userId;
    if (event === "roomPing") { pings[data.userId] = data.ms; paint(); }
    if (event !== "gameState" || !data.started) return;
    inMatch = true;
    players = data.playersInfo || [];
    if (data.preStartUntil > Date.now()) askSound();
    const key = `${data.turnUserId}:${data.turnDeadline}`;
    if (key !== turn) { turn = key; turnAt = Date.now(); }
    hold(window.panturaWs);
  }, true);

  function hold(ws) {
    if (!ws || ws.held) return;
    ws.held = true;
    const send = ws.send.bind(ws);
    ws.send = (text) => {
      if (String(text).includes('"surrenderAndLeave"')) leave();
      const wait = turnAt + DELAY - Date.now();
      if (wait <= 0 || !String(text).includes('"passTurn"')) return send(text);
      const mine = turn;
      setTimeout(() => { if (turn === mine) send(text); }, wait);
    };
  }

  // Hitung mundur yang sudah terjadwal tidak boleh berbunyi setelah keluar dari match.
  let inMatch = false, players = [], myId = "";
  const synth = window.speechSynthesis;
  if (synth) {
    const speak = synth.speak.bind(synth);
    synth.speak = (u) => { if (inMatch || !["tiga", "dua", "satu", "go"].includes(u.text)) speak(u); };
  }
  function leave() { inMatch = false; players = []; synth?.cancel(); document.getElementById("soundAsk")?.remove(); }

  // Setelah refresh, Chrome membisukan suara sampai layar disentuh.
  function askSound() {
    if (navigator.userActivation?.hasBeenActive !== false || document.getElementById("soundAsk")) return;
    const b = document.createElement("button");
    b.id = "soundAsk";
    b.textContent = "🔊 Ketuk untuk menyalakan suara";
    b.style.cssText = "position:fixed;left:16px;right:16px;bottom:45%;z-index:150;padding:14px;border-radius:14px;border:0;background:#eab308;color:#111;font-weight:800";
    b.onclick = () => b.remove();
    document.body.append(b);
    setTimeout(() => b.remove(), 8000);
  }

  // Ping: sinyal hijau, kuning, atau merah dengan angka ms di bawahnya.
  let sentAt = 0, lastSent = 0, myPing = null;
  const pings = {};
  setInterval(() => {
    const ws = window.panturaWs, now = Date.now();
    if (document.hidden || offline() || ws?.readyState !== 1 || now - lastSent < (inMatch ? 5000 : 15000)) return;
    sentAt = lastSent = now;
    ws.send(JSON.stringify({ event: "ping" }));
  }, 1000);
  function badge(host, ms, css) {
    let node = host.querySelector(":scope > .ping");
    if (ms == null) return node?.remove();
    if (!node) {
      node = document.createElement("div");
      node.className = "ping";
      node.style.cssText = "display:flex;flex-direction:column;align-items:center;font:700 10px system-ui;line-height:1.2;pointer-events:none;" + css;
      node.innerHTML = '<svg width="18" height="13" viewBox="0 0 18 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M1.5 4.5a11 11 0 0 1 15 0M4.5 8a6.5 6.5 0 0 1 9 0"/><circle cx="9" cy="11.5" r="1" fill="currentColor"/></svg><span></span>';
      host.append(node);
    }
    const color = ms < 150 ? "#22c55e" : ms < 350 ? "#eab308" : "#ef4444";
    if (node.lastChild.textContent !== `${ms} ms`) node.lastChild.textContent = `${ms} ms`;
    if (node.dataset.color !== color) node.style.color = node.dataset.color = color;
  }
  function paint() {
    badge(document.body, inMatch || offline() ? null : myPing, "position:fixed;top:calc(env(safe-area-inset-top, 0px) + 4px);right:6px;z-index:40");
    document.querySelectorAll("#tb .seat").forEach((seat, i) => {
      const p = players[i];
      if (!p) return;
      seat.style.position = "relative";
      badge(seat, offline() ? null : p.userId === myId ? myPing : pings[p.userId], "position:absolute;left:3px;top:3px");
    });
  }
  new MutationObserver(paint).observe(document.body, { childList: true, subtree: true });
})();
