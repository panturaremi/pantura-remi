// Tutup celah pesan room saat bermain, kode game, dan statistik posisi #1-#4.
import { RemRoomDO as Base } from "./room-score.js";

// Pesan yang tidak boleh dikirim pemain selama permainannya masih berjalan.
const LOCKED = ["requestStartRoom", "votePlayAgain", "leaveRoomNow", "createCustomRoom", "joinCustomRoom", "joinRankQueue", "joinClassicQueue", "deleteCustomRoom", "leaveCustomRoom"];
// Login dan daftar wajib lolos Cloudflare Turnstile.
const AUTH = ["loginAccount", "loginByName", "registerAccount", "registerSimple"];
// Pendaftaran dibatasi per IP. Yang dihitung hanya akun yang berhasil dibuat.
const REGISTER = ["registerAccount", "registerSimple"];
const REG_LIMIT = 3, HOUR = 60 * 60 * 1000;
const empty = () => ({ rank: [0, 0, 0, 0], classic: [0, 0, 0, 0] });

export class RemRoomDO extends Base {
  async gate(ws, ev, ip) {
    let event = "";
    try { event = JSON.parse(ev.data).event; } catch {}
    if (AUTH.includes(event)) {
      if (this.captchaOn() && !(await this.captcha(ws, ev, ip))) return false;
      if (REGISTER.includes(event) && !(await this.registerLimit(ws, ev, ip))) return false;
      return super.gate(ws, ev, ip);
    }
    const meta = this.wsMeta.get(ws), key = meta?.key;
    if (event === "getPositions") {
      // Pemeriksaan jalan sekali per lapisan, jawabannya cukup sekali.
      this.asked ||= new WeakMap();
      if (key && !meta.isReplaced && this.sessions.has(key) && this.asked.get(ws) !== ev.data) {
        this.asked.set(ws, ev.data);
        setTimeout(() => this.asked.delete(ws), 0);
        await this.sendPositions(ws, this.sessions.get(key), ev.data).catch((e) => console.error("posisi", e));
      }
      return false;
    }
    // Kode room hanya untuk masuk sebelum permainan dimulai.
    if (key && event === "joinCustomRoom") {
      const target = this.rooms.get(String(JSON.parse(ev.data).data || "").trim().toUpperCase());
      if (target?.started && !target.players.some((p) => p.key === key)) {
        this.sendSocket(ws, { event: "roomError", data: "Permainan di room ini sudah dimulai." });
        return false;
      }
    }
    if (key && LOCKED.includes(event)) {
      const playing = [...this.rooms.values()].some((r) => r.started && r.hands?.[key] && r.players.some((p) => p.key === key));
      const room = this.rooms.get(this.sessions.get(key)?.roomCode);
      // Hanya pembuat custom room yang boleh memulai.
      const notHost = event === "requestStartRoom" && room?.mode === "custom" && room.hostKey !== key && room.players[0]?.key !== key;
      if (playing || notHost) {
        this.sendSocket(ws, { event: "gameError", data: playing ? "Permainan masih berjalan. Keluar hanya lewat Menyerah." : "Hanya pembuat room yang bisa memulai." });
        return false;
      }
    }
    return super.gate(ws, ev, ip);
  }

  // Captcha baru aktif kalau kedua kuncinya sudah dipasang di Cloudflare.
  captchaOn() { return !!(this.env?.TURNSTILE_SECRET && this.env?.TURNSTILE_SITE_KEY); }

  captcha(ws, ev, ip) {
    // Token hanya sekali pakai, jadi semua lapisan memakai satu hasil yang sama.
    this.checked ||= new WeakMap();
    const last = this.checked.get(ws);
    if (last?.data === ev.data) return last.result;
    const result = this.verifyCaptcha(ev.data, ip).then((ok) => {
      if (!ok) this.sendSocket(ws, { event: "authError", data: "Selesaikan captcha, lalu coba lagi." });
      return ok;
    });
    this.checked.set(ws, { data: ev.data, result });
    setTimeout(() => this.checked.delete(ws), 0);
    return result;
  }

