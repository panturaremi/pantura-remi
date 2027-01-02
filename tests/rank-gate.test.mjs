import test from "node:test";
import assert from "node:assert/strict";
import { applyGate } from "../src/game/rank-gate.js";

test("belum lulus gate: poin ditahan di 299", () => {
  assert.equal(applyGate(290, 310).points, 299);
  assert.equal(applyGate(299, 319).points, 299);
});
test("gate lulus tersimpan: boleh naik, juga setelah turun rank", () => {
  assert.equal(applyGate(290, 310, { cupu: true }).points, 310);
});
test("pemain lama di atas gate tidak ditahan; yang turun harus lulus dulu", () => {
  assert.equal(applyGate(500, 520).points, 520);
  assert.equal(applyGate(295, 315).points, 299);
});
