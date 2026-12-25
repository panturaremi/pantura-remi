// Satu room. Tidak tahu soal Cloudflare atau Node: jam, penyimpanan, dan pengiriman disuntikkan.
import { createGame, play, pass, timeout, view, score } from "../../game-core/src/index.js";
import { chooseMove } from "../../ai/src/simple.js";

const GRACE = 60000, HEARTBEAT = 5000;

export class Room {
  constructor({ id, server, store, send, clock = Date.now, rng = Math.random }) {
    Object.assign(this, { id, server, store, send, clock, rng });
    this.data = { id, mode: "classic", max: 4, players: [], game: null, matchId: null, epoch: 1, botAt: 0, gone: {} };
    this.moved = false;
  }

  // Muat checkpoint. Mengambil alih dari server lain hanya jika lease-nya sudah habis.
  async load() {
    const row = await this.store.load(this.id);
    if (!row) return true;
    const claimed = await this.store.claim(row.matchId, this.server);
    if (!claimed) return false;
    this.data = { ...claimed.state, matchId: claimed.matchId, epoch: claimed.epoch, gone: {} };
    const g = this.data.game;
    // Beri waktu pemain untuk tersambung lagi.
    if (g && !g.result) g.deadline = Math.max(g.deadline, this.clock() + 15000);
    return true;
  }

  broadcast(message) { for (const p of this.data.players) if (!p.bot) this.send(p.id, message); }

  lobby() { this.broadcast({ type: "lobby", roomId: this.id, mode: this.data.mode, max: this.data.max, players: this.data.players }); }

  sync(playerId) {
    const g = this.data.game;
    if (!g) return this.lobby();
    this.send(playerId, { type: "state", roomId: this.id, state: view(g, playerId) });
  }

  join({ id, name }, options = {}) {
    const d = this.data;
    delete d.gone[id];
    if (d.players.some((p) => p.id === id)) return this.sync(id);
    if (d.game) return this.send(id, { type: "error", message: "Permainan sudah dimulai." });
    if (!d.players.length) Object.assign(d, { mode: ["rank", "classic", "custom", "vsai"].includes(options.mode) ? options.mode : "classic", max: options.mode !== "rank" && [2, 3, 4].includes(options.max) ? options.max : 4 });
    if (d.players.length >= d.max) return this.send(id, { type: "error", message: "Room penuh." });
    d.players.push({ id, name, bot: false });
    this.lobby();
  }

  addBot(by) {
    const d = this.data;
    if (d.game || d.mode === "rank" || d.players[0]?.id !== by || d.players.length >= d.max) return;
    const n = d.players.filter((p) => p.bot).length + 1;
    d.players.push({ id: `bot-${n}`, name: `Bot ${n}`, bot: true });
    this.lobby();
  }

  async start(by) {
    const d = this.data;
    if (d.game && !d.game.result) return;
    if (d.players[0]?.id !== by) return;
    if (d.players.length < (d.mode === "rank" ? 4 : 2)) return this.send(by, { type: "error", message: "Pemain belum cukup." });
    const starterId = d.game?.result?.winner || null;
    d.game = createGame({ players: d.players, now: this.clock(), rng: this.rng, starterId });
    d.matchId = crypto.randomUUID(); d.epoch = 1; d.botAt = 0;
    await this.store.create({ matchId: d.matchId, roomId: this.id, owner: this.server, epoch: 1, version: 0, state: d });
    await this.after([]);
  }

  async act(playerId, action) {
    const g = this.data.game;
    if (this.moved || !g || g.result) return;
    if (action.type === "surrender") return this.forfeit(playerId, "menyerah");
    const now = this.clock();
    const r = action.type === "pass" ? pass(g, playerId, now) : play(g, playerId, Array.isArray(action.cards) ? action.cards : [], now);
    if (!r.ok) return this.send(playerId, { type: "error", message: r.error });
    await this.commit(r);
  }

  async commit(r) {
    const d = this.data;
    d.game = r.state; d.botAt = 0;
    if (!(await this.store.save(d.matchId, d.epoch, d.game.version, d))) return this.lost();
    await this.after(r.events);
  }

  lost() { this.moved = true; this.broadcast({ type: "moved", roomId: this.id }); }

  async after(events) {
    const d = this.data, g = d.game;
    if (events.length) this.broadcast({ type: "events", events });
    for (const p of d.players) if (!p.bot) this.sync(p.id);
    if (g.result) return this.finish(score(g, d.mode), g.result.reason);
    if (g.players[g.turn].bot) d.botAt = Math.max(this.clock(), g.preUntil) + 1500 + this.rng() * 1000;
  }

  async finish(summary, reason, invalid = false) {
    this.broadcast({ type: "ended", summary, reason, invalid });
    await this.store.finish(this.data.matchId, { mode: this.data.mode, summary, reason, invalid });
  }

  // Menyerah atau putus terlalu lama: pertandingan tidak sah, pelaku kena potong kredit.
  async forfeit(playerId, why) {
    const d = this.data, g = d.game;
    if (!g || g.result || !g.players.some((p) => p.id === playerId)) return;
    g.result = { winner: null, last: playerId, bombed: null, reason: why };
    const summary = g.players.map((p) => ({ id: p.id, cardsLeft: g.hands[p.id].length, win: false, rankDelta: 0, creditDelta: p.id === playerId ? -5 : 0 }));
    await this.finish(summary, why, true);
  }

  disconnect(playerId) {
    const d = this.data;
    if (d.game && !d.game.result) d.gone[playerId] = this.clock() + GRACE;
    else { d.players = d.players.filter((p) => p.id !== playerId); if (!d.players.some((p) => !p.bot)) d.players = []; this.lobby(); }
  }

  // Dipanggil oleh timer server. Mengembalikan waktu bangun berikutnya, atau null.
  async tick() {
    const d = this.data, now = this.clock();
    if (this.moved || !d.game || d.game.result) return null;
    for (const [id, until] of Object.entries(d.gone)) if (now >= until) { await this.forfeit(id, "terputus"); return null; }
    let g = d.game;
    const actor = g.players[g.turn];
    if (now >= g.preUntil) {
      if (actor.bot && d.botAt && now >= d.botAt) {
        const move = chooseMove(view(g, actor.id));
        const r = move.type === "pass" ? pass(g, actor.id, now) : play(g, actor.id, move.cards, now);
        if (r.ok) await this.commit(r);
      } else if (now >= g.deadline) {
        const r = timeout(g, now);
        if (r.ok) await this.commit(r);
      } else if (!(await this.store.renew(d.matchId, d.epoch))) this.lost();
    } else await this.store.renew(d.matchId, d.epoch);
    g = d.game;
    if (this.moved || g.result) return null;
    return Math.min(now + HEARTBEAT, ...[g.deadline, g.preUntil, d.botAt, ...Object.values(d.gone)].filter((t) => t > now));
  }

  async handle(player, message) {
    const type = message?.type;
    if (type === "join") return this.join(player, message);
    if (!this.data.players.some((p) => p.id === player.id)) return;
    if (type === "addBot") return this.addBot(player.id);
    if (type === "start") return this.start(player.id);
    if (["play", "pass", "surrender"].includes(type)) return this.act(player.id, message);
  }
}
