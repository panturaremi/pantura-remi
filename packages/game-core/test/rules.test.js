import test from "node:test";
import assert from "node:assert/strict";
import { card, classify, createGame, play, pass, timeout, view, score, canBeat } from "../src/index.js";

const P = (n) => ["a", "b", "c", "d"].slice(0, n).map((id) => ({ id, name: id }));
const T = 20000;
const game = (hands, extra = {}) => createGame({ players: P(Object.keys(hands).length), hands, starterId: "a", ...extra });
const ok = (r) => { assert.equal(r.ok, true, r.error); return r.state; };
const combo = (...ids) => classify(ids.map(card));

test("jenis kombinasi", () => {
  assert.equal(combo("3♦", "3♣", "3♠").type, "TRIPLE");
  assert.equal(combo("5♦", "5♣", "5♠", "4♦", "4♣").type, "FULL_HOUSE");
  assert.equal(combo("2♦", "3♣", "4♠").type, "STRAIGHT");
  assert.equal(combo("10♦", "J♦", "Q♦", "K♦", "A♦").type, "STRAIGHT_FLUSH");
  assert.equal(combo("K♦", "A♣", "2♠"), null);
  assert.equal(combo("5♦", "5♣"), null);
});

test("seri dibandingkan dari kartu tertua", () => {
  const low = combo("2♦", "3♦", "4♦"), high = combo("2♣", "3♠", "4♣");
  assert.ok(high.top > low.top);
});

test("kartu tunggal harus sejenis, kecuali 2", () => {
  const state = game({ a: ["5♣", "9♠"], b: ["6♣", "7♦", "2♦"] });
  const s = ok(play(state, "a", ["5♣"], T));
  assert.equal(canBeat(s, combo("7♦")), false);
  assert.equal(canBeat(s, combo("6♣")), true);
  assert.equal(canBeat(s, combo("2♦")), true);
});

const bombHands = (n) => Object.fromEntries(Object.entries({ a: ["3♣", "2♦", "9♠"], b: ["7♦", "7♣", "7♥", "7♠", "8♦"], c: ["4♣", "5♣"], d: ["4♥", "5♥"] }).slice(0, n));
const toBomb = (n) => {
  let s = ok(play(game(bombHands(n)), "a", ["3♣"], T));
  for (let i = 1; i < n; i++) s = ok(pass(s, s.players[s.turn].id, T));
  s = ok(play(s, "a", ["9♠"], T));
  return s;
};

test("BOM 4 pemain menang, pemegang REM terakhir", () => {
  const s0 = game(bombHands(4));
  let s = ok(play(s0, "a", ["3♣"], T));
  s = ok(pass(s, "b", T)); s = ok(pass(s, "c", T)); s = ok(pass(s, "d", T));
  s = { ...s, freeFor: null, last: combo("8♣") };
  s = ok(play(s, "a", ["2♦"], T));
  s = ok(play(s, "b", ["7♦", "7♣", "7♥", "7♠"], T));
  assert.equal(s.result.winner, "b");
  assert.equal(score(s, "rank").at(-1).id, "a");
  assert.equal(score(s, "rank").at(-1).rankDelta, -2);
});

test("BOM 2 pemain hanya membuat dominan", () => {
  let s = game(bombHands(2));
  s = { ...s, last: combo("8♣"), needThreeDiamond: false };
  s = ok(play(s, "a", ["2♦"], T));
  s = ok(play(s, "b", ["7♦", "7♣", "7♥", "7♠"], T));
  assert.equal(s.result, null);
  assert.equal(s.freeFor, "b");
});

test("2 yang dibuang bebas tidak memicu REM", () => {
  let s = game({ a: ["2♦", "9♠"], b: ["4♦"] });
  s = ok(play({ ...s, freeFor: "a" }, "a", ["2♦"], T));
  assert.equal(s.remHolder, null);
});

test("semua lewat: pemimpin jadi dominan", () => {
  const s = toBomb(3);
  let r = ok(pass(s, "b", T));
  r = ok(pass(r, "c", T));
  assert.equal(r.freeFor, "a");
  assert.equal(r.last, null);
});

test("Forth REM langsung menang", () => {
  const s = createGame({ players: P(4), forceFourTwosFor: "c" });
  assert.equal(s.result.winner, "c");
  assert.equal(s.result.reason, "Forth REM");
  const ids = Object.values(s.hands).flat().map((c) => c.id);
  assert.equal(new Set(ids).size, 52);
});

test("3 wajik wajib, jeda awal, dan timeout", () => {
  const s = createGame({ players: P(2), hands: { a: ["3♦", "5♣"], b: ["4♣", "6♣"] } });
  assert.equal(play(s, "a", ["3♦"], 0).ok, false);
  assert.equal(play(s, "a", ["5♣"], T).ok, false);
  const r = ok(timeout(s, 40000));
  assert.deepEqual(r.hands.a.map((c) => c.id), ["5♣"]);
});

test("view tidak membocorkan kartu lawan", () => {
  const v = view(createGame({ players: P(4) }), "a");
  assert.equal(v.hands, undefined);
  assert.equal(v.myHand.length, 13);
  assert.equal(v.players[1].cardCount, 13);
});
