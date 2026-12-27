// Pemeriksaan Firebase. Saat mati, semua meja dibubarkan tanpa penalti.
import { RemRoomDO as Base } from "./reveal.js";

export class RemRoomDO extends Base {
  async healthy() {
    if (Date.now() - (this.healthAt || 0) < 20000) return (this.healthFails || 0) < 2;
    this.healthAt = Date.now();
    let ok = false;
    try {
      const project = encodeURIComponent(this.env?.FIREBASE_PROJECT_ID || "pantura-remi");
      const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/players?pageSize=1`;
      let timer;
      const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), 6000); });
      ok = (await Promise.race([fetch(url), limit]).finally(() => clearTimeout(timer))).ok;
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
    if (new URL(request.url).pathname !== "/api/health") return super.fetch(request);
    return Response.json({ ok: await this.healthy() }, { headers: { ...this.corsHeaders(), "Cache-Control": "no-store" } });
  }
}
