// Kirim kartu penutup ke semua pemain sebelum hasil pertandingan.
import { RemRoomDO as Base } from "./achievement.js";

export class RemRoomDO extends Base {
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
