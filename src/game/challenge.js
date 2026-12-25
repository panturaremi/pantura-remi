// Mode Challenge (Geng Cupu dan Geng Berbakat) serta leaderboard rank.
import { RemRoomDO as Base } from "./forth-rem.js";
import { SERIES_RANKS } from "./rules.js";

const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const GANGS = { cupu: ["Jhonson", "Edward", "Victoria"], berbakat: ["Gojo", "Newton", "Admin"] };
const TALK = {
  Jhonson: ["Eh, ini giliranku ya?", "Kartuku kok jelek semua...", "Angka 2 itu kecil kan?"],
  Edward: ["Aku gabisa main, ini harus buang apa?", "Tombol lempar yang mana sih?", "Boleh lihat kartu kalian gak?"],
  Victoria: ["REM itu rem motor ya?", "Aku asal buang aja deh.", "Aduh, salah pencet!"],
};

export class RemRoomDO extends Base {
  constructor(state, env) {
    super(state, env);
    this.challenge = {};
    state.blockConcurrencyWhile(async () => { this.challenge = (await state.storage.get("challenge_v1")) || {}; });
  }

  progress(userId) {
    return (this.challenge[userId] ||= { cupu: { streak: 0, done: false }, berbakat: { played: 0, wins: 0 } });
  }

