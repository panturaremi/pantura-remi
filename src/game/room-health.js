// Pemeriksaan Firebase dan penghematan read. Saat Firebase mati, semua meja dibubarkan tanpa penalti.
import { RemRoomDO as Base } from "./reveal.js";

const DAY = 24 * 60 * 60 * 1000;
const CHECK_OK = 10 * 60 * 1000; // selama sehat cukup dicek tiap 10 menit (tiap cek = 1 read)
const CHECK_FAIL = 20 * 1000;

export class RemRoomDO extends Base {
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

  // Salinan pemain dipakai sehari penuh. Daftar akun baru, ubah data, dan panel admin tetap memperbaruinya.
  async fsGetPlayers(...args) {
    // Setelah server restart, ambil salinan dari penyimpanan dulu supaya tidak membaca Firebase lagi.
    if (this.playerCache === undefined) this.playerCache = (await this.state.storage.get("players_cache_v1")) || null;
    const cache = this.playerCache;
    if (cache?.at && Date.now() - cache.at < DAY) return cache.list;
    return super.fsGetPlayers(...args);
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
