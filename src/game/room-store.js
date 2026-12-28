// Kunci login admin (3 kali gagal = 10 menit) dan toko dengan item berkode dari store.<domain>.
import { RemRoomDO as Base } from "./room-health.js";

const LOCK = 10 * 60 * 1000;
const TRIGGERS = ["rem", "oss", "flush", "papan", "logo"];
// Jenis barang: di Backpack hanya satu per jenis yang bisa dipakai.
const BUILTIN = { "fx-petir": "rem", "fx-oss-ace": "oss", "fx-flush": "flush" };
const groupOf = (id, item) => item?.trigger || BUILTIN[id] || (id.startsWith("meja-") ? "papan" : id.startsWith("logo-") ? "logo" : id);

// Bagian tetap dari berkas gabungan: menjalankan kode tiap item secara terpisah.
const RUNTIME = `(() => {
  const effects = {}, boards = {}, logos = {}, skin = document.createElement("style");
  document.head.append(skin);
  // Komputer: meja dipadatkan supaya semua tombol muat di layar.
  const desktop = document.createElement("style");
  desktop.textContent = "@media (pointer:fine){body #tb{overflow-y:auto}body #tb .acts{grid-template-columns:repeat(4,1fr)}body #tb .acts button{min-height:44px;font-size:15px}body #tb .seat{min-height:44px;padding-top:3px;padding-bottom:3px}body #tb .hand .c{height:56px}body #tb .hand{margin-bottom:2px}body #tb .stack{height:72px}body #tb .stack .c,body #tb .show .c,body #tb .blank{width:36px;height:52px}body #tb .big{font-size:28px}}@media (pointer:fine) and (max-height:700px){html{zoom:.93!important}}@media (pointer:fine) and (max-height:600px){html{zoom:.82!important}}";
  document.head.append(desktop);
  const add = (id, trigger, code) => {
    try { ({ papan: boards, logo: logos }[trigger] || effects)[id] = new Function("ctx", code); }
    catch (e) { console.error("item " + id, e); }
  };
  const run = (fn, ctx) => { try { return fn?.(ctx); } catch (e) { console.error("item", e); } };
  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "shopData") {
      const css = data.equipped.map((id) => run(boards[id]) || "");
      // Logo: kode mengembalikan alamat gambar atau teks SVG.
      for (const id of data.equipped) {
        let url = String(run(logos[id]) || "").trim();
        if (!url) continue;
        if (url.startsWith("<svg")) url = "data:image/svg+xml," + encodeURIComponent(url);
        css.push(".brand::before,.ov .box::before{background-image:url(" + JSON.stringify(url) + ")!important}");
      }
      skin.textContent = css.join("\\n");
    }
    if (event === "storeFx") run(effects[data.id], data);
  });
`;

export class RemRoomDO extends Base {
  async adminLogin(request) {
    const headers = this.corsHeaders();
    const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Client-IP") || "0.0.0.0";
    const key = `adminlock:${ip}`, now = Date.now();
    const blocked = (until) => Response.json({ ok: false, error: `Terlalu banyak gagal login. Coba lagi ${Math.ceil((until - now) / 60000)} menit lagi.` }, { status: 429, headers });
    // Satu percobaan per IP pada satu waktu, supaya tidak bisa ditembak serentak.
    this.loginBusy ||= new Set();
    if (this.loginBusy.has(ip)) return Response.json({ ok: false, error: "Tunggu sebentar." }, { status: 429, headers });
    this.loginBusy.add(ip);
    try {
      const rec = (await this.state.storage.get(key)) || { fails: 0, until: 0, at: 0 };
      if (rec.until > now) return blocked(rec.until);
      const response = await super.fetch(request);
      if (response.ok) await this.state.storage.delete(key);
      else if (response.status === 401) {
        const fails = (now - rec.at < LOCK ? rec.fails : 0) + 1;
        const until = fails >= 3 ? now + LOCK : 0;
        await this.state.storage.put(key, { fails: until ? 0 : fails, until, at: now });
        if (until) return blocked(until);
      }
      return response;
    } finally { this.loginBusy.delete(ip); }
  }

  async shop() {
    await super.shop();
    this.removed ||= new Set((await this.state.storage.get("store_removed_v1")) || []);
    if (this.items.some((i) => this.removed.has(i.id))) this.items = this.items.filter((i) => !this.removed.has(i.id));
  }

  async saveBag(userId) {
    await this.shop();
    const bag = this.inv[userId];
    if (bag) {
      // Yang dipakai terakhir menggantikan barang lain yang sejenis.
      const worn = new Map();
      for (const id of bag.equipped) worn.set(groupOf(id, this.items.find((i) => i.id === id)), id);
      bag.equipped = bag.equipped.filter((id) => [...worn.values()].includes(id));
    }
    return super.saveBag(userId);
  }

