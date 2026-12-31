// Poin Ranked: +20 / 0 / -8 / -12, BOM 4 poin, lantai 0, perisai naik tier, menyerah = posisi 4.
import { RemRoomDO as Base } from "./room-bots.js";
import { getRankTierInfo } from "./ranks.js";

const DELTAS = [20, 0, -8, -12];
const BOM = 4; // dipindahkan dari korban BOM ke pelakunya
const SHIELD = 3; // game perlindungan setelah naik tier
const isBotId = (id) => String(id).length < 6;
// Untuk tie-break: As tertinggi, 2 terendah.
const value = (card) => (card.rank === "2" ? card.power - 100 : card.power);

// Sisa kartu lebih sedikit menang; kalau sama, kartu tertingginya lebih rendah yang menang.
function compareHands(a, b) {
  if (a.length !== b.length) return a.length - b.length;
  const x = a.map(value).sort((m, n) => n - m), y = b.map(value).sort((m, n) => n - m);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

export class RemRoomDO extends Base {
  standing(room, winnerKey, loserKey) {
    const hand = (p) => room.hands?.[p.key] || [];
    const winner = room.players.find((p) => p.key === winnerKey);
    const loser = room.players.find((p) => p.key === loserKey);
    const middle = room.players.filter((p) => p !== winner && p !== loser).sort((a, b) => compareHands(hand(a), hand(b)));
    return [winner, ...middle, loser].filter(Boolean);
  }

  async finishMatch(room, winnerKey, reason, bombedKey = null) {
    if (room.mode !== "rank" || !room.started) return super.finishMatch(room, winnerKey, reason, bombedKey);
    const forfeit = room.forfeit || null;
    const order = this.standing(room, winnerKey, forfeit || bombedKey);
    await this.seedBots();
    const all = await this.fsGetPlayers();
    this.shields ||= (await this.state.storage.get("shield_v1")) || {};
    const result = new Map();
    order.forEach((p, i) => {
      let delta = DELTAS[i] ?? DELTAS[3];
      if (bombedKey && !forfeit) delta += p.key === winnerKey ? BOM : p.key === bombedKey ? -BOM : 0;
      // Bot Pro memakai akun Firebase-nya (ID di bawah 6 digit) sehingga poinnya ikut naik turun.
      const doc = p.bot ? this.botAccount(all, p.name) : all.find((d) => d.userId === p.userId);
      const bot = p.bot ? this.roster?.find((b) => this.norm(b.name) === this.norm(p.name)) : null;
      const old = doc?.rankPoints ?? bot?.points;
      let points = null;
      if (old !== undefined) {
        const floor = getRankTierInfo(old).min;
        points = Math.max(0, old + delta);
        // Perisai tidak berlaku untuk yang menyerah.
        if (this.shields[p.userId] && p.key !== forfeit) {
          points = Math.max(points, floor);
          if (--this.shields[p.userId] <= 0) delete this.shields[p.userId];
        }
        if (getRankTierInfo(points).min > floor) this.shields[p.userId] = SHIELD;
        delta = points - old;
      }
      result.set(p.userId, { place: i + 1, delta, points, key: p.key, docId: doc?.docId, bot, isBot: !!p.bot });
    });
    (this.results4 ||= new Set()).add(result);
    try {
      await super.finishMatch(room, winnerKey, reason, bombedKey);
      // Poin bawaan diganti dengan hasil hitungan di atas.
      for (const r of result.values()) {
        if (r.points === null) continue;
        if (r.bot) r.bot.points = r.points;
        const doc = r.docId && (await this.fsGetPlayers()).find((d) => d.docId === r.docId);
        if (!doc) continue;
        const creditScore = doc.creditScore;
        await this.fsPatchPlayer(doc.docId, { rankPoints: { integerValue: String(r.points) } }, ["rankPoints"]);
        if (!r.isBot) this.emitToUser(r.key, "profileStatsSync", { rankPoints: r.points, tierInfo: getRankTierInfo(r.points), creditScore });
      }
      if (this.roster) await this.state.storage.put("bots_v1", this.roster);
      await this.state.storage.put("shield_v1", this.shields);
    } finally { this.results4.delete(result); }
  }

  botAccount(all, name) {
    return all.find((d) => isBotId(d.userId) && this.norm(d.username) === this.norm(name));
  }

  async saveBotPoints(bot) {
    const doc = this.botAccount(await this.fsGetPlayers(), bot.name);
    if (doc) await this.fsPatchPlayer(doc.docId, { rankPoints: { integerValue: String(bot.points) } }, ["rankPoints"]);
  }

  // Sekali saja: akun bot di Firebase disamakan dengan poin awal Bot Pro (3000).
  async seedBots() {
    if (await this.state.storage.get("bot_seed_v1")) return;
    await this.ensureLoaded?.();
    for (const bot of this.roster || []) await this.saveBotPoints(bot);
    await this.state.storage.put("bot_seed_v1", true);
  }

  // Poin bot yang diubah admin ikut disimpan ke akun Firebase-nya.
  async fetch(request) {
    const edit = request.method === "POST" && new URL(request.url).pathname === "/api/yuki/bots" ? await request.clone().json().catch(() => null) : null;
    if (edit) await this.seedBots();
    const response = await super.fetch(request);
    if (edit && !edit.remove && response.ok && (await response.clone().json()).ok) {
      const bot = this.roster.find((b) => this.norm(b.name) === this.norm(String(edit.name || "").trim()));
      if (bot) await this.saveBotPoints(bot);
    }
    return response;
  }

  emitToUser(key, event, data) {
    if (event === "gameEndedDelayed" && data?.mode === "rank" && data.summary) {
      const result = [...(this.results4 || [])].find((r) => data.summary.every((s) => r.has(s.userId)));
      if (result) {
        // Diubah di tempat supaya pencatat statistik posisi memakai urutan yang sama.
        data.summary.sort((a, b) => result.get(a.userId).place - result.get(b.userId).place);
        for (const s of data.summary) {
          const r = result.get(s.userId);
          Object.assign(s, { deltaRank: r.delta, deltaText: `#${r.place} (${r.delta > 0 ? "+" : ""}${r.delta})` });
        }
      }
    }
    return super.emitToUser(key, event, data);
  }

  // Menyerah atau putus di Rank: pelaku jadi posisi 4, yang lain dinilai dari sisa kartu.
  async forfeit(room, key) {
    const quitter = room.players.find((p) => p.key === key);
    if (!quitter || !room.started) return;
    const winner = this.standing(room, null, key)[0];
    const doc = (await this.fsGetPlayers()).find((d) => d.userId === quitter.userId);
    const before = doc?.creditScore;
    if (doc) {
      // Penilaian bawaan menambah +1 kredit, jadi dikurangi 6 supaya total -5.
      await this.fsPatchPlayer(doc.docId, { creditScore: { integerValue: String(Math.max(0, before - 6)) } }, ["creditScore"]);
    }
    room.forfeit = key;
    (room.quit ||= []).push(key);
    room.disconnectDeadlines = {};
    await this.finishMatch(room, winner.key, `${quitter.name} menyerah atau terputus`);
    // Angka di peringatan disamakan dengan kredit akhir.
    if (doc && this.warns?.[quitter.userId]) this.warns[quitter.userId] = this.warns[quitter.userId].replace(/ke \d+/, `ke ${Math.max(0, before - 6) + 1}`);
    this.rooms.delete(room.code);
    this.markDirty();
    await this.persist();
  }

  startRoomGame(room, opts) {
    delete room.forfeit;
    return super.startRoomGame(room, opts);
  }

  async handleSurrender(room, playerKey, ...rest) {
    if (room.mode === "rank") return this.forfeit(room, playerKey);
    return super.handleSurrender(room, playerKey, ...rest);
  }

  async abortMatchPenalty(room, culpritKey, ...rest) {
    if (room.mode === "rank") return this.forfeit(room, culpritKey);
    return super.abortMatchPenalty(room, culpritKey, ...rest);
  }

  // Tab Bot Pro berisi akun dengan ID di bawah 6 digit, ditambah bot buatan admin.
  sendSocket(ws, message) {
    if (message?.event === "botTop") {
      const roster = new Map(message.data.map((b) => [this.norm(b.name), b]));
      const rows = (this.playerCache?.list || []).filter((p) => isBotId(p.userId)).map((p) => {
        const bot = roster.get(this.norm(p.username));
        roster.delete(this.norm(p.username));
        return bot || { name: p.username, points: p.rankPoints, wins: 0, streak: 0, best: 0 };
      });
      message = { ...message, data: [...rows, ...roster.values()].sort((a, b) => b.points - a.points || b.wins - a.wins) };
    }
    return super.sendSocket(ws, message);
  }
}
