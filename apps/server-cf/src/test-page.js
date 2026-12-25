// Halaman uji server v2: login Firebase, main lawan 3 bot, dan pindah ke server cadangan.
export const TEST_PAGE = `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tes server v2</title>
<style>body{font-family:system-ui;background:#0b1524;color:#fff;padding:14px;max-width:480px;margin:auto}input,button{min-height:44px;border-radius:10px;border:0;padding:0 12px;margin:4px;font-size:16px}button{background:#eab308;font-weight:700}button.sel{background:#22c55e}#log{white-space:pre-wrap;font-size:13px;color:#9fb0cc}</style></head>
<body><h2>Tes server v2</h2>
<div id="auth"><input id="user" placeholder="Username"><input id="pass" type="password" placeholder="Password (min 6)"><br><button id="login">Masuk</button><button id="register">Daftar</button></div>
<div id="game" hidden><button id="solo">Main lawan 3 bot</button><div id="info"></div><div id="hand"></div><button id="play">Lempar</button><button id="pass">Lewat</button></div>
<div id="log"></div>
<script type="module">
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
const auth = getAuth(initializeApp({ apiKey: "AIzaSyDCaE7ew6xyZQTDFlIDTiPkrN6ZUhPiQxI", authDomain: "pantura-remi.firebaseapp.com", projectId: "pantura-remi" }));
const $ = (id) => document.getElementById(id);
const log = (t) => { $("log").textContent = t + "\\n" + $("log").textContent.slice(0, 1500); };
const picked = new Set();
const backup = new URLSearchParams(location.search).get("cadangan");
const servers = [location.origin].concat(backup && backup.startsWith("https://") ? [new URL(backup).origin] : []);
let ws, room, playing = false;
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
  const turn = s.players[s.turn];
  $("info").textContent = "Giliran: " + turn.name + " | " + s.players.map((p) => p.name + " " + p.cardCount).join(", ") + (s.pile.length ? " | Meja: " + s.pile[s.pile.length - 1].cards.map((c) => c.id).join(" ") : "");
  $("hand").replaceChildren(...s.myHand.map((c) => {
    const b = document.createElement("button"); b.textContent = c.id; b.className = picked.has(c.id) ? "sel" : "";
    b.onclick = () => { picked.has(c.id) ? picked.delete(c.id) : picked.add(c.id); b.className = picked.has(c.id) ? "sel" : ""; };
    return b;
  }));
}
// Urutan coba: server utama dulu, lalu cadangan. Room-nya sama.
async function connect(index, fresh) {
  const token = await auth.currentUser.getIdToken();
  const server = servers[index % servers.length];
  let opened = false;
  ws = new WebSocket(server.replace("http", "ws") + "/ws?room=" + room, ["auth", token]);
  ws.onopen = () => {
    opened = true;
    send({ type: "join", mode: "custom", max: 4 });
    if (fresh) { for (let i = 0; i < 3; i++) send({ type: "addBot" }); send({ type: "start" }); playing = true; }
    log("Tersambung ke " + new URL(server).host + ", room " + room);
  };
  ws.onclose = (e) => {
    log("Sambungan tertutup (" + e.code + ")");
    if (playing && e.code !== 4001) setTimeout(() => connect(opened ? 0 : index + 1, false), 3000);
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "state") draw(m.state);
    if (m.type === "error") log(m.message);
    if (m.type === "moved") { log("Permainan pindah server."); ws.close(); }
    if (m.type === "ended") { playing = false; log("Selesai: " + m.reason); }
  };
}
$("solo").onclick = () => {
  playing = false;
  if (ws) ws.close();
  room = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, "X");
  connect(0, true);
};
$("play").onclick = () => { send({ type: "play", cards: [...picked] }); picked.clear(); };
$("pass").onclick = () => send({ type: "pass" });
</script></body></html>`;
