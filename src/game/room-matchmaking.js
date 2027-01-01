// Menyambungkan aturan match-rules ke antrean Rank yang sudah ada (this.rankQueue).
import { RemRoomDO as Base } from "./room-score.js";
import { findMatches, nextCheck, SEATS } from "./match-rules.js";

const BOT_NAMES = ["Gojo", "Newton", "Admin"];

export class RemRoomDO extends Base {
  // joinRankQueue ditangani di sini, supaya antrean lama tidak langsung memulai pertandingan.
  async gate(ws, ev, ip) {
    if (!(await super.gate(ws, ev, ip))) return false;
    let event = "";
    try { event = JSON.parse(ev.data).event; } catch {}
    if (event !== "joinRankQueue") return true;
    await this.ensureLoaded();
    const meta = this.wsMeta.get(ws), s = meta?.key ? this.sessions.get(meta.key) : null;
    if (s && !meta.isReplaced && s.sessionId === meta.sid) await this.joinRank(meta.key, s);
    return false;
  }

  async joinRank(key, s) {
    const points = (await this.fsGetPlayers()).find((p) => p.userId === s.userId)?.rankPoints || 0;
    if ([...this.rooms.values()].some((r) => r.started && r.players.some((p) => p.key === key))) return;
    // Menekan Start lagi tidak mengulang timer.
    const joinedAt = this.rankQueue.get(key)?.joinedAt ?? Date.now();
    this.removeFromAllQueues(key);
    this.rankQueue.set(key, { key, userId: s.userId, name: s.username, points, joinedAt });
    this.broadcastQueue();
    await this.matchRank();
  }

  broadcastQueue() {
    super.broadcastQueue();
    clearTimeout(this.matchTimer);
    const now = Date.now(), at = nextCheck([...this.rankQueue.values()], now);
    if (at) this.matchTimer = setTimeout(() => this.matchRank().catch((e) => console.error("matchmaking", e)), at - now);
  }

  // Timer 20 detik lama diarahkan ke pencocokan yang sama.
  async fillRank() {
    this.rankTimer = null;
    await this.matchRank();
  }

  async matchRank() {
    const matches = findMatches([...this.rankQueue.values()], Date.now());
    if (!matches.length) return;
    // Dikeluarkan dari antrean sebelum ada await, supaya tidak masuk dua pertandingan.
    for (const match of matches) for (const p of match.players) this.rankQueue.delete(p.key);
    for (const match of matches) {
      let code;
      do { code = "RNK" + Math.floor(1000 + Math.random() * 9000); } while (this.rooms.has(code));
      const bots = BOT_NAMES.slice(0, match.bots).map((name) => ({ key: `bot:${code}:${name}`, userId: `bot-${name}`, name, bot: true }));
      // botSource disimpan untuk tahap AI geng; saat ini semua bot bermain sebagai Geng Berbakat.
      const room = { code, mode: "rank", pro: match.bots > 0, botSource: match.source, maxPlayers: SEATS, players: [...match.players, ...bots], started: false };
      this.rooms.set(code, room);
      for (const p of match.players) { const s = this.sessions.get(p.key); if (s) s.roomCode = code; }
      this.startRoomGame(room, { isRematch: false });
    }
    this.markDirty();
    await this.persist();
    this.broadcastQueue();
  }
}
