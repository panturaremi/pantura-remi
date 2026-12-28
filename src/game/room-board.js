// Bot Pro mengisi antrean Rank, leaderboard 100 besar, dan profil pemain.
import { RemRoomDO as Base } from "./room-security.js";
import { getRankTierInfo } from "./ranks.js";

const PRO = ["Gojo", "Newton", "Admin"];
const CUPU = ["Jhonson", "Edward", "Victoria"];
const gangOf = (name) => (PRO.includes(name) ? "Geng Berbakat" : CUPU.includes(name) ? "Geng Cupu" : "-");
// ID di bawah 6 digit adalah akun bot.
const isBotId = (id) => String(id).length < 6;

export class RemRoomDO extends Base {
  // Akun bot tidak bisa ditemukan lewat tambah teman.
  async gate(ws, ev, ip) {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return super.gate(ws, ev, ip); }
    const target = String(msg?.data?.targetUserId || "").trim();
    if (msg?.event === "sendFriendRequest" && target && isBotId(target)) {
      this.sendSocket(ws, { event: "gameError", data: "Player tidak ditemukan." });
      return false;
    }
    return super.gate(ws, ev, ip);
  }

  broadcastQueue() {
    if (!this.rankQueue.size) {
      clearTimeout(this.rankTimer);
      this.rankTimer = null;
    } else if (!this.rankTimer) {
      this.rankTimer = setTimeout(() => this.fillRank().catch((e) => console.error("rank bot", e)), 20000);
    }
    super.broadcastQueue();
  }

  async fillRank() {
    this.rankTimer = null;
    const humans = [...this.rankQueue.values()].slice(0, 4);
    if (!humans.length) return;
    for (const p of humans) this.rankQueue.delete(p.key);
    let code;
    do { code = "RNK" + Math.floor(1000 + Math.random() * 9000); } while (this.rooms.has(code));
    const bots = PRO.slice(0, 4 - humans.length).map((name) => ({ key: `bot:${code}:${name}`, userId: `bot-${name}`, name, bot: true }));
    const room = { code, mode: "rank", pro: true, maxPlayers: 4, players: [...humans, ...bots], started: false };
    this.rooms.set(code, room);
    for (const p of humans) { const s = this.sessions.get(p.key); if (s) s.roomCode = code; }
    this.startRoomGame(room, { isRematch: false });
    this.markDirty();
    await this.persist();
    this.broadcastQueue();
  }

  // Bot Pro berpikir seperti Geng Berbakat, tanpa dihitung sebagai Challenge.
  async botMove(room, bot) {
    if (!room.pro) return super.botMove(room, bot);
    room.gang = "berbakat";
    try { return await super.botMove(room, bot); } finally { delete room.gang; }
  }

  async finishMatch(room, ...rest) {
    if (room.pro) delete room.gang;
    return super.finishMatch(room, ...rest);
  }

  async handleSurrender(room, ...rest) {
    if (room.pro) delete room.gang;
    return super.handleSurrender(room, ...rest);
  }

  async ranking() {
    const players = await this.fsGetPlayers(true);
    const rows = players.filter((p) => !isBotId(p.userId))
      .sort((a, b) => b.rankPoints - a.rankPoints || b.wins - a.wins || a.losses - b.losses);
    return { players, rows };
  }

  handleSocket(ws, params, ...rest) {
    const sid = String(params.get("sid") || "").trim();
    ws.addEventListener("message", async (ev) => {
      try {
        const { event, data } = JSON.parse(ev.data);
        if (event !== "getTop" && event !== "getProfile") return;
        await this.ensureLoaded();
        const meta = this.wsMeta.get(ws);
        const s = meta?.key ? this.sessions.get(meta.key) : null;
        if (!s || s.sessionId !== sid) return;
        const { players, rows } = await this.ranking();
        if (event === "getTop") {
          const top = rows.slice(0, 100).map((p) => ({ userId: p.userId, name: p.username, points: p.rankPoints, tier: getRankTierInfo(p.rankPoints).name }));
          return this.sendSocket(ws, { event: "topData", data: { me: s.userId, top } });
        }
        const p = players.find((x) => x.userId === String(data?.userId || ""));
        if (!p) return;
        const info = { userId: p.userId, name: p.username, tier: getRankTierInfo(p.rankPoints).name };
        if (isBotId(p.userId)) return this.sendSocket(ws, { event: "playerProfile", data: { ...info, bot: true, gang: gangOf(p.username) } });
        const bom = ((await this.state.storage.get("bombed_v1")) || {})[p.userId] || 0;
        const record = await this.achievement(p.userId);
        const { cupu, berbakat } = this.progress(p.userId);
        this.sendSocket(ws, { event: "playerProfile", data: {
          ...info, points: p.rankPoints, wins: p.wins, losses: p.losses, bom,
          position: rows.findIndex((x) => x.userId === p.userId) + 1,
          online: this.isUserOnline(this.norm(p.username)),
          achievement: { best: getRankTierInfo(Math.max(record.peak, p.rankPoints)).name, feats: record.feats, at: record.gangs.at || {}, cupu: !!cupu.done, tamatBerbakat: !!record.gangs.berbakatDone, berbakat: berbakat.wins },
        } });
      } catch (e) { console.error("room-board", e); }
    });
    super.handleSocket(ws, params, ...rest);
  }
}
