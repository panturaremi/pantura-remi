// Bot Pro yang dikelola admin, rekor bot melawan pemain, peringatan, syarat, dan pemulihan kredit skor.
import { RemRoomDO as Base } from "./room-usage.js";
import { getRankTierInfo } from "./ranks.js";

const START = 3000;
const newBot = (name, points = START) => ({ id: name.toLowerCase(), name, points, wins: 0, streak: 0, best: 0 });
// Kredit skor minimal untuk tiap mode.
const MIN_CREDIT = { rank: 85, challenge: 80 };

export class RemRoomDO extends Base {
  // Rank butuh kredit 85, Challenge butuh 80 (termasuk lewat tombol main lagi).
  async gate(ws, ev, ip) {
    let event = "";
    try { event = JSON.parse(ev.data).event; } catch {}
    if (["joinRankQueue", "createChallenge", "votePlayAgain"].includes(event)) {
      await this.ensureLoaded();
      const meta = this.wsMeta.get(ws), s = meta?.key ? this.sessions.get(meta.key) : null;
      let mode = event === "joinRankQueue" ? "rank" : event === "createChallenge" ? "challenge" : "";
      if (event === "votePlayAgain" && s) {
        const room = this.rooms.get(s.roomCode);
        mode = room?.gang ? "challenge" : room?.mode === "rank" ? "rank" : "";
      }
      if (s && mode) {
        const credit = (await this.fsGetPlayers()).find((p) => p.userId === s.userId)?.creditScore ?? 100;
        if (credit < MIN_CREDIT[mode]) {
          const label = mode === "rank" ? "Rank" : "Challenge";
          this.sendSocket(ws, { event: "creditWarning", data: `Kredit skor Anda ${credit}. Mode ${label} butuh kredit skor minimal ${MIN_CREDIT[mode]}. Selesaikan game Classic untuk menambah +1.` });
          return false;
        }
      }
    }
    return super.gate(ws, ev, ip);
  }

  async ensureLoaded() {
    await super.ensureLoaded();
    this.roster ||= (await this.state.storage.get("bots_v1")) || ["Gojo", "Newton", "Admin"].map((n) => newBot(n));
    this.warns ||= (await this.state.storage.get("credit_warn_v1")) || {};
  }

  // Kursi Bot Pro di Rank memakai nama dari daftar admin.
  startRoomGame(room, opts) {
    room.quit = [];
    if (room.pro && this.roster?.length) {
      let i = 0;
      for (const p of room.players) {
        const bot = p.bot && this.roster[i++];
        if (bot) Object.assign(p, { name: bot.name, key: `bot:${room.code}:${bot.name}`, userId: `bot-${bot.name}` });
      }
    }
    return super.startRoomGame(room, opts);
  }

  // Yang menyerah atau keluar tidak mendapat pemulihan kredit.
  async handleSurrender(room, playerKey, ...rest) {
    (room.quit ||= []).push(playerKey);
    return super.handleSurrender(room, playerKey, ...rest);
  }

  // Game Classic yang diselesaikan: kredit +1, maksimal 100.
  async restoreCredit(players) {
    const all = await this.fsGetPlayers();
    for (const p of players) {
      const doc = all.find((d) => d.userId === p.userId);
      if (!doc || doc.creditScore >= 100) continue;
      const creditScore = doc.creditScore + 1;
      if (!(await this.fsPatchPlayer(doc.docId, { creditScore: { integerValue: String(creditScore) } }, ["creditScore"]))) continue;
      this.emitToUser(p.key, "profileStatsSync", { creditScore, rankPoints: doc.rankPoints });
    }
  }

  // Menang: bot pemenang bertambah. Pemain menang: beruntun semua bot di meja itu putus.
  async finishMatch(room, winnerKey, ...rest) {
    const pro = room.pro || room.gang === "berbakat";
    const classic = room.mode === "classic" && room.started;
    const players = [...room.players];
    const result = await super.finishMatch(room, winnerKey, ...rest);
    // BOM di 2-3 pemain tidak mengakhiri game, jadi belum dihitung selesai.
    if (classic && !room.started) await this.restoreCredit(players.filter((p) => !p.bot && !room.quit?.includes(p.key)));
    const winner = players.find((p) => p.key === winnerKey);
    if (!pro || !winner || !players.some((p) => !p.bot)) return result;
    await this.ensureLoaded();
    for (const bot of this.roster) {
      if (!players.some((p) => p.bot && p.name === bot.name)) continue;
      if (winner.name === bot.name && winner.bot) {
        bot.wins++;
        bot.best = Math.max(bot.best, ++bot.streak);
      } else if (!winner.bot) bot.streak = 0;
    }
    await this.state.storage.put("bots_v1", this.roster);
    return result;
  }

