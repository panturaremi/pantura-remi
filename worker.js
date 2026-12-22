const FIREBASE_PROJECT_ID = "pantura-remi";
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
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
      if (assetRes.status !== 404) return assetRes;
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
    this.sessions = new Map();   // keyLower -> { username, userId, sessionId, roomCode, lastSeen }
    this.sockets = new Map();    // keyLower -> Map(sessionId -> ws)
    this.wsMeta = new Map();     // ws -> { key, username, sessionId, isReplaced }
    this.queue = new Map();      // keyLower -> { username, userId, sessionId, joinedAt }
    this.rooms = new Map();      // code -> { code, hostKey, players: [], started: false, state: {} }
    this.adminTokens = new Map();// token -> expiresAt
    this.adminCreds = null;      // { username, passHash }
    this.loaded = false;
  }

  async sha256(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  async ensureLoaded() {
    if (this.loaded) return;
    const savedSessions = (await this.state.storage.get("sessions")) || [];
    const savedRooms = (await this.state.storage.get("rooms")) || [];
    for (const [k, v] of savedSessions) this.sessions.set(k, v);
    for (const [k, v] of savedRooms) this.rooms.set(k, v);

    let creds = await this.state.storage.get("adminCreds");
    if (!creds) {
      creds = await this.loadAdminFromFirestore();
    }
    if (!creds) {
      creds = { username: "admin", passHash: await this.sha256("admin:admin") };
      await this.saveAdminToFirestore(creds);
    }
    this.adminCreds = creds;
    await this.state.storage.put("adminCreds", creds);
    this.loaded = true;
  }

  async loadAdminFromFirestore() {
    try {
      const res = await fetch(`${FIRESTORE_BASE}/admin_config/yuki`);
      if (!res.ok) return null;
      const doc = await res.json();
      const f = doc.fields || {};
      const username = f.username?.stringValue;
      const passHash = f.passHash?.stringValue;
      if (username && passHash) return { username, passHash };
    } catch {}
    return null;
  }

  async saveAdminToFirestore(creds) {
    try {
      await fetch(`${FIRESTORE_BASE}/admin_config/yuki`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: {
            username: { stringValue: creds.username },
            passHash: { stringValue: creds.passHash },
            updatedAt: { stringValue: new Date().toISOString() },
          },
        }),
      });
    } catch {}
  }

  async persist() {
    await this.state.storage.put("sessions", Array.from(this.sessions.entries()));
    await this.state.storage.put("rooms", Array.from(this.rooms.entries()));
  }

  norm(name) {
    return String(name || "").trim().toLowerCase();
  }

  corsHeaders() {
    return {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };
  }

  countActiveOnline() {
    let count = 0;
    for (const [key, map] of this.sockets.entries()) {
      let hasOpen = false;
      for (const ws of map.values()) {
        if (ws && ws.readyState === 1) {
          hasOpen = true;
          break;
        }
      }
      if (hasOpen && this.sessions.has(key)) count++;
    }
    return count;
  }

  verifyAdminToken(request) {
    const auth = request.headers.get("Authorization") || "";
    const token = auth.replace(/^Bearer\s+/i, "").trim();
    if (!token) return false;
    const exp = this.adminTokens.get(token);
    if (!exp || exp < Date.now()) {
      this.adminTokens.delete(token);
      return false;
    }
    return true;
  }

  async fetch(request) {
    await this.ensureLoaded();
    const url = new URL(request.url);
    const cors = this.corsHeaders();

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === "/api/health") {
      const online = this.countActiveOnline();
      return Response.json(
        { ok: true, do: "online", online, queue: this.queue.size, rooms: this.rooms.size },
        { headers: cors }
      );
    }

    if (url.pathname === "/api/presence") {
      const online = this.countActiveOnline();
      return Response.json({ ok: true, online, queueCount: this.queue.size }, { headers: cors });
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

    // --- ADMIN YUKI API ---
    if (url.pathname === "/api/admin/login" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const u = String(body.username || "").trim();
      const p = String(body.password || "");
      const hash = await this.sha256(`${u.toLowerCase()}:${p}`);
      const ok =
        u.toLowerCase() === this.adminCreds.username.toLowerCase() &&
        (hash === this.adminCreds.passHash || (u === "admin" && p === "admin" && this.adminCreds.username === "admin"));
      if (!ok) {
        return Response.json({ ok: false, error: "INVALID_ADMIN_CREDENTIALS" }, { status: 401, headers: cors });
      }
      const token = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      this.adminTokens.set(token, Date.now() + 1000 * 60 * 60 * 12);
      return Response.json({ ok: true, token, adminUsername: this.adminCreds.username }, { headers: cors });
    }

    if (url.pathname === "/api/admin/credentials" && request.method === "POST") {
      if (!this.verifyAdminToken(request)) {
        return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401, headers: cors });
      }
      const body = await request.json().catch(() => ({}));
      const newUser = String(body.username || "").trim();
      const newPass = String(body.password || "");
      if (newUser.length < 3 || newPass.length < 4) {
        return Response.json({ ok: false, error: "MIN_LENGTH" }, { status: 400, headers: cors });
      }
      const creds = { username: newUser, passHash: await this.sha256(`${newUser.toLowerCase()}:${newPass}`) };
      this.adminCreds = creds;
      await this.state.storage.put("adminCreds", creds);
      await this.saveAdminToFirestore(creds);
      return Response.json({ ok: true, adminUsername: creds.username }, { headers: cors });
    }

    if (url.pathname === "/api/admin/players" && request.method === "GET") {
      if (!this.verifyAdminToken(request)) {
        return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401, headers: cors });
      }
      const res = await fetch(`${FIRESTORE_BASE}/players?pageSize=200`);
      const data = await res.json();
      const players = (data.documents || []).map((doc) => {
        const f = doc.fields || {};
        const userId = f.userId?.stringValue || doc.name.split("/").pop();
        const username = f.username?.stringValue || "";
        return {
          userId,
          username,
          rankPoints: Number(f.rankPoints?.integerValue ?? 0),
          creditScore: Number(f.creditScore?.integerValue ?? 100),
          wins: Number(f.wins?.integerValue ?? 0),
          losses: Number(f.losses?.integerValue ?? 0),
          online: this.isUserOnline(this.norm(username)),
        };
      });
      return Response.json({ ok: true, players }, { headers: cors });
    }

    if (url.pathname === "/api/admin/players/update" && request.method === "POST") {
      if (!this.verifyAdminToken(request)) {
        return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401, headers: cors });
      }
      const body = await request.json().catch(() => ({}));
      const userId = String(body.userId || "").trim();
      if (!userId) return Response.json({ ok: false, error: "MISSING_USER_ID" }, { status: 400, headers: cors });

      const fields = {
        username: { stringValue: String(body.username || "") },
        rankPoints: { integerValue: String(Number(body.rankPoints ?? 0)) },
        creditScore: { integerValue: String(Number(body.creditScore ?? 100)) },
        wins: { integerValue: String(Number(body.wins ?? 0)) },
        losses: { integerValue: String(Number(body.losses ?? 0)) },
      };
      const mask = ["username", "rankPoints", "creditScore", "wins", "losses"];

      if (body.newPassword && String(body.newPassword).length >= 4) {
        const uLower = String(body.username || "").trim().toLowerCase();
        fields.passHash = { stringValue: await this.sha256(`${uLower}:${String(body.newPassword)}`) };
        mask.push("passHash");
      }

      const query = mask.map((m) => `updateMask.fieldPaths=${encodeURIComponent(m)}`).join("&");
      const res = await fetch(`${FIRESTORE_BASE}/players/${encodeURIComponent(userId)}?${query}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields }),
      });
      return Response.json({ ok: res.ok }, { status: res.ok ? 200 : 500, headers: cors });
    }

    if (url.pathname === "/api/admin/players/delete" && request.method === "POST") {
      if (!this.verifyAdminToken(request)) {
        return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401, headers: cors });
      }
      const body = await request.json().catch(() => ({}));
      const userId = String(body.userId || "").trim();
      const username = String(body.username || "").trim();
      if (!userId) return Response.json({ ok: false, error: "MISSING_USER_ID" }, { status: 400, headers: cors });

      await fetch(`${FIRESTORE_BASE}/players/${encodeURIComponent(userId)}`, { method: "DELETE" });
      const key = this.norm(username);
      if (key) {
        this.queue.delete(key);
        this.kickOtherSessions(key, null, "Akun dihapus oleh admin.");
        this.sessions.delete(key);
        await this.persist();
        this.broadcastQueue();
        this.broadcastPresence();
      }
      return Response.json({ ok: true }, { headers: cors });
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

  isUserOnline(key) {
    const map = this.sockets.get(key);
    if (!map) return false;
    for (const ws of map.values()) {
      if (ws && ws.readyState === 1) return true;
    }
    return false;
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
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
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

      if (msg.type === "QUEUE_JOIN") {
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
        const payload = { type: "chat", name: msg.name || latest.username, text: String(msg.text || "").slice(0, 200) };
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

    ws.addEventListener("close", async () => {
      const meta = this.wsMeta.get(ws);
      this.wsMeta.delete(ws);
      if (!meta) return;
      const map = this.sockets.get(meta.key);
      if (map && map.get(meta.sessionId) === ws) {
        map.delete(meta.sessionId);
        if (map.size === 0) this.sockets.delete(meta.key);
      }
      // Keluar web => langsung dihitung offline & keluar dari antrean
      if (!meta.isReplaced && !this.isUserOnline(meta.key)) {
        this.queue.delete(meta.key);
        const curSession = this.sessions.get(meta.key);
        if (curSession && !curSession.roomCode) {
          this.sessions.delete(meta.key);
          await this.persist();
        }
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
    try {
      if (ws && ws.readyState === 1) ws.send(JSON.stringify(data));
    } catch {}
  }

  broadcastAll(data) {
    const payload = JSON.stringify(data);
    for (const map of this.sockets.values()) {
      for (const ws of map.values()) {
        try { if (ws && ws.readyState === 1) ws.send(payload); } catch {}
      }
    }
  }

  broadcastPresence() {
    this.broadcastAll({ type: "PRESENCE", online: this.countActiveOnline() });
  }

  broadcastQueue() {
    const count = this.queue.size;
    this.broadcastAll({ type: "QUEUE_UPDATE", count });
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
    this.broadcastRoomToList(room.players.map((p) => p.key), { type: "ROOM_SYNC", room });
  }

  broadcastRoomToList(keys, message) {
    const payload = JSON.stringify(message);
    for (const k of keys) {
      const map = this.sockets.get(k);
      if (!map) continue;
      for (const ws of map.values()) {
        try { if (ws && ws.readyState === 1) ws.send(payload); } catch {}
      }
    }
  }
}
