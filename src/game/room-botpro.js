// Akun Bot Pro (nama dan ID diatur admin) beserta rekornya melawan pemain.
import { RemRoomDO as Base } from "./room-match.js";

const isBotId = (id) => String(id).length < 6;
const isHuman = (entry) => !String(entry.userId).startsWith("bot-");

export class RemRoomDO extends Base {
  // Bot Pro di Rank diambil acak dari daftar, supaya bot tambahan juga kebagian main.
  startRoomGame(room, ...rest) {
    const roster = this.roster;
    if (!room.pro || !(roster?.length > 3)) return super.startRoomGame(room, ...rest);
    this.roster = roster.map((b) => [Math.random(), b]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    try { return super.startRoomGame(room, ...rest); } finally { this.roster = roster; }
  }

  emitToUser(key, event, data) {
    if (event === "gameEndedDelayed" && this.botMatch && data?.summary) this.botMatch.summary = data.summary;
    return super.emitToUser(key, event, data);
  }

  async finishMatch(room, winnerKey, reason, bombedKey = null) {
    const players = [...room.players];
    const counted = (room.pro || room.gang === "berbakat") && players.some((p) => !p.bot);
    const match = (this.botMatch = { summary: null });
    const result = await super.finishMatch(room, winnerKey, reason, bombedKey);
    if (this.botMatch === match) this.botMatch = null;
    if (!counted) return result;
    const botAt = (key) => { const p = players.find((x) => x.key === key); return p?.bot ? this.roster.find((b) => b.name === p.name) : null; };
    // Forth REM bukan BOM.
    if (bombedKey && reason !== "Forth REM") {
      const giver = botAt(winnerKey), victim = botAt(bombedKey);
      if (giver && players.some((p) => p.key === bombedKey && !p.bot)) giver.given = (giver.given || 0) + 1;
      if (victim) victim.taken = (victim.taken || 0) + 1;
    }
    (match.summary || []).forEach((entry, place, all) => {
      const bot = !isHuman(entry) && this.roster.find((b) => b.name === entry.name);
      if (!bot || place > 3) return;
      bot.places ||= [0, 0, 0, 0];
      bot.places[place]++;
      bot.beaten = (bot.beaten || 0) + all.slice(place + 1).filter(isHuman).length;
    });
    await this.state.storage.put("bots_v1", this.roster);
    return result;
  }

  async botAccountFor(name) {
    return (await this.fsGetPlayers(true)).find((p) => isBotId(p.userId) && this.norm(p.username) === this.norm(name));
  }

  async fetch(request) {
    if (new URL(request.url).pathname !== "/api/yuki/bots") return super.fetch(request);
    await this.ensureLoaded();
    const headers = this.corsHeaders();
    const fail = (error) => Response.json({ ok: false, error }, { headers });
    const body = request.method === "POST" ? await request.clone().json().catch(() => null) : null;
    let old = null, account = null;
    if (body && (await this.verifyAdminToken(request))) {
      old = this.roster.find((b) => b.id === body.id);
      account = old && (await this.botAccountFor(old.name));
      if (!body.remove) {
        const botId = String(body.botId || ""), name = String(body.name || "").trim();
        if (!/^[1-9]\d{0,4}$/.test(botId)) return fail("ID bot harus angka 1-99999.");
        const others = (await this.fsGetPlayers(true)).filter((p) => p.docId !== account?.docId);
        if (others.some((p) => p.userId === botId)) return fail("ID sudah dipakai.");
        if (others.some((p) => this.norm(p.username) === this.norm(name))) return fail("Nama sudah dipakai.");
      }
    }
    const response = await super.fetch(request);
    if (!response.ok) return response;
    const out = await response.json();
    if (!out.ok) return Response.json(out, { headers });
    if (body?.remove && account) await this.fsDeletePlayerDocs(account);
    else if (body && !body.remove) {
      const bot = this.roster.find((b) => this.norm(b.name) === this.norm(body.name.trim()));
      if (bot && !(await this.saveBotAccount(account, String(body.botId), bot))) return fail("Akun bot gagal disimpan di Firebase.");
    }
    const accounts = (await this.fsGetPlayers()).filter((p) => isBotId(p.userId));
    out.bots = this.roster.map((b) => ({ ...b, botId: accounts.find((p) => this.norm(p.username) === this.norm(b.name))?.userId || "" }));
    return Response.json(out, { headers });
  }

  // Akun bot tidak bisa dipakai login: passwordnya acak dan tidak disimpan di mana pun.
  async saveBotAccount(account, botId, bot) {
    if (account && account.userId === botId) {
      return this.fsPatchPlayer(account.docId, { username: { stringValue: bot.name }, rankPoints: { integerValue: String(bot.points) } }, ["username", "rankPoints"]);
    }
    const next = {
      userId: botId, username: bot.name, email: "", passHash: await this.sha256(crypto.randomUUID()),
      rankPoints: bot.points, wins: account?.wins || 0, losses: account?.losses || 0, creditScore: 100,
    };
    // ID baru berarti dokumen baru, jadi yang lama dihapus dulu.
    if (account) await this.fsDeletePlayerDocs(account);
    return this.fsCreatePlayer(next);
  }
}