  // Kredit skor turun berarti ada pelanggaran: simpan pesannya sampai pemain tersambung lagi.
  async fsPatchPlayer(docId, fields, mask) {
    const before = this.playerCache?.list.find((p) => p.docId === docId);
    const old = before?.creditScore, userId = before?.userId;
    const ok = await super.fsPatchPlayer(docId, fields, mask);
    const now = Number(fields.creditScore?.integerValue);
    if (ok && userId && mask.includes("creditScore") && now < old) {
      await this.ensureLoaded();
      this.warns[userId] = `Kredit skor Anda turun dari ${old} ke ${now}. Menyerah, keluar, atau putus di tengah pertandingan melanggar aturan dan mengurangi kredit. Di bawah ${MIN_CREDIT.rank} tidak bisa main Rank, di bawah ${MIN_CREDIT.challenge} tidak bisa main Challenge. Selesaikan game Classic untuk menambah +1.`;
      await this.state.storage.put("credit_warn_v1", this.warns);
    }
    return ok;
  }

  sendSocket(ws, message) {
    const data = message?.data;
    if (message?.event === "playerProfile" && data?.bot) {
      const bot = this.roster?.find((b) => b.name === data.name);
      if (bot) message = { ...message, data: { ...data, tier: getRankTierInfo(bot.points).name } };
    }
    return super.sendSocket(ws, message);
  }

  handleSocket(ws, ...rest) {
    ws.addEventListener("message", async (ev) => {
      try {
        const { event } = JSON.parse(ev.data);
        await this.ensureLoaded();
        const meta = this.wsMeta.get(ws), s = meta?.key ? this.sessions.get(meta.key) : null;
        if (!s) return;
        if (this.warns[s.userId] && event !== "logoutSession") {
          const text = this.warns[s.userId];
          delete this.warns[s.userId];
          this.sendSocket(ws, { event: "creditWarning", data: text });
          await this.state.storage.put("credit_warn_v1", this.warns);
        }
        if (event === "getBotTop") this.sendSocket(ws, { event: "botTop", data: [...this.roster].sort((a, b) => b.points - a.points || b.wins - a.wins) });
      } catch (e) { console.error("room-bots", e); }
    });
    return super.handleSocket(ws, ...rest);
  }

  async fetch(request) {
    if (new URL(request.url).pathname !== "/api/yuki/bots") return super.fetch(request);
    await this.ensureLoaded();
    const headers = this.corsHeaders();
    const reply = (body, status = 200) => Response.json(body, { status, headers });
    if (!(await this.verifyAdminToken(request))) return reply({ ok: false, error: "Sesi admin habis." }, 401);
    if (request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const old = this.roster.find((b) => b.id === body.id);
      if (body.remove) this.roster = this.roster.filter((b) => b !== old);
      else {
        const name = String(body.name || "").trim(), points = Math.max(0, Math.min(1e6, Math.floor(Number(body.points) || 0)));
        if (!/^[A-Za-z0-9_ ]{3,16}$/.test(name)) return reply({ ok: false, error: "Nama bot 3-16 huruf/angka." });
        const taken = this.roster.some((b) => b !== old && this.norm(b.name) === this.norm(name));
        const human = (await this.fsGetPlayers()).some((p) => String(p.userId).length >= 6 && this.norm(p.username) === this.norm(name));
        if (taken || human) return reply({ ok: false, error: "Nama sudah dipakai." });
        if (old) Object.assign(old, { name, points });
        else this.roster.push({ ...newBot(name, points), id: `${Date.now().toString(36)}` });
      }
      await this.state.storage.put("bots_v1", this.roster);
    }
    return reply({ ok: true, bots: this.roster });
  }
}