  handleSocket(ws, params, ...rest) {
    const sid = String(params.get("sid") || "").trim();
    ws.addEventListener("message", async (ev) => {
      try {
        const { event, data } = JSON.parse(ev.data);
        if (!["createChallenge", "getChallenge", "getBoard"].includes(event)) return;
        await this.ensureLoaded();
        const meta = this.wsMeta.get(ws);
        const s = meta?.key ? this.sessions.get(meta.key) : null;
        if (!s || s.sessionId !== sid) return;
        if (event === "getChallenge") return this.sendSocket(ws, { event: "challengeData", data: this.progress(s.userId) });
        if (event === "getBoard") {
          const rows = (await this.fsGetPlayers(true)).map((p) => {
            const r = this.modeStats[p.userId]?.rank || { w: 0, l: 0 };
            return { userId: p.userId, name: p.username, points: p.rankPoints, matches: r.w + r.l, wins: r.w, losses: r.l };
          });
          rows.sort((a, b) => b.points - a.points || b.wins - a.wins || a.losses - b.losses);
          return this.sendSocket(ws, { event: "boardData", data: { me: s.userId, top: rows.slice(0, 20) } });
        }
        const gang = data?.gang === "berbakat" ? "berbakat" : "cupu";
        this.evictPlayerFromRooms(meta.key, false);
        let code;
        do { code = Array.from({ length: 6 }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join(""); } while (this.rooms.has(code));
        const bots = GANGS[gang].map((name) => ({ key: `bot:${code}:${name}`, userId: `bot-${name}`, name, bot: true }));
        const room = { code, mode: "custom", gang, cupuLevel: this.progress(s.userId).cupu.streak, hostKey: meta.key, hostUserId: s.userId, maxPlayers: 4, players: [{ key: meta.key, userId: s.userId, name: s.username }, ...bots], invitedKeys: [], started: false, quotaCharged: true };
        this.rooms.set(code, room);
        s.roomCode = code;
        this.markDirty();
        await this.persist();
        this.sendSocket(ws, { event: "roomCreated", data: { roomCode: code, maxPlayers: 4 } });
        this.broadcastLobby(room);
      } catch (e) { console.error("challenge", e); }
    });
    super.handleSocket(ws, params, ...rest);
  }

  // Semua kombinasi yang ada di tangan.
  groups(hand) {
    const by = {};
    for (const c of hand) (by[c.rank] ||= []).push(c);
    const out = hand.map((c) => [c]);
    for (const g of Object.values(by)) {
      if (g.length >= 3) out.push(g.slice(0, 3));
      if (g.length === 4) out.push(g);
      if (g.length >= 3) for (const p of Object.values(by)) if (p !== g && p.length >= 2) out.push([...g.slice(0, 3), ...p.slice(0, 2)]);
    }
    for (let i = 0; i < SERIES_RANKS.length; i++) {
      for (let len = 3; i + len <= SERIES_RANKS.length; len++) {
        const ranks = SERIES_RANKS.slice(i, i + len);
        if (!ranks.every((r) => by[r])) break;
        out.push(ranks.map((r) => by[r][0]));
        for (const suit of new Set(by[ranks[0]].map((c) => c.suit))) {
          const flush = ranks.map((r) => by[r].find((c) => c.suit === suit));
          if (flush.every(Boolean)) out.push(flush);
        }
      }
    }
    return { out, by };
  }

  async botMove(room, bot) {
    if (!room.gang) return super.botMove(room, bot);
    const hand = room.hands[bot.key] || [], lead = !room.lastPlay, three = room.requireThreeDiamond;
    const { out, by } = this.groups(hand);
    const options = out.map((cards) => ({ cards, combo: this.classifyCombo(cards) }))
      .filter(({ cards, combo }) => combo && this.canBeat(combo, room.lastPlay, room) && (!three || cards.some((c) => c.id === "3♦")));
    // Geng Cupu makin pintar seiring kemenangan beruntun pemain (level 0-9).
    const clumsy = room.gang === "cupu" && Math.random() > room.cupuLevel / 9;
    if (room.gang === "cupu") {
      const lines = TALK[bot.name];
      for (const p of room.players) if (!p.bot) this.emitToUser(p.key, "botTalk", { name: bot.name, text: clumsy ? lines[Math.floor(Math.random() * lines.length)] : "Lho, kok aku mulai paham..." });
    }
    if (clumsy) {
      const singles = options.filter((o) => o.combo.type === "SINGLE");
      if (!lead && !three && (!singles.length || Math.random() < 0.3)) return this.applyPass(room, bot, false);
      const pick = singles[Math.floor(Math.random() * singles.length)];
      return this.applyPlay(room, bot, pick ? pick.cards : [(three && hand.find((c) => c.id === "3♦")) || hand[0]]);
    }
    // Pintar: habiskan kombinasi panjang, jangan pecah pasangan, simpan 2 dan BOM.
    const danger = room.players.some((p) => p.key !== bot.key && (room.hands[p.key] || []).length <= 4);
    const cost = ({ cards, combo }) => {
      if (cards.length === hand.length) return -1000;
      let score = combo.top / (combo.type.startsWith("STRAIGHT") ? 4 : 1);
      for (const c of cards) {
        const used = cards.filter((x) => x.rank === c.rank).length;
        if (by[c.rank].length > used) score += 30;
        if (c.rank === "2" && !danger) score += 60;
      }
      if ((combo.type === "FOUR" || (combo.type === "STRAIGHT_FLUSH" && combo.len >= 5)) && !room.remActive && !danger) score += 80;
      return score - (lead ? cards.length * 25 : 0);
    };
    options.sort((a, b) => cost(a) - cost(b));
    if (options.length && (lead || three || danger || room.remActive || cost(options[0]) < 70)) return this.applyPlay(room, bot, options[0].cards);
    if (!lead && !three) return this.applyPass(room, bot, false);
    return this.applyPlay(room, bot, [(three && hand.find((c) => c.id === "3♦")) || hand[0]]);
  }

  async record(room, winnerKey) {
    for (const p of room.players.filter((x) => !x.bot)) {
      const all = this.progress(p.userId), win = p.key === winnerKey;
      if (room.gang === "cupu") {
        all.cupu.streak = win ? Math.min(10, all.cupu.streak + 1) : 0;
        if (all.cupu.streak >= 10) all.cupu.done = true;
      } else {
        all.berbakat.played++;
        if (win) all.berbakat.wins++;
      }
      this.emitToUser(p.key, "challengeData", all);
    }
    await this.state.storage.put("challenge_v1", this.challenge);
  }

  async finishMatch(room, winnerKey, ...rest) {
    if (room.gang) await this.record(room, winnerKey);
    return super.finishMatch(room, winnerKey, ...rest);
  }

  async handleSurrender(room, playerKey) {
    if (room.gang && room.started) await this.record(room, null);
    return super.handleSurrender(room, playerKey);
  }
}
