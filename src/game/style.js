// Opponent modeling: bot mempelajari kebiasaan pemain lalu memakainya saat menebak langkah pemain di MCTS.
import { RemRoomDO as Base } from "./mcts.js";

// [kejadian, kesempatan] untuk: menahan kartu walau bisa membalas, membuang 2 saat kartu masih banyak, membuka dengan kombinasi.
const blank = () => ({ hold: [0, 0], earlyTwo: [0, 0], multi: [0, 0] });
// Dicampur dengan tebakan awal supaya beberapa langkah pertama tidak terlalu dipercaya.
const rate = ([yes, all], prior) => (yes + prior * 8) / (all + 8);

export class RemRoomDO extends Base {
  observe(room, userId, key, yes) {
    const o = ((room.obs ||= {})[userId] ||= blank());
    o[key][0] += yes ? 1 : 0;
    o[key][1]++;
  }

  canAnswer(room, player) {
    return this.combosOf(room.hands[player.key] || []).some((o) => this.canBeat(o.combo, room.lastPlay, room));
  }

  async applyPlay(room, player, picked) {
    const human = room.players.find((p) => p.key === player.key && !p.bot);
    const lead = !room.lastPlay, before = (room.hands?.[player.key] || []).length;
    const result = await super.applyPlay(room, player, picked);
    if (human && (room.hands?.[player.key] || []).length < before) {
      if (lead) this.observe(room, human.userId, "multi", picked.length > 1);
      else this.observe(room, human.userId, "hold", false);
      if (before > 6) this.observe(room, human.userId, "earlyTwo", picked.some((c) => c.rank === "2"));
    }
    return result;
  }

  async applyPass(room, player, isTimeout) {
    const human = room.players.find((p) => p.key === player.key && !p.bot);
    // Lewat karena waktu habis bukan pilihan pemain.
    if (human && !isTimeout && this.canAnswer(room, player)) this.observe(room, human.userId, "hold", true);
    return super.applyPass(room, player, isTimeout);
  }

  async finishMatch(room, ...rest) {
    for (const [userId, seen] of Object.entries(room.obs || {})) {
      const all = (await this.state.storage.get(`style:${userId}`)) || blank();
      for (const k of Object.keys(all)) { all[k][0] += seen[k][0]; all[k][1] += seen[k][1]; }
      await this.state.storage.put(`style:${userId}`, all);
    }
    room.obs = {};
    return super.finishMatch(room, ...rest);
  }

  async botMove(room, bot) {
    if (room.gang) {
      this.styles ||= new Map();
      for (const p of room.players) if (!p.bot) this.styles.set(p.userId, (await this.state.storage.get(`style:${p.userId}`)) || blank());
    }
    return super.botMove(room, bot);
  }

  legal(sim) {
    const player = sim.players[sim.turn];
    this.model = player.bot ? null : this.styles?.get(player.userId) || null;
    return super.legal(sim);
  }

  quick(moves) {
    const m = this.model;
    let plays = moves.filter(Boolean);
    if (!m || !plays.length) return super.quick(moves);
    const canPass = moves.length > plays.length;
    if (canPass && Math.random() < rate(m.hold, 0.15)) return null;
    if (!canPass) {
      const wanted = plays.filter((o) => (o.cards.length > 1) === Math.random() < rate(m.multi, 0.5));
      if (wanted.length) plays = wanted;
    }
    if (Math.random() >= rate(m.earlyTwo, 0.1)) {
      const saved = plays.filter((o) => !o.cards.some((c) => c.rank === "2"));
      if (saved.length) plays = saved;
    }
    return super.quick(plays);
  }
}