  async storeCode() {
    return (this.codes ||= (await this.state.storage.get("store_code_v1")) || {});
  }

  async bundle() {
    await this.shop();
    const codes = await this.storeCode();
    const lines = this.items.filter((i) => codes[i.id]).map((i) => `  add(${[i.id, i.trigger, codes[i.id]].map((v) => JSON.stringify(v)).join(", ")});`);
    return `${RUNTIME}${lines.join("\n")}\n})();\n`;
  }

  async saveItem(body) {
    const headers = this.corsHeaders();
    const fail = (error) => Response.json({ ok: false, error }, { status: 400, headers });
    await this.shop();
    const codes = await this.storeCode();
    let id = String(body.id || "");
    const old = this.items.find((i) => i.id === id);
    if (body.remove) {
      if (!old || id === "meja-hijau") return fail("Item ini tidak bisa dihapus.");
      this.items = this.items.filter((i) => i.id !== id);
      delete codes[id];
      this.removed.add(id);
    } else {
      const name = String(body.name || "").trim().slice(0, 60), trigger = String(body.trigger || ""), code = String(body.code || "");
      if (!name) return fail("Nama item wajib diisi.");
      if (code.length > 20000) return fail("Kode maksimal 20.000 karakter.");
      if (code && !TRIGGERS.includes(trigger)) return fail("Jenis item tidak dikenal.");
      // Awalan id menentukan cara pakai: hanya satu papan meja yang terpasang.
      id ||= `${trigger === "papan" ? "meja" : trigger === "logo" ? "logo" : "fx"}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
      const item = { ...old, id, name, price: Math.max(0, Math.floor(Number(body.price) || 0)) };
      if (code) Object.assign(item, { trigger, type: trigger === "papan" || trigger === "logo" ? "aksesoris" : "efek" });
      item.type ||= "efek";
      // Kode JavaScript untuk logo barang di Store.
      if (body.iconCode !== undefined) item.iconCode = String(body.iconCode).slice(0, 20000);
      if (old) this.items = this.items.map((i) => (i.id === id ? item : i));
      else this.items = [...this.items, item];
      if (code) codes[id] = code;
      else delete codes[id];
      this.removed.delete(id);
    }
    await this.state.storage.put("shop_v1", this.items);
    await this.state.storage.put("store_code_v1", codes);
    await this.state.storage.put("store_removed_v1", [...this.removed]);
    return Response.json({ ok: true, id }, { headers });
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.method === "POST" && (path === "/api/admin/login" || path === "/api/admin/credentials")) return this.adminLogin(request);
    if (path === "/api/store/items.js") {
      await this.ensureLoaded();
      return new Response(await this.bundle(), { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" } });
    }
    if (path !== "/api/yuki/store") return super.fetch(request);
    await this.ensureLoaded();
    const headers = this.corsHeaders();
    if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false, error: "Sesi admin habis, login lagi." }, { status: 401, headers });
    if (request.method === "POST") return this.saveItem(await request.json().catch(() => ({})));
    await this.shop();
    return Response.json({ ok: true, items: this.items, code: await this.storeCode() }, { headers });
  }

  // Kirim efek berkode milik pemain ke semua orang di meja.
  async playStoreFx(room, key, trigger, ctx) {
    const owner = room.players.find((p) => p.key === key && !p.bot);
    if (!owner) return;
    await this.shop();
    const worn = this.inv[owner.userId]?.equipped || [];
    const codes = await this.storeCode();
    for (const item of this.items.filter((i) => i.trigger === trigger && codes[i.id] && worn.includes(i.id))) {
      for (const p of room.players) this.emitToUser(p.key, "storeFx", { ...ctx, id: item.id, by: owner.name });
    }
  }

  async applyPlay(room, player, picked) {
    const combo = this.classifyCombo(picked);
    const before = (room.hands?.[player.key] || []).length;
    const result = await super.applyPlay(room, player, picked);
    const trigger = combo?.type === "FULL_HOUSE" ? "oss" : combo?.type === "STRAIGHT_FLUSH" ? "flush" : "";
    if (trigger && (room.hands?.[player.key] || []).length < before) await this.playStoreFx(room, player.key, trigger, { rank: combo.rank, len: combo.len });
    return result;
  }

  async broadcastRoomState(room) {
    await super.broadcastRoomState(room);
    if (!room.remActive) { room.storeFxKey = null; return; }
    if (room.storeFxKey === room.remHolderKey) return;
    room.storeFxKey = room.remHolderKey;
    await this.playStoreFx(room, room.remHolderKey, "rem", {});
  }
}
