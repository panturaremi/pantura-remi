const SUITS = ["♦", "♣", "♥", "♠"];
const RANKS = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2"];
const BUILD_VER = "2026.12.23-social-geo-tiers-v16";
const OFFLINE_ROOM_TIMEOUT_MS = 60000;
const OTP_TTL_MS = 10 * 60 * 1000;
const SECURITY_ALERT_COOLDOWN_MS = 15 * 60 * 1000;
const DEFAULT_OTP_FROM = "otp@panturaremi.my.id";
const DEFAULT_SECURITY_FROM = "security@panturaremi.my.id";

const RANK_TIERS = [
  { name: "Beginner", min: 0, col: 0, row: 0 },
  { name: "Triwajik", min: 100, col: 1, row: 0 },
  { name: "Fiveting", min: 250, col: 2, row: 0 },
  { name: "Sevenlop", min: 450, col: 0, row: 1 },
  { name: "Tenwaru", min: 700, col: 1, row: 1 },
  { name: "Jack Remi", min: 1000, col: 2, row: 1 },
  { name: "Queen Remi", min: 1400, col: 0, row: 2 },
  { name: "King Remi", min: 1900, col: 1, row: 2 },
  { name: "Ace Remi", min: 2500, col: 2, row: 2 },
];

function getRankTierInfo(pts) {
  const n = Math.max(0, Number(pts || 0));
  let cur = RANK_TIERS[0];
  let next = null;
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (n >= RANK_TIERS[i].min) {
      cur = RANK_TIERS[i];
      next = RANK_TIERS[i + 1] || null;
    }
  }
  return { name: cur.name, col: cur.col, row: cur.row, min: cur.min, nextName: next?.name || null, nextMin: next?.min ?? null, remainingToNext: next ? Math.max(0, next.min - n) : 0, remainingToAce: Math.max(0, 2500 - n), tiers: RANK_TIERS };
}

function firestoreBase(env) {
  const projectId = env?.FIREBASE_PROJECT_ID || "pantura-remi";
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      "Content-Security-Policy": "default-src 'self' 'unsafe-inline' 'unsafe-eval' wss: https:; img-src 'self' data: https:;",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (url.pathname === "/api/version") return Response.json({ ok: true, version: BUILD_VER, tiers: RANK_TIERS }, { headers: { ...cors, "Cache-Control": "no-store" } });
    if (!env.REM_ROOMS) return new Response("Missing REM_ROOMS binding", { status: 500, headers: cors });

    const stub = env.REM_ROOMS.get(env.REM_ROOMS.idFromName("global-v2"));
    if (url.pathname.startsWith("/api/") || url.pathname === "/ws" || url.pathname.startsWith("/ws/")) {
      const headers = new Headers(request.headers);
      headers.set("X-Client-IP", request.headers.get("CF-Connecting-IP") || "0.0.0.0");
      headers.set("X-Geo-Country", request.headers.get("CF-IPCountry") || "ID");
      headers.set("X-Geo-Region", request.headers.get("CF-Region") || "");
      headers.set("X-Geo-City", request.headers.get("CF-IPCity") || "");
      if (env?.RESEND_API_KEY) headers.set("X-Resend-Key", String(env.RESEND_API_KEY));
      if (env?.OTP_FROM_EMAIL) headers.set("X-Otp-From", String(env.OTP_FROM_EMAIL));
      if (env?.SECURITY_FROM_EMAIL) headers.set("X-Security-From", String(env.SECURITY_FROM_EMAIL));
      if (env?.SECURITY_SIGN_SECRET) headers.set("X-Security-Secret", String(env.SECURITY_SIGN_SECRET));
      return stub.fetch(new Request(request, { headers }));
    }
    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status !== 404) {
        const h = new Headers(assetRes.headers);
        h.set("Cache-Control", "no-store, no-cache, must-revalidate");
        Object.entries(cors).forEach(([k, v]) => h.set(k, v));
        return new Response(assetRes.body, { status: assetRes.status, headers: h });
      }
    }
    return new Response("Not Found", { status: 404, headers: cors });
  },
};

export class RemRoomDO {
  constructor(state, env) {
    this.state = state; this.env = env;
    this.sessions = new Map(); this.sockets = new Map(); this.wsMeta = new Map();
    this.rankQueue = new Map();
    this.classicQueues = { 2: new Map(), 3: new Map(), 4: new Map() };
    this.rooms = new Map(); this.otpStore = new Map();
    this.remoteLogoutTokens = new Map(); this.securityAlertCooldowns = new Map();
    this.friendRequests = new Map(); // toUserId -> Map(fromUserId, { fromUserId, fromName, at })
    this.friendships = new Map();    // userId -> Set/Array(friendUserId)
    this.locations = new Map();      // userId -> { country, province, regency, district, village, source }
    this.bans = new Map(); this.regRate = new Map();
    this.loaded = false; this.playersCache = null; this.playersCacheAt = 0;
  }

