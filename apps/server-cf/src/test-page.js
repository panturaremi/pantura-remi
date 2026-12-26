// Halaman uji server v2: login, buat atau gabung room, dan pindah ke server cadangan.
export const TEST_PAGE = `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tes server v2</title>
<style>body{font-family:system-ui;background:#0b1524;color:#fff;padding:14px;max-width:480px;margin:auto}input,button{min-height:44px;border-radius:10px;border:0;padding:0 12px;margin:4px;font-size:16px}button{background:#eab308;font-weight:700}button.sel{background:#22c55e}#log{white-space:pre-wrap;font-size:13px;color:#9fb0cc}</style></head>
<body><h2>Tes server v2</h2>
<div id="auth"><input id="user" placeholder="Username"><input id="pass" type="password" placeholder="Password (min 6)"><br><button id="login">Masuk</button><button id="register">Daftar</button></div>
<div id="game" hidden><button id="solo">Main lawan 3 bot</button><br><button id="create">Buat room</button><input id="code" placeholder="Kode room" maxlength="6"><button id="join">Gabung</button><br><button id="bot">+ Bot</button><button id="start">Mulai</button><div id="info"></div><div id="hand"></div><button id="play">Lempar</button><button id="pass">Lewat</button></div>
<div id="log"></div>
<script type="module">
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
const auth = getAuth(initializeApp({ apiKey: "AIzaSyDCaE7ew6xyZQTDFlIDTiPkrN6ZUhPiQxI", authDomain: "pantura-remi.firebaseapp.com", projectId: "pantura-remi" }));
const RTDB = "https://pantura-remi-default-rtdb.asia-southeast1.firebasedatabase.app";
const $ = (id) => document.getElementById(id);
const log = (t) => { $("log").textContent = t + "\\n" + $("log").textContent.slice(0, 1500); };
const picked = new Set();
// Alamat server hanya dari daftar ini. Database cuma menyimpan namanya, supaya token tidak bisa dibelokkan.
const SERVERS = { cloudflare: location.origin };
const backup = new URLSearchParams(location.search).get("cadangan");
if (backup && backup.startsWith("https://") && new URL(backup).hostname.endsWith(".onrender.com")) SERVERS.render = new URL(backup).origin;
let ws, room, isHost = false, active = false;

async function registry(method, body) {
  const token = await auth.currentUser.getIdToken();
  const res = await fetch(RTDB + "/rooms/" + room + ".json?auth=" + token, { method, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error("Database room menolak (" + res.status + "). Cek Rules.");
  return res.json();
}
async function enter(create) {
  const name = $("user").value.trim();
  const email = name.toLowerCase().replaceAll(" ", "_") + "@pemain.panturaremi.my.id";
  try {
    if (create) { const c = await createUserWithEmailAndPassword(auth, email, $("pass").value); await updateProfile(c.user, { displayName: name }); }
    else await signInWithEmailAndPassword(auth, email, $("pass").value);
    $("auth").hidden = true; $("game").hidden = false; log("Login berhasil.");
  } catch (e) { log("Login gagal: " + e.code); }
}
$("login").onclick = () => enter(false);
$("register").onclick = () => enter(true);
const send = (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
function draw(s) {
  $("info").textContent = "Giliran: " + s.players[s.turn].name + " | " + s.players.map((p) => p.name + " " + p.cardCount).join(", ") + (s.pile.length ? " | Meja: " + s.pile[s.pile.length - 1].cards.map((c) => c.id).join(" ") : "");
  $("hand").replaceChildren(...s.myHand.map((c) => {
    const b = document.createElement("button"); b.textContent = c.id; b.className = picked.has(c.id) ? "sel" : "";
    b.onclick = () => { picked.has(c.id) ? picked.delete(c.id) : picked.add(c.id); b.className = picked.has(c.id) ? "sel" : ""; };
    return b;
  }));
}
// Server yang tercatat dicoba dulu, lalu sisanya berurutan.
async function connect(attempt, setup) {
  let saved = null;
  try { saved = await registry("GET"); } catch (e) { log(e.message); }
  const names = Object.keys(SERVERS);
  if (saved && SERVERS[saved.server]) names.sort((a, b) => (b === saved.server) - (a === saved.server));
  const name = names[attempt % names.length];
  const token = await auth.currentUser.getIdToken();
  let opened = false;
  const socket = new WebSocket(SERVERS[name].replace("http", "ws") + "/ws?room=" + room, ["auth", token]);
  ws = socket;
  socket.onopen = async () => {
    opened = true;
    send({ type: "join", mode: "custom", max: 4 });
    setup.forEach(send);
    log("Tersambung ke " + name + ", room " + room);
    if (isHost) { try { await registry("PUT", { server: name, host: auth.currentUser.uid, createdAt: { ".sv": "timestamp" } }); log("Server room tercatat."); } catch (e) { log(e.message); } }
  };
  socket.onclose = (e) => {
    log("Sambungan tertutup (" + e.code + ")");
    if (socket === ws && active && e.code !== 4001) setTimeout(() => connect(opened ? 0 : attempt + 1, []), 3000);
  };
  socket.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "lobby") { $("info").textContent = "Room " + room + ": " + m.players.map((p) => p.name).join(", "); $("hand").replaceChildren(); }
    if (m.type === "state") draw(m.state);
    if (m.type === "error") log(m.message);
    if (m.type === "moved") { log("Permainan pindah server."); socket.close(); }
    if (m.type === "ended") log("Selesai: " + m.reason);
  };
}
function open(code, host, setup) {
  active = false;
  if (ws) ws.close();
  room = code; isHost = host; active = true; picked.clear();
  connect(0, setup);
}
const newCode = () => Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, "X");
$("solo").onclick = () => open(newCode(), true, [{ type: "addBot" }, { type: "addBot" }, { type: "addBot" }, { type: "start" }]);
$("create").onclick = () => open(newCode(), true, []);
$("join").onclick = async () => {
  const code = $("code").value.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,10}$/.test(code)) return log("Isi kode room.");
  room = code;
  try { if (!(await registry("GET"))) return log("Room tidak ditemukan."); } catch (e) { return log(e.message); }
  open(code, false, []);
};
$("bot").onclick = () => send({ type: "addBot" });
$("start").onclick = () => send({ type: "start" });
$("play").onclick = () => { send({ type: "play", cards: [...picked] }); picked.clear(); };
$("pass").onclick = () => send({ type: "pass" });
</script></body></html>`;
