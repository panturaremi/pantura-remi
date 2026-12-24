// Tambahan di atas room-engine.js: room berkode untuk semua mode, bot, dan pemulihan sesi.
import { RemRoomDO as Base } from "./room-engine.js";
import { SERIES_RANKS, getRankTierInfo } from "./rules.js";

const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const isBomb = (c) => c.type === "FOUR" || (c.type === "STRAIGHT_FLUSH" && c.len >= 5);

export class RemRoomDO extends Base {
  constructor(state, env) {
    super(state, env);
    this.botTimers = new Map();
  }

  handleSocket(ws, params, ...rest) {
    const sid = String(params.get("sid") || "").trim();
    // Didaftarkan sebelum listener bawaan supaya slot bot bisa dikosongkan lebih dulu.
    ws.addEventListener("message", async (ev) => {
      try {
        const { event, data } = JSON.parse(ev.data);
        const meta = this.wsMeta.get(ws);
        if (!meta) return;
        if (event === "joinCustomRoom") {
          const room = this.rooms.get(String(data || "").trim().toUpperCase());
          if (meta.key && room && !room.started && !room.players.some((p) => p.key === meta.key) && room.players.length >= room.maxPlayers) {
            const i = room.players.map((p) => !!p.bot).lastIndexOf(true);
            if (i >= 0) room.players.splice(i, 1);
          }
          return;
        }
        if (!["resumeSession", "logoutSession", "changePassword", "createModeRoom"].includes(event)) return;
        await this.ensureLoaded();
        if (event === "resumeSession") return await this.resume(ws, meta, sid, data);
        const s = this.sessions.get(meta.key);
        if (!meta.key || meta.isReplaced || !s || s.sessionId !== sid) return;
        if (event === "logoutSession") { this.sessions.delete(meta.key); this.markDirty(); return await this.persist(); }
        if (event === "changePassword") return await this.changePassword(ws, meta.key, data);
        await this.createModeRoom(ws, meta.key, s, data);
      } catch (e) { console.error("room-modes", e); }
    });
    super.handleSocket(ws, params, ...rest);
  }

  async resume(ws, meta, sid, data) {
    const key = this.norm(data?.username), s = this.sessions.get(key);
    const acc = s && sid.length >= 32 && s.sessionId === sid ? (await this.fsGetPlayers(true)).find((x) => this.norm(x.username) === key && x.userId === s.userId) : null;
    if (!acc) return this.sendSocket(ws, { event: "authError", data: "SESI_HABIS" });
    const ban = this.getActiveBan(acc.userId, acc.username);
    if (ban) return this.sendSocket(ws, { event: "accountBanned", data: ban });
    Object.assign(meta, { key, userId: acc.userId, username: acc.username });
    let map = this.sockets.get(key);
    if (!map) { map = new Map(); this.sockets.set(key, map); }
    map.set(sid, ws);
    const room = this.findRoomByPlayerKey(key);
    if (room?.disconnectDeadlines) delete room.disconnectDeadlines[key];
    s.isOffline = false; s.roomCode = room ? room.code : null;
    this.markDirty(); await this.persist();
    this.sendSocket(ws, { event: "authSuccess", data: { profile: { userId: acc.userId, name: acc.username, email: acc.email, rankPoints: acc.rankPoints, tierInfo: getRankTierInfo(acc.rankPoints), creditScore: acc.creditScore, wins: acc.wins, losses: acc.losses }, customRoomQuota: this.getCustomRoomQuotaInfo(acc.userId) } });
    this.emitFriendsPayload(acc.userId, key);
    this.broadcastPresence();
    if (room?.started) await this.broadcastRoomState(room);
  }

  async changePassword(ws, key, data) {
    const acc = (await this.fsGetPlayers(true)).find((x) => this.norm(x.username) === key);
    const next = String(data?.newPassword || "").trim();
    if (!acc || next.length < 4 || acc.passHash !== (await this.sha256(`${key}:${String(data?.oldPassword || "").trim()}`))) return this.sendSocket(ws, { event: "gameError", data: "Password lama salah atau password baru kurang dari 4 karakter." });
    const ok = await this.fsPatchPlayer(acc.docId, { passHash: { stringValue: await this.sha256(`${key}:${next}`) } }, ["passHash"]);
    this.sendSocket(ws, ok ? { event: "accountUpdated", data: { message: "Password diganti." } } : { event: "gameError", data: "Gagal menyimpan password." });
  }

