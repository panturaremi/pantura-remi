// Forth REM, progres kalah beruntun, statistik per mode, dan urutan Seri.
import { RemRoomDO as Base } from "./room-queue.js";
import { SUITS } from "./rules.js";

const NEED = 10;

// Antrean Rank: hanya boleh ada satu pemain dengan Forth REM aktif, sisanya menunggu.
class RankQueue extends Map {
  constructor(isActive) {
    super();
    this.isActive = isActive;
    this.waiting = new Map();
  }
  set(key, value) {
    if (this.isActive?.(value.userId) && [...this.values()].some((p) => p.key !== key && this.isActive(p.userId))) {
      this.waiting.set(key, value);
      return this;
    }
    return super.set(key, value);
  }
  delete(key) {
    this.waiting?.delete(key);
    return super.delete(key);
  }
  clear() {
    this.waiting?.clear();
    super.clear();
  }
}

export class RemRoomDO extends Base {
  constructor(state, env) {
    super(state, env);
    this.frem = {};
    this.modeStats = {};
    this.rankQueue = new RankQueue((userId) => !!this.frem[userId]?.active);
    state.blockConcurrencyWhile(async () => {
      this.frem = (await state.storage.get("frem_v1")) || {};
      this.modeStats = (await state.storage.get("modestat_v1")) || {};
    });
  }

  record(userId) {
    return (this.frem[userId] ||= { streak: 0, active: false });
  }

  count(userId, mode, win) {
    if (mode !== "rank" && mode !== "classic") return;
    const all = (this.modeStats[userId] ||= { rank: { w: 0, l: 0 }, classic: { w: 0, l: 0 } });
    all[mode][win ? "w" : "l"]++;
    if (mode !== "rank") return;
    const r = this.record(userId);
    r.streak = win ? 0 : Math.min(NEED, r.streak + 1);
  }

  async saveForth() {
    await this.state.storage.put("frem_v1", this.frem);
    await this.state.storage.put("modestat_v1", this.modeStats);
  }

  sendForth(key, userId) {
    this.emitToUser(key, "forthRem", { ...this.record(userId), need: NEED, stats: this.modeStats[userId] || { rank: { w: 0, l: 0 }, classic: { w: 0, l: 0 } } });
  }

  handleSocket(ws, params, ...rest) {
    const sid = String(params.get("sid") || "").trim();
    ws.addEventListener("message", async (ev) => {
      try {
        const { event } = JSON.parse(ev.data);
        if (event !== "getForthRem" && event !== "activateForthRem") return;
        const meta = this.wsMeta.get(ws);
        const s = meta?.key ? this.sessions.get(meta.key) : null;
        if (!s || s.sessionId !== sid) return;
        const r = this.record(s.userId);
        if (event === "activateForthRem" && r.streak >= NEED) { r.active = true; await this.saveForth(); }
        this.sendForth(meta.key, s.userId);
      } catch (e) { console.error("forth-rem", e); }
    });
    super.handleSocket(ws, params, ...rest);
  }

  // Seri dibandingkan dari kartu tertua: urutan angka, lalu wajik < keriting < love < waru.
  classifyCombo(cards) {
    const c = super.classifyCombo(cards);
    if (c?.type.startsWith("STRAIGHT")) c.top = c.top * 4 + SUITS.indexOf(c.cards[c.cards.length - 1].suit);
    return c;
  }

  dealWithRareRem4(players) {
    const hands = super.dealWithRareRem4(players);
    const target = this.forceFor;
    if (!target || !hands[target]) return hands;
    // Tukar semua kartu 2 ke tangan pemain yang mengaktifkan Forth REM.
    for (const p of players) {
      if (p.key === target) continue;
      for (let i = 0; i < hands[p.key].length; i++) {
        if (hands[p.key][i].rank !== "2") continue;
        const j = hands[target].findIndex((c) => c.rank !== "2");
        [hands[p.key][i], hands[target][j]] = [hands[target][j], hands[p.key][i]];
      }
    }
    for (const k of Object.keys(hands)) hands[k].sort((a, b) => a.power - b.power);
    return hands;
  }

  startRoomGame(room, opts = {}) {
    const user = room.mode === "rank" && room.players.find((p) => this.frem[p.userId]?.active);
    this.forceFor = user ? user.key : null;
    super.startRoomGame(room, opts);
    this.forceFor = null;
    if (user) {
      Object.assign(this.record(user.userId), { active: false, streak: 0 });
      this.saveForth();
    }
    // Pemain yang menunggu dimasukkan kembali ke antrean.
    const next = this.rankQueue.waiting.values().next().value;
    if (next) { this.rankQueue.waiting.delete(next.key); this.rankQueue.set(next.key, next); }

    const winner = room.started && room.players.find((p) => (room.hands[p.key] || []).filter((c) => c.rank === "2").length === 4);
    if (!winner) return;
    const strength = (p) => Math.max(...room.hands[p.key].map((c) => c.power));
    const loser = room.players.filter((p) => p !== winner).sort((a, b) => strength(b) - strength(a))[0];
    setTimeout(() => this.finishMatch(room, winner.key, "Forth REM", loser.key).catch((e) => console.error("forth-rem", e)), 3000);
  }

  async finishMatch(room, winnerKey, reason, bombedKey = null) {
    const mode = room.mode, players = room.players.filter((p) => !p.bot);
    const dominantOnly = bombedKey && reason !== "Forth REM" && room.players.length < 4 && (room.hands[winnerKey] || []).length;
    if (reason === "Forth REM") {
      // Lewati aturan BOM 2-3 pemain, dan jangan dihitung sebagai kena BOM.
      await Object.getPrototypeOf(Base.prototype).finishMatch.call(this, room, winnerKey, reason, bombedKey);
      const victim = players.find((p) => p.key === bombedKey);
      if (victim) {
        const bombed = (await this.state.storage.get("bombed_v1")) || {};
        bombed[victim.userId] = Math.max(0, (bombed[victim.userId] || 1) - 1);
        await this.state.storage.put("bombed_v1", bombed);
      }
    } else await super.finishMatch(room, winnerKey, reason, bombedKey);
    if (dominantOnly) return;
    for (const p of players) this.count(p.userId, mode, p.key === winnerKey);
    await this.saveForth();
    for (const p of players) this.sendForth(p.key, p.userId);
  }

  async handleSurrender(room, playerKey) {
    const p = room.players.find((x) => x.key === playerKey), mode = room.mode;
    await super.handleSurrender(room, playerKey);
    if (p) { this.count(p.userId, mode, false); await this.saveForth(); this.sendForth(playerKey, p.userId); }
  }
}
