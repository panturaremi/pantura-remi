const SID_KEY = "rem_sid";
const sid = sessionStorage.getItem(SID_KEY) || (sessionStorage.setItem(SID_KEY, crypto.randomUUID()), sessionStorage.getItem(SID_KEY));
const wsUrl = `${location.protocol === "https:" ? "wss://" : "ws://"}${location.host}/ws?sid=${encodeURIComponent(sid)}`;
const listeners = new Map();
let ws = new WebSocket(wsUrl);
const queuedEmits = [];

const socket = {
  on(ev, fn) {
    if (!listeners.has(ev)) listeners.set(ev, []);
    listeners.get(ev).push(fn);
  },
  emit(ev, data) {
    const raw = JSON.stringify({ event: ev, data });
    if (ws && ws.readyState === 1) ws.send(raw);
    else queuedEmits.push(raw);
  },
};

function bindWS() {
  ws.onopen = () => {
    while (queuedEmits.length) ws.send(queuedEmits.shift());
  };
  ws.onmessage = (e) => {
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    (listeners.get(msg.event) || []).forEach((fn) => fn(msg.data));
  };
  ws.onclose = () => {
    setTimeout(() => { ws = new WebSocket(wsUrl); bindWS(); }, 1500);
  };
}
bindWS();

// Sambungkan ke event game asli Anda:
socket.on("authSuccess", ({ profile, activeRoomCode }) => {
  myProfile = profile;
  activeRoomCode = activeRoomCode;
  updateProfileBadge();
  document.getElementById("myActiveAccountBar").textContent = `Akun Aktif: ${profile.name} (${profile.userId})`;
  if (!activeRoomCode) showMenuSection("mainMenuBox");
});
socket.on("authError", (m) => showToast(m));
socket.on("roomCreated", ({ roomCode }) => { activeRoomCode = roomCode; document.getElementById("displayRoomCode").textContent = roomCode; showMenuSection("lobbyBox"); });
socket.on("roomJoined", ({ roomCode }) => { activeRoomCode = roomCode; document.getElementById("displayRoomCode").textContent = roomCode; showMenuSection("lobbyBox"); });
socket.on("lobbyUpdate", (d) => {
  document.getElementById("displayRoomCode").textContent = d.roomCode;
  document.getElementById("waitStatus").textContent = `Pemain (${d.players.length}/4)`;
  document.getElementById("playerList").innerHTML = d.players.map((p) => `<li><span>${escapeHtml(p.name)}</span><span>${p.userId === d.hostUserId ? "👑" : "Siap"}</span></li>`).join("");
  document.getElementById("startRoomBtn").style.display = d.hostUserId === myProfile?.userId ? "block" : "none";
});
socket.on("gameState", (st) => {
  currentState = st;
  activeRoomCode = st.roomCode;
  turnDeadline = st.turnDeadline || Date.now() + 20000;
  document.getElementById("menuOverlay").style.display = "none";
  document.getElementById("roomInfoBadge").textContent = `Room: ${st.roomCode}`;
  document.getElementById("turnBannerText").textContent = st.turnUserId === st.myUserId ? "🔥 Giliranmu!" : `⏳ Giliran ${st.turnName}`;
  document.getElementById("opponentsBar").innerHTML = (st.playersInfo || [])
    .filter((p) => p.userId !== st.myUserId)
    .map((p) => `<div class="opponent ${p.isTurn ? "active-turn" : ""}">${escapeHtml(p.name)}<div class="opp-cards">${p.cardCount}</div></div>`).join("");
  const top = (st.tablePile || []).slice(-1)[0];
  document.getElementById("playedArea").innerHTML = top
    ? `<div class="pile-layer"><div class="pile-row">${top.cards.map((c) => `<div class="card mini-pile ${c.suit === "♦" || c.suit === "♥" ? "red" : "black"}">${c.rank}<div class="suit-big">${c.suit}</div></div>`).join("")}</div><div class="pile-badge">${escapeHtml(top.by)}</div></div>`
    : `<span style="opacity:0.5;font-size:0.85rem;">Meja kosong</span>`;
  document.getElementById("logBox").innerHTML = (st.logs || []).slice(-8).map((l) => `<div>• ${escapeHtml(l)}</div>`).join("");
  syncHandOrderWithServer(st.myHand || []);
  renderHand();
  updateActionButtons();
});
socket.on("roomChat", appendChatLine);
socket.on("gameError", (m) => showToast(m));
socket.on("roomError", (m) => { showToast(m); goToMainMenuImmediate(); });
socket.on("forceLogout", (m) => { showToast(m); logoutAccount(); });
socket.on("rankQueueUpdate", ({ count }) => {
  document.getElementById("rankQueueText").textContent = `Slot terisi: ${Math.min(4, count)} / 4 (nama disembunyikan)`;
});
socket.on("presenceUpdate", ({ online }) => {
  const badge = document.getElementById("myProfileDisplay");
  if (badge && myProfile) badge.dataset.online = online;
});

function playSelected() {
  if (!selectedIds.size) return showToast("Pilih kartu dulu!");
  socket.emit("playCards", { cardIds: [...selectedIds] });
  selectedIds.clear();
}
function passTurn() { socket.emit("passTurn"); }
function renderHand() {
  const hand = getOrderedHand();
  document.getElementById("myHand").innerHTML = hand.map((c) => {
    const cls = ["card", c.suit === "♦" || c.suit === "♥" ? "red" : "black", selectedIds.has(c.id) ? "selected" : "", swapSourceCardId === c.id ? "swap-pick" : ""].filter(Boolean).join(" ");
    return `<div class="${cls}" onclick="handleCardClick('${c.id}')"><div>${c.rank}${c.suit}</div><div class="suit-big">${c.suit}</div><div>${c.rank}</div></div>`;
  }).join("");
}
function updateActionButtons() {
  const isTurn = currentState?.turnUserId === currentState?.myUserId;
  document.getElementById("btnPlay").disabled = !isTurn;
  document.getElementById("btnPass").disabled = !isTurn || !currentState?.lastPlay || currentState?.requireThreeDiamond;
}
