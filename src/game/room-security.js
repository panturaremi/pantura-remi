// Lapisan keamanan dan aturan: kredensial admin, batas percobaan, username unik, seri, tris/oss, BOM hangus.
import { RemRoomDO as Base } from "./mcts.js";
import { SERIES_RANKS, SUITS } from "./rules.js";

const BLOCKED_HEADERS = ["X-Resend-Key", "X-Otp-From", "X-Security-From", "X-Security-Secret"];
const BLOCKED_PARAMS = ["rk", "sf", "ss"];
const WINDOW_MS = 10 * 60 * 1000;
// Urutan Tris dan Oss: 2 paling rendah, As paling tinggi.
const tripleValue = (combo) => (combo.rank === "2" ? 0 : SERIES_RANKS.indexOf(combo.rank));
const flushBomb = (c) => c.type === "STRAIGHT_FLUSH" && c.len >= 5;
// Nilai kartu tertinggi: angka dulu, lalu kembang.
const highest = (combo) => Math.max(...combo.cards.map((c) => SERIES_RANKS.indexOf(c.rank) * 4 + SUITS.indexOf(c.suit)));

export class RemRoomDO extends Base {
  async ensureLoaded() {
    if (this.loaded) return;
    await super.ensureLoaded();
    let changed = false;
    // Sesi admin lama dikeluarkan satu kali.
    if (!(await this.state.storage.get("adminSecV2"))) {
      this.adminTokens = {};
      await this.state.storage.put("adminSecV2", true);
      changed = true;
    }
    if (this.adminCreds?.passHash === (await this.sha256("admin:admin"))) {
      const password = String(this.env?.ADMIN_PASSWORD || "");
      const username = String(this.env?.ADMIN_USERNAME || "admin").trim();
      // Tanpa secret ADMIN_PASSWORD (min. 8 karakter), login admin terkunci.
      const passHash = password.length >= 8 ? await this.sha256(`${username.toLowerCase()}:${password}`) : "";
      this.adminCreds = { username, passHash };
      this.adminTokens = {};
      changed = true;
    }
    if (changed) await this.persist(true);
  }

  canBeat(combo, lastPlay, room) {
    const current = room?.players[room.turnIdx];
    const free = current && room.freeDiscardForKey === current.key;
    // BOM hangus: Forth tidak bisa dipakai, Seri Flush 5+ tetap seri flush tetapi tidak bisa membom.
    if (room?.noBomb ?? this.botNoBomb) {
      if (combo.type === "FOUR") return false;
      if (flushBomb(combo) && !free) {
        if (room.remActive) return room.remHolderKey === current?.key;
        if (lastPlay?.type === "SINGLE" && lastPlay.rank === "2") return false;
      }
    }
    if (!free && !room?.remActive && lastPlay && combo.type === lastPlay.type && (combo.type === "TRIPLE" || combo.type === "FULL_HOUSE")) {
      return tripleValue(combo) > tripleValue(lastPlay);
    }
    if (!super.canBeat(combo, lastPlay, room)) return false;
    if (room?.remActive || free) return true;
    // Seri biasa hanya bisa dilawan seri flush yang jumlah kartunya sama dan lebih tua (angka, lalu kembang).
    if (lastPlay?.type !== "STRAIGHT" || combo.type !== "STRAIGHT_FLUSH") return true;
    return combo.len === lastPlay.len && highest(combo) > highest(lastPlay);
  }

  // Giliran bebas langsung, tanpa memutar pemain lain (tidak ada suara lewat).
  async grantFree(room, player) {
    const seat = room.players.findIndex((p) => p.key === player.key);
    if (!room.started || room.finished || seat < 0 || !room.lastPlay || !(room.hands?.[player.key] || []).length) return;
    Object.assign(room, { turnIdx: seat, lastPlay: null, lastLeaderKey: null, passCount: 0, freeDiscardForKey: player.key, turnDeadline: Date.now() + 25000 });
    this.markDirty();
    await this.persist();
    await this.broadcastRoomState(room);
  }

  startRoomGame(room, opts) {
    room.noBomb = false;
    super.startRoomGame(room, opts);
  }

  // REM yang dilewati semua pemain tanpa BOM menghanguskan BOM sampai game selesai.
  async applyPass(room, player, isTimeout) {
    const holder = room.remActive ? room.remHolderKey : null;
    const result = await super.applyPass(room, player, isTimeout);
    if (holder && !room.noBomb && !room.lastPlay && room.freeDiscardForKey === holder) {
      room.noBomb = true;
      for (const p of room.players) if (!p.bot) this.emitToUser(p.key, "freeDiscardNotice", "REM tidak dibalas: BOM tidak berlaku lagi di game ini.");
    }
    return result;
  }

  async applyPlay(room, player, picked) {
    const hangus = room.noBomb;
    const two = picked.length === 1 && picked[0].rank === "2";
    const discard = two && room.freeDiscardForKey === player.key;
    const result = await super.applyPlay(room, player, picked);
    if (!two || !room.remActive || room.remHolderKey !== player.key) return result;
    if (discard) {
      // Buang 2 lagi setelah REM: jadi kartu 2 biasa, bukan REM dan tidak membuat dominan.
      if (room.started) {
        Object.assign(room, { remActive: false, remHolderKey: null });
        this.markDirty();
        await this.persist();
        await this.broadcastRoomState(room);
      }
    } else if (hangus) {
      // Setelah BOM hangus tidak ada yang bisa membalas REM, jadi pemegangnya langsung main lagi.
      await this.grantFree(room, player);
    }
    return result;
  }

