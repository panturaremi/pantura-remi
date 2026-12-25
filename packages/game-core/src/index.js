// Aturan Pantura Remi murni: tanpa jaringan, jam, atau penyimpanan. Waktu dan acak diberikan pemanggil.
export const RANKS = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2"];
export const SERIES_RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
export const SUITS = ["♦", "♣", "♥", "♠"];
export const TIMING = { preStart: 15000, turn: 15000, rem: 10000, free: 25000 };

export const card = (id) => {
  const rank = id.slice(0, -1), suit = id.slice(-1);
  return { id, rank, suit, power: RANKS.indexOf(rank) * 4 + SUITS.indexOf(suit) };
};
const byPower = (a, b) => a.power - b.power;

export function buildDeck(rng = Math.random) {
  const deck = RANKS.flatMap((r) => SUITS.map((s) => card(r + s)));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function classify(cards) {
  const s = [...cards].sort(byPower), n = s.length;
  if (!n) return null;
  const make = (type, label, top, rank, list = s) => ({ type, label, len: n, top, rank, suit: list[0].suit, cards: list });
  const same = s.every((c) => c.rank === s[0].rank);
  if (n === 1) return make("SINGLE", "Single Card", s[0].power, s[0].rank);
  if (same && n === 3) return make("TRIPLE", `Tris ${s[0].rank}`, s[2].power, s[0].rank);
  if (same && n === 4) return make("FOUR", "Forth", s[3].power, s[0].rank);
  if (n === 5) {
    const count = (r) => s.filter((c) => c.rank === r).length;
    const three = s.find((c) => count(c.rank) === 3), two = s.find((c) => count(c.rank) === 2);
    if (three && two && RANKS.indexOf(three.rank) > RANKS.indexOf(two.rank))
      return make("FULL_HOUSE", "Full House", Math.max(...s.filter((c) => c.rank === three.rank).map((c) => c.power)), three.rank);
  }
  if (n < 3) return null;
  const at = (c) => SERIES_RANKS.indexOf(c.rank);
  const seq = [...s].sort((a, b) => at(a) - at(b));
  if (!seq.every((c, i) => !i || at(c) === at(seq[i - 1]) + 1)) return null;
  const flush = seq.every((c) => c.suit === seq[0].suit), high = seq[n - 1];
  // Seri dibandingkan dari kartu tertua: angka, lalu wajik < keriting < love < waru.
  return make(flush ? "STRAIGHT_FLUSH" : "STRAIGHT", `${flush ? "Seri Flush" : "Seri"} ${n}`, at(high) * 4 + SUITS.indexOf(high.suit), undefined, seq);
}

export const isBomb = (c) => c.type === "FOUR" || (c.type === "STRAIGHT_FLUSH" && c.len >= 5);

export function canBeat(state, combo) {
  const me = state.players[state.turn].id, last = state.last;
  if (state.freeFor === me) return true;
  if (state.remHolder) return isBomb(combo) || (state.remHolder === me && ["SINGLE", "TRIPLE", "FULL_HOUSE", "STRAIGHT"].includes(combo.type));
  if (!last) return true;
  if (last.type === "SINGLE" && last.rank === "2") return (combo.type === "SINGLE" && combo.rank === "2") || isBomb(combo);
  if (combo.type === "SINGLE" && last.type === "SINGLE") return combo.top > last.top && (combo.rank === "2" || combo.suit === last.suit);
  if (last.type === "STRAIGHT" && combo.type === "STRAIGHT_FLUSH") return combo.len >= last.len;
  return combo.type === last.type && combo.len === last.len && combo.top > last.top;
}

export function createGame({ players, now = 0, rng = Math.random, starterId = null, hands = null, forceFourTwosFor = null }) {
  if (players.length < 2 || players.length > 4) throw new Error("Pemain harus 2-4");
  const deck = buildDeck(rng);
  const dealt = {};
  for (const p of players) dealt[p.id] = hands ? hands[p.id].map(card) : deck.splice(0, 13);
  if (forceFourTwosFor && dealt[forceFourTwosFor]) {
    const target = dealt[forceFourTwosFor];
    for (const suit of SUITS) {
      const id = "2" + suit;
      if (target.some((c) => c.id === id)) continue;
      const owner = players.map((p) => dealt[p.id]).find((h) => h.some((c) => c.id === id));
      const i = target.findIndex((c) => c.rank !== "2");
      if (owner) {
        const j = owner.findIndex((c) => c.id === id);
        [target[i], owner[j]] = [owner[j], target[i]];
      } else target[i] = card(id);
    }
  }
  for (const p of players) dealt[p.id].sort(byPower);

  const has = (p, id) => dealt[p.id].some((c) => c.id === id);
  let turn = players.findIndex((p) => p.id === starterId);
  if (turn < 0) {
    const low = players.map((p) => Math.min(...dealt[p.id].filter((c) => c.suit === "♦").map((c) => c.power), Infinity));
    turn = low.indexOf(Math.min(...low));
  }
  const state = {
    players: players.map(({ id, name, bot = false }) => ({ id, name, bot })),
    hands: dealt, turn, last: null, leader: null, passes: 0, remHolder: null, freeFor: null, pile: [],
    needThreeDiamond: !starterId && players.some((p) => has(p, "3♦")),
    preUntil: now + TIMING.preStart, deadline: now + TIMING.preStart + TIMING.turn, version: 0, result: null,
  };
  const lucky = players.find((p) => dealt[p.id].filter((c) => c.rank === "2").length === 4);
  if (lucky) {
    const best = (p) => Math.max(...dealt[p.id].map((c) => c.power));
    const loser = players.filter((p) => p !== lucky).sort((a, b) => best(b) - best(a))[0];
    state.result = { winner: lucky.id, last: loser.id, bombed: null, reason: "Forth REM" };
  }
  return state;
}

const fail = (state, error) => ({ ok: false, error, state, events: [] });
const next = (s, now, ms) => { s.turn = (s.turn + 1) % s.players.length; s.deadline = now + ms; };

function guard(state, playerId, now) {
  if (state.result) return "Permainan sudah selesai.";
  if (state.players[state.turn].id !== playerId) return "Belum giliran Anda.";
  if (now < state.preUntil) return "Tunggu jeda awal selesai.";
  return null;
}

export function play(state, playerId, cardIds, now) {
  const blocked = guard(state, playerId, now);
  if (blocked) return fail(state, blocked);
  const picked = state.hands[playerId].filter((c) => cardIds.includes(c.id));
  const combo = picked.length === new Set(cardIds).size ? classify(picked) : null;
  if (!combo) return fail(state, "Kombinasi tidak sah!");
  if (state.needThreeDiamond && !cardIds.includes("3♦")) return fail(state, "Ronde pertama harus menyertakan 3♦!");
  if (!canBeat(state, combo)) return fail(state, "Kombinasi tidak bisa mengalahkan kartu di meja!");

  const s = structuredClone(state);
  const free = s.freeFor === playerId, two = combo.type === "SINGLE" && combo.rank === "2";
  const events = [{ type: "cards", by: playerId, comboType: combo.type, ranks: combo.cards.map((c) => c.rank), isCounter: !!s.last && !free }];
  s.hands[playerId] = s.hands[playerId].filter((c) => !cardIds.includes(c.id));
  s.needThreeDiamond = false; s.freeFor = null; s.version++;
  s.pile = [...s.pile, { by: playerId, label: combo.label, cards: combo.cards }].slice(-3);
  const holder = s.remHolder;
  if (holder === playerId) s.remHolder = null;
  const bombed = holder && holder !== playerId && isBomb(combo);
  const end = (reason, victim = null) => {
    s.result = { winner: playerId, last: victim, bombed: victim, reason };
    s.remHolder = null;
    return { ok: true, state: s, events };
  };
  if (bombed && s.players.length >= 4) return end(`BOM ${combo.type} menghantam pemegang REM!`, holder);
  if (!s.hands[playerId].length) return end("Kartu habis!");
  if (bombed) {
    // 2-3 pemain: BOM hanya mematahkan REM, pelempar jadi dominan.
    Object.assign(s, { remHolder: null, last: null, leader: null, passes: 0, freeFor: playerId, deadline: now + TIMING.free });
    events.push({ type: "bomb_break", by: playerId });
    return { ok: true, state: s, events };
  }
  s.leader = playerId; s.passes = 0;
  if (two && free) {
    // Kartu 2 yang dibuang bebas tidak memicu REM.
    s.last = { type: "SINGLE", len: 1, top: -1, suit: combo.suit, rank: "3" };
    next(s, now, TIMING.turn);
  } else {
    s.last = combo;
    if (two) { s.remHolder = playerId; events.push({ type: "rem", by: playerId }); }
    next(s, now, two ? TIMING.rem : TIMING.turn);
  }
  return { ok: true, state: s, events };
}

export function pass(state, playerId, now) {
  const blocked = guard(state, playerId, now);
  if (blocked) return fail(state, blocked);
  if (!state.last || state.needThreeDiamond) return fail(state, "Tidak bisa lewat.");
  const s = structuredClone(state);
  const events = [{ type: "pass", by: playerId }];
  s.version++; s.passes++;
  if (s.passes >= s.players.length - 1) {
    const leader = s.players.findIndex((p) => p.id === s.leader);
    s.turn = leader >= 0 ? leader : (s.turn + 1) % s.players.length;
    const freeFor = s.players[s.turn].id;
    if (s.remHolder !== freeFor) s.remHolder = null;
    Object.assign(s, { last: null, leader: null, passes: 0, freeFor, deadline: now + TIMING.free });
    events.push({ type: "free", by: freeFor });
  } else next(s, now, s.remHolder ? TIMING.rem : TIMING.turn);
  return { ok: true, state: s, events };
}

export function timeout(state, now) {
  if (state.result || now < state.deadline) return fail(state, "Belum habis waktu.");
  const id = state.players[state.turn].id;
  if (state.last && !state.needThreeDiamond && state.remHolder !== id) return pass(state, id, now);
  const hand = state.hands[id];
  const pick = (state.needThreeDiamond && hand.find((c) => c.id === "3♦")) || hand[0];
  return play(state, id, [pick.id], now);
}

// Sudut pandang satu pemain: kartu lawan hanya berupa jumlah (dipakai klien dan AI).
export function view(state, playerId) {
  const { hands, players, ...rest } = state;
  return structuredClone({ ...rest, myHand: hands[playerId] || [], players: players.map((p) => ({ ...p, cardCount: hands[p.id].length })) });
}

export function score(state, mode) {
  const r = state.result;
  if (!r) return null;
  const left = (p) => state.hands[p.id].length;
  const middle = state.players.filter((p) => p.id !== r.winner && p.id !== r.last).sort((a, b) => left(a) - left(b));
  const order = [state.players.find((p) => p.id === r.winner), ...middle, state.players.find((p) => p.id === r.last)].filter(Boolean);
  return order.map((p, i) => {
    const isLast = p.id === r.last;
    return {
      id: p.id, place: i + 1, cardsLeft: left(p), win: p.id === r.winner, bombed: p.id === r.bombed,
      rankDelta: mode === "rank" ? (isLast ? -2 : [3, 1, 0, -1][i]) : 0,
      creditDelta: mode === "custom" ? 0 : isLast ? -1 : 1,
    };
  });
}
