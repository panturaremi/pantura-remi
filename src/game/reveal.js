// Kartu penutup, perbaikan meteran Forth REM, leaderboard tanpa bot, Challenge langsung main, pengaman anti-macet.
import { RemRoomDO as Base } from "./room-coins.js";
import { RemRoomDO as Forth } from "./forth-rem.js";

export class RemRoomDO extends Base {
  // forth-rem dan challenge sama-sama punya record(): bedakan dari argumennya.
  record(target, winnerKey) {
    return typeof target === "string" ? Forth.prototype.record.call(this, target) : super.record(target, winnerKey);
  }

  // ID di bawah 6 digit adalah akun cadangan nama bot.
  sendSocket(ws, message) {
    if (message?.event === "boardData") message = { ...message, data: { ...message.data, top: message.data.top.filter((r) => String(r.userId).length >= 6) } };
    return super.sendSocket(ws, message);
  }

  // Challenge tidak memakai lobby: langsung mulai.
  broadcastLobby(room) {
    if (!room.gang || room.started) return super.broadcastLobby(room);
    this.startRoomGame(room, { isRematch: false });
    this.markDirty();
    this.persist().catch((e) => console.error("challenge", e));
  }

  // Selama permainan, database yang lambat tidak boleh menahan giliran.
  fsGetPlayers(...args) {
    const started = Date.now();
    const request = super.fsGetPlayers(...args).then((list) => {
      const ms = Date.now() - started;
      if (ms > 2000) console.error(`firestore lambat: ${ms} ms`);
      if (!list?.length) return this.lastPlayers || list;
      this.lastPlayers = list;
      return list;
    });
    if (!this.broadcasting || !this.lastPlayers) return request;
    let timer;
    const fallback = new Promise((resolve) => {
      timer = setTimeout(() => {
        console.error("firestore lebih dari 3 detik, pakai data tersimpan");
        resolve(this.lastPlayers);
      }, 3000);
    });
    request.catch((e) => console.error("firestore", e));
    return Promise.race([request, fallback]).finally(() => clearTimeout(timer));
  }

  async broadcastRoomState(room) {
    this.guardTurn(room);
    this.broadcasting = (this.broadcasting || 0) + 1;
    try {
      return await super.broadcastRoomState(room);
    } finally {
      this.broadcasting--;
    }
  }

  // Pengaman: kalau 4 detik setelah batas waktu giliran belum berpindah, paksa jalan.
  guardTurn(room) {
    this.guards ||= new Map();
    clearTimeout(this.guards.get(room.code));
    const turn = room.turnIdx, limit = room.turnDeadline;
    if (!room.started || !limit) return;
    const wait = Math.max(0, Math.max(limit, room.preStartUntil || 0) - Date.now()) + 4000;
    this.guards.set(room.code, setTimeout(() => this.unstick(room, turn, limit).catch((e) => console.error("anti-macet gagal", e?.stack || e)), wait));
  }

  async unstick(room, turn, limit) {
    const stuck = () => this.rooms.get(room.code) === room && room.started && room.turnIdx === turn && room.turnDeadline === limit;
    if (!stuck()) return;
    const player = room.players[turn], hand = room.hands?.[player.key] || [];
    console.error(`macet: room ${room.code}, giliran ${player.name}, sisa ${hand.length}, meja ${room.lastPlay?.type || "kosong"}, REM ${!!room.remActive}, gang ${room.gang || "-"}`);
    try {
      if (room.lastPlay && !room.requireThreeDiamond && room.remHolderKey !== player.key) await this.applyPass(room, player, false);
      else {
        const card = (room.requireThreeDiamond && hand.find((c) => c.id === "3♦")) || hand[0];
        if (card) await this.applyPlay(room, player, [card]);
      }
      this.markDirty();
      await this.persist();
    } finally {
      // Kalau langkah paksa pun ditolak, coba lagi nanti.
      if (stuck()) await this.broadcastRoomState(room);
    }
  }

  async finishMatch(room, winnerKey, reason, bombedKey = null) {
    const forth = reason === "Forth REM";
    // BOM di 2-3 pemain tidak mengakhiri pertandingan.
    const continues = bombedKey && !forth && room.players.length < 4 && (room.hands[winnerKey] || []).length;
    if (!continues) {
      const name = (key) => room.players.find((p) => p.key === key)?.name;
      const data = {
        play: forth ? null : room.tablePile?.[room.tablePile.length - 1] || null,
        winner: name(winnerKey),
        loser: name(bombedKey),
        hands: forth ? room.players.map((p) => ({ name: p.name, cards: [...(room.hands[p.key] || [])].sort((a, b) => a.power - b.power) })) : null,
      };
      for (const p of room.players) this.emitToUser(p.key, "reveal", data);
    }
    return super.finishMatch(room, winnerKey, reason, bombedKey);
  }
}
