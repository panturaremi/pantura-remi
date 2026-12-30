// Ping antar pemain, hitung mundur AFK 30 detik, dan kartu 2 saat dominan.
import { RemRoomDO as Base } from "./room-board.js";

const AFK = 30000;

export class RemRoomDO extends Base {
  // Kartu 2 yang dibuang saat dominan hanyalah kartu terkecil: bukan REM dan tidak membuat dominan lagi.
  async applyPlay(room, player, picked) {
    const plain = picked?.length === 1 && picked[0].rank === "2" && room.freeDiscardForKey === player.key;
    const suit = plain ? picked[0].suit : null, id = plain ? picked[0].id : null;
    const result = await super.applyPlay(room, player, picked);
    const hand = room.hands?.[player.key] || [];
    // Ditolak (kartu masih di tangan) atau permainan sudah selesai: biarkan.
    if (!plain || !room.started || !hand.length || hand.some((c) => c.id === id)) return result;
    let next = room.players.findIndex((p) => p.key === player.key);
    for (let i = 0; i < room.players.length; i++) {
      next = (next + 1) % room.players.length;
      if ((room.hands[room.players[next].key] || []).length) break;
    }
    Object.assign(room, { lastPlay: { type: "SINGLE", len: 1, top: -1, suit, rank: "3" }, lastLeaderKey: player.key, passCount: 0, remActive: false, remHolderKey: null, freeDiscardForKey: null, turnIdx: next, turnDeadline: Date.now() + 15000 });
    this.markDirty();
    await this.persist();
    await this.broadcastRoomState(room);
    return result;
  }

  // Kirim sisa waktu tiap pemain yang AFK; batas putus koneksi dipotong jadi 30 detik.
  sendAfk(room) {
    const left = {}, now = Date.now();
    for (const [key, deadline] of Object.entries(room.disconnectDeadlines || {})) {
      room.disconnectDeadlines[key] = Math.min(deadline, now + AFK);
      const userId = room.players.find((p) => p.key === key)?.userId;
      if (userId) left[userId] = room.disconnectDeadlines[key] - now;
    }
    for (const p of room.players) if (!p.bot) this.emitToUser(p.key, "afk", left);
  }

  async broadcastRoomState(room) {
    await super.broadcastRoomState(room);
    if (room.started) this.sendAfk(room);
  }

  async abortMatchPenalty(room, key, reason) {
    return super.abortMatchPenalty(room, key, String(reason).startsWith("offline") ? "AFK 30 detik" : reason);
  }

  // Pemain keluar dari aplikasi (away) atau kembali (back).
  async setAway(key, away) {
    const room = this.findRoomByPlayerKey(key), s = this.sessions.get(key);
    if (!s) return;
    // "Masih di sini" dikirim berkala; tidak perlu apa-apa kalau memang tidak sedang AFK.
    if (!away && !s.isOffline && !room?.disconnectDeadlines?.[key]) return;
    s.isOffline = away;
    if (!room?.started) return;
    room.disconnectDeadlines ||= {};
    if (away) room.disconnectDeadlines[key] ||= Date.now() + AFK;
    else delete room.disconnectDeadlines[key];
    this.sendAfk(room);
    this.markDirty();
    await this.persist();
  }

  handleSocket(ws, params, ...rest) {
    const sid = String(params.get("sid") || "").trim();
    let key = null;
    // Didaftarkan sebelum listener bawaan, yang menghapus data socket.
    ws.addEventListener("close", () => { key = this.wsMeta.get(ws)?.key || null; });
    ws.addEventListener("message", (ev) => {
      try {
        const { event, data } = JSON.parse(ev.data);
        if (!["myPing", "away", "back", "playCards", "passTurn"].includes(event)) return;
        const meta = this.wsMeta.get(ws);
        const s = meta?.key ? this.sessions.get(meta.key) : null;
        if (event !== "myPing") {
          // Melempar atau lewat juga bukti pemain masih ada.
          if (s?.sessionId === sid) this.setAway(meta.key, event === "away").catch((e) => console.error("afk", e));
          return;
        }
        const room = s && s.sessionId === sid ? this.rooms.get(s.roomCode) : null;
        const ms = Math.round(Number(data?.ms));
        if (!room?.started || !(ms >= 0)) return;
        for (const p of room.players) if (!p.bot) this.emitToUser(p.key, "roomPing", { userId: s.userId, ms: Math.min(ms, 9999) });
      } catch (e) { console.error("room-ping", e); }
    });
    super.handleSocket(ws, params, ...rest);
    // Dijalankan sesudah listener bawaan memasang batas waktu.
    ws.addEventListener("close", () => {
      const room = key && this.findRoomByPlayerKey(key);
      if (!room?.started) return;
      this.sendAfk(room);
      this.markDirty();
      this.persist().catch((e) => console.error("afk", e));
    });
  }
}
