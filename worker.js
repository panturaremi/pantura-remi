export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const id = env.REM_ROOMS.idFromName("global");
    const stub = env.REM_ROOMS.get(id);

    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws")) {
      return stub.fetch(request);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Pantura Remi DO Worker OK");
  },
};

export class RemRoomDO {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = new Map();
    this.wsToUser = new Map();
    this.queue = new Map();
    this.rooms = new Map();
  }

  async fetch(request) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    if (url.pathname === "/api/session/login" && request.method === "POST") {
      const { username, sessionId } = await request.json();
      const prev = this.sessions.get(username);
      if (prev && prev.ws && prev.ws.readyState === 1) {
        this.wsToUser.set(prev.ws, { ...this.wsToUser.get(prev.ws), isReplaced: true });
        prev.ws.send(JSON.stringify({ type: "SESSION_REPLACED", message: "Akun login di perangkat lain." }));
        prev.ws.close(4001, "SESSION_REPLACED");
      }
      const activeRoomCode = prev?.roomCode || this.findUserRoom(username) || null;
      this.sessions.set(username, {
        sessionId,
        ws: prev?.ws || null,
        roomCode: activeRoomCode,
        lastSeen: Date.now(),
      });
      this.broadcastPresence();
      return Response.json({ ok: true, activeRoomCode }, { headers: cors });
    }

    if (url.pathname === "/api/session/logout" && request.method === "POST") {
      const { username, sessionId } = await request.json();
      const cur = this.sessions.get(username);
      if (cur && cur.sessionId === sessionId) {
        this.queue.delete(username);
        this.sessions.delete(username);
        this.broadcastQueue();
        this.broadcastPresence();
      }
      return Response.json({ ok: true }, { headers: cors });
    }

    if (url.pathname === "/api/presence") {
      this.pruneStale();
      return Response.json({ online: this.sessions.size, queue: Array.from(this.queue.values()) }, { headers: cors });
    }

    if (url.pathname === "/ws") {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected WebSocket", { status: 426 });
      }
      const username = url.searchParams.get("user") || "";
      const sessionId = url.searchParams.get("sid") || "";
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.handleSocket(server, username, sessionId);
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response("Not found", { status: 404, headers: cors });
  }

  handleSocket(ws, username, sessionId) {
    ws.accept();
    const cur = this.sessions.get(username);
    if (!cur || cur.sessionId !== sessionId) {
      ws.send(JSON.stringify({ type: "SESSION_REPLACED" }));
