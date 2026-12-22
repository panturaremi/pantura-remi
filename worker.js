export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = (request.headers.get("Host") || url.hostname || "").toLowerCase();
    const isYukiHost = host.startsWith("yuki.") || url.pathname === "/yuki" || url.pathname.startsWith("/yuki/");

    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,Authorization",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (!env.REM_ROOMS) {
      return new Response("Missing REM_ROOMS binding", { status: 500, headers: cors });
    }

    const stub = env.REM_ROOMS.get(env.REM_ROOMS.idFromName("global"));

    if (
      url.pathname.startsWith("/api/") ||
      url.pathname === "/ws" ||
      url.pathname.startsWith("/ws/")
    ) {
      return stub.fetch(request);
    }

    if (isYukiHost && env.ASSETS) {
      const yukiReq = new Request(new URL("/yuki.html", url.origin).toString(), request);
      const res = await env.ASSETS.fetch(yukiReq);
      if (res.status !== 404) return res;
    }

    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status !== 404) return assetRes;
      const accept = request.headers.get("Accept") || "";
      if (request.method === "GET" && accept.includes("text/html")) {
        return env.ASSETS.fetch(new Request(new URL("/index.html", url.origin).toString(), request));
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
    this.sockets = new Map();
    this.wsMeta = new Map();
    this.queue = new Map();
    this.rooms = new Map();
    this.adminTokens = new Map(); // token -> { username, exp }
    this.adminAuth = null;
    this.loaded = false;
  }

  async ensureLoaded() {
    if (this.loaded) return;
    const savedSessions = (await this.state.storage.get("sessions")) || [];
    const savedRooms = (await this.state.storage.get("rooms")) || [];
    for (const [k, v] of savedSessions) this.sessions.set(k, v);
    for (const [k, v] of savedRooms) this.rooms.set(k, v);

    let auth = await this.state.storage.get("admin_auth");
    if (!auth) {
      const salt = "pantura-yuki-salt-v1";
      auth = {
        username: "admin",
        salt,
        passHash: await this.sha256(`${salt}:admin`),
      };
      await this.state.storage.put("admin_auth", auth);
    }
    this.adminAuth = auth;
    this.loaded = true;
  }

  async persist() {
    await this.state.storage.put("sessions", Array.from(this.sessions.entries()));
    await this.state.storage.put("rooms", Array.from(this.rooms.entries()));
  }

  async sha256(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  norm(name) {
    return String(name || "").trim().toLowerCase();
  }

  corsHeaders() {
    return {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,Authorization",
    };
  }

  getFirestoreBase() {
    const projectId = this.env.FIREBASE_PROJECT_ID || "pantura-remi";
    return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  }

  verifyAdmin(request) {
    const authHeader = request.headers.get("Authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) return null;
    const rec = this.adminTokens.get(token);
    if (!rec || rec.exp < Date.now()) {
      this.adminTokens.delete(token);
      return null;
    }
    return rec;
  }

  countLiveOnline() {
    let count = 0;
    for (const [key, map] of this.sockets.entries()) {
      let hasLive = false;
      for (const [sid, ws] of map.entries()) {
        const meta = this.wsMeta.get(ws);
        if (ws && ws.readyState === 1 && meta && !meta.isReplaced) {
          hasLive = true;
        } else {
          map.delete(sid);
        }
      }
      if (hasLive) count++;
      else this.sockets.delete(key);
    }
    return count;
  }

  async fetch(request) {
    await this.ensureLoaded();
    const url = new URL(request.url);
    const cors = this.corsHeaders();

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === "/api/health") {
      return Response.json(
        { ok: true, do: "online", online: this.countLiveOnline(), queue: this.queue.size, rooms: this.rooms.size },
        { headers: cors }
      );
    }

    if (url.pathname === "/api/presence") {
      return Response.json({ ok: true, online: this.countLiveOnline(), queueCount: this.queue.size }, { headers: cors });
    }

    if (url.pathname === "/api/session/login" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const username = String(body.username || "").trim();
      const userId = String(body.userId || "").trim();
      const sessionId = String(body.sessionId || "").trim();
      const key = this.norm(username);
      if (!key || !sessionId) {
        return Response.json({ ok: false, error: "INVALID_PAYLOAD" }, { status: 400, headers: cors });
      }

      const prev = this.sessions.get(key);
      const activeRoomCode = prev?.roomCode || this.findUserRoom(key) || null;
      this.kickOtherSessions(key, sessionId, "Akun login di perangkat lain.");

      this.sessions.set(key, {
        username,
        userId: userId || prev?.userId || "",
        sessionId,
        roomCode: activeRoomCode,
        lastSeen: Date.now(),
      });
      await this.persist();
      this.broadcastPresence();

      return Response.json({ ok: true, activeRoomCode }, { headers: cors });
    }

    if (url.pathname === "/api/session/logout" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const key = this.norm(body.username);
      const sessionId = String(body.sessionId || "").trim();
      const cur = this.sessions.get(key);

      if (cur && (!sessionId || cur.sessionId === sessionId)) {
        this.queue.delete(key);
        this.kickOtherSessions(key, null, "Anda telah logout.");
        this.sessions.delete(key);
        await this.persist();
        this.broadcastQueue();
        this.broadcastPresence();
      }
      return Response.json({ ok: true }, { headers: cors });
    }

    // --- ADMIN AUTH & CONFIG ---
    if (url.pathname === "/api/admin/login" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const u = String(body.username || "").trim();
      const p = String(body.password || "");
      const hash = await this.sha256(`${this.adminAuth.salt}:${p}`);
      if (u !== this.adminAuth.username || hash !== this.adminAuth.passHash) {
        return Response.json({ ok: false, error: "INVALID_ADMIN_CREDENTIALS" }, { status: 401, headers: cors });
      }
      const token = crypto.randomUUID();
      this.adminTokens.set(token, { username: u, exp: Date.now() + 1000 * 60 * 60 * 12 });
      return Response.json({ ok: true, token, username: u }, { headers: cors });
    }

    if (url.pathname === "/api/admin/change-password" && request.method === "POST") {
      const adm = this.verifyAdmin(request);
      if (!adm) return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401, headers: cors });

      const body = await request.json().catch(() => ({}));
      const currentPassword = String(body.currentPassword || "");
      const newUsername = String(body.newUsername || this.adminAuth.username).trim();
      const newPassword = String(body.newPassword || "");

      const curHash = await this.sha256(`${this.adminAuth.salt}:${currentPassword}`);
      if (curHash !== this.adminAuth.passHash) {
        return Response.json({ ok: false, error: "WRONG_CURRENT_PASSWORD" }, { status: 400, headers: cors });
      }
      if (newUsername.length < 3 || newPassword.length < 4) {
        return Response.json({ ok: false, error: "WEAK_CREDENTIALS" }, { status: 400, headers: cors });
      }

      const salt = crypto.randomUUID();
      this.adminAuth = {
        username: newUsername,
        salt,
        passHash: await this.sha256(`${salt}:${newPassword}`),
      };
      await this.state.storage.put("admin_auth", this.adminAuth);
      return Response.json({ ok: true, username: newUsername }, { headers: cors });
    }

    if (url.pathname === "/api/admin/players" && request.method === "GET") {
      const adm = this.verifyAdmin(request);
      if (!adm) return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401, headers: cors });

      const res = await fetch(`${this.getFirestoreBase()}/players?pageSize=200`);
      const data = await res.json().catch(() => ({}));
      const players = (data.documents || []).map((doc) => {
        const f = doc.fields || {};
        const username = f.username?.stringValue || "";
        const isOnline = this.sockets.has(this.norm(username));
        return {
          docId: doc.name.split("/").pop(),
          userId: f.userId?.stringValue || "",
          username,
          rankPoints: Number(f.rankPoints?.integerValue ?? 0),
          creditScore: Number(f.creditScore?.integerValue ?? 100),
          wins: Number(f.wins?.integerValue ?? 0),
          losses: Number(f.losses?.integerValue ?? 0),
          banned: Boolean(f.banned?.booleanValue ?? false),
          online: isOnline,
        };
      });
      return Response.json({ ok: true, players }, { headers: cors });
    }

    if (url.pathname.startsWith("/api/admin/players/")) {
      const adm = this.verifyAdmin(request);
      if (!adm) return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401, headers: cors });

      const docId = decodeURIComponent(url.pathname.replace("/api/admin/players/", ""));
      const docUrl = `${this.getFirestoreBase()}/players/${encodeURIComponent(docId)}`;

      if (request.method === "DELETE") {
        const delRes = await fetch(docUrl, { method: "DELETE" });
        return Response.json({ ok: delRes.ok }, { status: delRes.ok ? 200 : 400, headers: cors });
      }

      if (request.method === "PATCH") {
        const body = await request.json().catch(() => ({}));
        const curRes = await fetch(docUrl);
        if (!curRes.ok) return Response.json({ ok: false, error: "NOT_FOUND" }, { status: 404, headers: cors });
        const curDoc = await curRes.json();
        const fields = { ...(curDoc.fields || {}) };

        if (typeof body.username === "string" && body.username.trim()) {
          fields.username = { stringValue: body.username.trim() };
        }
        if (body.rankPoints !== undefined) fields.rankPoints = { integerValue: String(Number(body.rankPoints)) };
        if (body.creditScore !== undefined) fields.creditScore = { integerValue: String(Number(body.creditScore)) };
        if (body.wins !== undefined) fields.wins = { integerValue: String(Number(body.wins)) };
        if (body.losses !== undefined) fields.losses = { integerValue: String(Number(body.losses)) };
        if (body.banned !== undefined) fields.banned = { booleanValue: Boolean(body.banned) };
        if (typeof body.newPassword === "string" && body.newPassword.length >= 4) {
          const uname = (fields.username?.stringValue || "").toLowerCase();
          fields.passHash = { stringValue: await this.sha256(`${uname}:${body.newPassword}`) };
        }

        const patchRes = await fetch(docUrl, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fields }),
        });
        return Response.json({ ok: patchRes.ok }, { status: patchRes.ok ? 200 : 400, headers: cors });
      }
    }

    if (url.pathname === "/ws" || url.pathname.startsWith("/ws/")) {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected WebSocket", { status: 426, headers: cors });
      }
      const username = String(url.searchParams.get("user") || url.searchParams.get("name") || "").trim();
      const userId = String(url.searchParams.get("userId") || "").trim();
      const sessionId = String(url.searchParams.get("sid") || "").trim();
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.handleSocket(server, username, userId, sessionId);
      return new Response(null, { status: 101, webSocket: client });
    }

    return Response.json({ ok: false, error: "NOT_FOUND" }, { status: 404, headers: cors });
  }

  kickOtherSessions(key, keepSessionId, message) {
    const map = this.sockets.get(key);
    if (!map) return;
    for (const [sid, sock] of map.entries()) {
      if (keepSessionId && sid === keepSessionId) continue;
      const meta = this.wsMeta.get(sock);
      if (meta) meta.isReplaced = true;
      try {
        sock.send(JSON.stringify({ type: "SESSION_REPLACED", message }));
        sock.close(4001, "SESSION_REPLACED");
      } catch {}
      map.delete(sid);
    }
    if (map.size === 0) this.sockets.delete(key);
  }

  handleSocket(ws, username, userId, sessionId) {
    ws.accept();
    const key = this.norm(username);
    const cur = this.sessions.get(key);

    if (!key || !sessionId || !cur || cur.sessionId !== sessionId) {
      try {
        ws.send(JSON.stringify({ type: "SESSION_REPLACED", message: "Sesi tidak valid atau sudah digantikan." }));
        ws.close(4001, "SESSION_REPLACED");
      } catch {}
      return;
    }

    this.kickOtherSessions(key, sessionId, "Akun login di perangkat lain.");

    let userSockets = this.sockets.get(key);
    if (!userSockets) {
      userSockets = new Map();
      this.sockets.set(key, userSockets);
    }
    userSockets.set(sessionId, ws);
    this.wsMeta.set(ws, { key, username: cur.username, sessionId, isReplaced: false });

    cur.userId = userId || cur.userId;
    cur.lastSeen = Date.now();
    const roomCode = cur.roomCode || this.findUserRoom(key) || null;
    cur.roomCode = roomCode;

    if (roomCode && this.rooms.has(roomCode)) {
      const room = this.rooms.get(roomCode);
      this.sendSocket(ws, { type: "RESUME_MATCH", room });
      this.broadcastLobby(room);
    }

    this.broadcastPresence();
    this.broadcastQueue();

    ws.addEventListener("message", async (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }

      const meta = this.wsMeta.get(ws);
      const latest = this.sessions.get(key);
      if (!meta || meta.isReplaced || !latest || latest.sessionId !== meta.sessionId) {
        try {
          ws.send(JSON.stringify({ type: "SESSION_REPLACED", message: "Sesi sudah digantikan." }));
          ws.close(4001, "SESSION_REPLACED");
        } catch {}
        return;
      }

      latest.lastSeen = Date.now();

      if (msg.type === "PING") {
        this.sendSocket(ws, { type: "PONG", ts: Date.now() });
      } else if (msg.type === "QUEUE_JOIN") {
        this.queue.set(key, { username: latest.username, userId: latest.userId, sessionId, joinedAt: Date.now() });
        await this.maybeStartMatch();
        this.broadcastQueue();
      } else if (msg.type === "QUEUE_CANCEL") {
        this.queue.delete(key);
        this.broadcastQueue();
      } else if (msg.type === "ROOM_CREATE" || msg.type === "ROOM_JOIN") {
        const code = String(msg.roomCode || ("RM" + Math.random().toString(36).slice(2, 6))).toUpperCase();
        const room = this.rooms.get(code) || {
          code,
          hostKey: key,
          players: [],
          started: false,
          state: { turn: latest.username },
        };
        if (!room.players.some((p) => p.key === key)) {
          room.players.push({ key, name: latest.username, userId: latest.userId });
        }
        this.rooms.set(code, room);
        latest.roomCode = code;
        await this.persist();
        this.broadcastLobby(room);
        this.broadcastRoom(room);
      } else if (msg.type === "chat") {
        const code = latest.roomCode;
        const payload = {
          type: "chat",
          name: msg.name || latest.username,
          text: String(msg.text || "").slice(0, 200),
        };
        if (code && this.rooms.has(code)) {
          this.broadcastRoomToList(this.rooms.get(code).players.map((p) => p.key), payload);
        } else {
          this.broadcastAll(payload);
        }
      } else if (msg.type === "GAME_ACTION") {
        const code = latest.roomCode;
        if (code && this.rooms.has(code)) {
          const room = this.rooms.get(code);
          room.started = true;
          room.state = { ...room.state, ...(msg.payload || {}), actor: latest.username, updatedAt: Date.now() };
          await this.persist();
          this.broadcastRoom(room);
        }
      } else if (msg.type === "MATCH_FINISH") {
        const code = String(msg.roomCode || latest.roomCode || "").toUpperCase();
        if (code && this.rooms.has(code)) {
          const room = this.rooms.get(code);
          const keys = room.players.map((p) => p.key);
          for (const k of keys) {
            const s = this.sessions.get(k);
            if (s && s.roomCode === code) s.roomCode = null;
          }
          this.rooms.delete(code);
          await this.persist();
          this.broadcastRoomToList(keys, { type: "MATCH_FINISHED", code });
        } else {
          latest.roomCode = null;
          await this.persist();
        }
      }
    });

    ws.addEventListener("close", () => {
      const meta = this.wsMeta.get(ws);
      this.wsMeta.delete(ws);
      if (!meta) return;

      const map = this.sockets.get(meta.key);
      if (map && map.get(meta.sessionId) === ws) {
        map.delete(meta.sessionId);
        if (map.size === 0) this.sockets.delete(meta.key);
      }

      if (!meta.isReplaced) {
        this.queue.delete(meta.key);
        this.broadcastQueue();
        this.broadcastPresence();
      }
    });
  }

  async maybeStartMatch() {
    if (this.queue.size < 4) return;
    const entries = Array.from(this.queue.entries()).slice(0, 4);
    const code = "RNK" + Math.floor(1000 + Math.random() * 9000);
    const players = entries.map(([k, v]) => ({ key: k, name: v.username, userId: v.userId }));
    const room = { code, hostKey: players[0].key, players, started: true, state: { turn: players[0].name } };
    this.rooms.set(code, room);
    for (const p of players) {
      this.queue.delete(p.key);
      const s = this.sessions.get(p.key);
      if (s) s.roomCode = code;
    }
    await this.persist();
    this.broadcastRoom(room);
  }

  findUserRoom(key) {
    for (const [code, room] of this.rooms.entries()) {
      if (room.players.some((p) => p.key === key)) return code;
    }
    return null;
  }

  sendSocket(ws, data) {
    try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(data)); } catch {}
  }

  broadcastAll(data) {
    const payload = JSON.stringify(data);
    for (const map of this.sockets.values()) {
      for (const ws of map.values()) {
        try { if (ws.readyState === 1) ws.send(payload); } catch {}
      }
    }
  }

  broadcastPresence() {
    this.broadcastAll({ type: "PRESENCE", online: this.countLiveOnline() });
  }

  broadcastQueue() {
    const count = this.queue.size;
    for (const [key, map] of this.sockets.entries()) {
      const payload = JSON.stringify({
        type: "QUEUE_UPDATE",
        count,
        selfQueued: this.queue.has(key),
      });
      for (const ws of map.values()) {
        try { if (ws.readyState === 1) ws.send(payload); } catch {}
      }
    }
  }

  broadcastLobby(room) {
    this.broadcastRoomToList(
      room.players.map((p) => p.key),
      {
        type: "lobbyUpdate",
        roomCode: room.code,
        hostUserId: room.players.find((p) => p.key === room.hostKey)?.userId || "",
        players: room.players.map((p) => ({ name: p.name, userId: p.userId })),
      }
    );
  }

  broadcastRoom(room) {
    this.broadcastRoomToList(
      room.players.map((p) => p.key),
      { type: "ROOM_SYNC", room }
    );
  }

  broadcastRoomToList(keys, message) {
    const payload = JSON.stringify(message);
    for (const k of keys) {
      const map = this.sockets.get(k);
      if (!map) continue;
      for (const ws of map.values()) {
        try { if (ws.readyState === 1) ws.send(payload); } catch {}
      }
    }
  }
}
