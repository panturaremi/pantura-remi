// Hadiah koin dari achievement (sekali per hadiah) dan 3 menang beruntun lawan Geng Berbakat.
import { RemRoomDO as Base } from "./room-guard.js";
import { RANK_TIERS } from "./ranks.js";

const FEATS = [["flush5", "Seri Flush 5+"], ["trisRem", "Tris REM"], ["ossRem", "Oss REM"], ["forthAce", "Forth Ace"], ["forthRem", "Forth REM"], ["cleanCard", "Clean Card"], ["perfectCard", "Perfect Card"]];

export class RemRoomDO extends Base {
  async berbakatResult(player, won) {
    await this.saveAchievement(player.userId, (a) => {
      a.gangs.berbakatStreak = won ? (a.gangs.berbakatStreak || 0) + 1 : 0;
      if (a.gangs.berbakatStreak >= 3) a.gangs.berbakatDone = true;
    });
  }

  async finishMatch(room, winnerKey, ...rest) {
    // Bot Pro di Rank bukan Challenge.
    const players = room.gang === "berbakat" && !room.pro ? room.players.filter((p) => !p.bot) : [];
    const result = await super.finishMatch(room, winnerKey, ...rest);
    for (const p of players) await this.berbakatResult(p, p.key === winnerKey);
    return result;
  }

  async handleSurrender(room, playerKey, ...rest) {
    const player = room.gang === "berbakat" && !room.pro && room.started && room.players.find((p) => p.key === playerKey && !p.bot);
    const result = await super.handleSurrender(room, playerKey, ...rest);
    if (player) await this.berbakatResult(player, false);
    return result;
  }

  async rewards(userId) {
    const a = await this.achievement(userId);
    const points = (await this.fsGetPlayers()).find((p) => p.userId === userId)?.rankPoints || 0;
    const peak = Math.max(a.peak || 0, points);
    const claimed = (await this.state.storage.get(`claim:${userId}`)) || {};
    const item = (id, tab, name, coins, unlocked) => ({ id, tab, name, coins, unlocked: !!unlocked, claimed: !!claimed[id] });
    return [
      ...RANK_TIERS.slice(1).map((t, i) => item(`rank:${i + 1}`, "Rank", `Naik ke ${t.name}`, 1000, peak >= t.min)),
      ...FEATS.map(([id, name]) => item(`feat:${id}`, "Ingame", name, 200, a.feats[id])),
      item("cupu", "Challenge", "Tamatkan Geng Cupu (10 beruntun)", 2000, this.progress(userId).cupu.done),
      item("berbakat", "Challenge", `Geng Berbakat 3 menang beruntun (${a.gangs.berbakatDone ? 3 : a.gangs.berbakatStreak || 0}/3)`, 2000, a.gangs.berbakatDone),
    ];
  }

  async claim(userId, id) {
    // Kunci per akun supaya ketukan ganda tidak membayar dua kali.
    this.claiming ||= new Set();
    if (this.claiming.has(userId)) return;
    this.claiming.add(userId);
    try {
      const item = (await this.rewards(userId)).find((r) => r.id === id);
      if (!item?.unlocked || item.claimed) return;
      const claimed = (await this.state.storage.get(`claim:${userId}`)) || {};
      claimed[id] = true;
      await this.state.storage.put(`claim:${userId}`, claimed);
      await this.shop();
      this.bag(userId).coins += item.coins;
      await this.saveBag(userId);
    } finally { this.claiming.delete(userId); }
  }

  handleSocket(ws, params, ...rest) {
    const sid = String(params.get("sid") || "").trim();
    ws.addEventListener("message", async (ev) => {
      try {
        const { event, data } = JSON.parse(ev.data);
        if (event !== "getRewards" && event !== "claimReward") return;
        await this.ensureLoaded();
        const meta = this.wsMeta.get(ws);
        const s = meta?.key ? this.sessions.get(meta.key) : null;
        if (!s || s.sessionId !== sid) return;
        if (event === "claimReward") await this.claim(s.userId, String(data?.id || ""));
        const items = await this.rewards(s.userId);
        await this.shop();
        this.sendSocket(ws, { event: "rewardsData", data: { coins: this.bag(s.userId).coins, items } });
      } catch (e) { console.error("room-coins", e); }
    });
    super.handleSocket(ws, params, ...rest);
  }
}
