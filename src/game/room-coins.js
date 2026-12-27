// Hadiah koin dari achievement (sekali per hadiah) dan 3 menang beruntun lawan Geng Berbakat.
import { RemRoomDO as Base } from "./room-guard.js";
import { RANK_TIERS } from "./ranks.js";

const NAME = /^[A-Za-z0-9\-_.+]{3,12}$/;
const badName = "Username 3-12 karakter: huruf, angka, atau - _ . +";
const badPass = "Password 6-16 karakter.";
const validPass = (p) => { const n = String(p || "").trim().length; return n >= 6 && n <= 16; };
const GREEN = { id: "meja-hijau", name: "Papan meja hijau (bawaan)", price: 0, type: "aksesoris" };
const FEATS = [["flush5", "Seri Flush 5+"], ["trisRem", "Tris REM"], ["ossRem", "Oss REM"], ["forthAce", "Forth Ace"], ["forthRem", "Forth REM"], ["cleanCard", "Clean Card"], ["perfectCard", "Perfect Card"]];

export class RemRoomDO extends Base {
  async berbakatResult(player, won) {
    await this.saveAchievement(player.userId, (a) => {
      a.gangs.berbakatStreak = won ? (a.gangs.berbakatStreak || 0) + 1 : 0;
      a.gangs.berbakatBest = Math.max(a.gangs.berbakatBest || 0, a.gangs.berbakatStreak);
      if (a.gangs.berbakatStreak >= 3) a.gangs.berbakatDone = true;
    });
  }

  async finishMatch(room, winnerKey, ...rest) {
    // Bot Pro di Rank bukan Challenge.
    const gang = room.pro ? null : room.gang, players = gang ? room.players.filter((p) => !p.bot) : [];
    const result = await super.finishMatch(room, winnerKey, ...rest);
    for (const p of players) {
      if (gang === "berbakat") await this.berbakatResult(p, p.key === winnerKey);
      else await this.saveAchievement(p.userId, (a) => { a.gangs.cupuBest = Math.max(a.gangs.cupuBest || 0, this.progress(p.userId).cupu.streak); });
    }
    return result;
  }

  async handleSurrender(room, playerKey, ...rest) {
    const player = room.gang === "berbakat" && !room.pro && room.started && room.players.find((p) => p.key === playerKey && !p.bot);
    const result = await super.handleSurrender(room, playerKey, ...rest);
    if (player) await this.berbakatResult(player, false);
    return result;
  }

  // Meja hijau dimiliki semua akun; hanya satu papan meja yang terpasang.
  async shop() {
    await super.shop();
    if (!this.items.some((i) => i.id === GREEN.id)) this.items.push(GREEN);
  }

  oneTable(bag) {
    if (!bag.owned.includes(GREEN.id)) bag.owned.push(GREEN.id);
    const last = bag.equipped.filter((i) => i.startsWith("meja-")).pop() || GREEN.id;
    bag.equipped = [...bag.equipped.filter((i) => !i.startsWith("meja-")), last];
    return bag;
  }

  bag(userId) {
    const bag = super.bag(userId);
    return bag.equipped.some((i) => i.startsWith("meja-")) && bag.owned.includes(GREEN.id) ? bag : this.oneTable(bag);
  }

  async saveBag(userId) {
    this.oneTable(super.bag(userId));
    return super.saveBag(userId);
  }

  // Aturan username dan password untuk akun baru dan ganti password.
  async gate(ws, ev, ip) {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return true; }
    const { event, data } = msg || {};
    const deny = (text, type = "authError") => { this.sendSocket(ws, { event: type, data: text }); return false; };
    if (event === "changePassword" && !validPass(data?.newPassword)) return deny(badPass, "gameError");
    if (event !== "registerAccount" && event !== "registerSimple") return super.gate(ws, ev, ip);
    const name = String(data?.username || "").trim();
    if (!NAME.test(name)) return deny(badName);
    if (!validPass(data?.password)) return deny(badPass);
    if (event === "registerSimple") return super.gate(ws, ev, ip);
    if (!this.allow(`reg:${this.norm(data?.email)}`, 5) || !this.allow(`reg-ip:${ip}`, 20)) return deny("Terlalu banyak percobaan. Coba lagi dalam 10 menit.");
    await this.ensureLoaded();
    if ((await this.fsGetPlayers(true)).some((x) => this.norm(x.username) === this.norm(name))) return deny("Username sudah dipakai.");
    return true;
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.method === "POST" && (path === "/api/auth/reset-password" || path === "/api/yuki/edit")) {
      const body = await request.clone().json().catch(() => ({}));
      const password = path === "/api/yuki/edit" ? body.password : body.newPassword;
      if ((path !== "/api/yuki/edit" || password) && !validPass(password)) return Response.json({ ok: false, error: badPass }, { status: 400, headers: this.corsHeaders() });
    }
    return super.fetch(request);
  }

  // Ganti username. Semua data akun memakai ID, jadi yang berubah hanya nama dan hash password.
  async rename(ws, meta, s, data) {
    const fail = (text) => this.sendSocket(ws, { event: "renameError", data: text });
    const name = String(data?.username || "").trim(), password = String(data?.password || "").trim();
    if (!NAME.test(name)) return fail(badName);
    if (!this.allow(`rename:${s.userId}`, 8)) return fail("Terlalu banyak percobaan. Coba lagi dalam 10 menit.");
    if (this.findRoomByPlayerKey(meta.key)?.started) return fail("Selesaikan permainan dulu.");
    if (this.renaming) return fail("Coba lagi sebentar.");
    this.renaming = true;
    try {
      const players = await this.fsGetPlayers(true);
      const acc = players.find((p) => p.userId === s.userId);
      if (!acc || acc.passHash !== (await this.sha256(`${this.norm(acc.username)}:${password}`))) return fail("Password salah.");
      if (players.some((p) => p.userId !== s.userId && this.norm(p.username) === this.norm(name))) return fail("Username sudah dipakai.");
      const passHash = await this.sha256(`${this.norm(name)}:${password}`);
      const ok = await this.fsPatchPlayer(acc.docId || acc.userId, { username: { stringValue: name }, passHash: { stringValue: passHash } }, ["username", "passHash"]);
      if (!ok) return fail("Gagal menyimpan.");
      this.lastPlayers = null;
      this.sendSocket(ws, { event: "usernameChanged", data: { username: name } });
      this.sessions.delete(meta.key);
      this.markDirty();
      await this.persist();
    } finally { this.renaming = false; }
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
        if (!["getRewards", "claimReward", "changeUsername"].includes(event)) return;
        await this.ensureLoaded();
        const meta = this.wsMeta.get(ws);
        const s = meta?.key ? this.sessions.get(meta.key) : null;
        if (!s || s.sessionId !== sid) return;
        if (event === "changeUsername") return await this.rename(ws, meta, s, data);
        if (event === "claimReward") await this.claim(s.userId, String(data?.id || ""));
        const items = await this.rewards(s.userId);
        await this.shop();
        this.sendSocket(ws, { event: "rewardsData", data: { coins: this.bag(s.userId).coins, items } });
      } catch (e) { console.error("room-coins", e); }
    });
    super.handleSocket(ws, params, ...rest);
  }
}
