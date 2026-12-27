// Kartu pertama wajib satu kartu, Full House disebut Oss, dan info kartu tertua di hasil.
import { RemRoomDO as Base } from "./room-ping.js";
import { getRankTierInfo } from "./ranks.js";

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

  // Panel admin: achievement satu pemain.
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/yuki/achievements") return super.fetch(request);
    await this.ensureLoaded();
    const headers = this.corsHeaders();
    if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false, error: "Sesi admin habis." }, { status: 401, headers });
    const id = String(url.searchParams.get("userId") || "");
    const player = (await this.fsGetPlayers()).find((p) => p.userId === id);
    if (!player) return Response.json({ ok: false, error: "Pemain tidak ditemukan." }, { headers });
    const saved = (await this.state.storage.get(`ach:${id}`)) || { peak: 0, feats: {}, gangs: {} };
    const peak = Math.max(saved.peak || 0, player.rankPoints || 0);
    const challenge = this.challenge?.[id] || { cupu: { streak: 0, done: false }, berbakat: { played: 0, wins: 0 } };
    return Response.json({ ok: true, peak, tier: getRankTierInfo(peak).name, feats: saved.feats, gangs: saved.gangs, challenge }, { headers });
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
    // Kartu tertua ikut di data hasil, bukan pesan terpisah.
    if (event === "gameEndedDelayed" && data?.summary) data = { ...data, summary: data.summary.map((s) => ({ ...s, oldest: this.oldestNow?.[s.name] || "-" })) };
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
    this.oldestNow = oldest;
    return super.finishMatch(room, ...rest);
  }
}