  async botMove(room, bot) {
    this.botNoBomb = !!room.noBomb;
    try { return await super.botMove(room, bot); } finally { this.botNoBomb = false; }
  }

  // true kalau percobaan masih dalam batas 10 menit.
  allow(key, max) {
    this.attempts ||= new Map();
    const now = Date.now();
    if (this.attempts.size > 5000) for (const [k, v] of this.attempts) if (now > v.until) this.attempts.delete(k);
    let rec = this.attempts.get(key);
    if (!rec || now > rec.until) this.attempts.set(key, (rec = { n: 0, until: now + WINDOW_MS }));
    return ++rec.n <= max;
  }

  // Jalur daftar lama tidak mengecek username kembar. Error menghentikan proses sebelum sesi dibuat.
  async fsCreatePlayer(p) {
    const players = await this.fsGetPlayers(true);
    if (players.some((x) => this.norm(x.username) === this.norm(p.username))) throw new Error("username sudah dipakai");
    return super.fsCreatePlayer(p);
  }

  async gate(ws, ev, ip) {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return true; }
    const { event, data } = msg || {};
    const deny = (text, type = "authError") => { this.sendSocket(ws, { event: type, data: text }); return false; };
    const wait = "Terlalu banyak percobaan. Coba lagi dalam 10 menit.";
    if (event === "loginAccount" || event === "loginByName") {
      const who = this.norm(data?.email || data?.username);
      if (!this.allow(`login:${who}:${ip}`, 8) || !this.allow(`login-ip:${ip}`, 40) || !this.allow(`login-who:${who}`, 30)) return deny(wait);
    }
    if (event === "registerAccount") {
      const name = String(data?.username || "").trim();
      if (!this.allow(`reg:${this.norm(data?.email)}`, 5) || !this.allow(`reg-ip:${ip}`, 20)) return deny(wait);
      if (!/^[A-Za-z0-9_ ]{3,16}$/.test(name)) return deny("Username 3-16 huruf/angka.");
      await this.ensureLoaded();
      if ((await this.fsGetPlayers(true)).some((x) => this.norm(x.username) === this.norm(name))) return deny("Username sudah dipakai.");
    }
    if (event === "changePassword" && !this.allow(`chg:${this.wsMeta.get(ws)?.key}`, 8)) return deny(wait, "gameError");
    return true;
  }

  handleSocket(ws, params, ...rest) {
    const ip = rest[0] || "0.0.0.0", add = ws.addEventListener.bind(ws), checked = new WeakMap();
    // Semua pendengar pesan di lapisan bawah melewati pemeriksaan yang sama, sekali per pesan.
    ws.addEventListener = (type, fn) => add(type, type !== "message" ? fn : async (ev) => {
      if (!checked.has(ev)) checked.set(ev, this.gate(ws, ev, ip).catch(() => false));
      if (await checked.get(ev)) return fn(ev);
    });
    super.handleSocket(ws, params, ...rest);
  }

  async fetch(request) {
    const url = new URL(request.url);
    for (const p of BLOCKED_PARAMS) url.searchParams.delete(p);
    const clean = new Request(url.toString(), request);
    for (const h of BLOCKED_HEADERS) clean.headers.delete(h);
    // IP asli dari Cloudflare, bukan kiriman klien.
    const real = request.headers.get("CF-Connecting-IP");
    if (real) clean.headers.set("X-Client-IP", real);
    const ip = clean.headers.get("X-Client-IP") || "0.0.0.0";

    if (clean.method === "POST") {
      const path = url.pathname;
      const reply = (status, error) => Response.json({ ok: false, error }, { status, headers: this.corsHeaders() });
      const limited = () => reply(429, "Terlalu banyak percobaan. Coba lagi dalam 10 menit.");
      const read = () => clean.clone().json().catch(() => ({}));
      if (path === "/api/admin/login" || path === "/api/admin/credentials") {
        const login = path === "/api/admin/login", body = await read();
        if (!this.allow(`admin:${ip}`, 8)) return limited();
        if (String((login ? body.password : body.oldPassword) || "") === "admin") return reply(401, "Password bawaan tidak berlaku.");
        if (!login && String(body.password || "").length < 8) return reply(400, "Password baru minimal 8 karakter.");
      }
      if (path === "/api/auth/reset-password") {
        const body = await read();
        if (!this.allow(`reset:${this.norm(body.email)}`, 5) || !this.allow(`reset-ip:${ip}`, 15)) return limited();
      }
      if (path === "/api/auth/send-otp") {
        const body = await read();
        if (!this.allow(`otp:${this.norm(body.email || body.userId)}`, 3) || !this.allow(`otp-ip:${ip}`, 8)) return limited();
      }
      // Hanya pemilik sesi yang boleh menandai dirinya offline.
      if (path === "/api/session/offline") {
        await this.ensureLoaded();
        const body = await read(), s = this.sessions.get(this.norm(body.username));
        if (!s || !body.sid || s.sessionId !== body.sid) return Response.json({ ok: true }, { headers: this.corsHeaders() });
      }
    }
    return super.fetch(clean);
  }
}