  async createModeRoom(ws, key, sess, data) {
    const playMode = ["rank", "classic", "vsai"].includes(data?.mode) ? data.mode : "classic";
    const size = Number(data?.maxPlayers);
    const maxPlayers = playMode === "rank" || ![2, 3, 4].includes(size) ? 4 : size;
    this.evictPlayerFromRooms(key, false);
    let code;
    do { code = Array.from({ length: 6 }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join(""); } while (this.rooms.has(code));
    const players = [{ key, userId: sess.userId, name: sess.username }];
    if (playMode === "vsai") {
      for (let i = 1; i < maxPlayers; i++) players.push({ key: `bot:${code}:${i}`, userId: `bot${i}`, name: `Bot ${i}`, bot: true });
    }
    // quotaCharged true: kuota 3x/hari hanya untuk mode Custom.
    const room = { code, mode: "custom", playMode, level: String(data?.difficulty || "normal"), hostKey: key, hostUserId: sess.userId, maxPlayers, players, invitedKeys: [], started: false, quotaCharged: true };
    this.rooms.set(code, room);
    sess.roomCode = code;
    this.markDirty(); await this.persist();
    this.sendSocket(ws, { event: "roomCreated", data: { roomCode: code, maxPlayers } });
    this.broadcastLobby(room);
  }

  startRoomGame(room, opts = {}) {
    if (room.playMode === "rank" || room.playMode === "classic") {
      if (room.playMode === "rank" && room.players.length < 4) {
        for (const p of room.players) this.emitToUser(p.key, "gameError", "Ranked wajib 4 pemain.");
        return;
      }
      room.mode = room.playMode;
    }
    super.startRoomGame(room, opts);
  }

  evictPlayerFromRooms(key, keepFinishedRoom = false) {
    super.evictPlayerFromRooms(key, keepFinishedRoom);
    for (const [code, room] of Array.from(this.rooms.entries())) {
      if (room.players.every((p) => p.bot)) this.rooms.delete(code);
    }
  }

  async broadcastRoomState(room) {
    await super.broadcastRoomState(room);
    const bot = room.players[room.turnIdx];
    if (!room.started || !bot?.bot) return;
    clearTimeout(this.botTimers.get(room.code));
    const delay = Math.max(0, (room.preStartUntil || 0) - Date.now()) + 1500;
    this.botTimers.set(room.code, setTimeout(async () => {
      if (this.rooms.get(room.code) !== room || !room.started || room.players[room.turnIdx]?.key !== bot.key) return;
      try { await this.botMove(room, bot); } catch (e) { console.error("bot", e); }
    }, delay));
  }

  // Easy: kartu tunggal, tanpa REM dan BOM. Medium: REM, tanpa BOM. Hard: REM dan BOM.
  async botMove(room, bot) {
    const hand = room.hands[bot.key] || [];
    const lead = !room.lastPlay;
    const groups = [];
    for (const c of hand) {
      groups.push([c]);
      const same = hand.filter((x) => x.rank === c.rank);
      if (same[0] === c && same.length >= 3) groups.push(same.slice(0, 3));
      if (same[0] === c && same.length === 4) groups.push(same);
    }
    for (let start = 0; start < SERIES_RANKS.length; start++) {
      for (const len of [3, 4, 5]) {
        const ranks = SERIES_RANKS.slice(start, start + len);
        if (ranks.length < len) continue;
        for (const suit of [...new Set(hand.map((c) => c.suit))]) {
          const run = ranks.map((r) => hand.find((c) => c.rank === r && c.suit === suit) || hand.find((c) => c.rank === r));
          if (run.every(Boolean)) groups.push(run);
        }
      }
    }
    const options = groups
      .map((cards) => ({ cards, combo: this.classifyCombo(cards) }))
      .filter(({ cards, combo }) => {
        if (!combo || !this.canBeat(combo, room.lastPlay, room)) return false;
        if (room.requireThreeDiamond && !cards.some((c) => c.id === "3♦")) return false;
        if (room.level === "easy") return combo.type === "SINGLE" && combo.rank !== "2";
        return room.level === "hard" || !isBomb(combo);
      })
      .sort((a, b) => (lead ? b.combo.len - a.combo.len : 0) || a.combo.top - b.combo.top);
    if (options.length) return this.applyPlay(room, bot, options[0].cards);
    if (!lead && !room.requireThreeDiamond) return this.applyPass(room, bot, false);
    const first = (room.requireThreeDiamond && hand.find((c) => c.id === "3♦")) || hand[0];
    if (first) return this.applyPlay(room, bot, [first]);
  }
}
