// Geng Berbakat: Information Set MCTS. Bot tidak mengintip kartu lawan; kartu yang belum terlihat diacak tiap simulasi.
import { RemRoomDO as Base } from "./achievement.js";
import { RANKS, SERIES_RANKS, SUITS } from "./rules.js";

const ITERATIONS = 1500; // Date.now() tidak maju saat Worker sedang menghitung, jadi dibatasi jumlah.
const REM_RISK = 0.02; // REM ditahan kalau peluang lawan memegang BOM di atas 2%
const DECK = RANKS.flatMap((rank, r) => SUITS.map((suit, s) => ({ id: `${rank}${suit}`, rank, suit, power: r * 4 + s })));
const isBomb = (c) => c.type === "FOUR" || (c.type === "STRAIGHT_FLUSH" && c.len >= 5);
const keyOf = (move) => (move ? move.cards.map((c) => c.id).sort().join() : "pass");
const isTwo = (move) => move && move.cards.length === 1 && move.cards[0].rank === "2";

// Forth (hanya untuk REM pertama) atau seri flush 5+.
function hasBomb(hand, forth) {
  const count = {};
  for (const c of hand) count[c.rank] = (count[c.rank] || 0) + 1;
  if (forth && Object.values(count).includes(4)) return true;
  return SUITS.some((suit) => {
    let run = 0;
    return SERIES_RANKS.some((r) => (run = hand.some((c) => c.suit === suit && c.rank === r) ? run + 1 : 0) >= 5);
  });
}

export class RemRoomDO extends Base {
  startRoomGame(room, opts) {
    room.played = [];
    super.startRoomGame(room, opts);
  }

  async applyPlay(room, player, picked) {
    const result = await super.applyPlay(room, player, picked);
    const held = new Set((room.hands?.[player.key] || []).map((c) => c.id));
    (room.played ||= []).push(...picked.filter((c) => !held.has(c.id)).map((c) => c.id));
    return result;
  }

  combosOf(hand) {
    return this.groups(hand).out.map((cards) => ({ cards, combo: this.classifyCombo(cards) })).filter((o) => o.combo);
  }

  legal(sim) {
    const hand = sim.hands[sim.turn], key = sim.players[sim.turn].key;
    const view = { players: sim.players, turnIdx: sim.turn, remActive: sim.rem !== null, remHolderKey: sim.rem, freeDiscardForKey: sim.free, remSeq: sim.remSeq, firstRemBombed: sim.firstRemBombed };
    const moves = sim.combos[sim.turn].filter((o) => o.cards.every((c) => hand.has(c.id))
      && (!sim.three || o.cards.some((c) => c.id === "3♦")) && this.canBeat(o.combo, sim.last, view) && view.players[sim.turn].key === key);
    if (sim.last && !sim.three) moves.push(null);
    // Jangan membuang 2 sebagai REM selama ancaman BOM masih nyata, kecuali lawan hampir habis.
    if (this.avoidRem !== key || sim.free === key || hand.size === 1) return moves;
    if (sim.players.some((p, i) => !p.bot && sim.hands[i].size <= 2)) return moves;
    const safe = moves.filter((m) => !isTwo(m));
    return safe.length ? safe : moves;
  }

  // Peluang ada lawan manusia yang memegang BOM, dihitung hanya dari kartu yang belum terlihat.
  remRisk(room, bot, samples = 400) {
    const first = !room.remSeq;
    if (room.noBomb || (!first && !room.firstRemBombed)) return 0;
    const known = new Set([...(room.played || []), ...(room.hands[bot.key] || []).map((c) => c.id)]);
    const pool = DECK.filter((c) => !known.has(c.id));
    const sizes = room.players.filter((p) => !p.bot).map((p) => (room.hands[p.key] || []).length);
    let hits = 0;
    for (let s = 0; s < samples; s++) {
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      let at = 0;
      if (sizes.some((n) => hasBomb(pool.slice(at, (at += n)), first))) hits++;
    }
    return hits / samples;
  }

  // Meniru applyPlay dan applyPass.
  step(sim, move) {
    const n = sim.players.length, key = sim.players[sim.turn].key;
    if (!move) {
      if (++sim.passes >= n - 1) {
        sim.turn = sim.leader ?? (sim.turn + 1) % n;
        sim.last = null; sim.leader = null; sim.passes = 0; sim.free = sim.players[sim.turn].key;
        if (sim.rem !== sim.free) sim.rem = null;
      } else sim.turn = (sim.turn + 1) % n;
      return;
    }
    const { cards, combo } = move, hand = sim.hands[sim.turn];
    const discard = sim.free === key && cards.length === 1 && cards[0].rank === "2";
    for (const c of cards) hand.delete(c.id);
    sim.three = false; sim.free = null;
    if (!discard) {
      if (sim.rem === key) sim.rem = null;
      else if (sim.rem !== null && isBomb(combo)) sim.winner = sim.turn;
    }
    if (!hand.size) sim.winner = sim.turn;
    if (!discard && combo.type === "SINGLE" && combo.rank === "2") { sim.rem = key; sim.remSeq++; }
    sim.last = discard ? { type: "SINGLE", len: 1, top: -1, suit: cards[0].suit, rank: "3" } : combo;
    sim.leader = sim.turn; sim.passes = 0; sim.turn = (sim.turn + 1) % n;
  }

