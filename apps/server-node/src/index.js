// Server cadangan (Render). Memakai inti yang sama dengan Cloudflare; checkpoint dibaca dari Supabase.
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { Room } from "../../../packages/server-core/src/room.js";
import { createSupabaseStore } from "../../../packages/server-core/src/adapters/supabase-store.js";
import { verifyFirebaseToken } from "../../../packages/server-core/src/adapters/firebase-auth.js";
import { createProfiles } from "../../../packages/server-core/src/adapters/firestore-profiles.js";
import { useServiceAccount } from "../../../src/firestore-auth.js";

const env = process.env, projectId = env.FIREBASE_PROJECT_ID || "pantura-remi", name = env.SERVER_NAME || "render";
if (!env.SUPABASE_URL || !env.SUPABASE_KEY) throw new Error("SUPABASE_URL dan SUPABASE_KEY wajib di-set");
useServiceAccount(env.FIREBASE_SERVICE_ACCOUNT);
const base = createSupabaseStore({ url: env.SUPABASE_URL, key: env.SUPABASE_KEY });
const users = env.FIREBASE_SERVICE_ACCOUNT ? createProfiles({ projectId }) : null;
const store = !users ? base : {
  ...base,
  finish: async (matchId, log) => {
    try { await users.apply(matchId, log.summary, log.invalid); } catch (e) { console.error("hadiah", e); }
    await base.finish(matchId, log);
  },
};

const rooms = new Map();
function entry(id) {
  let e = rooms.get(id);
  if (e) return e;
  e = { sockets: new Map(), queue: Promise.resolve(), timer: null, room: null };
  e.run = (task) => (e.queue = e.queue.then(task).catch((err) => console.error(err)));
  e.open = async () => {
    if (e.room) return true;
    const room = new Room({ id, server: name, store, send: (to, m) => e.sockets.get(to)?.send(JSON.stringify(m)) });
    if (!(await room.load())) return false;
    e.room = room;
    return true;
  };
  e.schedule = async () => {
    clearTimeout(e.timer);
    if (!e.room) return;
    const next = await e.room.tick();
    if (next) e.timer = setTimeout(() => e.run(e.schedule), Math.max(100, next - Date.now()));
    if (e.room.moved) e.room = null;
    else if (!next && !e.sockets.size) rooms.delete(id);
  };
  rooms.set(id, e);
  return e;
}

const server = createServer((req, res) => {
  const ok = req.url === "/ping";
  res.writeHead(ok ? 200 : 404, { "Content-Type": "text/plain" });
  res.end(ok ? "ok" : "Not found");
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, handleProtocols: () => "auth" });
const reject = (socket, status) => { socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`); };

server.on("upgrade", async (req, socket, head) => {
  socket.on("error", () => {});
  try {
    const url = new URL(req.url, "http://x"), roomId = url.searchParams.get("room") || "";
    if (url.pathname !== "/ws" || !/^[A-Z0-9]{4,10}$/.test(roomId)) return reject(socket, "404 Not Found");
    const [kind, token] = String(req.headers["sec-websocket-protocol"] || "").split(",").map((s) => s.trim());
    const player = kind === "auth" ? await verifyFirebaseToken(token, projectId) : null;
    if (!player) return reject(socket, "401 Unauthorized");
    try { await users?.ensure(player.id, player.name); } catch (e) { console.error("profil", e); }
    const e = entry(roomId);
    let ready = false;
    await e.run(async () => { ready = await e.open(); });
    if (!ready) return reject(socket, "409 Conflict");

    wss.handleUpgrade(req, socket, head, (ws) => {
      e.sockets.get(player.id)?.close(4001, "replaced");
      e.sockets.set(player.id, ws);
      ws.alive = true;
      ws.on("pong", () => { ws.alive = true; });
      ws.on("error", () => {});
      ws.on("message", (data) => e.run(async () => {
        let message;
        try { message = JSON.parse(data); } catch { return; }
        if (message.type === "ping") return ws.send('{"type":"pong"}');
        if (!(await e.open())) return;
        await e.room.handle(player, message);
        await e.schedule();
      }));
      ws.on("close", () => e.run(async () => {
        if (e.sockets.get(player.id) !== ws) return;
        e.sockets.delete(player.id);
        e.room?.disconnect(player.id);
        await e.schedule();
      }));
    });
  } catch (err) {
    console.error(err);
    reject(socket, "500 Internal Server Error");
  }
});

// Putuskan sambungan yang sudah mati.
setInterval(() => {
  for (const ws of wss.clients || []) {
    if (!ws.alive) ws.terminate();
    else { ws.alive = false; ws.ping(); }
  }
}, 30000);

server.listen(env.PORT || 10000, () => console.log(`${name} siap`));
