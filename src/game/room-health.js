// Pemeriksaan Firebase dan penghematan read. Saat Firebase mati, semua meja dibubarkan tanpa penalti.
// Juga menyamarkan ID pemain lain dan menahan login setelah 3 kali gagal.
import { RemRoomDO as Base } from "./reveal.js";

const DAY = 24 * 60 * 60 * 1000;
const CHECK_OK = 10 * 60 * 1000; // selama sehat cukup dicek tiap 10 menit (tiap cek = 1 read)
const CHECK_FAIL = 20 * 1000;
const MAX_FAIL = 3, LOCK_MS = 60 * 1000;
// Hanya ID 6 digit yang disamarkan. Akun bot (ID 1-6) sama dengan angka kartu.
const isPlayerId = (v) => /^\d{6}$/.test(v);

export class RemRoomDO extends Base {
  constructor(state, env) {
    super(state, env);
    this.alias = {};
    this.real = {};
    this.logins = new Map();
    // Dipasang di objek, sehingga berjalan sebelum lapisan mana pun, termasuk yang ditambahkan di atas file ini.
    const top = this.handleSocket.bind(this);
    this.handleSocket = (ws, ...rest) => {
      this.guardSocket(ws);
      return top(ws, ...rest);
    };
    state.blockConcurrencyWhile(async () => {
      this.alias = (await state.storage.get("alias_v1")) || {};
      for (const [id, code] of Object.entries(this.alias)) this.real[code] = id;
    });
  }

  // ID asli -> kode samaran 12 digit (tetap sama untuk ID yang sama).
  aliasFor(id) {
    if (!this.alias[id]) {
      const code = "8" + Array.from(crypto.getRandomValues(new Uint8Array(11)), (n) => n % 10).join("");
      this.alias[id] = code;
      this.real[code] = id;
      this.state.storage.put("alias_v1", this.alias)?.catch?.((e) => console.error("samaran", e));
    }
    return this.alias[id];
  }

  maskOut(text, own) {
    const ids = new Set((this.playerCache?.list || []).map((p) => p.userId).filter(isPlayerId));
    const walk = (v, key) => {
      if (typeof v === "string") {
        if (key === "roomCode" || key === "code") return v;
        if (ids.has(v)) return v === own ? v : this.aliasFor(v);
        return v.replace(/\s*\(#(\d{6})\)/g, (m, id) => (id === own ? m : ""));
      }
      if (Array.isArray(v)) return v.map((x) => walk(x, key));
      if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [ids.has(k) && k !== own ? this.aliasFor(k) : k, walk(x, k)]));
      return v;
    };
    return JSON.stringify(walk(JSON.parse(text)));
  }

  unmask(text) {
    return typeof text === "string" ? text.replace(/8\d{11}/g, (code) => this.real[code] || code) : text;
  }

  // Nama akun yang sedang dicoba, atau "" kalau pesan ini bukan login.
  loginName(text) {
    try {
      const { event, data } = JSON.parse(text);
      if (event !== "loginAccount" && event !== "loginByName") return "";
      return String(data?.username || data?.email || "").trim().toLowerCase();
    } catch { return ""; }
  }

  // Semua pesan keluar disamarkan, semua pesan masuk dikembalikan ke ID asli.
  // Objek sambungannya tetap yang sama, supaya data login (wsMeta) terbaca oleh semua lapisan.
  guardSocket(ws) {
    const send = ws.send.bind(ws), listen = ws.addEventListener.bind(ws);
    let own = "", trying = "";
    ws.send = (data) => {
      let out = data;
      try {
        const message = JSON.parse(data);
        if (message.event === "authSuccess") {
          own = message.data?.profile?.userId || own;
          this.logins.delete(trying);
          trying = "";
        }
        if (message.event === "authError" && trying && /salah|tidak ditemukan|belum terdaftar/i.test(String(message.data))) {
          const record = this.logins.get(trying) || { fails: 0, until: 0 };
          record.fails++;
          if (record.fails >= MAX_FAIL) Object.assign(record, { fails: 0, until: Date.now() + LOCK_MS });
          this.logins.set(trying, record);
          trying = "";
        }
        out = this.maskOut(data, this.wsMeta.get(ws)?.userId || own);
      } catch (e) { console.error("samaran", e); }
      send(out);
    };
    ws.addEventListener = (type, fn, options) => {
      if (type !== "message") return listen(type, fn, options);
      listen(type, (ev) => {
        const data = this.unmask(ev.data), name = this.loginName(data);
        const left = name ? Math.ceil(((this.logins.get(name)?.until || 0) - Date.now()) / 1000) : 0;
        if (left > 0) {
          // Listener tiap lapisan menerima pesan yang sama, cukup satu balasan.
          if (!ev.lockedSent) send(JSON.stringify({ event: "authError", data: `Terlalu banyak percobaan. Coba lagi dalam ${left} detik.` }));
          ev.lockedSent = true;
          return;
        }
        if (name) trying = name;
        fn({ type, data, target: ws });
      }, options);
    };
  }

  // Id trisRem/ossRem sekarang berarti Tris Ace/Oss Ace: hitungan lama (kartu 2) dihapus sekali.
  async achievement(userId) {
    const a = await super.achievement(userId);
    if (!a.aceReset) {
      const old = a.feats.trisRem || a.feats.ossRem;
      delete a.feats.trisRem;
      delete a.feats.ossRem;
      a.aceReset = true;
      if (old) await this.state.storage.put(`ach:${userId}`, a);
    }
    return a;
  }

