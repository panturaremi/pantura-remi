// Anti-macet: batas waktu database, penjalan giliran yang lewat waktu, dan catatan lama database.
import { RemRoomDO as Base } from "./room-rules.js";

const DB_LIMIT = 3000; // ms menunggu database sebelum memakai data terakhir
const LATE = 3000; // ms keterlambatan giliran sebelum dipaksa jalan
const SLOW = 500; // ms, di atas ini dicatat di log

export class RemRoomDO extends Base {
  // Jalankan permintaan database; hasil "late" berarti belum dijawab dalam batas waktu.
  async timed(label, job) {
    const start = Date.now();
    let timer;
    const done = job.then(
      (value) => ({ value }),
      (error) => ({ error })
    ).then((out) => {
      const ms = Date.now() - start;
      if (ms >= SLOW || out.error) console.log("db", JSON.stringify({ label, ms, gagal: !!out.error }));
      return out;
    });
    const result = await Promise.race([done, new Promise((res) => { timer = setTimeout(() => res({ late: true }), DB_LIMIT); })]);
    clearTimeout(timer);
    if (result.late) console.log("db", JSON.stringify({ label, ms: DB_LIMIT, lewatBatas: true }));
    return { ...result, done };
  }

  refreshPlayers(force) {
    return super.fsGetPlayers(force).then((list) => {
      // Daftar kosong padahal sebelumnya ada isinya berarti database sedang bermasalah.
      if (!list.length && this.lastPlayers?.length) throw new Error("daftar pemain kosong");
      return (this.lastPlayers = list);
    });
  }

  async fsGetPlayers(force = false) {
    // Ganti giliran tidak menunggu database: pakai data terakhir, segarkan di belakang.
    if (!force && this.lastPlayers) {
      if (Date.now() - (this.refreshAt || 0) > 5000) {
        this.refreshAt = Date.now();
        this.refreshPlayers(true).catch(() => {});
      }
      return this.lastPlayers;
    }
    const out = await this.timed("baca pemain", this.refreshPlayers(force));
    if (!out.late && !out.error) return out.value;
    if (this.lastPlayers) return this.lastPlayers;
    const final = await out.done;
    if (final.error) throw final.error;
    return final.value;
  }

  async fsPatchPlayer(docId, fields, mask) {
    const out = await this.timed("simpan pemain", super.fsPatchPlayer(docId, fields, mask));
    if (out.error) throw out.error;
    // Salinan terakhir ikut diperbarui supaya poin tidak mundur kalau pembacaan berikutnya lambat.
    if (out.late || out.value) {
      const doc = this.lastPlayers?.find((p) => p.docId === docId);
      for (const key of mask) {
        const field = fields[key];
        if (doc && field) doc[key] = field.integerValue !== undefined ? Number(field.integerValue) : field.stringValue;
      }
    }
    // Lewat batas: penyimpanan tetap berjalan, permainan tidak ikut menunggu.
    return out.late ? true : out.value;
  }

  async tickRooms() {
    if (this.tickingSince && Date.now() - this.tickingSince < 10000) return;
    this.tickingSince = Date.now();
    try {
      try { await super.tickRooms(); } catch (e) { console.error("tick", e); }
      await this.unstick();
    } finally { this.tickingSince = 0; }
  }

  // Giliran yang sudah lewat batas dijalankan paksa.
  async unstick() {
    for (const room of this.rooms.values()) {
      const now = Date.now();
      if (!room.started || room.preStartUntil > now || !room.turnDeadline || now < room.turnDeadline + LATE) continue;
      const active = room.players[room.turnIdx];
      if (!active) continue;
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
        Object.assign(room, { lastPlay: null, passCount: 0, remActive: false, remHolderKey: null, requireThreeDiamond: false, freeDiscardForKey: active.key, turnDeadline: Date.now() + 5000 });
        this.markDirty();
        await this.broadcastRoomState(room);
      }
    }
  }

  // Selama ada game berjalan, selalu ada alarm berikutnya.
  async alarm() {
    try { await super.alarm(); } finally {
      if ([...this.rooms.values()].some((r) => r.started) && !(await this.state.storage.getAlarm())) {
        await this.state.storage.setAlarm(Date.now() + 5000);
      }
    }
  }
}