  async verifyCaptcha(raw, ip) {
    try {
      const token = String(JSON.parse(raw).data?.captcha || "");
      if (!token || token.length > 2048) return false;
      const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret: this.env.TURNSTILE_SECRET, response: token, remoteip: ip }),
      });
      return (await res.json()).success === true;
    } catch (e) { console.error("captcha", e); return false; }
  }

  registerLimit(ws, ev, ip) {
    this.limited ||= new WeakMap();
    const last = this.limited.get(ws);
    if (last?.data === ev.data) return last.result;
    const result = this.reserveRegister(ev.data, ip).then((wait) => {
      if (wait) this.sendSocket(ws, { event: "authError", data: `Maksimal ${REG_LIMIT} akun per jam dari jaringan ini. Coba lagi ${wait} menit lagi.` });
      return !wait;
    });
    this.limited.set(ws, { data: ev.data, result });
    setTimeout(() => this.limited.delete(ws), 0);
    return result;
  }

  // Mengembalikan 0 kalau boleh, atau sisa menit kalau sudah mencapai batas.
  async reserveRegister(raw, ip) {
    const name = this.norm(JSON.parse(raw).data?.username);
    const done = ((await this.state.storage.get(`regip:${ip}`)) || []).filter((at) => Date.now() - at < HOUR);
    // Yang sedang diproses ikut dihitung supaya tidak bisa ditembak serentak.
    this.pendingReg ||= new Map();
    for (const [key, p] of this.pendingReg) if (Date.now() - p.at > 15000) this.pendingReg.delete(key);
    const others = [...this.pendingReg].filter(([key, p]) => p.ip === ip && key !== name).length;
    if (done.length + others >= REG_LIMIT) return Math.max(1, Math.ceil((HOUR - (Date.now() - (done[0] || Date.now()))) / 60000));
    this.pendingReg.set(name, { ip, at: Date.now() });
    return 0;
  }

  async fsCreatePlayer(account) {
    const created = await super.fsCreatePlayer(account);
    const name = this.norm(account.username), pending = this.pendingReg?.get(name);
    if (created && pending) {
      const key = `regip:${pending.ip}`;
      const done = ((await this.state.storage.get(key)) || []).filter((at) => Date.now() - at < HOUR);
      await this.state.storage.put(key, [...done, Date.now()]);
    }
    this.pendingReg?.delete(name);
    return created;
  }

  // Kode room untuk masuk; kode game baru dibuat tiap permainan dimulai.
  startRoomGame(room, ...rest) {
    const random = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).slice(0, 4);
    room.gameCode = `G-${Date.now().toString(36)}-${random}`.toUpperCase();
    return super.startRoomGame(room, ...rest);
  }

  emitToUser(key, event, data) {
    if (event === "gameState" && data?.roomCode) data = { ...data, gameCode: this.rooms.get(data.roomCode)?.gameCode };
    if (event === "gameEndedDelayed" && this.results && data?.summary) this.results.summary = data.summary;
    return super.emitToUser(key, event, data);
  }

  async sendPositions(ws, s, raw) {
    const userId = String(JSON.parse(raw).data?.userId || s.userId);
    this.sendSocket(ws, { event: "positionsData", data: { userId, own: userId === s.userId, ...(await this.positions(userId)) } });
  }

  async positions(userId) {
    return (await this.state.storage.get(`pos:${userId}`)) || empty();
  }

  async addPosition(userId, mode, place) {
    if (!(mode in empty()) || !userId || place < 0 || place > 3) return;
    const stats = await this.positions(userId);
    stats[mode][place]++;
    await this.state.storage.put(`pos:${userId}`, stats);
  }

  async finishMatch(room, ...rest) {
    const results = (this.results = { summary: null });
    const humans = new Set(room.players.filter((p) => !p.bot).map((p) => p.userId));
    const out = await super.finishMatch(room, ...rest);
    if (this.results === results) this.results = null;
    for (const [place, s] of (results.summary || []).entries()) if (humans.has(s.userId)) await this.addPosition(s.userId, room.mode, place);
    return out;
  }

  // Menyerah dihitung sebagai posisi terakhir. Di Rank sudah dicatat saat pertandingan dinilai.
  async handleSurrender(room, key, ...rest) {
    const player = room.mode !== "rank" && room.started && room.players.find((p) => p.key === key && !p.bot);
    const last = room.players.length - 1;
    const out = await super.handleSurrender(room, key, ...rest);
    if (player) await this.addPosition(player.userId, room.mode, last);
    return out;
  }

  // Akun bot (ID di bawah 6 digit) ditambah bot buatan admin, untuk tab Bot Pro.
  botRows() {
    const roster = new Map((Array.isArray(this.roster) ? this.roster : []).map((b) => [this.norm(b.name), b]));
    const rows = (this.playerCache?.list || []).filter((p) => String(p.userId).length < 6).map((p) => {
      const name = this.norm(p.username), bot = roster.get(name);
      roster.delete(name);
      return bot || { name: p.username, points: p.rankPoints, wins: 0, streak: 0, best: 0 };
    });
    return [...rows, ...roster.values()].sort((a, b) => b.points - a.points || b.wins - a.wins);
  }

  sendSocket(ws, message) {
    if (message?.event !== "topData") return super.sendSocket(ws, message);
    Promise.all(message.data.top.map(async (row) => ({ ...row, pos: (await this.positions(row.userId)).rank })))
      .then((top) => super.sendSocket(ws, { ...message, data: { ...message.data, top, bots: this.botRows() } }))
      .catch((e) => console.error("posisi", e));
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/api/captcha") return Response.json({ siteKey: this.captchaOn() ? this.env.TURNSTILE_SITE_KEY : "" }, { headers: this.corsHeaders() });
    const response = await super.fetch(request);
    if (url.pathname !== "/api/yuki/achievements" || !response.ok) return response;
    const body = await response.json();
    if (body.ok) body.positions = await this.positions(url.searchParams.get("userId"));
    return Response.json(body, { headers: this.corsHeaders() });
  }
}
