// Lapisan teratas: cache data pemain di Cloudflare, aturan BOM, Tris/Oss Ace, seri As waru, kartu penutup, leaderboard, Challenge.
import { RemRoomDO as Base } from "./room-coins.js";
import { RemRoomDO as Forth } from "./forth-rem.js";

const CACHE_KEY = "players_cache_v1";
const TTL = 30 * 60 * 1000; // Firestore dibaca ulang paling cepat tiap 30 menit

// Tidak ada lawannya: Tris As, Oss As, dan seri yang memuat As waru.
const unbeatable = (c) =>
  ((c?.type === "TRIPLE" || c?.type === "FULL_HOUSE") && c.rank === "A") ||
  ((c?.type === "STRAIGHT" || c?.type === "STRAIGHT_FLUSH") && c.cards.some((x) => x.id === "A♠"));

export class RemRoomDO extends Base {
  // Semua pembacaan pemain dilayani dari penyimpanan Cloudflare.
  async fsGetPlayers() {
    if (this.playerCache === undefined) this.playerCache = (await this.state.storage.get(CACHE_KEY)) || null;
    const cache = this.playerCache;
    if (cache && (Date.now() - cache.at < TTL || Date.now() < (this.retryAt || 0))) return cache.list;
    this.refreshing ||= (async () => {
      try {
        const list = await super.fsGetPlayers(true);
        if (!list?.length) throw new Error("daftar pemain kosong");
        this.playerCache = { list, at: Date.now() };
        await this.saveCache();
        return list;
      } catch (e) {
        // Kuota habis atau Firestore bermasalah: pakai salinan, coba lagi 1 menit lagi.
        console.error("firestore", e?.message || e);
        this.retryAt = Date.now() + 60000;
        return this.playerCache?.list || [];
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  async saveCache() {
    try { await this.state.storage.put(CACHE_KEY, this.playerCache); } catch (e) { console.error("cache pemain", e?.message || e); }
  }

  async expireCache() {
    if (this.playerCache) { this.playerCache.at = 0; this.retryAt = 0; await this.saveCache(); }
  }

  async fsPatchPlayer(docId, fields, mask) {
    const ok = await super.fsPatchPlayer(docId, fields, mask);
    const player = ok && this.playerCache?.list.find((p) => p.docId === docId || p.userId === docId);
    if (player) {
      for (const key of mask) {
        const f = fields[key];
        if (f?.integerValue !== undefined) player[key] = Number(f.integerValue);
        else if (f?.stringValue !== undefined) player[key] = f.stringValue;
        else if (f?.booleanValue !== undefined) player[key] = f.booleanValue;
        else this.playerCache.at = 0;
      }
      await this.saveCache();
    }
    return ok;
  }

  async fsCreatePlayer(...args) {
    const result = await super.fsCreatePlayer(...args);
    await this.expireCache();
    return result;
  }

  // Perubahan lewat panel admin (termasuk hapus akun) membuat salinan dibaca ulang.
  async fetch(request) {
    const response = await super.fetch(request);
    const path = new URL(request.url).pathname;
    if (request.method !== "GET" && (path.startsWith("/api/admin/players") || path.startsWith("/api/yuki/"))) await this.expireCache();
    return response;
  }

  startRoomGame(room, opts) {
    room.remSeq = 0;
    room.firstRemBombed = false;
    return super.startRoomGame(room, opts);
  }

  canBeat(combo, lastPlay, room) {
    const active = room?.players?.[room.turnIdx];
    const againstRem = !!(active && room.remActive && room.remHolderKey !== active.key);
    const later = (room?.remSeq || 0) > 1;
    // Forth hanya untuk membalas REM pertama milik lawan.
    if (combo?.type === "FOUR" && !(againstRem && !later)) return false;
    // REM pertama tidak di-BOM: Seri Flush 5+ tetap bisa dibuang biasa, tapi tidak lagi sebagai BOM.
    if (combo?.type === "STRAIGHT_FLUSH" && combo.len >= 5 && againstRem && later && !room.firstRemBombed) return false;
    // Giliran bebas boleh membuang kombinasi apa pun selain Forth, termasuk kartu 2.
    if (active && room.freeDiscardForKey === active.key && !room.requireThreeDiamond) return true;
    return super.canBeat(combo, lastPlay, room);
  }

  // Menghitung REM, lalu memberi giliran bebas lagi setelah kombinasi tanpa lawan.
  async applyPlay(room, player, picked) {
    const combo = this.classifyCombo(picked);
    const before = (room.hands?.[player.key] || []).length;
    const rem = room.remActive;
    this.lastCombo = combo;
    const result = await super.applyPlay(room, player, picked);
    const left = (room.hands?.[player.key] || []).length;
    if (left >= before) return result;
    if (combo?.type === "SINGLE" && picked[0]?.rank === "2" && room.remActive && room.remHolderKey === player.key) {
      room.remSeq = (room.remSeq || 0) + 1;
      this.markDirty();
      await this.persist();
    }
    if (rem || !unbeatable(combo) || !room.started || !left) return result;
    const idx = room.players.findIndex((p) => p.key === player.key);
    if (room.turnIdx === idx && room.freeDiscardForKey === player.key && !room.lastPlay) return result;
    Object.assign(room, { lastPlay: null, passCount: 0, remActive: false, remHolderKey: null, freeDiscardForKey: player.key, turnIdx: idx, turnDeadline: Date.now() + 25000 });
    this.markDirty();
    await this.persist();
    await this.broadcastRoomState(room);
    return result;
  }

  // Achievement Tris Ace dan Oss Ace (dulu Tris REM dan Oss REM).
  async unlock(player, ...ids) {
    const list = ids.filter((id) => id !== "trisRem" && id !== "ossRem");
    const c = this.lastCombo;
    if (!ids.includes("cleanCard") && c?.rank === "A") {
      if (c.type === "TRIPLE") list.push("trisRem");
      if (c.type === "FULL_HOUSE") list.push("ossRem");
    }
    return super.unlock(player, ...list);
  }

  async rewards(userId) {
    return (await super.rewards(userId)).map((r) => ({ ...r, name: r.name.replace("Tris REM", "Tris Ace").replace("Oss REM", "Oss Ace") }));
  }

  // forth-rem dan challenge sama-sama punya record(): bedakan dari argumennya.
  record(target, winnerKey) {
    return typeof target === "string" ? Forth.prototype.record.call(this, target) : super.record(target, winnerKey);
  }

  // ID di bawah 6 digit adalah akun cadangan nama bot.
  sendSocket(ws, message) {
    if (message?.event === "boardData") message = { ...message, data: { ...message.data, top: message.data.top.filter((r) => String(r.userId).length >= 6) } };
    return super.sendSocket(ws, message);
  }

  // Challenge tidak memakai lobby: langsung mulai.
  broadcastLobby(room) {
    if (!room.gang || room.started) return super.broadcastLobby(room);
    this.startRoomGame(room, { isRematch: false });
    this.markDirty();
    this.persist().catch((e) => console.error("challenge", e));
  }

  async finishMatch(room, winnerKey, reason, bombedKey = null) {
    const forth = reason === "Forth REM";
    // BOM di 2-3 pemain tidak mengakhiri pertandingan.
    const continues = bombedKey && !forth && room.players.length < 4 && (room.hands[winnerKey] || []).length;
    if (continues && (room.remSeq || 0) <= 1) room.firstRemBombed = true;
    if (!continues) {
      const name = (key) => room.players.find((p) => p.key === key)?.name;
      const data = {
        play: forth ? null : room.tablePile?.[room.tablePile.length - 1] || null,
        winner: name(winnerKey),
        loser: name(bombedKey),
        hands: forth ? room.players.map((p) => ({ name: p.name, cards: [...(room.hands[p.key] || [])].sort((a, b) => a.power - b.power) })) : null,
      };
      for (const p of room.players) this.emitToUser(p.key, "reveal", data);
    }
    return super.finishMatch(room, winnerKey, reason, bombedKey);
  }
}
