import { Room } from "../../../packages/server-core/src/room.js";
import { createStore } from "../../../packages/server-core/src/store.js";
import { createSupabaseStore } from "../../../packages/server-core/src/adapters/supabase-store.js";
import { verifyFirebaseToken } from "../../../packages/server-core/src/adapters/firebase-auth.js";
import { TEST_PAGE } from "./test-page.js";

const supabase = (env) => (env.SUPABASE_URL && env.SUPABASE_KEY ? createSupabaseStore({ url: env.SUPABASE_URL, key: env.SUPABASE_KEY }) : null);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/ping") return new Response("ok");
    if (url.pathname === "/tes") return new Response(TEST_PAGE, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    // Cek sambungan database tanpa menampilkan data.
    if (url.pathname === "/health/db") {
      const db = supabase(env);
      if (!db) return new Response("SUPABASE_URL atau SUPABASE_KEY belum di-set", { status: 503 });
      try { await db.ping(); return new Response("database tersambung"); }
      catch (e) { console.error(e); return new Response("database gagal, lihat Logs", { status: 502 }); }
    }
    const roomId = url.searchParams.get("room") || "";
    if (url.pathname !== "/ws" || !/^[A-Z0-9]{4,10}$/.test(roomId)) return new Response("Not found", { status: 404 });
    return env.ROOMS.get(env.ROOMS.idFromName(roomId)).fetch(request);
  },
};

// Token dikirim lewat header subprotocol WebSocket, bukan di URL, supaya tidak ikut tercatat.
async function authenticate(request, env) {
  const [kind, token] = (request.headers.get("Sec-WebSocket-Protocol") || "").split(",").map((s) => s.trim());
  return kind === "auth" ? verifyFirebaseToken(token, env.FIREBASE_PROJECT_ID || "pantura-remi") : null;
}

export class MatchRoom {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env;
    this.sockets = new Map();
    this.queue = Promise.resolve();
  }

  // Semua aksi diproses berurutan.
  run(task) { return (this.queue = this.queue.then(task).catch((e) => console.error(e))); }

  async open(roomId) {
    if (this.room) return true;
    const store = supabase(this.env) || createStore(this.ctx.storage);
    const room = new Room({ id: roomId, server: "cloudflare", store, send: (id, m) => this.sockets.get(id)?.send(JSON.stringify(m)) });
    if (!(await room.load())) return false;
    this.room = room;
    await this.ctx.storage.put("roomId", roomId);
    return true;
  }

  async schedule() {
    const next = await this.room.tick();
    if (next) await this.ctx.storage.setAlarm(next);
    if (this.room.moved) this.room = null;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    const player = await authenticate(request, this.env);
    if (!player) return new Response("Unauthorized", { status: 401 });
    let ready = false;
    await this.run(async () => { ready = await this.open(url.searchParams.get("room")); });
    if (!ready) return new Response("Room aktif di server lain", { status: 409 });

    const [client, ws] = Object.values(new WebSocketPair());
    ws.accept();
    this.sockets.get(player.id)?.close(4001, "replaced");
    this.sockets.set(player.id, ws);
    ws.addEventListener("message", (event) => this.run(async () => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === "ping") return ws.send('{"type":"pong"}');
      if (!(await this.open(url.searchParams.get("room")))) return;
      await this.room.handle(player, message);
      await this.schedule();
    }));
    ws.addEventListener("close", () => this.run(async () => {
      if (this.sockets.get(player.id) !== ws) return;
      this.sockets.delete(player.id);
      this.room?.disconnect(player.id);
      if (this.room) await this.schedule();
    }));
    return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": "auth" } });
  }

  alarm() {
    return this.run(async () => {
      const roomId = await this.ctx.storage.get("roomId");
      if (roomId && (await this.open(roomId))) await this.schedule();
    });
  }
}
