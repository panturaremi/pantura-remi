import { RANKS, SERIES_RANKS, SUITS, RANK_TIERS, getRankTierInfo } from "./rules.js";

const BUILD_VER = "pantura-remi-2026.12.24-r17";
const OTP_TTL_MS = 10 * 60 * 1000;
const SECURITY_ALERT_COOLDOWN_MS = 5 * 60 * 1000;
const DEFAULT_OTP_FROM = "otp@panturaremi.my.id";
const DEFAULT_SECURITY_FROM = "security@panturaremi.my.id";
const STATE_KEY = "state_v1";
const MAX_CREDIT_SCORE = 100;
const DAILY_CUSTOM_ROOM_LIMIT = 3;
const INVITE_COOLDOWN_MS = 10 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function firestoreBase(env) {
  const projectId = env?.FIREBASE_PROJECT_ID || "pantura-remi";
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
}

function clampCredit(v) {
  return Math.min(MAX_CREDIT_SCORE, Math.max(0, Number(v ?? MAX_CREDIT_SCORE)));
}

function dayStamp(ts = Date.now()) {
  return new Date(ts).toISOString().slice(0, 10);
}

export class RemRoomDO {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = new Map();
    this.sockets = new Map();
    this.wsMeta = new Map();
    this.rankQueue = new Map();
    this.classicQueues = { 2: new Map(), 3: new Map(), 4: new Map() };
    this.rooms = new Map();
    this.otpStore = new Map();
    this.remoteLogoutTokens = new Map();
    this.securityAlertCooldowns = new Map();
    this.friendRequests = new Map();
    this.friendRequestDaily = new Map();
    this.inviteCooldowns = new Map();
    this.customRoomQuota = new Map();
    this.friendships = new Map();
    this.locations = new Map();
    this.bans = new Map();
    this.regRate = new Map();
    this.adminCreds = null;
    this.adminTokens = {};
    this.loaded = false;
    this.dirty = false;
    this.lastAlarmTs = 0;
    this.playersCache = null;
    this.playersCacheAt = 0;
  }

  norm(v) { return String(v || "").trim().toLowerCase(); }
  corsHeaders() { return { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization" }; }
  async sha256(text) { const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)); return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
  invalidatePlayersCache() { this.playersCache = null; this.playersCacheAt = 0; }
  escapeHtml(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  markDirty() { this.dirty = true; }

  removeFromAllQueues(key) {
    this.rankQueue.delete(key);
    for (const q of Object.values(this.classicQueues)) q.delete(key);
  }

  getActiveBan(userId, username) {
    const now = Date.now();
    for (const [k, b] of Array.from(this.bans.entries())) {
      if (!b.permanent && b.until <= now) { this.bans.delete(k); this.markDirty(); continue; }
      if ((userId && b.userId === String(userId)) || (username && b.usernameKey === this.norm(username))) return b;
    }
    return null;
  }

  getCustomRoomQuotaInfo(userId) {
    const today = dayStamp();
    const rec = this.customRoomQuota.get(userId);
    const used = rec && rec.day === today ? Number(rec.count || 0) : 0;
    return { day: today, used, limit: DAILY_CUSTOM_ROOM_LIMIT, remaining: Math.max(0, DAILY_CUSTOM_ROOM_LIMIT - used) };
  }

  consumeCustomRoomQuota(userId) {
    const q = this.getCustomRoomQuotaInfo(userId);
    if (q.used >= DAILY_CUSTOM_ROOM_LIMIT) return false;
    this.customRoomQuota.set(userId, { day: q.day, count: q.used + 1 });
    this.markDirty();
    return true;
  }

  async verifyAdminToken(request) {
    await this.ensureLoaded();
    const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return false;
    const exp = this.adminTokens[token];
    if (!exp || exp < Date.now()) {
      delete this.adminTokens[token];
      this.markDirty();
      await this.persist(true);
      return false;
    }
    return true;
  }

  async ensureLoaded() {
    if (this.loaded) return;
    try {
      const snap = await this.state.storage.get(STATE_KEY);
      if (snap && typeof snap === "object") {
        for (const [k, v] of snap.sessions || []) this.sessions.set(k, v);
        for (const [k, v] of snap.rooms || []) this.rooms.set(k, v);
        for (const [k, v] of snap.friendRequests || []) this.friendRequests.set(k, new Map(Object.entries(v || {})));
        for (const [k, v] of snap.friendRequestDaily || []) this.friendRequestDaily.set(k, v);
        for (const [k, v] of snap.customRoomQuota || []) this.customRoomQuota.set(k, v);
        for (const [k, v] of snap.friendships || []) this.friendships.set(k, Array.isArray(v) ? v : []);
        for (const [k, v] of snap.locations || []) this.locations.set(k, v);
        for (const [k, v] of snap.bans || []) this.bans.set(k, v);
        this.adminCreds = snap.adminCreds || null;
        this.adminTokens = snap.adminTokens || {};
      }
    } catch {}

    if (!this.adminCreds) {
      this.adminCreds = { username: "admin", passHash: await this.sha256("admin:admin") };
      this.dirty = true;
    }
    this.loaded = true;
    if (this.dirty) await this.persist(true);
  }

  async persist(force = false) {
    if (!this.dirty && !force) return;
    const reqObj = {};
    for (const [k, m] of this.friendRequests.entries()) reqObj[k] = Object.fromEntries(m.entries());
    const snap = {
      sessions: Array.from(this.sessions.entries()),
      rooms: Array.from(this.rooms.entries()),
      friendRequests: Object.entries(reqObj),
      friendRequestDaily: Array.from(this.friendRequestDaily.entries()),
      customRoomQuota: Array.from(this.customRoomQuota.entries()),
      friendships: Array.from(this.friendships.entries()),
      locations: Array.from(this.locations.entries()),
      bans: Array.from(this.bans.entries()),
      adminCreds: this.adminCreds,
      adminTokens: this.adminTokens,
    };
    await this.state.storage.put(STATE_KEY, snap);
    this.dirty = false;
    await this.scheduleNextAlarm();
  }

  async scheduleNextAlarm() {
    let nextTs = null;
    for (const room of this.rooms.values()) {
      if (room.started && room.preStartUntil && Date.now() < room.preStartUntil) nextTs = nextTs === null ? room.preStartUntil : Math.min(nextTs, room.preStartUntil);
      if (room.started && room.turnDeadline) nextTs = nextTs === null ? room.turnDeadline : Math.min(nextTs, room.turnDeadline);
      if (room.disconnectDeadlines) for (const ts of Object.values(room.disconnectDeadlines)) nextTs = nextTs === null ? ts : Math.min(nextTs, ts);
    }
    if (nextTs === null) {
      if (this.lastAlarmTs !== 0) {
        this.lastAlarmTs = 0;
        try { await this.state.storage.deleteAlarm(); } catch {}
      }
      return;
    }
    const target = Math.max(Date.now() + 500, nextTs);
    if (Math.abs(target - this.lastAlarmTs) > 1000) {
      this.lastAlarmTs = target;
      await this.state.storage.setAlarm(target);
    }
  }

  async alarm() {
    await this.ensureLoaded();
    await this.tickRooms();
    await this.persist();
  }

  async tickRooms() {
    if (this.rooms.size === 0) return;
    const now = Date.now();
    for (const [code, room] of Array.from(this.rooms.entries())) {
      if (room.disconnectDeadlines) {
        for (const [dcKey, deadline] of Object.entries(room.disconnectDeadlines)) {
          if (!this.isUserOnline(dcKey) && now >= deadline) {
            delete room.disconnectDeadlines[dcKey];
            this.markDirty();
            if (room.started) { await this.abortMatchPenalty(room, dcKey, "offline >1 menit"); break; }
            this.evictPlayerFromRooms(dcKey, false);
          }
        }
        if (!this.rooms.has(code)) continue;
      }
      if (!room.started) continue;
      if (room.preStartUntil && now < room.preStartUntil) continue;
      if (room.preStartUntil && now >= room.preStartUntil) {
        room.preStartUntil = 0;
        room.turnDeadline = now + 15000;
        this.markDirty();
        await this.broadcastRoomState(room);
      }
      const active = room.players[room.turnIdx];
      if (!active) continue;
      if (room.turnDeadline && now >= room.turnDeadline) {
        const isRemTurn = !!(room.remActive && room.remHolderKey === active.key);
        if (room.lastPlay && !room.requireThreeDiamond && !isRemTurn) await this.applyPass(room, active, true);
        else {
          const hand = room.hands[active.key] || [];
          const picked = room.requireThreeDiamond ? [hand.find((c) => c.id === "3♦") || hand[0]].filter(Boolean) : [hand[0]].filter(Boolean);
          if (picked.length) await this.applyPlay(room, active, picked);
        }
      }
    }
  }

  findRoomByPlayerKey(key) {
    for (const room of this.rooms.values()) {
      if ((room.players || []).some((p) => p.key === key)) return room;
    }
    return null;
  }

  async abortMatchPenalty(room, culpritKey, reasonLabel) {
    room.started = false; room.finished = true; room.disconnectDeadlines = {}; room.playAgainVotes = [];
    const culprit = room.players.find((p) => p.key === culpritKey);
    const remainingPlayers = room.players.filter((p) => p.key !== culpritKey);
    const all = await this.fsGetPlayers(true);
    const culpritDoc = all.find((x) => this.norm(x.username) === culpritKey);
    if (culpritDoc) {
      const nextCredit = clampCredit((culpritDoc.creditScore ?? MAX_CREDIT_SCORE) - 5);
      await this.fsPatchPlayer(culpritDoc.docId || culpritDoc.userId, { creditScore: { integerValue: String(nextCredit) } }, ["creditScore"]);
      this.emitToUser(culpritKey, "profileStatsSync", { rankPoints: culpritDoc.rankPoints, tierInfo: getRankTierInfo(culpritDoc.rankPoints), creditScore: nextCredit });
    }
    const summary = room.players.map((p) => ({ userId: p.userId, name: p.name, remaining: (room.hands?.[p.key] || []).length, deltaText: p.key === culpritKey ? "Menyerah (-5 Kredit)" : "Game Tidak Valid", isWin: false }));
    for (const p of remainingPlayers) {
      const s = this.sessions.get(p.key); if (s) s.roomCode = null;
      this.emitToUser(p.key, "gameEndedDelayed", { mode: room.mode, allowRematch: false, invalidGame: true, winnerName: "GAME TIDAK VALID", reason: `${culprit?.name || culpritKey} ${reasonLabel} (-5 poin kredit skor).`, summary, votesCount: 0, votedNames: [], totalPlayers: remainingPlayers.length, staySeconds: 30, isWinner: false });
    }
    const sc = this.sessions.get(culpritKey); if (sc) sc.roomCode = null;
    this.rooms.delete(room.code);
    this.markDirty();
  }

  async fsGetPlayers(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && this.playersCache && now - this.playersCacheAt < 5000) return this.playersCache;
    const res = await fetch(`${firestoreBase(this.env)}/players?pageSize=200`);
    const data = await res.json().catch(() => ({}));
    const list = (data.documents || []).map((doc) => {
      const docId = doc.name.split("/").pop();
      const f = doc.fields || {};
      const rankPoints = Number(f.rankPoints?.integerValue ?? 0);
      const userId = f.userId?.stringValue || docId;
      const loc = this.locations.get(userId) || { country: "Indonesia", province: "", regency: "", district: "", source: "network" };
      return { docId, userId, username: f.username?.stringValue || "", email: f.email?.stringValue || "", passHash: f.passHash?.stringValue || "", rankPoints, tierInfo: getRankTierInfo(rankPoints), creditScore: clampCredit(f.creditScore?.integerValue ?? MAX_CREDIT_SCORE), wins: Number(f.wins?.integerValue ?? 0), losses: Number(f.losses?.integerValue ?? 0), location: loc };
    });
    this.playersCache = list; this.playersCacheAt = now; return list;
  }

  async fsCreatePlayer(p) {
    const res = await fetch(`${firestoreBase(this.env)}/players?documentId=${encodeURIComponent(p.userId)}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields: { userId: { stringValue: p.userId }, username: { stringValue: p.username }, email: { stringValue: p.email || "" }, passHash: { stringValue: p.passHash }, rankPoints: { integerValue: String(p.rankPoints) }, creditScore: { integerValue: String(clampCredit(p.creditScore)) }, wins: { integerValue: String(p.wins) }, losses: { integerValue: String(p.losses) } } }),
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

  async fsDeletePlayerDocs({ userId, docId, username }) {
    const players = await this.fsGetPlayers(true);
    const targetKey = this.norm(username);
    const targets = new Set();
    if (docId) targets.add(String(docId));
    if (userId) targets.add(String(userId));
    for (const p of players) if ((userId && p.userId === String(userId)) || (targetKey && this.norm(p.username) === targetKey)) targets.add(p.docId);
    let deletedAny = false;
    for (const id of targets) { const res = await fetch(`${firestoreBase(this.env)}/players/${encodeURIComponent(id)}`, { method: "DELETE" }); if (res.ok) deletedAny = true; }
    if (deletedAny) this.invalidatePlayersCache();
    return deletedAny ? { ok: true } : { ok: false, error: "Gagal menghapus dokumen" };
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
      body: JSON.stringify({ from: `Pantura Remi <${fromAddr}>`, to: [toEmail], subject: "Kode OTP Pantura Remi", html: `<p>Halo <b>${this.escapeHtml(label)}</b>,</p><p>Kode OTP (10 menit): <b>${this.escapeHtml(otpCode)}</b></p>` }),
    });
    if (!res.ok) return { ok: false, error: `Gagal kirim OTP (${res.status}).` };
    return { ok: true };
  }

  async sendAttemptAlertEmail(acc, clientIp, logoutUrl, overrideKey = "", overrideSecFrom = "") {
    const apiKey = overrideKey || this.env?.RESEND_API_KEY;
    if (!apiKey || !acc?.email) return { ok: false };
    const fromAddr = overrideSecFrom || this.env?.SECURITY_FROM_EMAIL || DEFAULT_SECURITY_FROM;
    const safeUrl = this.escapeHtml(logoutUrl);
    const html = `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;"><h2>Peringatan Keamanan Akun</h2><p>Ada percobaan masuk ke akun anda (IP: <b>${this.escapeHtml(clientIp)}</b>).</p><p>Nickname: <b>${this.escapeHtml(acc.username)}</b><br/>ID Akun: <b>${this.escapeHtml(acc.userId)}</b></p><p style="margin:20px 0;"><a href="${safeUrl}" style="display:inline-block;padding:12px 20px;background:#dc2626;color:#fff;text-decoration:none;border-radius:8px;font-weight:700;">Logout Akun dari Semua Perangkat</a></p></div>`;
    const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ from: `Keamanan Pantura Remi <${fromAddr}>`, to: [acc.email], subject: `Peringatan Login: ${acc.username} (${acc.userId})`, html }) });
    return { ok: res.ok };
  }

  async createRemoteLogoutLink(origin, acc, secretSeed) {
    const key = this.norm(acc.username);
    const token = crypto.randomUUID().replace(/-/g, "") + Math.random().toString(36).slice(2, 10);
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
    const sig = await this.sha256(`${token}:${key}:${acc.userId}:${expiresAt}:${secretSeed}`);
    this.remoteLogoutTokens.set(token, { key, userId: String(acc.userId), expiresAt, sig, used: false });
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
    this.markDirty();
    await this.persist(); this.broadcastQueue(); this.broadcastPresence();
  }

  evictPlayerFromRooms(key, keepFinishedRoom = false) {
    for (const [code, room] of Array.from(this.rooms.entries())) {
      if (keepFinishedRoom && room.finished && !room.started && room.mode === "classic") {
        room.playAgainVotes = (room.playAgainVotes || []).filter((k) => k !== key);
        const votedNames = room.players.filter((p) => room.playAgainVotes.includes(p.key)).map((p) => p.name);
        for (const p of room.players) this.emitToUser(p.key, "playAgainUpdate", { votesCount: room.playAgainVotes.length, totalPlayers: room.players.length, votedNames });
        this.markDirty();
        continue;
      }
      const before = room.players.length;
      room.players = room.players.filter((p) => p.key !== key);
      if (room.invitedKeys) room.invitedKeys = room.invitedKeys.filter((k) => k !== key);
      if (room.hands?.[key]) delete room.hands[key];
      if (room.disconnectDeadlines?.[key]) delete room.disconnectDeadlines[key];
      if (room.playAgainVotes) room.playAgainVotes = room.playAgainVotes.filter((k) => k !== key);
      if (room.players.length === 0) this.rooms.delete(code);
      else if (before !== room.players.length && !room.started) this.broadcastLobby(room);
      this.markDirty();
    }
    const s = this.sessions.get(key); if (s) { s.roomCode = null; this.markDirty(); }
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
    for (const k of this.rankQueue.keys()) this.emitToUser(k, "queueProgress", { mode: "rank", current: this.rankQueue.size, target: 4 });
    for (const sz of [2, 3, 4]) for (const k of this.classicQueues[sz].keys()) this.emitToUser(k, "queueProgress", { mode: "classic", size: sz, current: this.classicQueues[sz].size, target: sz });
  }

  broadcastPresence() { this.emitToAll("presenceUpdate", { online: this.countActiveOnline() }); }
  broadcastLobby(room) {
    const hostUserId = room.players[0]?.userId || "";
    const quota = hostUserId ? this.getCustomRoomQuotaInfo(hostUserId) : { used: 0, limit: DAILY_CUSTOM_ROOM_LIMIT, remaining: DAILY_CUSTOM_ROOM_LIMIT };
    const payload = {
      roomCode: room.code,
      mode: room.mode,
      maxPlayers: room.maxPlayers || 4,
      hostUserId,
      canDeleteRoom: room.mode === "custom",
      customRoomQuota: quota,
      uiStyle: "matching-card",
      players: room.players.map((p) => ({
        userId: p.userId,
        name: p.name,
        isHost: p.userId === hostUserId,
        canQuit: room.mode === "custom" && p.userId !== hostUserId,
      })),
    };
    for (const p of room.players) this.emitToUser(p.key, "lobbyUpdate", payload);
  }

  buildDeck() { const deck = []; for (let r = 0; r < RANKS.length; r++) for (let s = 0; s < SUITS.length; s++) deck.push({ id: `${RANKS[r]}${SUITS[s]}`, rank: RANKS[r], suit: SUITS[s], power: r * 4 + s }); for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; } return deck; }
  dealWithRareRem4(players) { const deck = this.buildDeck(); const hands = {}; players.forEach((p) => { hands[p.key] = deck.splice(0, 13).sort((a, b) => a.power - b.power); }); return hands; }

  classifyCombo(cards) {
    if (!cards.length) return null;
    const sorted = [...cards].sort((a, b) => a.power - b.power);
    if (sorted.length === 1) return { type: "SINGLE", label: "Single Card", len: 1, top: sorted[0].power, suit: sorted[0].suit, rank: sorted[0].rank, cards: sorted };
    if (sorted.length === 3 && sorted[0].rank === sorted[1].rank && sorted[1].rank === sorted[2].rank) return { type: "TRIPLE", label: `Tris ${sorted[0].rank}`, len: 3, top: sorted[2].power, rank: sorted[0].rank, cards: sorted };
    if (sorted.length === 4 && sorted[0].rank === sorted[1].rank && sorted[2].rank === sorted[3].rank && sorted[0].rank === sorted[3].rank) return { type: "FOUR", label: "Forth", len: 4, top: sorted[3].power, rank: sorted[0].rank, cards: sorted };
    if (sorted.length === 5) {
      const counts = new Map(); for (const c of sorted) counts.set(c.rank, (counts.get(c.rank) || 0) + 1);
      if (counts.size === 2) {
        let tripleRank = null, pairRank = null;
        for (const [rk, cnt] of counts.entries()) { if (cnt === 3) tripleRank = rk; if (cnt === 2) pairRank = rk; }
        if (tripleRank && pairRank && RANKS.indexOf(tripleRank) > RANKS.indexOf(pairRank)) {
          return { type: "FULL_HOUSE", label: "Full House", len: 5, top: Math.max(...sorted.filter((c) => c.rank === tripleRank).map((c) => c.power)), rank: tripleRank, cards: sorted };
        }
      }
    }
    if (sorted.length >= 3) {
      const seq = [...cards].sort((a, b) => SERIES_RANKS.indexOf(a.rank) - SERIES_RANKS.indexOf(b.rank) || a.power - b.power);
      const rIdx = seq.map((c) => SERIES_RANKS.indexOf(c.rank));
      if (rIdx.every((v, i) => i === 0 || v === rIdx[i - 1] + 1)) {
        const isFlush = seq.every((c) => c.suit === seq[0].suit);
        return { type: isFlush ? "STRAIGHT_FLUSH" : "STRAIGHT", label: isFlush ? `Seri Flush ${seq.length}` : `Seri ${seq.length}`, len: seq.length, top: rIdx[rIdx.length - 1], cards: seq };
      }
    }
    return null;
  }

  canBeat(combo, lastPlay, room) {
    const curPlayer = room?.players[room.turnIdx];
    if (curPlayer && room?.freeDiscardForKey === curPlayer.key) return true;
    if (room?.remActive) {
      const isBomb = combo.type === "FOUR" || (combo.type === "STRAIGHT_FLUSH" && combo.len >= 5);
      if (room.remHolderKey === curPlayer?.key) return isBomb || ["SINGLE", "TRIPLE", "FULL_HOUSE", "STRAIGHT"].includes(combo.type);
      return isBomb;
    }
    if (!lastPlay) return true;
    if (lastPlay.type === "SINGLE" && lastPlay.rank === "2") {
      return (combo.type === "SINGLE" && combo.rank === "2") || combo.type === "FOUR" || (combo.type === "STRAIGHT_FLUSH" && combo.len >= 5);
    }
    if (combo.type === "SINGLE" && lastPlay.type === "SINGLE") {
      if (combo.rank === "2") return combo.top > lastPlay.top;
      return combo.suit === lastPlay.suit && combo.top > lastPlay.top;
    }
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
    room.freeDiscardForKey = null; room.playAgainVotes = []; room.requireThreeDiamond = !isRematch; room.remActive = false; room.remHolderKey = null; room.disconnectDeadlines = {};
    room.hands = this.dealWithRareRem4(room.players);
    room.turnIdx = this.pickFirstStarterIdx(room, isRematch, opts.starterKey);
    room.preStartUntil = Date.now() + 15000;
    room.turnDeadline = room.preStartUntil + 15000;
    this.markDirty();
    this.broadcastRoomState(room);
  }

  pushTablePile(room, entry) {
    const next = [...(room.tablePile || []), entry];
    room.tablePile = next.length > 3 ? next.slice(next.length - 3) : next;
  }

  async broadcastRoomState(room) {
    const all = await this.fsGetPlayers();
    const active = room.players[room.turnIdx] || room.players[0];
    const playersInfo = room.players.map((p, idx) => {
      const acc = all.find((x) => x.userId === p.userId);
      const pts = acc?.rankPoints ?? 0;
      return {
        userId: p.userId, name: p.name, rankPoints: pts, tierInfo: getRankTierInfo(pts),
        creditScore: clampCredit(acc?.creditScore ?? MAX_CREDIT_SCORE), wins: acc?.wins ?? 0, losses: acc?.losses ?? 0,
        cardCount: (room.hands?.[p.key] || []).length, isTurn: idx === room.turnIdx,
        disconnected: Boolean(room.disconnectDeadlines?.[p.key]),
      };
    });
    const remHolderName = room.players.find((x) => x.key === room.remHolderKey)?.name || null;
    for (const p of room.players) {
      this.emitToUser(p.key, "gameState", { roomCode: room.code, mode: room.mode, allowRematch: room.mode === "classic", started: room.started, myUserId: p.userId, turnUserId: active?.userId, turnName: active?.name, turnDeadline: room.turnDeadline, preStartUntil: room.preStartUntil || 0, requireThreeDiamond: room.requireThreeDiamond, freeDiscardForKey: room.freeDiscardForKey || null, remActive: !!room.remActive, remHolderUserId: room.players.find((x) => x.key === room.remHolderKey)?.userId || null, remHolderName, lastPlay: room.lastPlay, tablePile: room.tablePile || [], playersInfo, myHand: room.hands?.[p.key] || [] });
    }
  }

  async applyPlay(room, player, picked) {
    if (room.preStartUntil && Date.now() < room.preStartUntil) return this.emitToUser(player.key, "gameError", "Tunggu jeda awal 15 detik selesai!");
    const isFreeDiscard = room.freeDiscardForKey === player.key;
    const isCounter = !!room.lastPlay && !isFreeDiscard;
    const combo = this.classifyCombo(picked);
    if (!combo) return this.emitToUser(player.key, "gameError", "Kombinasi tidak sah! (Hanya Single, Tris, Seri/Flush min 3, Full House, Forth)");
    if (room.requireThreeDiamond && room.players.some((p) => (room.hands[p.key] || []).some((c) => c.id === "3♦")) && !picked.some((c) => c.id === "3♦")) return this.emitToUser(player.key, "gameError", "Ronde pertama harus menyertakan 3♦!");
    if (!this.canBeat(combo, room.lastPlay, room)) return this.emitToUser(player.key, "gameError", room.remActive ? "Sedang REM! Hanya bisa dilawan dengan BOM (Forth / Seri Flush 5+)." : "Kombinasi tidak bisa mengalahkan kartu di meja (Single harus kembang sama, kecuali 2)!");

    room.hands[player.key] = (room.hands[player.key] || []).filter((c) => !new Set(picked.map((x) => x.id)).has(c.id));
    room.requireThreeDiamond = false;

    const isRemCard = combo.type === "SINGLE" && combo.rank === "2";
    const isDiscardedRem = isFreeDiscard && picked.length === 1 && picked[0]?.rank === "2";

    const cardRanks = combo.cards.map((c) => c.rank);
    for (const p of room.players) {
      this.emitToUser(p.key, "soundEvent", { kind: "cards", by: player.name, comboType: combo.type, comboLen: combo.len, comboRank: combo.rank || "", ranks: cardRanks, isCounter });
    }

    if (isDiscardedRem) {
      this.pushTablePile(room, { by: player.name, label: "Single Card", cards: combo.cards });
      room.freeDiscardForKey = null;
      if (room.hands[player.key].length === 0) return this.finishMatch(room, player.key, "Kartu habis!", null);
      room.lastPlay = { type: "SINGLE", label: "Single Card", len: 1, top: -1, suit: picked[0].suit, rank: "3", cards: combo.cards };
      room.lastLeaderKey = player.key; room.passCount = 0;
      room.turnIdx = (room.turnIdx + 1) % room.players.length; room.turnDeadline = Date.now() + 15000;
      this.markDirty(); await this.persist(); await this.broadcastRoomState(room);
      return;
    }

    room.freeDiscardForKey = null;
    this.pushTablePile(room, { by: player.name, label: combo.label, cards: combo.cards });
    const prevRemHolder = room.remActive ? room.remHolderKey : null;
    if (room.remActive && room.remHolderKey === player.key) { room.remActive = false; room.remHolderKey = null; }
    if (room.remActive && room.remHolderKey !== player.key && (combo.type === "FOUR" || (combo.type === "STRAIGHT_FLUSH" && combo.len >= 5))) {
      return this.finishMatch(room, player.key, `BOM ${combo.type} menghantam pemegang REM!`, prevRemHolder);
    }
    if (room.hands[player.key].length === 0) return this.finishMatch(room, player.key, "Kartu habis!", null);
    if (isRemCard) {
      room.remActive = true; room.remHolderKey = player.key; room.lastPlay = combo; room.lastLeaderKey = player.key; room.passCount = 0;
      room.turnIdx = (room.turnIdx + 1) % room.players.length; room.turnDeadline = Date.now() + 10000;
    } else {
      room.lastPlay = combo; room.lastLeaderKey = player.key; room.passCount = 0;
      room.turnIdx = (room.turnIdx + 1) % room.players.length; room.turnDeadline = Date.now() + 15000;
    }
    this.markDirty(); await this.persist(); await this.broadcastRoomState(room);
  }

  async applyPass(room, player, isTimeout = false) {
    for (const p of room.players) this.emitToUser(p.key, "soundEvent", { kind: "lewat", by: player.name, timeout: isTimeout });
    room.passCount = (room.passCount || 0) + 1;
    if (room.passCount >= room.players.length - 1) {
      const leaderIdx = room.lastLeaderKey ? room.players.findIndex((p) => p.key === room.lastLeaderKey) : -1;
      room.turnIdx = leaderIdx >= 0 ? leaderIdx : (room.turnIdx + 1) % room.players.length;
      const freePlayer = room.players[room.turnIdx];
      room.lastPlay = null; room.lastLeaderKey = null; room.passCount = 0;
      room.freeDiscardForKey = freePlayer?.key || null;
      if (room.remHolderKey !== freePlayer?.key) { room.remActive = false; room.remHolderKey = null; }
      if (freePlayer) {
        const notice = `kartu ${freePlayer.name} tidak ada yang balas, silahkan ${freePlayer.name} buang kartu apapun`;
        for (const p of room.players) this.emitToUser(p.key, "freeDiscardNotice", notice);
      }
      room.turnDeadline = Date.now() + 25000;
    } else {
      room.turnIdx = (room.turnIdx + 1) % room.players.length;
      room.turnDeadline = Date.now() + (room.remActive ? 10000 : 15000);
    }
    this.markDirty(); await this.persist(); await this.broadcastRoomState(room);
  }

  async handleSurrender(room, playerKey) {
    const all = await this.fsGetPlayers(true);
    const doc = all.find((x) => this.norm(x.username) === playerKey);
    const surrendererName = doc?.username || playerKey;
    if (doc) {
      const nextCredit = clampCredit((doc.creditScore ?? MAX_CREDIT_SCORE) - 5);
      await this.fsPatchPlayer(doc.docId || doc.userId, { creditScore: { integerValue: String(nextCredit) }, losses: { integerValue: String((doc.losses ?? 0) + 1) } }, ["creditScore", "losses"]);
      this.emitToUser(playerKey, "profileStatsSync", { rankPoints: doc.rankPoints, tierInfo: getRankTierInfo(doc.rankPoints), creditScore: nextCredit });
    }
    const remainingPlayers = room.players.filter((p) => p.key !== playerKey);
    const winner = remainingPlayers[0];
    const summary = room.players.map((p) => ({ userId: p.userId, name: p.name, remaining: (room.hands?.[p.key] || []).length, deltaText: p.key === playerKey ? "Menyerah (-5 Kredit)" : "Game Tidak Valid", isWin: false }));
    this.emitToUser(playerKey, "gameEndedDelayed", { mode: room.mode, allowRematch: false, winnerName: winner?.name || "-", reason: "Anda menyerah (-5 poin kredit skor).", summary, isWinner: false, staySeconds: 30 });
    for (const p of remainingPlayers) {
      const s = this.sessions.get(p.key); if (s) s.roomCode = null;
      this.emitToUser(p.key, "gameEndedDelayed", { mode: room.mode, allowRematch: false, invalidGame: true, winnerName: "GAME TIDAK VALID", reason: `${surrendererName} menyerah (-5 poin kredit skor).`, summary, isWinner: false, staySeconds: 30 });
    }
    const s = this.sessions.get(playerKey); if (s) s.roomCode = null;
    this.rooms.delete(room.code);
    this.markDirty(); await this.persist();
  }

  async finishMatch(room, winnerKey, reason, bombedKey = null) {
    room.started = false; room.finished = true; room.remActive = false; room.remHolderKey = null; room.freeDiscardForKey = null; room.disconnectDeadlines = {}; room.playAgainVotes = []; room.lastWinnerKey = winnerKey;
    const winner = room.players.find((p) => p.key === winnerKey);
    const bombed = bombedKey ? room.players.find((p) => p.key === bombedKey) : null;
    const middle = room.players.filter((p) => p.key !== winnerKey && p.key !== bombedKey).sort((a, b) => (room.hands?.[a.key] || []).length - (room.hands?.[b.key] || []).length);
    const ranked = [winner, ...middle, bombed].filter(Boolean);
    const rankDeltas = [3, 1, 0, -1];
    const summary = ranked.map((p, idx) => {
      const isBombed = bombedKey && p.key === bombedKey;
      const deltaRank = room.mode === "rank" ? (isBombed ? -2 : (rankDeltas[idx] ?? 0)) : 0;
      const deltaCredit = room.mode === "custom" ? 0 : (isBombed ? -1 : 1);
      const rankLabel = isBombed ? `#${ranked.length} (Kena Bom)` : `#${idx + 1}`;
      return { userId: p.userId, name: p.name, remaining: (room.hands?.[p.key] || []).length, deltaText: `${rankLabel}${room.mode === "rank" ? ` • ${deltaRank >= 0 ? "+" : ""}${deltaRank} Rank` : ""}${room.mode !== "custom" ? ` • ${deltaCredit >= 0 ? "+" : ""}${deltaCredit} Kredit` : ""}`, deltaRank, deltaCredit, isWin: p.key === winnerKey };
    });
    const all = await this.fsGetPlayers(true);
    for (const s of summary) {
      const doc = all.find((x) => x.userId === s.userId);
      if (doc) {
        const nextRank = Math.max(0, doc.rankPoints + s.deltaRank);
        const nextCredit = clampCredit(doc.creditScore + s.deltaCredit);
        await this.fsPatchPlayer(doc.docId || doc.userId, { rankPoints: { integerValue: String(nextRank) }, creditScore: { integerValue: String(nextCredit) }, wins: { integerValue: String(doc.wins + (s.isWin ? 1 : 0)) }, losses: { integerValue: String(doc.losses + (s.isWin ? 0 : 1)) } }, ["rankPoints", "creditScore", "wins", "losses"]);
        this.emitToUser(this.norm(doc.username), "profileStatsSync", { rankPoints: nextRank, tierInfo: getRankTierInfo(nextRank), creditScore: nextCredit });
      }
    }
    const allowRematch = room.mode === "classic";
    const winnerName = winner?.name || "-";
    const payload = { mode: room.mode, allowRematch, winnerUserId: winnerKey, winnerName, reason, summary, votesCount: 0, votedNames: [], totalPlayers: room.players.length, staySeconds: 30 };
    for (const p of room.players) {
      const s = this.sessions.get(p.key); if (s) s.roomCode = allowRematch ? room.code : null;
      this.emitToUser(p.key, "gameEndedDelayed", { ...payload, isWinner: p.key === winnerKey });
    }
    if (!allowRematch) this.rooms.delete(room.code);
    this.markDirty(); await this.persist();
  }

  emitFriendsPayload(userId, key) {
    const friendsIds = this.friendships.get(userId) || [];
    const reqMap = this.friendRequests.get(userId) || new Map();
    const players = this.playersCache || [];
    const friends = friendsIds.map((fid) => {
      const p = players.find((x) => x.userId === fid);
      const fk = p ? this.norm(p.username) : "";
      return { userId: fid, username: p?.username || fid, online: fk ? this.isUserOnline(fk) : false, rankPoints: p?.rankPoints ?? 0, creditScore: clampCredit(p?.creditScore ?? MAX_CREDIT_SCORE) };
    });
    this.emitToUser(key, "friendsData", { friends, requests: Array.from(reqMap.values()) });
  }

  async fetch(request) {
    this.env = { ...(this.env || {}) };
    const url = new URL(request.url);
    const cors = this.corsHeaders();

    const reqKey = request.headers.get("X-Resend-Key") || url.searchParams.get("rk") || "";
    const reqFrom = request.headers.get("X-Otp-From") || "";
    const reqSecFrom = request.headers.get("X-Security-From") || url.searchParams.get("sf") || "";
    const reqSecSecret = request.headers.get("X-Security-Secret") || url.searchParams.get("ss") || "";
    if (reqKey) this.env.RESEND_API_KEY = reqKey;
    if (reqFrom) this.env.OTP_FROM_EMAIL = reqFrom;
    if (reqSecFrom) this.env.SECURITY_FROM_EMAIL = reqSecFrom;
    if (reqSecSecret) this.env.SECURITY_SIGN_SECRET = reqSecSecret;

    const clientIp = request.headers.get("X-Client-IP") || url.searchParams.get("ip") || "0.0.0.0";
    const countryCode = request.headers.get("X-Geo-Country") || url.searchParams.get("country") || "ID";
    const region = request.headers.get("X-Geo-Region") || url.searchParams.get("region") || "";
    const city = request.headers.get("X-Geo-City") || url.searchParams.get("city") || "";
    const geo = { country: countryCode === "ID" ? "Indonesia" : countryCode, province: region, regency: city, district: "", source: "network" };

    if (url.pathname === "/ws" || url.pathname.startsWith("/ws/")) {
      if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      this.handleSocket(server, url.searchParams, clientIp, url.origin, geo, reqKey, reqSecFrom, reqSecSecret, true);
      return new Response(null, { status: 101, webSocket: client });
    }

    try { await this.ensureLoaded(); } catch {}
    try { await this.tickRooms(); } catch {}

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
        if (u.length < 3 || !email.includes("@")) return Response.json({ ok: false, error: "Nickname min 3 dan email valid." }, { status: 400, headers: cors });
        if (players.some((x) => this.norm(x.email) === email)) return Response.json({ ok: false, error: "Email sudah terdaftar." }, { status: 409, headers: cors });
      } else if (purpose === "FORGOT_PASSWORD") {
        const ident = this.norm(b.email);
        const acc = players.find((x) => this.norm(x.email) === ident);
        if (!acc) return Response.json({ ok: false, error: "Email akun tidak ditemukan." }, { status: 404, headers: cors });
        key = this.norm(acc.username); label = acc.username; email = this.norm(acc.email);
      } else {
        const acc = players.find((x) => x.userId === String(b.userId || ""));
        if (!acc) return Response.json({ ok: false, error: "Akun tidak ditemukan." }, { status: 404, headers: cors });
        key = this.norm(acc.username); label = acc.username; email = this.norm(acc.email);
      }
      const otpCode = String(Math.floor(100000 + Math.random() * 900000));
      const otpHash = await this.sha256(`otp:${purpose}:${email}:${otpCode}`);
      this.otpStore.set(`${purpose}:${email}`, { otpHash, key, expiresAt: Date.now() + OTP_TTL_MS, used: false });
      const mailRes = await this.sendOtpEmail(email, label, otpCode, reqKey, reqFrom);
      if (!mailRes.ok) { this.otpStore.delete(`${purpose}:${email}`); return Response.json({ ok: false, error: mailRes.error }, { status: 502, headers: cors }); }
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

    if (url.pathname === "/api/session/offline" && request.method === "POST") {
      const body = await request.json().catch(() => ({})); const key = this.norm(body.username);
      const s = this.sessions.get(key);
      if (s && (!body.sid || s.sessionId === body.sid)) { s.isOffline = true; this.removeFromAllQueues(key); this.kickOtherSessions(key, null, "SYNC_RELOAD"); this.markDirty(); await this.persist(); this.broadcastQueue(); this.broadcastPresence(); }
      return Response.json({ ok: true }, { headers: cors });
    }

    if (url.pathname === "/api/admin/login" && request.method === "POST") {
      const { username = "", password = "" } = await request.json().catch(() => ({}));
      const u = String(username).trim(), hash = await this.sha256(`${u.toLowerCase()}:${password}`);
      if (!(u.toLowerCase() === this.adminCreds.username.toLowerCase() && (hash === this.adminCreds.passHash || (u === "admin" && password === "admin" && this.adminCreds.username === "admin")))) return Response.json({ ok: false, error: "Login gagal" }, { status: 401, headers: cors });
      const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      this.adminTokens[token] = Date.now() + 43200000;
      this.markDirty(); await this.persist(true);
      return Response.json({ ok: true, token, adminUsername: this.adminCreds.username }, { headers: cors });
    }

    if (url.pathname === "/api/admin/server/reboot" && request.method === "POST") {
      if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false }, { status: 401, headers: cors });
      this.rooms.clear(); this.rankQueue.clear();
      for (const q of Object.values(this.classicQueues)) q.clear();
      for (const s of this.sessions.values()) s.roomCode = null;
      this.emitToAll("serverReboot", { version: BUILD_VER });
      this.markDirty(); await this.persist(true); this.broadcastQueue();
      return Response.json({ ok: true, version: BUILD_VER }, { headers: cors });
    }

    if (url.pathname === "/api/admin/credentials" && request.method === "POST") {
      if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: cors });
      const body = await request.json().catch(() => ({}));
      const nextUser = String(body.username || "").trim();
      const oldPassword = String(body.oldPassword || "");
      const nextPassword = String(body.password || "");
      if (nextUser.length < 3) return Response.json({ ok: false, error: "Username admin minimal 3 karakter." }, { status: 400, headers: cors });
      if (nextPassword.length < 4) return Response.json({ ok: false, error: "Password baru minimal 4 karakter." }, { status: 400, headers: cors });
      const currentUser = String(this.adminCreds?.username || "admin");
      const oldHash = await this.sha256(`${currentUser.toLowerCase()}:${oldPassword}`);
      const isOldValid = oldHash === this.adminCreds?.passHash || (currentUser.toLowerCase() === "admin" && oldPassword === "admin" && this.adminCreds?.username === "admin");
      if (!isOldValid) return Response.json({ ok: false, error: "Password lama tidak cocok." }, { status: 403, headers: cors });
      this.adminCreds = { username: nextUser, passHash: await this.sha256(`${nextUser.toLowerCase()}:${nextPassword}`) };
      this.markDirty(); await this.persist(true);
      return Response.json({ ok: true, adminUsername: nextUser }, { headers: cors });
    }

    if (url.pathname === "/api/admin/players" && request.method === "GET") {
      if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false }, { status: 401, headers: cors });
      const players = (await this.fsGetPlayers(true)).map((p) => ({ ...p, online: this.isUserOnline(this.norm(p.username)), ban: this.getActiveBan(p.userId, p.username) }));
      return Response.json({ ok: true, players }, { headers: cors });
    }

    if (url.pathname === "/api/admin/players/update" && request.method === "POST") {
      if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false }, { status: 401, headers: cors });
      const b = await request.json().catch(() => ({}));
      const fields = { username: { stringValue: String(b.username || "") }, email: { stringValue: this.norm(b.email || "") }, rankPoints: { integerValue: String(Math.max(0, Number(b.rankPoints ?? 0))) }, creditScore: { integerValue: String(clampCredit(b.creditScore ?? MAX_CREDIT_SCORE)) }, wins: { integerValue: String(Math.max(0, Number(b.wins ?? 0))) }, losses: { integerValue: String(Math.max(0, Number(b.losses ?? 0))) } };
      const mask = ["username", "email", "rankPoints", "creditScore", "wins", "losses"];
      if (b.newPassword && String(b.newPassword).length >= 4) { fields.passHash = { stringValue: await this.sha256(`${String(b.username).trim().toLowerCase()}:${b.newPassword}`) }; mask.push("passHash"); }
      const ok = await this.fsPatchPlayer(String(b.docId || b.userId || ""), fields, mask);
      if (ok && b.newPassword && String(b.newPassword).length >= 4) await this.forceLogoutAllDevices(this.norm(b.username), "PASSWORD_CHANGED");
      return Response.json({ ok }, { status: ok ? 200 : 500, headers: cors });
    }

    if (url.pathname === "/api/admin/players/logout-all" && request.method === "POST") {
      if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false }, { status: 401, headers: cors });
      const b = await request.json().catch(() => ({}));
      const players = await this.fsGetPlayers(true);
      const target = players.find((p) => p.userId === String(b.userId || "") || this.norm(p.username) === this.norm(b.username));
      const key = this.norm(target?.username || b.username);
      if (key) await this.forceLogoutAllDevices(key, "ADMIN_LOGOUT_ALL");
      return Response.json({ ok: true }, { headers: cors });
    }

    if (url.pathname === "/api/admin/players/ban" && request.method === "POST") {
      if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false }, { status: 401, headers: cors });
      const b = await request.json().catch(() => ({}));
      const unit = String(b.unit || "hours"), amt = Math.max(1, Number(b.amount || 1));
      const mult = unit === "minutes" ? 60000 : unit === "days" ? 86400000 : 3600000;
      const ban = { userId: String(b.userId || ""), usernameKey: this.norm(b.username), permanent: unit === "permanent", until: unit === "permanent" ? 0 : Date.now() + amt * mult, reason: String(b.reason || "Pelanggaran aturan") };
      this.bans.set(ban.userId || ban.usernameKey, ban);
      this.removeFromAllQueues(ban.usernameKey); this.evictPlayerFromRooms(ban.usernameKey, false); this.kickOtherSessions(ban.usernameKey, null, "BANNED");
      this.markDirty(); await this.persist(true);
      this.emitToUser(ban.usernameKey, "accountBanned", ban);
      return Response.json({ ok: true, ban }, { headers: cors });
    }

    if (url.pathname === "/api/admin/players/unban" && request.method === "POST") {
      if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false }, { status: 401, headers: cors });
      const b = await request.json().catch(() => ({}));
      for (const [k, v] of Array.from(this.bans.entries())) if (v.userId === String(b.userId || "") || v.usernameKey === this.norm(b.username)) this.bans.delete(k);
      this.markDirty(); await this.persist(true);
      return Response.json({ ok: true }, { headers: cors });
    }

    if (url.pathname === "/api/admin/players/delete" && request.method === "POST") {
      if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false }, { status: 401, headers: cors });
      const { userId = "", docId = "", username = "" } = await request.json().catch(() => ({}));
      const delRes = await this.fsDeletePlayerDocs({ userId, docId, username });
      if (!delRes.ok) return Response.json(delRes, { status: 500, headers: cors });
      const k = this.norm(username);
      if (k) { this.removeFromAllQueues(k); this.evictPlayerFromRooms(k, false); this.kickOtherSessions(k, null, "SYNC_RELOAD"); this.sessions.delete(k); this.markDirty(); await this.persist(true); this.broadcastQueue(); this.broadcastPresence(); }
      return Response.json({ ok: true }, { headers: cors });
    }

    return Response.json({ ok: false }, { status: 404, headers: cors });
  }

  handleSocket(ws, params, clientIp, origin, geo, reqKey, reqSecFrom, reqSecSecret, alreadyAccepted = false) {
    if (!alreadyAccepted) ws.accept();
    const sid = String(params.get("sid") || "").trim();
    const meta = { key: null, userId: null, username: null, sid, isReplaced: false };
    this.wsMeta.set(ws, meta);

    (async () => {
      if (!this.loaded) { try { await this.ensureLoaded(); } catch {} }
      if (this.rooms.size > 0) { try { await this.tickRooms(); } catch {} }
      this.sendSocket(ws, { event: "serverVersion", data: { version: BUILD_VER, tiers: RANK_TIERS } });
      this.sendSocket(ws, { event: "presenceUpdate", data: { online: this.countActiveOnline() } });
      this.broadcastQueue();
    })();

    ws.addEventListener("message", async (ev) => {
      try {
        if (!this.loaded) { try { await this.ensureLoaded(); } catch {} }
        if (this.rooms.size > 0) { try { await this.tickRooms(); } catch {} }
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
            acc = { userId: String(Math.floor(100000 + Math.random() * 900000)), username: u, email, passHash: await this.sha256(`${key}:${p}`), rankPoints: 0, creditScore: MAX_CREDIT_SCORE, wins: 0, losses: 0 };
            await this.fsCreatePlayer(acc);
            this.locations.set(acc.userId, geo);
          } else {
            const email = this.norm(data?.email);
            const cand = players.find((x) => this.norm(x.email) === email);
            if (!cand || cand.passHash !== (await this.sha256(`${this.norm(cand.username)}:${p}`))) return this.sendSocket(ws, { event: "authError", data: "Email atau password salah." });
            acc = cand; key = this.norm(acc.username);
            if (!this.locations.has(acc.userId)) this.locations.set(acc.userId, geo);
          }
          const ban = this.getActiveBan(acc.userId, acc.username);
          if (ban) return this.sendSocket(ws, { event: "accountBanned", data: ban });

          const activeRoom = this.findRoomByPlayerKey(key);
          const dcDeadline = activeRoom?.disconnectDeadlines?.[key] || 0;
          const canRejoinRoom = !!(activeRoom && (activeRoom.started || (dcDeadline && Date.now() < dcDeadline)));

          if (event === "loginAccount" && !canRejoinRoom) {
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
          this.sessions.set(key, { username: acc.username, userId: acc.userId, sessionId: sid, roomCode: canRejoinRoom ? activeRoom.code : null, isOffline: false, lastSeen: Date.now() });
          let map = this.sockets.get(key); if (!map) { map = new Map(); this.sockets.set(key, map); } map.set(sid, ws);
          if (canRejoinRoom && activeRoom.disconnectDeadlines) delete activeRoom.disconnectDeadlines[key];
          this.markDirty(); await this.persist();
          const loc = this.locations.get(acc.userId) || geo;
          this.sendSocket(ws, { event: "authSuccess", data: { profile: { userId: acc.userId, name: acc.username, email: acc.email, rankPoints: acc.rankPoints, tierInfo: getRankTierInfo(acc.rankPoints), creditScore: clampCredit(acc.creditScore), wins: acc.wins, losses: acc.losses, location: loc }, customRoomQuota: this.getCustomRoomQuotaInfo(acc.userId) } });
          this.emitFriendsPayload(acc.userId, key);
          this.broadcastPresence();
          if (canRejoinRoom) await this.broadcastRoomState(activeRoom);
          return;
        }

        if (!meta.key || meta.isReplaced) return;
        const sess = this.sessions.get(meta.key);
        if (!sess || sess.sessionId !== sid) return;

        if (event === "updateUsername") {
          const nu = String(data?.newUsername || "").trim(), nk = this.norm(nu);
          if (nu.length < 3) return this.sendSocket(ws, { event: "gameError", data: "Nickname min 3 karakter." });
          const players = await this.fsGetPlayers(true);
          const doc = players.find((x) => x.userId === sess.userId);
          if (!doc) return;
          if (players.some((x) => x.userId !== sess.userId && this.norm(x.username) === nk)) return this.sendSocket(ws, { event: "gameError", data: "Nickname sudah dipakai." });
          await this.fsPatchPlayer(doc.docId || doc.userId, { username: { stringValue: nu } }, ["username"]);
          const oldKey = meta.key;
          this.sessions.delete(oldKey); meta.key = nk; meta.username = nu;
          sess.username = nu; this.sessions.set(nk, sess);
          const oldSock = this.sockets.get(oldKey); if (oldSock) { this.sockets.delete(oldKey); this.sockets.set(nk, oldSock); }
          this.markDirty(); await this.persist();
          this.sendSocket(ws, { event: "accountUpdated", data: { profile: { name: nu }, message: "Nickname berhasil diubah." } });
        } else if (event === "changePassword") {
          const players = await this.fsGetPlayers(true), doc = players.find((x) => x.userId === sess.userId);
          const oldHash = await this.sha256(`${this.norm(doc?.username)}:${String(data?.oldPassword || "")}`);
          if (!doc || doc.passHash !== oldHash) return this.sendSocket(ws, { event: "gameError", data: "Password lama tidak cocok." });
          if (String(data?.newPassword || "").length < 4) return this.sendSocket(ws, { event: "gameError", data: "Password baru minimal 4 karakter." });
          const newHash = await this.sha256(`${this.norm(doc.username)}:${String(data?.newPassword || "")}`);
          await this.fsPatchPlayer(doc.docId || doc.userId, { passHash: { stringValue: newHash } }, ["passHash"]);
          await this.forceLogoutAllDevices(meta.key, "PASSWORD_CHANGED");
        } else if (event === "changeEmail") {
          const newEmail = this.norm(data?.newEmail), oldPass = String(data?.oldPassword || "");
          if (!newEmail.includes("@")) return this.sendSocket(ws, { event: "gameError", data: "Email baru tidak valid." });
          const players = await this.fsGetPlayers(true), doc = players.find((x) => x.userId === sess.userId);
          const oldHash = await this.sha256(`${this.norm(doc?.username)}:${oldPass}`);
          if (!doc || doc.passHash !== oldHash) return this.sendSocket(ws, { event: "gameError", data: "Verifikasi email lama / password gagal." });
          if (players.some((x) => x.userId !== sess.userId && this.norm(x.email) === newEmail)) return this.sendSocket(ws, { event: "gameError", data: "Email baru sudah digunakan akun lain." });
          await this.fsPatchPlayer(doc.docId || doc.userId, { email: { stringValue: newEmail } }, ["email"]);
          this.markDirty(); await this.persist();
          this.sendSocket(ws, { event: "accountUpdated", data: { profile: { email: newEmail }, message: "Email berhasil diganti." } });
        } else if (event === "deleteAccount") {
          const players = await this.fsGetPlayers(true), doc = players.find((x) => x.userId === sess.userId);
          const passHash = await this.sha256(`${this.norm(doc?.username)}:${String(data?.password || "")}`);
          if (!doc || doc.passHash !== passHash) return this.sendSocket(ws, { event: "gameError", data: "Password salah. Penghapusan akun dibatalkan." });
          await this.fsDeletePlayerDocs({ userId: sess.userId, docId: doc?.docId, username: doc?.username });
          this.removeFromAllQueues(meta.key); this.evictPlayerFromRooms(meta.key, false);
          this.sessions.delete(meta.key); this.sockets.delete(meta.key);
          this.markDirty(); await this.persist(); this.sendSocket(ws, { event: "accountDeleted", data: {} });
        } else if (event === "updateLocationGps") {
          const loc = { country: String(data?.country || "Indonesia").trim(), province: String(data?.province || "").trim(), regency: String(data?.regency || "").trim(), district: String(data?.district || "").trim(), source: "gps" };
          this.locations.set(sess.userId, loc);
          this.markDirty(); await this.persist();
          this.sendSocket(ws, { event: "locationUpdated", data: loc });
        } else if (event === "searchPlayers") {
          const q = this.norm(data?.query);
          const players = await this.fsGetPlayers(true);
          const list = players.filter((p) => p.userId !== sess.userId && (!q || p.userId.toLowerCase().includes(q) || this.norm(p.username).includes(q))).slice(0, 20).map((p) => ({ userId: p.userId, username: p.username, online: this.isUserOnline(this.norm(p.username)), rankPoints: p.rankPoints, tierInfo: getRankTierInfo(p.rankPoints), creditScore: clampCredit(p.creditScore) }));
          this.sendSocket(ws, { event: "searchPlayersResult", data: list });
        } else if (event === "sendFriendRequest") {
          const targetId = String(data?.targetUserId || "");
          if (!targetId || targetId === sess.userId) return;
          const players = await this.fsGetPlayers(true);
          const target = players.find((p) => p.userId === targetId);
          if (!target) return this.sendSocket(ws, { event: "gameError", data: "Player tidak ditemukan." });
          const targetReqMap = this.friendRequests.get(targetId) || new Map();
          if (targetReqMap.has(sess.userId)) {
            const dailyKey = `${sess.userId}->${targetId}`;
            const prev = this.friendRequestDaily.get(dailyKey);
            if (prev && (prev.day === dayStamp() || Date.now() - Number(prev.at || 0) < DAY_MS)) {
              return this.sendSocket(ws, { event: "gameError", data: "Request friend belum di-accept. Hanya bisa kirim 1 kali per hari ke player yang sama." });
            }
          }
          const dailyKey = `${sess.userId}->${targetId}`;
          this.friendRequestDaily.set(dailyKey, { day: dayStamp(), at: Date.now() });
          targetReqMap.set(sess.userId, { fromUserId: sess.userId, fromName: sess.username, at: Date.now() });
          this.friendRequests.set(targetId, targetReqMap);
          this.markDirty(); await this.persist();
          this.emitFriendsPayload(targetId, this.norm(target.username));
          this.sendSocket(ws, { event: "friendToast", data: `Request friend dikirim ke ${target.username}.` });
        } else if (event === "respondFriendRequest") {
          const fromId = String(data?.fromUserId || ""), accept = !!data?.accept;
          const map = this.friendRequests.get(sess.userId);
          if (map) { map.delete(fromId); this.friendRequests.set(sess.userId, map); }
          if (accept && fromId) {
            this.friendRequestDaily.delete(`${fromId}->${sess.userId}`);
            const a = new Set(this.friendships.get(sess.userId) || []); a.add(fromId); this.friendships.set(sess.userId, Array.from(a));
            const b = new Set(this.friendships.get(fromId) || []); b.add(sess.userId); this.friendships.set(fromId, Array.from(b));
          }
          this.markDirty(); await this.persist();
          this.emitFriendsPayload(sess.userId, meta.key);
          const other = (await this.fsGetPlayers()).find((p) => p.userId === fromId);
          if (other) this.emitFriendsPayload(fromId, this.norm(other.username));
        } else if (event === "inviteFriendToCustom") {
          const targetId = String(data?.targetUserId || "");
          const room = this.rooms.get(sess.roomCode);
          if (!room || room.mode !== "custom") return this.sendSocket(ws, { event: "gameError", data: "Buat atau masuk Custom Room dulu." });
          const invKey = `${sess.userId}->${targetId}`;
          const lastInvite = Number(this.inviteCooldowns.get(invKey) || 0);
          const remMs = INVITE_COOLDOWN_MS - (Date.now() - lastInvite);
          if (remMs > 0) {
            return this.sendSocket(ws, { event: "gameError", data: `Tunggu ${Math.ceil(remMs / 1000)} detik sebelum invite lagi.` });
          }
          const target = (await this.fsGetPlayers()).find((p) => p.userId === targetId);
          if (!target) return;
          this.inviteCooldowns.set(invKey, Date.now());
          room.invitedKeys = Array.from(new Set([...(room.invitedKeys || []), this.norm(target.username)]));
          this.emitToUser(this.norm(target.username), "customInvite", { roomCode: room.code, fromName: sess.username, uiStyle: "matching-card" });
          this.sendSocket(ws, { event: "friendToast", data: `Undangan room ${room.code} dikirim ke ${target.username}.` });
        } else if (event === "getLeaderboard") {
          const scope = String(data?.scope || "global"), val = this.norm(data?.value);
          const players = (await this.fsGetPlayers(true)).filter((p) => {
            const l = p.location || {};
            if (scope === "global") return true;
            if (scope === "national") return this.norm(l.country || "indonesia") === (val || "indonesia");
            if (scope === "province") return !val || this.norm(l.province).includes(val);
            if (scope === "regency") return !val || this.norm(l.regency).includes(val);
            if (scope === "district") return !val || this.norm(l.district).includes(val);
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
            this.markDirty(); await this.persist(); this.broadcastQueue();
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
            this.markDirty(); await this.persist(); this.broadcastQueue();
          }
        } else if (event === "cancelQueue") { this.removeFromAllQueues(meta.key); this.broadcastQueue(); }
        else if (event === "createCustomRoom") {
          const quota = this.getCustomRoomQuotaInfo(sess.userId);
          if (quota.remaining <= 0) {
            return this.sendSocket(ws, { event: "roomError", data: "Kuota buat Custom Room hari ini sudah habis (maks 3x/hari)." });
          }
          this.consumeCustomRoomQuota(sess.userId);
          this.evictPlayerFromRooms(meta.key, false);
          const maxPlayers = [2, 3, 4].includes(Number(data?.maxPlayers)) ? Number(data.maxPlayers) : 4;
          const code = "RM" + Math.random().toString(36).slice(2, 6).toUpperCase();
          const room = { code, mode: "custom", hostKey: meta.key, maxPlayers, players: [{ key: meta.key, userId: sess.userId, name: sess.username }], invitedKeys: [], started: false };
          this.rooms.set(code, room); sess.roomCode = code; this.markDirty(); await this.persist();
          this.sendSocket(ws, { event: "roomCreated", data: { roomCode: code, maxPlayers, canDeleteRoom: true, uiStyle: "matching-card", customRoomQuota: this.getCustomRoomQuotaInfo(sess.userId) } });
          this.broadcastLobby(room);
        } else if (event === "deleteCustomRoom") {
          const code = String(data?.roomCode || sess.roomCode || "").trim().toUpperCase();
          const room = this.rooms.get(code);
          if (!room || room.mode !== "custom") return this.sendSocket(ws, { event: "roomError", data: "Custom room tidak ditemukan." });
          if (room.hostKey !== meta.key && room.players[0]?.key !== meta.key) {
            return this.sendSocket(ws, { event: "roomError", data: "Hanya pembuat room yang bisa menghapus room." });
          }
          for (const p of room.players) {
            const s = this.sessions.get(p.key); if (s) s.roomCode = null;
            this.emitToUser(p.key, "customRoomDeleted", { roomCode: code, reason: "Room dihapus oleh host." });
          }
          this.rooms.delete(code);
          this.markDirty(); await this.persist();
        } else if (event === "leaveCustomRoom") {
          const code = String(data?.roomCode || sess.roomCode || "").trim().toUpperCase();
          const room = this.rooms.get(code);
          if (!room || room.mode !== "custom") return;
          if (room.hostKey === meta.key || room.players[0]?.key === meta.key) {
            for (const p of room.players) {
              const s = this.sessions.get(p.key); if (s) s.roomCode = null;
              this.emitToUser(p.key, "customRoomDeleted", { roomCode: code, reason: "Host keluar, room dihapus." });
            }
            this.rooms.delete(code);
          } else {
            room.players = room.players.filter((p) => p.key !== meta.key);
            room.invitedKeys = (room.invitedKeys || []).filter((k) => k !== meta.key);
            const s = this.sessions.get(meta.key); if (s) s.roomCode = null;
            this.sendSocket(ws, { event: "leftCustomRoom", data: { roomCode: code } });
            if (room.players.length === 0) this.rooms.delete(code);
            else this.broadcastLobby(room);
          }
          this.markDirty(); await this.persist();
        } else if (event === "joinCustomRoom") {
          const code = String(data || "").trim().toUpperCase(); const room = this.rooms.get(code);
          if (!room || room.mode !== "custom") return this.sendSocket(ws, { event: "roomError", data: "Custom room tidak ditemukan." });
          if (!room.players.some((p) => p.key === meta.key)) {
            if (room.players.length >= (room.maxPlayers || 4)) return this.sendSocket(ws, { event: "roomError", data: "Room penuh." });
            room.players.push({ key: meta.key, userId: sess.userId, name: sess.username });
          }
          sess.roomCode = code; this.markDirty(); await this.persist();
          this.sendSocket(ws, { event: "roomJoined", data: { roomCode: code, canQuit: true, uiStyle: "matching-card" } }); this.broadcastLobby(room);
          if (room.started) await this.broadcastRoomState(room);
        } else if (event === "requestStartRoom") {
          const room = this.rooms.get(sess.roomCode); if (!room || room.players.length < 2) return this.sendSocket(ws, { event: "gameError", data: "Minimal 2 pemain!" });
          this.startRoomGame(room, { isRematch: false }); this.markDirty(); await this.persist();
        } else if (event === "playCards") {
          const room = this.rooms.get(sess.roomCode); if (!room || !room.started || room.players[room.turnIdx]?.key !== meta.key) return;
          const ids = new Set(data?.cardIds || []);
          await this.applyPlay(room, { key: meta.key, userId: sess.userId, name: sess.username }, (room.hands[meta.key] || []).filter((c) => ids.has(c.id)));
          await this.scheduleNextAlarm();
        } else if (event === "passTurn") {
          const room = this.rooms.get(sess.roomCode); if (!room || !room.started || room.players[room.turnIdx]?.key !== meta.key || !room.lastPlay || room.requireThreeDiamond) return;
          await this.applyPass(room, { key: meta.key, userId: sess.userId, name: sess.username }, false);
          await this.scheduleNextAlarm();
        } else if (event === "votePlayAgain") {
          const room = this.rooms.get(sess.roomCode); if (!room || room.mode !== "classic") return;
          room.playAgainVotes = room.playAgainVotes || [];
          if (!room.playAgainVotes.includes(meta.key)) room.playAgainVotes.push(meta.key);
          const votedNames = room.players.filter((p) => room.playAgainVotes.includes(p.key)).map((p) => p.name);
          for (const p of room.players) this.emitToUser(p.key, "playAgainUpdate", { votesCount: room.playAgainVotes.length, totalPlayers: room.players.length, votedNames });
          if (room.players.length >= 2 && room.playAgainVotes.length >= room.players.length) this.startRoomGame(room, { isRematch: true, starterKey: room.lastWinnerKey });
          this.markDirty(); await this.persist();
        } else if (event === "leaveRoomNow") { this.evictPlayerFromRooms(meta.key, true); this.markDirty(); await this.persist(); }
        else if (event === "surrenderAndLeave") {
          const room = this.rooms.get(sess.roomCode);
          if (room && room.started) await this.handleSurrender(room, meta.key);
        }
      } catch {}
    });

    ws.addEventListener("close", async () => {
      try {
        this.wsMeta.delete(ws); if (!meta.key) return;
        const map = this.sockets.get(meta.key); if (map && map.get(sid) === ws) { map.delete(sid); if (!map.size) this.sockets.delete(meta.key); }
        this.removeFromAllQueues(meta.key);
        const s = this.sessions.get(meta.key); if (s) { s.isOffline = true; this.markDirty(); }
        const activeRoom = this.findRoomByPlayerKey(meta.key);
        if (activeRoom && activeRoom.started) {
          activeRoom.disconnectDeadlines = activeRoom.disconnectDeadlines || {};
          if (!activeRoom.disconnectDeadlines[meta.key]) activeRoom.disconnectDeadlines[meta.key] = Date.now() + 60000;
          this.markDirty();
        }
        await this.persist(); this.broadcastQueue(); this.broadcastPresence();
      } catch {}
    });
  }
}
