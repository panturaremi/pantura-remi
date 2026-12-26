// Kartu pertama wajib satu kartu, Full House disebut Oss, dan info kartu tertua di hasil.
import { RemRoomDO as Base } from "./room-ping.js";

// Tidak ada lawannya: Tris As, Oss As, dan seri (biasa atau flush) yang kartu tertuanya As waru (♠).
const unbeatable = (c) =>
  ((c?.type === "TRIPLE" || c?.type === "FULL_HOUSE") && c.rank === "A") ||
  ((c?.type === "STRAIGHT" || c?.type === "STRAIGHT_FLUSH") && c.cards.some((x) => x.id === "A♠"));

export class RemRoomDO extends Base {
  // Yang lain otomatis lewat, sehingga pemain ini langsung jalan lagi.
  async applyPlay(room, player, picked) {
    const combo = this.classifyCombo(picked);
    const result = await super.applyPlay(room, player, picked);
    if (room.remActive || !unbeatable(combo)) return result;
    for (let i = 1; i < room.players.length; i++) {
      const next = room.players[room.turnIdx];
      if (!room.started || room.finished || !room.lastPlay || next.key === player.key || !(room.hands?.[player.key] || []).length) break;
      await this.applyPass(room, next, false);
    }
    return result;
  }

  classifyCombo(cards) {
    const combo = super.classifyCombo(cards);
    if (combo?.type === "FULL_HOUSE") combo.label = "Oss";
    return combo;
  }

  canBeat(combo, lastPlay, room) {
    if (room?.requireThreeDiamond && combo.type !== "SINGLE") {
      this.openingBlocked = room.players[room.turnIdx]?.key;
      return false;
    }
    return super.canBeat(combo, lastPlay, room);
  }

  // Pilihan bot yang memakai simulasi juga dibatasi satu kartu di awal.
  legal(sim) {
    const moves = super.legal(sim);
    return sim.three ? moves.filter((m) => !m || m.combo.type === "SINGLE") : moves;
  }

  emitToUser(key, event, data) {
    if (event === "gameError" && this.openingBlocked === key) data = "Awal game wajib 1 kartu (3♦)!";
    if (event === "gameError") this.openingBlocked = null;
    return super.emitToUser(key, event, data);
  }

  async finishMatch(room, ...rest) {
    const oldest = {};
    for (const p of room.players) {
      const top = [...(room.hands?.[p.key] || [])].sort((a, b) => b.power - a.power)[0];
      oldest[p.name] = top?.id || "-";
    }
    for (const p of room.players) if (!p.bot) this.emitToUser(p.key, "oldest", oldest);
    return super.finishMatch(room, ...rest);
  }
}
