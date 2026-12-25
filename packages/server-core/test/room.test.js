import test from "node:test";
import assert from "node:assert/strict";
import { Room } from "../src/room.js";
import { createStore } from "../src/store.js";

function setup() {
  let now = 1000;
  const clock = () => now, map = new Map(), inbox = [];
  const kv = { get: async (k) => map.get(k), put: async (k, v) => map.set(k, v), delete: async (k) => map.delete(k) };
  const store = createStore(kv, clock);
  const room = (server) => new Room({ id: "R1", server, store, clock, send: (to, m) => inbox.push({ to, ...m }) });
  return { room, inbox, map, advance: (ms) => (now += ms) };
}
const host = { id: "u1", name: "Satu" };

async function started(env) {
  const r = env.room("cloudflare");
  await r.handle(host, { type: "join", mode: "custom", max: 4 });
  for (let i = 0; i < 3; i++) await r.handle(host, { type: "addBot" });
  await r.handle(host, { type: "start" });
  return r;
}

test("satu pertandingan selesai dengan bot dan timeout", async () => {
  const env = setup(), r = await started(env);
  for (let i = 0; i < 2000 && !r.data.game.result; i++) { env.advance(3000); await r.tick(); }
  assert.ok(r.data.game.result);
  assert.ok(env.inbox.some((m) => m.type === "ended"));
});

test("state yang dikirim tidak memuat kartu lawan", async () => {
  const env = setup();
  await started(env);
  const state = env.inbox.findLast((m) => m.type === "state").state;
  assert.equal(state.hands, undefined);
});

test("server cadangan hanya mengambil alih setelah lease habis", async () => {
  const env = setup(), first = await started(env), backup = env.room("render");
  assert.equal(await backup.load(), false);
  env.advance(16000);
  assert.equal(await backup.load(), true);
  assert.equal(backup.data.epoch, 2);
  await first.tick();
  assert.equal(first.moved, true);
});

test("menyerah membuat pertandingan tidak sah", async () => {
  const env = setup(), r = await started(env);
  await r.handle(host, { type: "surrender" });
  const end = env.inbox.findLast((m) => m.type === "ended");
  assert.equal(end.invalid, true);
  assert.equal(end.summary.find((s) => s.id === "u1").creditDelta, -5);
});
