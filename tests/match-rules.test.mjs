import test from "node:test";
import assert from "node:assert/strict";
import { findMatches, nextCheck } from "../src/game/match-rules.js";

const BEGINNER = 0, FIVETING = 200, SEVENLOP = 300, TENWARU = 700, JACK = 1000, ACE = 2500;
const p = (key, points, joinedAt = 0) => ({ key, points, joinedAt });
const four = (...points) => points.map((pts, i) => p("p" + i, pts));

test("satu tier dipertemukan sebelum detik ke-10", () => {
  assert.equal(findMatches(four(FIVETING, FIVETING, FIVETING, FIVETING), 3000).length, 1);
});
test("beda tier satu zona baru dipertemukan setelah detik ke-10", () => {
  const q = four(100, FIVETING, SEVENLOP, TENWARU);
  assert.equal(findMatches(q, 9999).length, 0);
  assert.equal(findMatches(q, 14000)[0].bots, 0);
});
test("beda zona tidak pernah dipertemukan", () => {
  const zones = findMatches(four(BEGINNER, FIVETING, JACK, ACE), 25000).map((m) => m.players.map((x) => x.points).sort((a, b) => a - b));
  assert.deepEqual(zones, [[BEGINNER], [FIVETING], [JACK, ACE]]);
});
test("detik ke-20 kursi kosong diisi bot sesuai tier terendah", () => {
  assert.equal(findMatches([p("a", FIVETING)], 19999).length, 0);
  const [m] = findMatches([p("a", TENWARU), p("b", FIVETING, 5000)], 20000);
  assert.deepEqual([m.bots, m.tier, m.source], [2, 2, "berbakat"]);
  assert.equal(findMatches([p("j", JACK), p("x", ACE)], 20000)[0].source, "profesor");
});
test("pemain tier terendah keluar: tier acuan berubah", () => {
  assert.equal(findMatches([p("a", TENWARU)], 20000)[0].source, "adaptasi");
});
test("pemain keluar sebelum mulai: antrean dan timer jalan terus", () => {
  const rest = [p("b", TENWARU, 4000)];
  assert.equal(nextCheck(rest, 5000), 14000);
  assert.equal(findMatches(rest, 24000)[0].bots, 3);
});
test("tidak ada pemain di dua pertandingan; sisanya antrean baru", () => {
  const q = Array.from({ length: 6 }, (_, i) => p("k" + i, FIVETING, i));
  const matches = findMatches(q, 100);
  assert.equal(matches.length, 1);
  assert.equal(findMatches(q.filter((e) => !matches[0].players.includes(e)), 100).length, 0);
});
