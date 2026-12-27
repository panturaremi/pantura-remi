// Data pemain disimpan di Durable Object (Cloudflare). Firestore hanya dibaca sekali, lalu jadi salinan cadangan yang ditulisi.
import { RemRoomDO as Base } from "./room-rules.js";
import { getRankTierInfo } from "./ranks.js";

const NUMBERS = ["rankPoints", "creditScore", "wins", "losses"];
const RETRY_MS = 60 * 1000; // jeda coba lagi kalau Firestore menolak, supaya kuota tidak dihabiskan

export class RemRoomDO extends Base {
  url(path) {
    const project = encodeURIComponent(this.env?.FIREBASE_PROJECT_ID || "pantura-remi");
    return `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${path}`;
  }

  // Salinan pertama: dari penyimpanan Cloudflare, atau sekali dari Firestore.
  async loadCopy() {
    const copy = new Map();
    if (await this.state.storage.get("pl_ready")) {
      for (const p of (await this.state.storage.list({ prefix: "pl:" })).values()) copy.set(p.docId, p);
      return copy;
    }
    let page = "";
    do {
      const res = await fetch(this.url(`players?pageSize=300${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`));
      if (!res.ok) throw new Error(`Firestore menolak (${res.status})`);
      const data = await res.json();
      for (const doc of data.documents || []) {
        const docId = doc.name.split("/").pop(), f = doc.fields || {};
        const p = { docId, userId: f.userId?.stringValue || docId };
        for (const k of ["username", "email", "passHash"]) p[k] = f[k]?.stringValue || "";
        for (const k of NUMBERS) p[k] = Number(f[k]?.integerValue ?? (k === "creditScore" ? 100 : 0));
        copy.set(docId, p);
      }
      page = data.nextPageToken || "";
    } while (page);
    for (const p of copy.values()) await this.state.storage.put(`pl:${p.docId}`, p);
    await this.state.storage.put("pl_ready", true);
    return copy;
  }

  async players() {
    if (this.copy) return this.copy;
    if (this.failedAt && Date.now() - this.failedAt < RETRY_MS) throw new Error("data pemain belum bisa dimuat");
    this.loading ||= this.loadCopy();
    try { return (this.copy = await this.loading); }
    catch (e) { this.failedAt = Date.now(); console.error("pemain", e.message); throw e; }
    finally { this.loading = null; }
  }

  async fsGetPlayers() {
    const list = [...(await this.players()).values()].map((p) => ({
      ...p,
      tierInfo: getRankTierInfo(p.rankPoints),
      location: this.locations.get(p.userId) || { country: "Indonesia", province: "", regency: "", district: "", source: "network" },
    }));
    this.playersCache = list;
    return list;
  }

  async keep(p) {
    this.copy.set(p.docId, p);
    await this.state.storage.put(`pl:${p.docId}`, p);
  }

  async fsCreatePlayer(player) {
    await this.players();
    const ok = await super.fsCreatePlayer(player);
    if (ok) {
      const p = { docId: player.userId, userId: player.userId, username: player.username, email: player.email || "", passHash: player.passHash };
      for (const k of NUMBERS) p[k] = Number(player[k] || 0);
      await this.keep(p);
    }
    return ok;
  }

  // Data di Cloudflare diperbarui dulu; Firestore menyusul dan tidak menahan permainan.
  async fsPatchPlayer(docId, fields, mask) {
    const old = (await this.players()).get(docId);
    const write = super.fsPatchPlayer(docId, fields, mask)
      .then((ok) => { if (!ok) console.error("salinan Firestore gagal", docId); return ok; })
      .catch((e) => { console.error("salinan Firestore gagal", e.message); return false; });
    if (!old) return write;
    const p = { ...old };
    for (const k of mask) {
      const f = fields[k];
      if (f) p[k] = f.integerValue !== undefined ? Number(f.integerValue) : f.stringValue;
    }
    await this.keep(p);
    this.state.waitUntil?.(write);
    return true;
  }

  async fsDeletePlayerDocs(target) {
    const result = await super.fsDeletePlayerDocs(target);
    if (!result.ok) return result;
    const name = this.norm(target.username);
    for (const p of [...(await this.players()).values()]) {
      if (p.docId === target.docId || p.userId === target.userId || (name && this.norm(p.username) === name)) {
        this.copy.delete(p.docId);
        await this.state.storage.delete(`pl:${p.docId}`);
      }
    }
    return result;
  }
}