  norm(v) { return String(v || "").trim().toLowerCase(); }
  corsHeaders() { return { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization" }; }
  async sha256(text) { const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)); return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
  invalidatePlayersCache() { this.playersCache = null; this.playersCacheAt = 0; }
  escapeHtml(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  removeFromAllQueues(key) {
    this.rankQueue.delete(key);
    for (const q of Object.values(this.classicQueues)) q.delete(key);
  }

  async ensureLoaded() {
    if (this.loaded) return;
    for (const [k, v] of (await this.state.storage.get("sessions")) || []) this.sessions.set(k, v);
    for (const [k, v] of (await this.state.storage.get("rooms")) || []) this.rooms.set(k, v);
    for (const [k, v] of (await this.state.storage.get("otpStore")) || []) this.otpStore.set(k, v);
    for (const [k, v] of (await this.state.storage.get("remoteLogoutTokens")) || []) this.remoteLogoutTokens.set(k, v);
    for (const [k, v] of (await this.state.storage.get("securityAlertCooldowns")) || []) this.securityAlertCooldowns.set(k, v);
    for (const [k, v] of (await this.state.storage.get("friendRequests")) || []) this.friendRequests.set(k, new Map(Object.entries(v || {})));
    for (const [k, v] of (await this.state.storage.get("friendships")) || []) this.friendships.set(k, Array.isArray(v) ? v : []);
    for (const [k, v] of (await this.state.storage.get("locations")) || []) this.locations.set(k, v);
    for (const [k, v] of (await this.state.storage.get("bans")) || []) this.bans.set(k, v);
    for (const [k, v] of (await this.state.storage.get("regRate")) || []) this.regRate.set(k, v);
    this.loaded = true;
  }

  async persist() {
    const reqObj = {};
    for (const [k, m] of this.friendRequests.entries()) reqObj[k] = Object.fromEntries(m.entries());
    await this.state.storage.put("sessions", Array.from(this.sessions.entries()));
    await this.state.storage.put("rooms", Array.from(this.rooms.entries()));
    await this.state.storage.put("otpStore", Array.from(this.otpStore.entries()));
    await this.state.storage.put("remoteLogoutTokens", Array.from(this.remoteLogoutTokens.entries()));
    await this.state.storage.put("securityAlertCooldowns", Array.from(this.securityAlertCooldowns.entries()));
    await this.state.storage.put("friendRequests", Object.entries(reqObj));
    await this.state.storage.put("friendships", Array.from(this.friendships.entries()));
    await this.state.storage.put("locations", Array.from(this.locations.entries()));
    await this.state.storage.put("bans", Array.from(this.bans.entries()));
    await this.state.storage.put("regRate", Array.from(this.regRate.entries()));
    await this.scheduleNextAlarm();
  }

  async scheduleNextAlarm() {
    let nextTs = null;
    for (const room of this.rooms.values()) {
      if (room.started && room.preStartUntil && Date.now() < room.preStartUntil) nextTs = nextTs === null ? room.preStartUntil : Math.min(nextTs, room.preStartUntil);
      if (room.started && room.turnDeadline) nextTs = nextTs === null ? room.turnDeadline : Math.min(nextTs, room.turnDeadline);
      if (room.disconnectDeadlines) for (const ts of Object.values(room.disconnectDeadlines)) nextTs = nextTs === null ? ts : Math.min(nextTs, ts);
    }
    if (nextTs !== null) await this.state.storage.setAlarm(Math.max(Date.now() + 300, nextTs));
  }

  async alarm() { await this.ensureLoaded(); await this.tickRooms(); await this.persist(); }

  async tickRooms() {
    const now = Date.now();
    for (const [code, room] of Array.from(this.rooms.entries())) {
      if (room.disconnectDeadlines) {
        for (const [dcKey, deadline] of Object.entries(room.disconnectDeadlines)) {
          if (!this.isUserOnline(dcKey) && now >= deadline) {
            delete room.disconnectDeadlines[dcKey];
            if (room.started) { await this.abortMatchPenalty(room, dcKey, "offline >1 menit"); break; }
            this.evictPlayerFromRooms(dcKey, false);
          }
        }
        if (!this.rooms.has(code)) continue;
      }
      if (!room.started) continue;
      if (room.preStartUntil && now < room.preStartUntil) continue;
      if (room.preStartUntil && now >= room.preStartUntil) { room.preStartUntil = 0; room.turnDeadline = now + 15000; this.broadcastRoomState(room); }
      if (room.turnDeadline && now >= room.turnDeadline) {
        const active = room.players[room.turnIdx];
        if (!active) continue;
        const isRemTurn = !!(room.remActive && room.remHolderKey === active.key);
        if (room.lastPlay && !room.requireThreeDiamond && !isRemTurn) await this.applyPass(room, active);
        else {
          const hand = room.hands[active.key] || [];
          const picked = room.requireThreeDiamond ? [hand.find((c) => c.id === "3♦") || hand[0]].filter(Boolean) : [hand[0]].filter(Boolean);
          if (picked.length) await this.applyPlay(room, active, picked);
        }
      }
    }
  }

  async fsGetPlayers(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && this.playersCache && now - this.playersCacheAt < 2000) return this.playersCache;
    const res = await fetch(`${firestoreBase(this.env)}/players?pageSize=200`);
    const data = await res.json().catch(() => ({}));
    const list = (data.documents || []).map((doc) => {
      const docId = doc.name.split("/").pop();
      const f = doc.fields || {};
      const rankPoints = Number(f.rankPoints?.integerValue ?? 0);
      const userId = f.userId?.stringValue || docId;
      const loc = this.locations.get(userId) || { country: "Indonesia", province: "", regency: "", district: "", village: "", source: "network" };
      return { docId, userId, username: f.username?.stringValue || "", email: f.email?.stringValue || "", passHash: f.passHash?.stringValue || "", rankPoints, tierInfo: getRankTierInfo(rankPoints), creditScore: Number(f.creditScore?.integerValue ?? 100), wins: Number(f.wins?.integerValue ?? 0), losses: Number(f.losses?.integerValue ?? 0), location: loc };
    });
    this.playersCache = list; this.playersCacheAt = now; return list;
  }

  async fsCreatePlayer(p) {
    const res = await fetch(`${firestoreBase(this.env)}/players?documentId=${encodeURIComponent(p.userId)}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields: { userId: { stringValue: p.userId }, username: { stringValue: p.username }, email: { stringValue: p.email || "" }, passHash: { stringValue: p.passHash }, rankPoints: { integerValue: String(p.rankPoints) }, creditScore: { integerValue: String(p.creditScore) }, wins: { integerValue: String(p.wins) }, losses: { integerValue: String(p.losses) } } }),
    });
    if (res.ok) this.invalidatePlayersCache();
    return res.ok;
  }

  async fsPatchPlayer(docId, fields, mask) {
    const q = mask.map((m) => `updateMask.fieldPaths=${encodeURIComponent(m)}`).join("&");
    const res = await fetch(`${firestoreBase(this.env)}/players/${encodeURIComponent(docId)}?${q}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fields }) });
    if (res.ok) this.invalidatePlayersCache();
    return res.ok;
  }

  isUserOnline(key) {
    const s = this.sessions.get(key); if (!s || s.isOffline) return false;
    const map = this.sockets.get(key); if (!map) return false;
    for (const ws of map.values()) if (ws && ws.readyState === 1) return true;
    return false;
  }
  countActiveOnline() { let n = 0; for (const key of this.sessions.keys()) if (this.isUserOnline(key)) n++; return n; }

  async sendOtpEmail(toEmail, label, otpCode, overrideKey = "", overrideFrom = "") {
    const apiKey = overrideKey || this.env?.RESEND_API_KEY;
    if (!apiKey) return { ok: false, error: "RESEND_API_KEY belum di-set di Worker." };
    const fromAddr = overrideFrom || this.env?.OTP_FROM_EMAIL || DEFAULT_OTP_FROM;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ from: `Rem 13 Kartu <${fromAddr}>`, to: [toEmail], subject: "Kode OTP Rem 13 Kartu", html: `<p>Halo <b>${this.escapeHtml(label)}</b>,</p><p>Kode OTP (10 menit): <b>${this.escapeHtml(otpCode)}</b></p>` }),
    });
    if (!res.ok) return { ok: false, error: `Gagal kirim OTP (${res.status}).` };
    return { ok: true };
  }

  async sendAttemptAlertEmail(acc, clientIp, logoutUrl, overrideKey = "", overrideSecFrom = "") {
    const apiKey = overrideKey || this.env?.RESEND_API_KEY;
    if (!apiKey || !acc?.email) return { ok: false };
    const fromAddr = overrideSecFrom || this.env?.SECURITY_FROM_EMAIL || DEFAULT_SECURITY_FROM;
    const safeUrl = this.escapeHtml(logoutUrl);
    const html = `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;"><h2>Peringatan Keamanan Akun</h2><p>Ada percobaan masuk ke akun anda (IP: <b>${this.escapeHtml(clientIp)}</b>).</p><p>Nama Akun: <b>${this.escapeHtml(acc.username)}</b><br/>ID Akun: <b>${this.escapeHtml(acc.userId)}</b></p><p style="margin:20px 0;"><a href="${safeUrl}" style="display:inline-block;padding:12px 20px;background:#dc2626;color:#fff;text-decoration:none;border-radius:8px;font-weight:700;">Logout Akun dari Semua Perangkat</a></p><div style="height:64px;"></div><p style="font-size:12px;color:#475569;">Alternatif jika tombol tidak berfungsi:<br/><a href="${safeUrl}">${safeUrl}</a></p></div>`;
    const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ from: `Keamanan Rem 13 Kartu <${fromAddr}>`, to: [acc.email], subject: `Peringatan Login: ${acc.username} (${acc.userId})`, html }) });
    return { ok: res.ok };
  }

  async createRemoteLogoutLink(origin, acc, secretSeed) {
    const key = this.norm(acc.username);
    const token = crypto.randomUUID().replace(/-/g, "") + Math.random().toString(36).slice(2, 10);
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
    const sig = await this.sha256(`${token}:${key}:${acc.userId}:${expiresAt}:${secretSeed}`);
    this.remoteLogoutTokens.set(token, { key, userId: String(acc.userId), expiresAt, sig, used: false });
    await this.persist();
    return `${origin}/api/security/logout-all?token=${encodeURIComponent(token)}&sig=${encodeURIComponent(sig)}`;
  }

  async forceLogoutAllDevices(key, reason = "REMOTE_LOGOUT") {
    this.removeFromAllQueues(key);
    this.evictPlayerFromRooms(key, false);
    const map = this.sockets.get(key);
    if (map) {
      for (const [sid, sock] of Array.from(map.entries())) {
        const meta = this.wsMeta.get(sock); if (meta) meta.isReplaced = true;
        this.sendSocket(sock, { event: "forceLogout", data: reason });
        try { sock.close(4002, reason); } catch {}
        map.delete(sid);
      }
      this.sockets.delete(key);
    }
    this.sessions.delete(key);
    await this.persist(); this.broadcastQueue(); this.broadcastPresence();
  }

  evictPlayerFromRooms(key, keepFinishedRoom = false) {
    for (const [code, room] of Array.from(this.rooms.entries())) {
      if (keepFinishedRoom && room.finished && !room.started && room.mode === "classic") {
        room.playAgainVotes = (room.playAgainVotes || []).filter((k) => k !== key);
        const votedNames = room.players.filter((p) => room.playAgainVotes.includes(p.key)).map((p) => p.name);
        for (const p of room.players) this.emitToUser(p.key, "playAgainUpdate", { votesCount: room.playAgainVotes.length, totalPlayers: room.players.length, votedNames });
        continue;
      }
      const before = room.players.length;
      room.players = room.players.filter((p) => p.key !== key);
      if (room.hands?.[key]) delete room.hands[key];
      if (room.disconnectDeadlines?.[key]) delete room.disconnectDeadlines[key];
      if (room.playAgainVotes) room.playAgainVotes = room.playAgainVotes.filter((k) => k !== key);
      if (room.players.length === 0) this.rooms.delete(code);
      else if (before !== room.players.length && !room.started) this.broadcastLobby(room);
    }
    const s = this.sessions.get(key); if (s) s.roomCode = null;
  }

  kickOtherSessions(key, keepSid, message) {
    const map = this.sockets.get(key); if (!map) return;
    for (const [sid, sock] of map.entries()) {
      if (keepSid && sid === keepSid) continue;
      const meta = this.wsMeta.get(sock); if (meta) meta.isReplaced = true;
      this.sendSocket(sock, { event: "forceLogout", data: message });
      try { sock.close(4001, "SESSION_REPLACED"); } catch {}
      map.delete(sid);
    }
    if (map.size === 0) this.sockets.delete(key);
  }

  sendSocket(ws, payload) { try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(payload)); } catch {} }
  emitToUser(key, event, data) { for (const ws of (this.sockets.get(key)?.values() || [])) this.sendSocket(ws, { event, data }); }
  emitToAll(event, data) { for (const map of this.sockets.values()) for (const ws of map.values()) this.sendSocket(ws, { event, data }); }

  broadcastQueue() {
    const payload = { rank: this.rankQueue.size, classic2: this.classicQueues[2].size, classic3: this.classicQueues[3].size, classic4: this.classicQueues[4].size };
    this.emitToAll("rankQueueUpdate", payload);
    for (const [k, v] of this.rankQueue.entries()) this.emitToUser(k, "queueProgress", { mode: "rank", current: this.rankQueue.size, target: 4 });
    for (const sz of [2, 3, 4]) for (const k of this.classicQueues[sz].keys()) this.emitToUser(k, "queueProgress", { mode: "classic", size: sz, current: this.classicQueues[sz].size, target: sz });
  }

  broadcastPresence() { this.emitToAll("presenceUpdate", { online: this.countActiveOnline() }); }
  broadcastLobby(room) {
    const payload = { roomCode: room.code, mode: room.mode, maxPlayers: room.maxPlayers || 4, hostUserId: room.players[0]?.userId || "", players: room.players.map((p) => ({ userId: p.userId, name: p.name })) };
    for (const p of room.players) this.emitToUser(p.key, "lobbyUpdate", payload);
  }

  buildDeck() { const deck = []; for (let r = 0; r < RANKS.length; r++) for (let s = 0; s < SUITS.length; s++) deck.push({ id: `${RANKS[r]}${SUITS[s]}`, rank: RANKS[r], suit: SUITS[s], power: r * 4 + s }); for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; } return deck; }
  dealWithRareRem4(players) { const deck = this.buildDeck(); const hands = {}; players.forEach((p) => { hands[p.key] = deck.splice(0, 13).sort((a, b) => a.power - b.power); }); return hands; }

  classifyCombo(cards) {
    if (!cards.length) return null;
    const sorted = [...cards].sort((a, b) => a.power - b.power);
    if (sorted.length === 1) return { type: "SINGLE", len: 1, top: sorted[0].power, suit: sorted[0].suit, rank: sorted[0].rank, cards: sorted };
    if (sorted.length === 2 && sorted[0].rank === sorted[1].rank) return { type: "PAIR", len: 2, top: sorted[1].power, cards: sorted };
    if (sorted.length === 3 && sorted[0].rank === sorted[1].rank && sorted[1].rank === sorted[2].rank) return { type: "TRIPLE", len: 3, top: sorted[2].power, cards: sorted };
    if (sorted.length === 4 && sorted[0].rank === sorted[1].rank && sorted[2].rank === sorted[3].rank && sorted[0].rank === sorted[3].rank) return { type: "FOUR", len: 4, top: sorted[3].power, cards: sorted };
    if (sorted.length === 5) {
      const counts = new Map(); for (const c of sorted) counts.set(c.rank, (counts.get(c.rank) || 0) + 1);
      if (counts.size === 2) {
        let tripleRank = null, pairRank = null;
        for (const [rk, cnt] of counts.entries()) { if (cnt === 3) tripleRank = rk; if (cnt === 2) pairRank = rk; }
        if (tripleRank && pairRank && RANKS.indexOf(pairRank) < RANKS.indexOf(tripleRank)) return { type: "FULL_HOUSE", len: 5, top: Math.max(...sorted.filter((c) => c.rank === tripleRank).map((c) => c.power)), cards: sorted };
      }
    }
    if (sorted.length >= 3 && sorted.every((c) => c.rank !== "2")) {
      const rIdx = sorted.map((c) => RANKS.indexOf(c.rank));
      if (rIdx.every((v, i) => i === 0 || v === rIdx[i - 1] + 1)) return { type: sorted.every((c) => c.suit === sorted[0].suit) ? "STRAIGHT_FLUSH" : "STRAIGHT", len: sorted.length, top: sorted[sorted.length - 1].power, cards: sorted };
    }
    return null;
  }

  canBeat(combo, lastPlay, room) {
    if (room?.remActive && room.remHolderKey === room.players[room.turnIdx]?.key) return ["SINGLE", "PAIR", "TRIPLE", "FULL_HOUSE", "STRAIGHT", "STRAIGHT_FLUSH", "FOUR"].includes(combo.type);
    if (!lastPlay) return true;
    if (lastPlay.type === "SINGLE" && RANKS[Math.floor(lastPlay.top / 4)] === "2") return (combo.type === "SINGLE" && combo.rank === "2") || combo.type === "FOUR" || (combo.type === "STRAIGHT_FLUSH" && combo.len >= 5);
    if (room?.remActive && (combo.type === "FOUR" || (combo.type === "STRAIGHT_FLUSH" && combo.len >= 5))) return true;
    if (combo.type === "SINGLE" && lastPlay.type === "SINGLE") return combo.top > lastPlay.top;
    if (lastPlay.type === "STRAIGHT_FLUSH") return combo.type === "STRAIGHT_FLUSH" && combo.len === lastPlay.len && combo.top > lastPlay.top;
    if (lastPlay.type === "STRAIGHT") return (combo.type === "STRAIGHT_FLUSH" && combo.len >= lastPlay.len) || (combo.type === "STRAIGHT" && combo.len === lastPlay.len && combo.top > lastPlay.top);
    return combo.type === lastPlay.type && combo.len === lastPlay.len && combo.top > lastPlay.top;
  }

  pickFirstStarterIdx(room, isRematch, starterKey) {
    if (isRematch && starterKey) { const f = room.players.findIndex((p) => p.key === starterKey); if (f >= 0) return f; }
    let idx = room.players.findIndex((p) => (room.hands[p.key] || []).some((c) => c.id === "3♦"));
    if (idx >= 0) return idx;
    let bestPower = Infinity; idx = 0;
    room.players.forEach((p, i) => { for (const c of room.hands[p.key] || []) if (c.suit === "♦" && c.id !== "3♦" && c.power < bestPower) { bestPower = c.power; idx = i; } });
    return idx;
  }

  startRoomGame(room, opts = {}) {
    const isRematch = !!opts.isRematch;
    room.started = true; room.finished = false; room.tablePile = []; room.lastPlay = null; room.lastLeaderKey = null; room.passCount = 0;
    room.playAgainVotes = []; room.requireThreeDiamond = !isRematch; room.remActive = false; room.remHolderKey = null; room.disconnectDeadlines = {};
    room.hands = this.dealWithRareRem4(room.players);
    room.turnIdx = this.pickFirstStarterIdx(room, isRematch, opts.starterKey);
    room.preStartUntil = Date.now() + 30000;
    room.turnDeadline = room.preStartUntil + 15000;
    this.broadcastRoomState(room);
  }

  async broadcastRoomState(room) {
    const all = await this.fsGetPlayers();
    const active = room.players[room.turnIdx] || room.players[0];
    const playersInfo = room.players.map((p, idx) => {
      const acc = all.find((x) => x.userId === p.userId);
      const pts = acc?.rankPoints ?? 0;
      return { userId: p.userId, name: p.name, rankPoints: pts, tierInfo: getRankTierInfo(pts), cardCount: (room.hands?.[p.key] || []).length, isTurn: idx === room.turnIdx };
    });
    for (const p of room.players) {
      this.emitToUser(p.key, "gameState", { roomCode: room.code, mode: room.mode, allowRematch: room.mode === "classic", started: room.started, myUserId: p.userId, turnUserId: active?.userId, turnName: active?.name, turnDeadline: room.turnDeadline, preStartUntil: room.preStartUntil || 0, requireThreeDiamond: room.requireThreeDiamond, remActive: !!room.remActive, remHolderUserId: room.players.find((x) => x.key === room.remHolderKey)?.userId || null, lastPlay: room.lastPlay, tablePile: room.tablePile || [], playersInfo, myHand: room.hands?.[p.key] || [] });
    }
  }

  async applyPlay(room, player, picked) {
    if (room.preStartUntil && Date.now() < room.preStartUntil) return this.emitToUser(player.key, "gameError", "Tunggu jeda awal 30 detik selesai!");
    const combo = this.classifyCombo(picked);
    if (!combo) return this.emitToUser(player.key, "gameError", "Kombinasi kartu tidak sah!");
    if (room.requireThreeDiamond && room.players.some((p) => (room.hands[p.key] || []).some((c) => c.id === "3♦")) && !picked.some((c) => c.id === "3♦")) return this.emitToUser(player.key, "gameError", "Ronde pertama harus menyertakan 3♦!");
    if (!this.canBeat(combo, room.lastPlay, room)) return this.emitToUser(player.key, "gameError", "Kombinasi tidak bisa mengalahkan kartu di meja!");
    room.hands[player.key] = (room.hands[player.key] || []).filter((c) => !new Set(picked.map((x) => x.id)).has(c.id));
    room.requireThreeDiamond = false; room.tablePile.push({ by: player.name, cards: combo.cards });
    if (room.remActive && room.remHolderKey === player.key) { room.remActive = false; room.remHolderKey = null; }
    if (room.remActive && room.remHolderKey !== player.key && (combo.type === "FOUR" || (combo.type === "STRAIGHT_FLUSH" && combo.len >= 5))) return this.finishMatch(room, player.key, `BOM ${combo.type} menghantam pemegang REM!`);
    if (room.hands[player.key].length === 0) return this.finishMatch(room, player.key, "Kartu habis!");
    if (combo.type === "SINGLE" && combo.rank === "2") { room.remActive = true; room.remHolderKey = player.key; room.lastPlay = combo; room.lastLeaderKey = player.key; room.passCount = 0; room.turnIdx = room.players.findIndex((p) => p.key === player.key); room.turnDeadline = Date.now() + 25000; }
    else { room.lastPlay = combo; room.lastLeaderKey = player.key; room.passCount = 0; room.turnIdx = (room.turnIdx + 1) % room.players.length; room.turnDeadline = Date.now() + 15000; }
    await this.persist(); await this.broadcastRoomState(room);
  }

  async applyPass(room, player) {
    room.passCount = (room.passCount || 0) + 1;
    if (room.passCount >= room.players.length - 1) {
      const leaderIdx = room.lastLeaderKey ? room.players.findIndex((p) => p.key === room.lastLeaderKey) : -1;
      room.turnIdx = leaderIdx >= 0 ? leaderIdx : (room.turnIdx + 1) % room.players.length;
      const freePlayer = room.players[room.turnIdx];
      room.lastPlay = null; room.lastLeaderKey = null; room.passCount = 0;
      if (room.remHolderKey !== freePlayer?.key) { room.remActive = false; room.remHolderKey = null; }
    } else room.turnIdx = (room.turnIdx + 1) % room.players.length;
    room.turnDeadline = Date.now() + 15000;
    await this.persist(); await this.broadcastRoomState(room);
  }

  async finishMatch(room, winnerKey, reason) {
    room.started = false; room.finished = true; room.remActive = false; room.remHolderKey = null; room.disconnectDeadlines = {}; room.playAgainVotes = []; room.lastWinnerKey = winnerKey;
    const ranked = [...room.players].sort((a, b) => a.key === winnerKey ? -1 : b.key === winnerKey ? 1 : (room.hands?.[a.key] || []).length - (room.hands?.[b.key] || []).length);
    const rankDeltas = [3, 1, 0, -1];
    const summary = ranked.map((p, idx) => {
      const deltaRank = room.mode === "rank" ? (rankDeltas[idx] ?? 0) : 0;
      const deltaCredit = room.mode === "custom" ? 0 : 1;
      return { userId: p.userId, name: p.name, remaining: (room.hands?.[p.key] || []).length, deltaText: `${room.mode === "rank" ? `${deltaRank >= 0 ? "+" : ""}${deltaRank} Rank, ` : ""}${deltaCredit ? "+1 Kredit" : "0 Kredit"}`, deltaRank, deltaCredit, isWin: idx === 0 };
    });
    const all = await this.fsGetPlayers(true);
    for (const s of summary) {
      const doc = all.find((x) => x.userId === s.userId);
      if (doc) {
        const nextRank = Math.max(0, doc.rankPoints + s.deltaRank);
        const nextCredit = Math.max(0, doc.creditScore + s.deltaCredit);
        await this.fsPatchPlayer(doc.docId || doc.userId, { rankPoints: { integerValue: String(nextRank) }, creditScore: { integerValue: String(nextCredit) }, wins: { integerValue: String(doc.wins + (s.isWin ? 1 : 0)) }, losses: { integerValue: String(doc.losses + (s.isWin ? 0 : 1)) } }, ["rankPoints", "creditScore", "wins", "losses"]);
        this.emitToUser(this.norm(doc.username), "profileStatsSync", { rankPoints: nextRank, tierInfo: getRankTierInfo(nextRank), creditScore: nextCredit });
      }
    }
    const allowRematch = room.mode === "classic";
    const payload = { mode: room.mode, allowRematch, winnerName: room.players.find((x) => x.key === winnerKey)?.name || "-", reason, summary, votesCount: 0, votedNames: [], totalPlayers: room.players.length };
    for (const p of room.players) { const s = this.sessions.get(p.key); if (s) s.roomCode = allowRematch ? room.code : null; this.emitToUser(p.key, "gameEndedDelayed", payload); }
    if (!allowRematch) this.rooms.delete(room.code);
    await this.persist();
  }

  emitFriendsPayload(userId, key) {
    const friendsIds = this.friendships.get(userId) || [];
    const reqMap = this.friendRequests.get(userId) || new Map();
    const players = this.playersCache || [];
    const friends = friendsIds.map((fid) => {
      const p = players.find((x) => x.userId === fid);
      const fk = p ? this.norm(p.username) : "";
      return { userId: fid, username: p?.username || fid, online: fk ? this.isUserOnline(fk) : false, rankPoints: p?.rankPoints ?? 0, creditScore: p?.creditScore ?? 100 };
    });
    const requests = Array.from(reqMap.values());
    this.emitToUser(key, "friendsData", { friends, requests });
  }

  async fetch(request) {
    this.env = { ...(this.env || {}) };
    const reqKey = request.headers.get("X-Resend-Key") || "";
    const reqFrom = request.headers.get("X-Otp-From") || "";
    const reqSecFrom = request.headers.get("X-Security-From") || "";
    const reqSecSecret = request.headers.get("X-Security-Secret") || "";
    if (reqKey) this.env.RESEND_API_KEY = reqKey;
    if (reqFrom) this.env.OTP_FROM_EMAIL = reqFrom;
    if (reqSecFrom) this.env.SECURITY_FROM_EMAIL = reqSecFrom;
    if (reqSecSecret) this.env.SECURITY_SIGN_SECRET = reqSecSecret;

    await this.ensureLoaded(); await this.tickRooms();
    const url = new URL(request.url); const cors = this.corsHeaders();
    const clientIp = request.headers.get("X-Client-IP") || "0.0.0.0";
    const geo = { country: request.headers.get("X-Geo-Country") === "ID" ? "Indonesia" : (request.headers.get("X-Geo-Country") || "Indonesia"), province: request.headers.get("X-Geo-Region") || "", regency: request.headers.get("X-Geo-City") || "", district: "", village: "", source: "network" };

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (url.pathname === "/api/otp-status") return Response.json({ ok: true, version: BUILD_VER, hasResendKey: Boolean(reqKey || this.env?.RESEND_API_KEY), from: reqFrom || this.env?.OTP_FROM_EMAIL || DEFAULT_OTP_FROM }, { headers: cors });

    if (url.pathname === "/api/security/logout-all" && request.method === "GET") {
      const token = String(url.searchParams.get("token") || "").trim();
      const sig = String(url.searchParams.get("sig") || "").trim();
      const rec = this.remoteLogoutTokens.get(token);
      const secretSeed = reqSecSecret || this.env?.SECURITY_SIGN_SECRET || reqKey || this.env?.RESEND_API_KEY || "pantura-remi-sec";
      const valid = !!(rec && !rec.used && Date.now() <= rec.expiresAt && sig === (await this.sha256(`${token}:${rec.key}:${rec.userId}:${rec.expiresAt}:${secretSeed}`)));
      if (!valid) return new Response("Link tidak valid atau sudah kedaluwarsa.", { status: 400 });
      rec.used = true;
      await this.forceLogoutAllDevices(rec.key, "REMOTE_LOGOUT");
      return new Response("Berhasil Logout dari Semua Perangkat. Silakan login kembali di panturaremi.my.id", { status: 200 });
    }

    if (url.pathname === "/api/auth/send-otp" && request.method === "POST") {
      const b = await request.json().catch(() => ({}));
      const purpose = String(b.purpose || "REGISTER");
      const players = await this.fsGetPlayers(true);
      let email = "", label = "", key = "";
      if (purpose === "REGISTER") {
        const u = String(b.username || "").trim(); email = this.norm(b.email); key = this.norm(u); label = u;
        if (u.length < 3 || !email.includes("@")) return Response.json({ ok: false, error: "Username min 3 dan email valid." }, { status: 400, headers: cors });
        if (players.some((x) => this.norm(x.email) === email)) return Response.json({ ok: false, error: "Email sudah terdaftar." }, { status: 409, headers: cors });
      } else if (purpose === "FORGOT_PASSWORD") {
        const ident = this.norm(b.email);
        const acc = players.find((x) => this.norm(x.email) === ident);
        if (!acc) return Response.json({ ok: false, error: "Email akun tidak ditemukan." }, { status: 404, headers: cors });
        key = this.norm(acc.username); label = acc.username; email = this.norm(acc.email);
      } else {
        const acc = players.find((x) => x.userId === String(b.userId || ""));
        if (!acc) return Response.json({ ok: false, error: "Akun tidak ditemukan." }, { status: 404, headers: cors });
        key = this.norm(acc.username); label = acc.username; email = purpose === "CHANGE_EMAIL" ? this.norm(b.email) : this.norm(acc.email);
      }
      const otpCode = String(Math.floor(100000 + Math.random() * 900000));
      const otpHash = await this.sha256(`otp:${purpose}:${email}:${otpCode}`);
      this.otpStore.set(`${purpose}:${email}`, { otpHash, key, expiresAt: Date.now() + OTP_TTL_MS, used: false });
      const mailRes = await this.sendOtpEmail(email, label, otpCode, reqKey, reqFrom);
      if (!mailRes.ok) { this.otpStore.delete(`${purpose}:${email}`); return Response.json({ ok: false, error: mailRes.error }, { status: 502, headers: cors }); }
      await this.persist();
      return Response.json({ ok: true, maskedEmail: email.replace(/^(.).+(@.+)$/, "$1***$2") }, { headers: cors });
    }

    if (url.pathname === "/api/auth/reset-password" && request.method === "POST") {
      const b = await request.json().catch(() => ({}));
      const email = this.norm(b.email), otpCode = String(b.otp || "").trim(), newPassword = String(b.newPassword || "").trim();
      if (newPassword.length < 4) return Response.json({ ok: false, error: "Password minimal 4 karakter." }, { status: 400, headers: cors });
      const players = await this.fsGetPlayers(true);
      const acc = players.find((x) => this.norm(x.email) === email);
      if (!acc) return Response.json({ ok: false, error: "Akun tidak ditemukan." }, { status: 404, headers: cors });
      const rec = this.otpStore.get(`FORGOT_PASSWORD:${email}`);
      const otpHash = await this.sha256(`otp:FORGOT_PASSWORD:${email}:${otpCode}`);
      if (!rec || rec.used || Date.now() > rec.expiresAt || rec.otpHash !== otpHash) return Response.json({ ok: false, error: "OTP tidak valid." }, { status: 400, headers: cors });
      rec.used = true; this.otpStore.delete(`FORGOT_PASSWORD:${email}`);
      const newHash = await this.sha256(`${this.norm(acc.username)}:${newPassword}`);
      await this.fsPatchPlayer(acc.docId || acc.userId, { passHash: { stringValue: newHash } }, ["passHash"]);
      await this.forceLogoutAllDevices(this.norm(acc.username), "PASSWORD_CHANGED");
      return Response.json({ ok: true, message: "Password diperbarui. Perangkat lama di-logout." }, { headers: cors });
    }

    if (url.pathname === "/ws" || url.pathname.startsWith("/ws/")) {
      if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
      const pair = new WebSocketPair(); const [client, server] = Object.values(pair);
      this.handleSocket(server, url.searchParams, clientIp, url.origin, geo, reqKey, reqSecFrom, reqSecSecret);
      return new Response(null, { status: 101, webSocket: client });
    }
    return Response.json({ ok: false }, { status: 404, headers: cors });
  }

  handleSocket(ws, params, clientIp, origin, geo, reqKey, reqSecFrom, reqSecSecret) {
    ws.accept();
    const sid = String(params.get("sid") || "").trim();
    const meta = { key: null, userId: null, username: null, sid, isReplaced: false };
    this.wsMeta.set(ws, meta);
    this.sendSocket(ws, { event: "serverVersion", data: { version: BUILD_VER, tiers: RANK_TIERS } });
    this.sendSocket(ws, { event: "presenceUpdate", data: { online: this.countActiveOnline() } });
    this.broadcastQueue();

    ws.addEventListener("message", async (ev) => {
      await this.tickRooms();
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      const { event, data } = msg || {};
      if (event === "ping") return this.sendSocket(ws, { event: "pong" });

      if (event === "registerAccount" || event === "loginAccount") {
        const p = String(data?.password || "").trim();
        const players = await this.fsGetPlayers(true);
        let acc = null, key = "";
        if (event === "registerAccount") {
          const u = String(data?.username || "").trim(), email = this.norm(data?.email), otpCode = String(data?.otp || "").trim();
          key = this.norm(u);
          if (u.length < 3 || p.length < 4 || !email.includes("@")) return this.sendSocket(ws, { event: "authError", data: "Data registrasi tidak lengkap." });
          const rec = this.otpStore.get(`REGISTER:${email}`);
          const otpHash = await this.sha256(`otp:REGISTER:${email}:${otpCode}`);
          if (!rec || rec.used || Date.now() > rec.expiresAt || rec.otpHash !== otpHash || rec.key !== key) return this.sendSocket(ws, { event: "authError", data: "OTP tidak valid." });
          rec.used = true; this.otpStore.delete(`REGISTER:${email}`);
          acc = { userId: String(Math.floor(100000 + Math.random() * 900000)), username: u, email, passHash: await this.sha256(`${key}:${p}`), rankPoints: 0, creditScore: 100, wins: 0, losses: 0 };
          await this.fsCreatePlayer(acc);
          this.locations.set(acc.userId, geo);
        } else {
          const email = this.norm(data?.email);
          const cand = players.find((x) => this.norm(x.email) === email);
          if (!cand || cand.passHash !== (await this.sha256(`${this.norm(cand.username)}:${p}`))) return this.sendSocket(ws, { event: "authError", data: "Email atau password salah." });
          acc = cand; key = this.norm(acc.username);
          if (!this.locations.has(acc.userId)) this.locations.set(acc.userId, geo);
        }

        if (event === "loginAccount") {
          const existing = this.sessions.get(key);
          if (existing && !existing.isOffline && existing.sessionId !== sid && this.isUserOnline(key)) {
            const cdKey = `${key}:${clientIp}`;
            if (Date.now() - (this.securityAlertCooldowns.get(cdKey) || 0) >= SECURITY_ALERT_COOLDOWN_MS) {
              this.securityAlertCooldowns.set(cdKey, Date.now());
              const seed = reqSecSecret || this.env?.SECURITY_SIGN_SECRET || reqKey || this.env?.RESEND_API_KEY || "pantura-remi-sec";
              const logoutUrl = await this.createRemoteLogoutLink(origin || "https://panturaremi.my.id", acc, seed);
              await this.sendAttemptAlertEmail(acc, clientIp, logoutUrl, reqKey, reqSecFrom);
            }
            return this.sendSocket(ws, { event: "authError", data: "Akun sedang login di perangkat lain. Peringatan keamanan sudah dikirim ke email pemilik." });
          }
        }

        this.kickOtherSessions(key, sid, "SYNC_RELOAD");
        meta.key = key; meta.userId = acc.userId; meta.username = acc.username;
        this.sessions.set(key, { username: acc.username, userId: acc.userId, sessionId: sid, roomCode: null, isOffline: false, lastSeen: Date.now() });
        let map = this.sockets.get(key); if (!map) { map = new Map(); this.sockets.set(key, map); } map.set(sid, ws);
        await this.persist();
        const loc = this.locations.get(acc.userId) || geo;
        this.sendSocket(ws, { event: "authSuccess", data: { profile: { userId: acc.userId, name: acc.username, email: acc.email, rankPoints: acc.rankPoints, tierInfo: getRankTierInfo(acc.rankPoints), creditScore: acc.creditScore, wins: acc.wins, losses: acc.losses, location: loc } } });
        this.emitFriendsPayload(acc.userId, key);
        this.broadcastPresence();
        return;
      }

      if (!meta.key || meta.isReplaced) return;
      const sess = this.sessions.get(meta.key);
      if (!sess || sess.sessionId !== sid) return;

      if (event === "updateLocationGps") {
        const loc = {
          country: String(data?.country || "Indonesia").trim(),
          province: String(data?.province || "").trim(),
          regency: String(data?.regency || "").trim(),
          district: String(data?.district || "").trim(),
          village: String(data?.village || "").trim(),
          source: "gps",
        };
        this.locations.set(sess.userId, loc);
        await this.persist();
        this.sendSocket(ws, { event: "locationUpdated", data: loc });
      } else if (event === "searchPlayers") {
        const q = this.norm(data?.query);
        const players = await this.fsGetPlayers(true);
        const list = players.filter((p) => p.userId !== sess.userId && (!q || p.userId.toLowerCase().includes(q) || this.norm(p.username).includes(q))).slice(0, 20).map((p) => ({
          userId: p.userId, username: p.username, online: this.isUserOnline(this.norm(p.username)), rankPoints: p.rankPoints, tierInfo: getRankTierInfo(p.rankPoints), creditScore: p.creditScore,
        }));
        this.sendSocket(ws, { event: "searchPlayersResult", data: list });
      } else if (event === "sendFriendRequest") {
        const targetId = String(data?.targetUserId || "");
        if (!targetId || targetId === sess.userId) return;
        const players = await this.fsGetPlayers(true);
        const target = players.find((p) => p.userId === targetId);
        if (!target) return this.sendSocket(ws, { event: "gameError", data: "Player tidak ditemukan." });
        const myFriends = this.friendships.get(sess.userId) || [];
        if (myFriends.includes(targetId)) return this.sendSocket(ws, { event: "gameError", data: "Sudah berteman." });
        const map = this.friendRequests.get(targetId) || new Map();
        map.set(sess.userId, { fromUserId: sess.userId, fromName: sess.username, at: Date.now() });
        this.friendRequests.set(targetId, map);
        await this.persist();
        this.emitFriendsPayload(targetId, this.norm(target.username));
        this.sendSocket(ws, { event: "friendToast", data: `Request friend dikirim ke ${target.username}.` });
      } else if (event === "respondFriendRequest") {
        const fromId = String(data?.fromUserId || "");
        const accept = !!data?.accept;
        const map = this.friendRequests.get(sess.userId);
        if (map) { map.delete(fromId); this.friendRequests.set(sess.userId, map); }
        if (accept && fromId) {
          const a = new Set(this.friendships.get(sess.userId) || []); a.add(fromId); this.friendships.set(sess.userId, Array.from(a));
          const b = new Set(this.friendships.get(fromId) || []); b.add(sess.userId); this.friendships.set(fromId, Array.from(b));
        }
        await this.persist();
        this.emitFriendsPayload(sess.userId, meta.key);
        const players = await this.fsGetPlayers();
        const other = players.find((p) => p.userId === fromId);
        if (other) this.emitFriendsPayload(fromId, this.norm(other.username));
      } else if (event === "inviteFriendToCustom") {
        const targetId = String(data?.targetUserId || "");
        const room = this.rooms.get(sess.roomCode);
        if (!room || room.mode !== "custom") return this.sendSocket(ws, { event: "gameError", data: "Buat atau masuk Custom Room dulu untuk mengundang teman." });
        const players = await this.fsGetPlayers();
        const target = players.find((p) => p.userId === targetId);
        if (!target) return;
        this.emitToUser(this.norm(target.username), "customInvite", { roomCode: room.code, fromName: sess.username });
        this.sendSocket(ws, { event: "friendToast", data: `Undangan room ${room.code} dikirim ke ${target.username}.` });
      } else if (event === "getLeaderboard") {
        const scope = String(data?.scope || "global");
        const val = this.norm(data?.value);
        const players = (await this.fsGetPlayers(true)).filter((p) => {
          const l = p.location || {};
          if (scope === "global") return true;
          if (scope === "national") return this.norm(l.country || "indonesia") === (val || "indonesia");
          if (scope === "province") return !val || this.norm(l.province).includes(val);
          if (scope === "regency") return !val || this.norm(l.regency).includes(val);
          if (scope === "district") return !val || this.norm(l.district).includes(val);
          if (scope === "village") return !val || this.norm(l.village).includes(val);
          return true;
        }).sort((a, b) => b.rankPoints - a.rankPoints);
        this.sendSocket(ws, { event: "leaderboardData", data: { list: players.slice(0, 30) } });
      } else if (event === "joinRankQueue") {
        this.removeFromAllQueues(meta.key);
        this.rankQueue.set(meta.key, { key: meta.key, userId: sess.userId, name: sess.username });
        this.broadcastQueue();
        if (this.rankQueue.size >= 4) {
          const batch = Array.from(this.rankQueue.values()).slice(0, 4);
          for (const b of batch) this.rankQueue.delete(b.key);
          const code = "RNK" + Math.floor(1000 + Math.random() * 9000);
          const room = { code, mode: "rank", maxPlayers: 4, players: batch, started: false };
          this.rooms.set(code, room);
          for (const b of batch) { const s = this.sessions.get(b.key); if (s) s.roomCode = code; }
          this.startRoomGame(room, { isRematch: false });
          await this.persist(); this.broadcastQueue();
        }
      } else if (event === "joinClassicQueue") {
        const size = [2, 3, 4].includes(Number(data?.size)) ? Number(data.size) : 4;
        this.removeFromAllQueues(meta.key);
        this.classicQueues[size].set(meta.key, { key: meta.key, userId: sess.userId, name: sess.username });
        this.broadcastQueue();
        if (this.classicQueues[size].size >= size) {
          const batch = Array.from(this.classicQueues[size].values()).slice(0, size);
          for (const b of batch) this.classicQueues[size].delete(b.key);
          const code = "CLS" + Math.floor(1000 + Math.random() * 9000);
          const room = { code, mode: "classic", maxPlayers: size, players: batch, started: false };
          this.rooms.set(code, room);
          for (const b of batch) { const s = this.sessions.get(b.key); if (s) s.roomCode = code; }
          this.startRoomGame(room, { isRematch: false });
          await this.persist(); this.broadcastQueue();
        }
      } else if (event === "cancelQueue") {
        this.removeFromAllQueues(meta.key);
        this.broadcastQueue();
      } else if (event === "createCustomRoom") {
        this.evictPlayerFromRooms(meta.key, false);
        const maxPlayers = [2, 3, 4].includes(Number(data?.maxPlayers)) ? Number(data.maxPlayers) : 4;
        const code = "RM" + Math.random().toString(36).slice(2, 6).toUpperCase();
        const room = { code, mode: "custom", maxPlayers, players: [{ key: meta.key, userId: sess.userId, name: sess.username }], started: false };
        this.rooms.set(code, room); sess.roomCode = code;
        await this.persist();
        this.sendSocket(ws, { event: "roomCreated", data: { roomCode: code, maxPlayers } });
        this.broadcastLobby(room);
      } else if (event === "joinCustomRoom") {
        const code = String(data || "").trim().toUpperCase();
        const room = this.rooms.get(code);
        if (!room || room.mode !== "custom") return this.sendSocket(ws, { event: "roomError", data: "Custom room tidak ditemukan." });
        if (!room.players.some((p) => p.key === meta.key)) {
          if (room.players.length >= (room.maxPlayers || 4)) return this.sendSocket(ws, { event: "roomError", data: "Room penuh." });
          room.players.push({ key: meta.key, userId: sess.userId, name: sess.username });
        }
        sess.roomCode = code; await this.persist();
        this.sendSocket(ws, { event: "roomJoined", data: { roomCode: code } });
        this.broadcastLobby(room);
        if (room.started) await this.broadcastRoomState(room);
      } else if (event === "requestStartRoom") {
        const room = this.rooms.get(sess.roomCode);
        if (!room || room.players.length < 2) return this.sendSocket(ws, { event: "gameError", data: "Custom Room minimal 2 pemain!" });
        this.startRoomGame(room, { isRematch: false }); await this.persist();
      } else if (event === "playCards") {
        const room = this.rooms.get(sess.roomCode); if (!room || !room.started || room.players[room.turnIdx]?.key !== meta.key) return;
        const ids = new Set(data?.cardIds || []);
        await this.applyPlay(room, { key: meta.key, userId: sess.userId, name: sess.username }, (room.hands[meta.key] || []).filter((c) => ids.has(c.id)));
      } else if (event === "passTurn") {
        const room = this.rooms.get(sess.roomCode); if (!room || !room.started || room.players[room.turnIdx]?.key !== meta.key || !room.lastPlay || room.requireThreeDiamond) return;
        await this.applyPass(room, { key: meta.key, userId: sess.userId, name: sess.username });
      } else if (event === "votePlayAgain") {
        const room = this.rooms.get(sess.roomCode); if (!room || room.mode !== "classic") return;
        room.playAgainVotes = room.playAgainVotes || [];
        if (!room.playAgainVotes.includes(meta.key)) room.playAgainVotes.push(meta.key);
        const votedNames = room.players.filter((p) => room.playAgainVotes.includes(p.key)).map((p) => p.name);
        for (const p of room.players) this.emitToUser(p.key, "playAgainUpdate", { votesCount: room.playAgainVotes.length, totalPlayers: room.players.length, votedNames });
        if (room.players.length >= 2 && room.playAgainVotes.length >= room.players.length) this.startRoomGame(room, { isRematch: true, starterKey: room.lastWinnerKey });
        await this.persist();
      } else if (event === "leaveRoomNow") {
        this.evictPlayerFromRooms(meta.key, true); await this.persist();
      } else if (event === "surrenderAndLeave") {
        const room = this.rooms.get(sess.roomCode);
        if (room) { room.players = room.players.filter((p) => p.key !== meta.key); if (!room.players.length) this.rooms.delete(room.code); else this.broadcastLobby(room); }
        sess.roomCode = null; await this.persist();
      }
    });

    ws.addEventListener("close", async () => {
      this.wsMeta.delete(ws); if (!meta.key) return;
      const map = this.sockets.get(meta.key); if (map && map.get(sid) === ws) { map.delete(sid); if (!map.size) this.sockets.delete(meta.key); }
      this.removeFromAllQueues(meta.key);
      const s = this.sessions.get(meta.key); if (s) s.isOffline = true;
      await this.persist(); this.broadcastQueue(); this.broadcastPresence();
    });
  }
}
