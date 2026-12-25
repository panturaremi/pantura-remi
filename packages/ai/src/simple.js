// Bot sementara (ISMCTS menyusul). Hanya menerima view(), jadi tidak bisa melihat kartu lawan.
import { classify, canBeat, SERIES_RANKS, SUITS } from "../../game-core/src/index.js";

export function chooseMove(view) {
  const me = view.players[view.turn].id, hand = view.myHand, groups = hand.map((c) => [c]);
  for (const rank of new Set(hand.map((c) => c.rank))) {
    const same = hand.filter((c) => c.rank === rank);
    if (same.length >= 3) groups.push(same.slice(0, 3));
    if (same.length === 4) groups.push(same);
  }
  for (let i = 0; i < SERIES_RANKS.length; i++) for (const len of [3, 4, 5]) {
    const ranks = SERIES_RANKS.slice(i, i + len);
    if (ranks.length === len) for (const suit of SUITS) {
      const run = ranks.map((r) => hand.find((c) => c.rank === r && c.suit === suit) || hand.find((c) => c.rank === r));
      if (run.every(Boolean)) groups.push(run);
    }
  }
  const table = { ...view, players: view.players.map((p) => ({ id: p.id })) };
  const options = groups.map((cards) => ({ cards, combo: classify(cards) }))
    .filter(({ cards, combo }) => combo && canBeat(table, combo) && (!view.needThreeDiamond || cards.some((c) => c.id === "3♦")))
    .sort((a, b) => (view.last ? 0 : b.combo.len - a.combo.len) || a.combo.top - b.combo.top);
  if (options.length) return { type: "play", cards: options[0].cards.map((c) => c.id) };
  if (view.last && !view.needThreeDiamond) return { type: "pass" };
  return { type: "play", cards: [(view.needThreeDiamond && hand.find((c) => c.id === "3♦")?.id) || hand[0].id], by: me };
}
