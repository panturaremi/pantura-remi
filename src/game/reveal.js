// Kartu penutup, perbaikan meteran Forth REM, leaderboard tanpa bot, Challenge langsung main.
import { RemRoomDO as Base } from "./room-security.js";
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