  // Waktu pertama kali sebuah achievement didapat disimpan di gangs.at (ikut terkirim ke akun dan admin).
  async saveAchievement(userId, change) {
    return super.saveAchievement(userId, (a) => {
      const before = { ...a.feats };
      change(a);
      for (const id of Object.keys(a.feats)) if (a.feats[id] && !before[id]) (a.gangs.at ||= {})[id] ||= Date.now();
    });
  }

  async tamat(userId) {
    return { cupu: !!this.progress(userId).cupu.done, berbakat: !!(await this.achievement(userId)).gangs.berbakatDone };
  }

  async finishMatch(room, ...rest) {
    const players = room.players.filter((p) => !p.bot), before = new Map();
    for (const p of players) before.set(p.userId, await this.tamat(p.userId));
    const result = await super.finishMatch(room, ...rest);
    for (const p of players) {
      const old = before.get(p.userId), now = await this.tamat(p.userId);
      const fresh = ["cupu", "berbakat"].filter((id) => now[id] && !old[id]);
      if (fresh.length) await this.saveAchievement(p.userId, (a) => { for (const id of fresh) (a.gangs.at ||= {})[id] ||= Date.now(); });
    }
    return result;
  }

  // Salinan pemain dipakai sehari penuh. Daftar akun baru, ubah data, dan panel admin tetap memperbaruinya.
  async fsGetPlayers(...args) {
    // Setelah server restart, ambil salinan dari penyimpanan dulu supaya tidak membaca Firebase lagi.
    if (this.playerCache === undefined) this.playerCache = (await this.state.storage.get("players_cache_v1")) || null;
    const cache = this.playerCache;
    if (cache?.at && Date.now() - cache.at < DAY) return cache.list;
    return super.fsGetPlayers(...args);
  }

  // Satu meja yang error tidak boleh membuat meja lain berhenti di 0 detik.
  async tickRooms() {
    try { await super.tickRooms(); } catch (e) { console.error("tick", e); }
    if (this.forcing) return;
    this.forcing = true;
    try {
      for (const room of [...this.rooms.values()]) await this.forceLate(room).catch((e) => console.error("macet", room.code, e));
    } finally { this.forcing = false; }
  }

  // Giliran yang lewat lebih dari 3 detik dipaksa jalan.
  async forceLate(room) {
    const now = Date.now(), active = room.players?.[room.turnIdx];
    if (!room.started || !active || room.preStartUntil > now || !room.turnDeadline || now < room.turnDeadline + 3000) return;
    const deadline = room.turnDeadline;
    console.log("macet", JSON.stringify({ room: room.code, telatMs: now - deadline }));
    try {
      if (room.lastPlay && !room.requireThreeDiamond) await this.applyPass(room, active, true);
      else {
        const hand = room.hands?.[active.key] || [];
        const card = (room.requireThreeDiamond && hand.find((c) => c.id === "3♦")) || hand[0];
        if (card) await this.applyPlay(room, active, [card]);
      }
    } catch (e) { console.error("macet", e); }
    // Langkah paksa pun ditolak: beri giliran bebas supaya permainan bisa lanjut.
    if (room.started && room.turnDeadline === deadline) {
      Object.assign(room, { lastPlay: null, passCount: 0, remActive: false, remHolderKey: null, requireThreeDiamond: false, freeDiscardForKey: active.key, turnDeadline: now + 10000 });
      this.markDirty();
      await this.broadcastRoomState(room);
    }
  }

  async healthy() {
    const wait = this.healthFails ? CHECK_FAIL : CHECK_OK;
    if (Date.now() - (this.healthAt || 0) < wait) return (this.healthFails || 0) < 2;
    this.healthAt = Date.now();
    let ok = false;
    try {
      const project = encodeURIComponent(this.env?.FIREBASE_PROJECT_ID || "pantura-remi");
      const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/players?pageSize=1`;
      let timer;
      const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), 6000); });
      const res = await Promise.race([fetch(url), limit]).finally(() => clearTimeout(timer));
      // Kuota habis (429) bukan mati: permainan tetap jalan memakai salinan di Cloudflare.
      ok = res.ok || res.status === 429;
    } catch (e) { console.error("health", e); }
    this.healthFails = ok ? 0 : (this.healthFails || 0) + 1;
    if (this.healthFails === 2) await this.shutdownRooms();
    return this.healthFails < 2;
  }

  async shutdownRooms() {
    await this.ensureLoaded();
    this.rooms.clear();
    this.rankQueue.clear?.();
    this.rankQueue.waiting?.clear();
    this.waiting?.clear?.();
    for (const [key, s] of this.sessions) {
      s.roomCode = null;
      this.emitToUser(key, "maintenance", {});
    }
    this.markDirty();
    await this.persist().catch((e) => console.error("maintenance", e));
  }

  async fetch(request) {
    const url = new URL(request.url);
    // Panel admin membaca rekor langsung dari penyimpanan, jadi rekor lama dibersihkan dulu.
    const userId = url.pathname === "/api/yuki/achievements" && url.searchParams.get("userId");
    if (userId) await this.achievement(userId);
    if (url.pathname !== "/api/health") return super.fetch(request);
    return Response.json({ ok: await this.healthy() }, { headers: { ...this.corsHeaders(), "Cache-Control": "no-store" } });
  }
}
