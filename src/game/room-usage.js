// Catatan pemakaian harian: request Cloudflare, read/write Firebase, dan ukuran database Supabase.
import { RemRoomDO as Base } from "./room-store.js";

const KEEP_DAYS = 30;
const zero = () => ({ http: 0, ws: 0, reads: 0, writes: 0 });
let pending = zero();
// Hari dihitung menurut WIB.
const dayOf = (time) => new Date(time + 7 * 3600e3).toISOString().slice(0, 10);

// Hitung operasi Firestore yang dikirim server ini.
const inner = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const res = await inner(input, init);
  const url = String(input?.url || input);
  if (res.ok && url.includes("firestore.googleapis.com/v1/")) {
    const method = String(init?.method || input?.method || "GET").toUpperCase();
    if (method === "GET" || url.includes(":runQuery") || url.includes(":batchGet")) {
      const body = await res.clone().json().catch(() => null);
      pending.reads += Math.max(1, Array.isArray(body) ? body.length : body?.documents?.length || 0);
    } else pending.writes += 1;
  }
  return res;
};

export class RemRoomDO extends Base {
  // Login pemain cukup dibatasi "3 kali salah berturut-turut = jeda 1 menit" (room-health).
  // Pembatas lama 10 menit ikut menghitung login yang berhasil, jadi tidak dipakai per akun.
  allow(key, max) {
    if (key.startsWith("login:") || key.startsWith("login-who:")) return true;
    // Batas longgar per IP tetap ada untuk menahan serangan ke banyak akun.
    return super.allow(key, key.startsWith("login-ip:") ? 100 : max);
  }

  // Satu pesan diteruskan ke tiap lapisan, jadi pemeriksaannya cukup sekali supaya tidak terhitung berkali-kali.
  gate(ws, ev, ip) {
    this.gated ||= new WeakMap();
    const last = this.gated.get(ws);
    if (last?.data === ev.data) return last.result;
    const entry = { data: ev.data, result: super.gate(ws, ev, ip) };
    this.gated.set(ws, entry);
    setTimeout(() => { if (this.gated.get(ws) === entry) this.gated.delete(ws); }, 0);
    return entry.result;
  }

  async supabase(path, init = {}) {
    const key = this.env.SUPABASE_KEY;
    const res = await inner(`${this.env.SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...init.headers } });
    if (!res.ok) throw new Error(`Supabase ${res.status}: ${(await res.text()).slice(0, 120)}`);
    return res;
  }

  // Simpan ke penyimpanan server tiap menit, kirim ke Supabase tiap jam.
  async flushUsage(force = false) {
    const now = Date.now();
    if (this.flushing || (!force && now - (this.flushAt || 0) < 60000)) return;
    this.flushing = true;
    this.flushAt = now;
    try {
      const days = (await this.state.storage.get("usage_v1")) || {};
      const added = pending;
      pending = zero();
      const today = dayOf(now), row = (days[today] ||= zero());
      for (const k of Object.keys(added)) row[k] += added[k];
      const oldest = dayOf(now - (KEEP_DAYS - 1) * 86400e3);
      for (const day of Object.keys(days)) if (day < oldest) delete days[day];
      await this.state.storage.put("usage_v1", days);
      await this.syncUsage(days, now, oldest);
    } finally { this.flushing = false; }
  }

  async syncUsage(days, now, oldest) {
    if (!this.env?.SUPABASE_URL || !this.env?.SUPABASE_KEY) return;
    const last = (await this.state.storage.get("usage_sync_v1")) || { at: 0 };
    if (now - last.at < 3600e3) return;
    const state = { at: now, error: "", dbBytes: last.dbBytes || null };
    try {
      state.dbBytes = await (await this.supabase("rpc/pantura_db_size", { method: "POST", body: "{}" })).json();
      // Kemarin ikut dikirim supaya total akhir harinya lengkap.
      const rows = [dayOf(now - 86400e3), dayOf(now)].filter((d) => days[d]).map((day) => ({
        day, cf_requests: days[day].http + Math.ceil(days[day].ws / 20), ws_messages: days[day].ws,
        fs_reads: days[day].reads, fs_writes: days[day].writes, ...(day === dayOf(now) ? { db_bytes: state.dbBytes } : {}),
        updated_at: new Date(now).toISOString(),
      }));
      for (const r of rows) await this.supabase("usage_log?on_conflict=day", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify(r) });
      await this.supabase(`usage_log?day=lt.${oldest}`, { method: "DELETE" });
    } catch (e) { state.error = String(e.message || e); }
    await this.state.storage.put("usage_sync_v1", state);
  }

  async fetch(request) {
    pending.http += 1;
    await this.flushUsage().catch((e) => console.error("usage", e));
    if (new URL(request.url).pathname !== "/api/yuki/usage") return super.fetch(request);
    await this.ensureLoaded();
    const headers = this.corsHeaders();
    if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false, error: "Sesi admin habis." }, { status: 401, headers });
    await this.flushUsage(true);
    const days = (await this.state.storage.get("usage_v1")) || {};
    const list = Object.keys(days).sort().reverse().map((day) => ({ day, requests: days[day].http + Math.ceil(days[day].ws / 20), reads: days[day].reads, writes: days[day].writes }));
    const sync = (await this.state.storage.get("usage_sync_v1")) || null;
    return Response.json({ ok: true, days: list, supabase: { ready: !!(this.env.SUPABASE_URL && this.env.SUPABASE_KEY), ...sync } }, { headers });
  }

  handleSocket(ws, ...rest) {
    ws.addEventListener("message", () => {
      pending.ws += 1;
      this.flushUsage().catch((e) => console.error("usage", e));
    });
    return super.handleSocket(ws, ...rest);
  }
}