  // Kebijakan cepat untuk menyelesaikan simulasi.
  quick(moves) {
    const plays = moves.filter(Boolean);
    if (!plays.length) return null;
    if (Math.random() < 0.15) return moves[Math.floor(Math.random() * moves.length)];
    const cost = (o) => o.combo.cards.reduce((s, c) => s + c.power + (c.rank === "2" ? 40 : 0), 0) / o.cards.length - o.cards.length * 12;
    return plays.reduce((a, b) => (cost(b) < cost(a) ? b : a));
  }

  determinize(room, me) {
    const known = new Set([...(room.played || []), ...(room.hands[room.players[me].key] || []).map((c) => c.id)]);
    const pool = DECK.filter((c) => !known.has(c.id));
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    let at = 0;
    const hands = room.players.map((p, i) => {
      const real = room.hands[p.key] || [];
      return i === me ? real : pool.slice(at, (at += real.length));
    });
    const leader = room.players.findIndex((p) => p.key === room.lastLeaderKey);
    return {
      players: room.players, turn: me, winner: null, passes: room.passCount || 0, leader: leader < 0 ? null : leader,
      last: room.lastPlay, rem: room.remActive ? room.remHolderKey : null, free: room.freeDiscardForKey, three: !!room.requireThreeDiamond,
      remSeq: room.remSeq || 0, firstRemBombed: !!room.firstRemBombed,
      hands: hands.map((h) => new Set(h.map((c) => c.id))), combos: hands.map((h) => this.combosOf(h)),
    };
  }

  search(room, bot, iterations = ITERATIONS) {
    const me = room.players.findIndex((p) => p.key === bot.key), root = { kids: new Map() };
    for (let it = 0; it < iterations; it++) {
      const sim = this.determinize(room, me), path = [];
      let node = root;
      while (sim.winner === null) {
        const moves = this.legal(sim);
        if (!moves.length) break;
        const fresh = [];
        let best = null, bestScore = -1;
        for (const move of moves) {
          const kid = node.kids.get(keyOf(move));
          if (!kid) { fresh.push(move); continue; }
          kid.seen++;
          const score = kid.reward[sim.turn] / kid.visits + 0.7 * Math.sqrt(Math.log(kid.seen) / kid.visits);
          if (score > bestScore) { bestScore = score; best = { move, kid }; }
        }
        if (fresh.length) {
          const move = this.quick(fresh) ?? fresh[0];
          const kid = { move, kids: new Map(), visits: 0, seen: 1, reward: room.players.map(() => 0) };
          node.kids.set(keyOf(move), kid);
          path.push(kid); this.step(sim, move);
          break;
        }
        node = best.kid; path.push(node); this.step(sim, best.move);
      }
      for (let turns = 0; sim.winner === null && turns < 150; turns++) {
        const moves = this.legal(sim);
        if (!moves.length) break;
        this.step(sim, this.quick(moves));
      }
      // Satu geng: kemenangan teman bot juga bernilai.
      const win = sim.winner;
      const reward = room.players.map((p, i) => (win === null ? 0 : win === i ? 1 : p.bot && room.players[win].bot ? 0.8 : 0));
      for (const kid of path) { kid.visits++; reward.forEach((r, i) => (kid.reward[i] += r)); }
    }
    let top = null;
    for (const kid of root.kids.values()) if (!top || kid.visits > top.visits) top = kid;
    return top;
  }

  // Geng Cupu: level = kemenangan beruntun pemain (0-9). Makin tinggi, makin sering dan makin dalam berpikir.
  async botMove(room, bot) {
    const cupu = room.gang === "cupu", level = cupu ? Math.min(9, room.cupuLevel || 0) : 9;
    if (!room.gang) return super.botMove(room, bot);
    if (cupu) {
      if (level < 3) return super.botMove(room, bot);
      if (Math.random() > level / 9) return this.clumsyMove(room, bot);
      const text = level === 9 ? "Sekarang aku serius." : "Lho, kok aku mulai paham...";
      for (const p of room.players) if (!p.bot) this.emitToUser(p.key, "botTalk", { name: bot.name, text });
    }
    let choice = null;
    try {
      this.avoidRem = level === 9 && this.remRisk(room, bot) > REM_RISK ? bot.key : null;
      choice = this.search(room, bot, Math.round(ITERATIONS * (level / 9) ** 2));
    } catch (e) { console.error("mcts", e); } finally { this.avoidRem = null; }
    if (!choice) return super.botMove(room, bot);
    if (!choice.move) return this.applyPass(room, bot, false);
    return this.applyPlay(room, bot, choice.move.cards);
  }

  // Langkah asal-asalan beserta balon teks dari mode Challenge.
  async clumsyMove(room, bot) {
    const level = room.cupuLevel;
    room.cupuLevel = 0;
    try { return await super.botMove(room, bot); } finally { room.cupuLevel = level; }
  }
}
