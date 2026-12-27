// Achievement: rekor akun (rank tertinggi, kombinasi langka, lawan Geng).
import { RemRoomDO as Base } from "./challenge.js";

// Winrate lawan Geng Cupu; nilai tertinggi baru dicatat setelah 5 game.
function cupuDuel(a, won) {
  const d = (a.gangs.cupuDuel ||= { played: 0, wins: 0, best: null });
  d.played++;
  if (won) d.wins++;
  if (d.played >= 5) d.best = Math.max(d.best ?? 0, Math.round((d.wins / d.played) * 100));
}

export class RemRoomDO extends Base {
  async achievement(userId) {
    const a = (await this.state.storage.get(`ach:${userId}`)) || { peak: 0, feats: {}, gangs: {} };
    // Id trisRem/ossRem sekarang berarti Tris Ace/Oss Ace: hitungan lama (kartu 2) dihapus sekali.
    if (!a.aceReset) {
      const old = a.feats.trisRem || a.feats.ossRem;
      delete a.feats.trisRem;
      delete a.feats.ossRem;
      a.aceReset = true;
      if (old) await this.state.storage.put(`ach:${userId}`, a);
    }
    return a;
  }

  async saveAchievement(userId, change) {
    const a = await this.achievement(userId);
    change(a);
    await this.state.storage.put(`ach:${userId}`, a);
    return a;
  }

  async unlock(player, ...ids) {
    if (player.bot || !ids.length) return;
    await this.saveAchievement(player.userId, (a) => { for (const id of ids) a.feats[id] = (a.feats[id] || 0) + 1; });
  }

  // Kartu awal: urut 2 sampai As (clean), dan sejenis semua (perfect).
  startRoomGame(room, opts) {
    super.startRoomGame(room, opts);
    for (const p of room.players) {
      const hand = room.hands?.[p.key] || [];
      if (new Set(hand.map((c) => c.rank)).size !== 13) continue;
      const ids = ["cleanCard"];
      if (new Set(hand.map((c) => c.suit)).size === 1) ids.push("perfectCard");
      this.unlock(p, ...ids).catch((e) => console.error("achievement", e));
    }
  }

  async applyPlay(room, player, picked) {
    const combo = this.classifyCombo(picked);
    const before = (room.hands?.[player.key] || []).length;
    const real = room.players.find((p) => p.key === player.key);
    const result = await super.applyPlay(room, player, picked);
    // Hanya dihitung kalau kartunya benar-benar keluar dari tangan.
    if (!combo || !real || (room.hands?.[player.key] || []).length >= before) return result;
    const ids = [];
    if (combo.type === "STRAIGHT_FLUSH" && combo.len >= 5) ids.push("flush5");
    if (combo.type === "TRIPLE" && combo.rank === "A") ids.push("trisRem");
    if (combo.type === "FULL_HOUSE" && combo.rank === "A") ids.push("ossRem");
    if (combo.type === "FOUR" && combo.rank === "A") ids.push("forthAce");
    if (combo.type === "FOUR" && combo.rank === "2") ids.push("forthRem");
    await this.unlock(real, ...ids);
    return result;
  }

  async finishMatch(room, winnerKey, reason, ...rest) {
    const gang = room.gang, players = room.players.filter((p) => !p.bot);
    const result = await super.finishMatch(room, winnerKey, reason, ...rest);
    const docs = await this.fsGetPlayers(true);
    for (const p of players) {
      const points = docs.find((d) => d.userId === p.userId)?.rankPoints || 0;
      await this.saveAchievement(p.userId, (a) => {
        a.peak = Math.max(a.peak, points);
        if (reason === "Forth REM" && p.key === winnerKey) a.feats.forthRem = (a.feats.forthRem || 0) + 1;
        if (gang) a.gangs[gang] = (a.gangs[gang] || 0) + 1;
        if (gang === "cupu") cupuDuel(a, p.key === winnerKey);
      });
    }
    return result;
  }

  // Menyerah lawan Geng Cupu dihitung kalah.
  async handleSurrender(room, playerKey, ...rest) {
    const player = room.gang === "cupu" && room.players.find((p) => p.key === playerKey && !p.bot);
    const result = await super.handleSurrender(room, playerKey, ...rest);
    if (player) await this.saveAchievement(player.userId, (a) => cupuDuel(a, false));
    return result;
  }

  handleSocket(ws, params, ...rest) {
    const sid = String(params.get("sid") || "").trim();
    ws.addEventListener("message", async (ev) => {
      try {
        if (JSON.parse(ev.data).event !== "getAchievement") return;
        await this.ensureLoaded();
        const meta = this.wsMeta.get(ws);
        const s = meta?.key ? this.sessions.get(meta.key) : null;
        if (!s || s.sessionId !== sid) return;
        const points = (await this.fsGetPlayers()).find((d) => d.userId === s.userId)?.rankPoints || 0;
        const a = await this.saveAchievement(s.userId, (x) => { x.peak = Math.max(x.peak, points); });
        this.sendSocket(ws, { event: "achievementData", data: { ...a, challenge: this.progress(s.userId) } });
      } catch (e) { console.error("achievement", e); }
    });
    super.handleSocket(ws, params, ...rest);
  }
}
