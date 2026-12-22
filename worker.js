export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (!env.REM_ROOMS) {
      return new Response("Missing REM_ROOMS binding", { status: 500, headers: cors });
    }

    const id = env.REM_ROOMS.idFromName("global");
    const stub = env.REM_ROOMS.get(id);

    if (url.pathname.startsWith("/api/") || url.pathname === "/ws" || url.pathname.startsWith("/ws/")) {
      return stub.fetch(request);
    }

    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status !== 404) {
        return assetRes;
      }
      const accept = request.headers.get("Accept") || "";
      if (request.method === "GET" && accept.includes("text/html")) {
        const indexUrl = new URL("/index.html", url.origin);
        return env.ASSETS.fetch(new Request(indexUrl.toString(), request));
      }
      return assetRes;
    }

    return new Response("Missing ASSETS binding", { status: 500, headers: cors });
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

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === "/api/health") {
      this.pruneStale();
      return Response.json(
        { ok: true, do: "online", online: this.sessions.size, queue: this.queue.size, rooms: this.rooms.size },
        { headers: cors }
      );
    }

    if (url.pathname === "/api/presence") {
      this.pruneStale();
      return Response.json(
        { ok: true, online: this.sessions.size, queue: Array.from(this.queue.values()) },
        { headers: cors }
      );
    }

    if (url.pathname === "/api/session/login" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const username = String(body.username || "").trim();
      const sessionId = String(body.sessionId || "").trim();
      if (!username || !sessionId) {
        return Response.json({ ok: false, error: "INVALID_PAYLOAD" }, { status: 400, headers: cors });
      }

      const prev = this.sessions.get(username);
      if (prev && prev.ws && prev.ws.readyState === 1) {
        const meta = this.wsToUser.get(prev.ws);
        if (meta) this.wsToUser.set(prev.ws, { ...meta, isReplaced: true });
        try {
          prev.ws.send(JSON.stringify({ type: "SESSION_REPLACED", message: "Akun login di perangkat lain." }));
          prev.ws.close(4001, "SESSION_REPLACED");
        } catch {}
      }

      const activeRoomCode = prev?.roomCode || this.findUserRoom(username) || null;
      this.sessions.set(username, {
        sessionId,
        ws: null,
        roomCode: activeRoomCode,
        lastSeen: Date.now(),
      });

      this.broadcastPresence();
      return Response.json({ ok: true, activeRoomCode }, { headers: cors });
    }

    if (url.pathname === "/api/session/logout" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const username = String(body.username || "").trim();
      const sessionId = String(body.sessionId || "").trim();
      const cur = this.sessions.get(username);
      if (cur && (!sessionId || cur.sessionId === sessionId)) {
        this.queue.delete(username);
        if (cur.ws && cur.ws.readyState === 1) {
          try { cur.ws.close(1000, "LOGOUT"); } catch {}
        }
        this.sessions.delete(username);
        this.broadcastQueue();
        this.broadcastPresence();
      }
      return Response.json({ ok: true }, { headers: cors });
    }

    if (url.pathname === "/ws" || url.pathname.startsWith("/ws/")) {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected WebSocket", { status: 426, headers: cors });
      }
      const username = String(url.searchParams.get("user") || "").trim();
      const sessionId = String(url.searchParams.get("sid") || "").trim();
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.handleSocket(server, username, sessionId);
      return new Response(null, { status: 101, webSocket: client });
    }

    return Response.json({ ok: false, error: "NOT_FOUND" }, { status: 404, headers: cors });
  }

  handleSocket(ws, username, sessionId) {
    ws.accept();
    const cur = this.sessions.get(username);
    if (!username || !sessionId || !cur || cur.sessionId !== sessionId) {
      try {
        ws.send(JSON.stringify({ type: "SESSION_REPLACED" }));
        ws.close(4001, "INVALID_SESSION");
      } catch {}
      return;
    }

    if (cur.ws && cur.ws !== ws && cur.ws.readyState === 1) {
      const prevMeta = this.wsToUser.get(cur.ws);
      if (prevMeta) this.wsToUser.set(cur.ws, { ...prevMeta, isReplaced: true });
      try {
        cur.ws.send(JSON.stringify({ type: "SESSION_REPLACED" }));
        cur.ws.close(4001, "SESSION_REPLACED");
      } catch {}
    }

    const roomCode = cur.roomCode || this.findUserRoom(username) || null;
    cur.roomCode = roomCode;
    cur.ws = ws;
    cur.lastSeen = Date.now();
    this.wsToUser.set(ws, { username, sessionId, roomCode, isReplaced: false });

    if (roomCode && this.rooms.has(roomCode)) {
      const room = this.rooms.get(roomCode);
      ws.send(JSON.stringify({ type: "RESUME_MATCH", room }));
    }

    this.broadcastPresence();
    this.broadcastQueue();

    ws.addEventListener("message", (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }

      const meta = this.wsToUser.get(ws);
      const latest = this.sessions.get(username);
      if (!meta || !latest || latest.sessionId !== meta.sessionId) {
        try {
          ws.send(JSON.stringify({ type: "SESSION_REPLACED" }));
          ws.close(4001, "SESSION_REPLACED");
        } catch {}
        return;
      }

      latest.lastSeen = Date.now();

      if (msg.type === "PING") {
        ws.send(JSON.stringify({ type: "PONG", ts: Date.now() }));
      } else if (msg.type === "QUEUE_JOIN") {
        this.queue.set(username, { username, sessionId, joinedAt: Date.now() });
        this.maybeStartMatch();
        this.broadcastQueue();
      } else if (msg.type === "QUEUE_CANCEL") {
        this.queue.delete(username);
        this.broadcastQueue();
      } else if (msg.type === "ROOM_CREATE" || msg.type === "ROOM_JOIN") {
        const code = String(msg.roomCode || Math.random().toString(36).slice(2, 7)).toUpperCase();
        const room = this.rooms.get(code) || { code, players: [], started: true, state: {} };
        if (!room.players.includes(username)) room.players.push(username);
        this.rooms.set(code, room);
        latest.roomCode = code;
        this.broadcastRoom(room);
      } else if (msg.type === "GAME_ACTION") {
        const code = latest.roomCode;
        if (code && this.rooms.has(code)) {
          const room = this.rooms.get(code);
          room.state = { ...room.state, ...(msg.payload || {}), updatedAt: Date.now() };
          this.broadcastRoom(room);
        }
      } else if (msg.type === "MATCH_FINISH") {
        const code = latest.roomCode;
        if (code && this.rooms.has(code)) {
          const room = this.rooms.get(code);
          for (const p of room.players) {
            const s = this.sessions.get(p);
            if (s) s.roomCode = null;
          }
          this.rooms.delete(code);
          this.broadcastRoomToList(room.players, { type: "MATCH_FINISHED", code });
        }
      }
    });

    ws.addEventListener("close", () => {
      const meta = this.wsToUser.get(ws);
      this.wsToUser.delete(ws);
      if (!meta || meta.isReplaced) return;
      const latest = this.sessions.get(meta.username);
      if (latest && latest.ws === ws) latest.ws = null;
      this.broadcastPresence();
    });
  }

  maybeStartMatch() {
    if (this.queue.size < 4) return;
    const entries = Array.from(this.queue.values()).slice(0, 4);
    const code = "RNK" + Math.floor(1000 + Math.random() * 9000);
    const players = entries.map((e) => e.username);
    const room = { code, players, started: true, state: { turn: players[0] } };
    this.rooms.set(code, room);
    for (const p of players) {
      this.queue.delete(p);
      const s = this.sessions.get(p);
      if (s) s.roomCode = code;
    }
    this.broadcastRoom(room);
  }

  findUserRoom(username) {
    for (const [code, room] of this.rooms.entries()) {
      if (room.players.includes(username)) return code;
    }
    return null;
  }

  pruneStale() {
    const now = Date.now();
    for (const [user, s] of this.sessions.entries()) {
      if ((!s.ws || s.ws.readyState !== 1) && now - s.lastSeen > 120000 && !s.roomCode) {
        this.sessions.delete(user);
        this.queue.delete(user);
      }
    }
  }

  broadcastPresence() {
    const payload = JSON.stringify({ type: "PRESENCE", online: this.sessions.size });
    for (const s of this.sessions.values()) {
      if (s.ws && s.ws.readyState === 1) {
        try { s.ws.send(payload); } catch {}
      }
    }
  }

  broadcastQueue() {
    const players = Array.from(this.queue.values()).map((q) => q.username);
    const payload = JSON.stringify({ type: "QUEUE_UPDATE", count: players.length, players });
    for (const s of this.sessions.values()) {
      if (s.ws && s.ws.readyState === 1) {
        try { s.ws.send(payload); } catch {}
      }
    }
  }

  broadcastRoom(room) {
    this.broadcastRoomToList(room.players, { type: "ROOM_SYNC", room });
  }

  broadcastRoomToList(players, message) {
    const payload = JSON.stringify(message);
    for (const p of players) {
      const s = this.sessions.get(p);
      if (s && s.ws && s.ws.readyState === 1) {
        try { s.ws.send(payload); } catch {}
      }
    }
  }
}
