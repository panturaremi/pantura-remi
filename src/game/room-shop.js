// Toko, backpack, koin di server, dan endpoint admin tambahan.
import { RemRoomDO as Base } from "./room-account.js";

const DEFAULT_ITEMS = [
  { id: "fx-petir", name: "Sound efek petir saat REM", price: 1000, type: "sound" },
  { id: "fx-oss-ace", name: "Efek combo Oss Ace", price: 1000, type: "efek" },
  { id: "fx-flush", name: "Efek combo Seri Flush 5+", price: 1000, type: "efek" },
  { id: "meja-coklat", name: "Papan meja coklat", price: 200, type: "aksesoris" },
];

export class RemRoomDO extends Base {
  async shop() {
    if (!this.items) {
      const saved = (await this.state.storage.get("shop_v1")) || [];
      // Item bawaan baru ditambahkan ke daftar yang sudah tersimpan.
      this.items = [...saved, ...DEFAULT_ITEMS.filter((d) => !saved.some((i) => i.id === d.id))];
    }
    if (!this.inv) this.inv = (await this.state.storage.get("inv_v1")) || {};
  }

  bag(userId) {
    return (this.inv[userId] ||= { coins: 250, owned: [], equipped: [] });
  }

  async saveBag(userId) {
    await this.state.storage.put("inv_v1", this.inv);
    // Salinan di dokumen akun Firestore.
    const acc = (await this.fsGetPlayers()).find((p) => p.userId === userId);
    if (acc) await this.fsPatchPlayer(acc.docId, { inventory: { stringValue: JSON.stringify(this.bag(userId)) } }, ["inventory"]);
  }

  handleSocket(ws, params, ...rest) {
    const sid = String(params.get("sid") || "").trim();
    ws.addEventListener("message", async (ev) => {
      try {
        const { event, data } = JSON.parse(ev.data);
        const meta = this.wsMeta.get(ws);
        if (!meta || !["getShop", "buyItem", "equipItem"].includes(event)) return;
        await this.ensureLoaded();
        await this.shop();
        const s = this.sessions.get(meta.key);
        if (!meta.key || !s || s.sessionId !== sid) return;
        const bag = this.bag(s.userId), item = this.items.find((i) => i.id === data?.id);
        let message = "";
        if (event === "buyItem" && item && !bag.owned.includes(item.id)) {
          if (bag.coins < item.price) message = "Koin tidak cukup.";
          else { bag.coins -= item.price; bag.owned.push(item.id); message = "Berhasil dibeli."; await this.saveBag(s.userId); }
        }
        if (event === "equipItem" && item && bag.owned.includes(item.id)) {
          bag.equipped = bag.equipped.includes(item.id) ? bag.equipped.filter((i) => i !== item.id) : [...bag.equipped, item.id];
          await this.saveBag(s.userId);
        }
        this.sendSocket(ws, { event: "shopData", data: { ...bag, items: this.items, message } });
      } catch (e) { console.error("room-shop", e); }
    });
    super.handleSocket(ws, params, ...rest);
  }

  // Efek kartu milik pemain yang mengeluarkan combo, terlihat oleh semua pemain.
  async applyPlay(room, player, picked) {
    const combo = this.classifyCombo(picked);
    const before = (room.hands?.[player.key] || []).length;
    const result = await super.applyPlay(room, player, picked);
    const fx = combo?.type === "FULL_HOUSE" && combo.rank === "A" ? "fx-oss-ace" : combo?.type === "STRAIGHT_FLUSH" && combo.len >= 5 ? "fx-flush" : "";
    const owner = room.players.find((p) => p.key === player.key && !p.bot);
    if (fx && owner && (room.hands?.[player.key] || []).length < before) {
      await this.shop();
      if (this.inv[owner.userId]?.equipped.includes(fx)) for (const p of room.players) this.emitToUser(p.key, "cardFx", fx);
    }
    return result;
  }

  async finishMatch(room, winnerKey, ...rest) {
    await this.shop();
    for (const p of room.players.filter((x) => !x.bot)) {
      this.bag(p.userId).coins += p.key === winnerKey ? 50 : 10;
    }
    await this.state.storage.put("inv_v1", this.inv);
    return super.finishMatch(room, winnerKey, ...rest);
  }

  async broadcastRoomState(room) {
    await super.broadcastRoomState(room);
    if (!room.remActive) { room.fxKey = null; return; }
    if (room.fxKey === room.remHolderKey) return;
    room.fxKey = room.remHolderKey;
    await this.shop();
    const holder = room.players.find((p) => p.key === room.remHolderKey);
    if (holder && this.inv[holder.userId]?.equipped.includes("fx-petir")) {
      for (const p of room.players) this.emitToUser(p.key, "remFx", "petir");
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/yuki/")) return super.fetch(request);
    // Token admin diperiksa lewat endpoint admin yang sudah ada.
    const probe = await super.fetch(new Request(new URL("/api/admin/players", url), { headers: request.headers }));
    const list = await probe.json().catch(() => ({}));
    if (!probe.ok || !list.ok) return Response.json({ ok: false, error: "Sesi admin habis, login lagi." }, { status: 401 });
    await this.ensureLoaded();
    await this.shop();
    const body = request.method === "POST" ? await request.json() : {};
    const all = await this.fsGetPlayers(true);
    const fail = (error) => Response.json({ ok: false, error });

    if (url.pathname === "/api/yuki/overview") {
      const online = all.filter((p) => this.isUserOnline(this.norm(p.username))).map((p) => p.userId);
      const bans = new Map((list.players || []).map((p) => [p.userId, !!p.ban]));
      const players = all.map((p) => ({ userId: p.userId, username: p.username, email: p.email, rankPoints: p.rankPoints, creditScore: p.creditScore, coins: this.bag(p.userId).coins, online: online.includes(p.userId), banned: bans.get(p.userId) || false }));
      return Response.json({ ok: true, players, items: this.items, online: online.length, total: all.length });
    }
    if (url.pathname === "/api/yuki/edit") {
      const acc = all.find((p) => p.userId === body.userId);
      if (!acc) return fail("Akun tidak ditemukan.");
      const fields = {}, key = this.norm(acc.username);
      const email = this.norm(body.email);
      if (email && email !== this.norm(acc.email)) {
        if (all.some((p) => p.userId !== acc.userId && this.norm(p.email) === email)) return fail("Email dipakai akun lain.");
        fields.email = { stringValue: email };
      }
      if (body.password) {
        if (String(body.password).length < 4) return fail("Password minimal 4 karakter.");
        fields.passHash = { stringValue: await this.sha256(`${key}:${String(body.password).trim()}`) };
        this.sessions.delete(key);
        this.markDirty();
        await this.persist();
      }
      for (const f of ["creditScore", "rankPoints"]) {
        if (body[f] !== "" && body[f] != null) fields[f] = { integerValue: String(Math.max(0, Math.min(f === "creditScore" ? 100 : 1e6, Math.floor(Number(body[f]) || 0)))) };
      }
      if (Object.keys(fields).length && !(await this.fsPatchPlayer(acc.docId, fields, Object.keys(fields)))) return fail("Gagal menyimpan.");
      if (body.coins !== "" && body.coins != null) {
        this.bag(acc.userId).coins = Math.max(0, Math.floor(Number(body.coins) || 0));
        await this.saveBag(acc.userId);
      }
      return Response.json({ ok: true });
    }
    if (url.pathname === "/api/yuki/item") {
      const id = String(body.id || "item-" + Date.now().toString(36));
      const rest = this.items.filter((i) => i.id !== id);
      if (!body.remove) {
        if (!String(body.name || "").trim()) return fail("Nama item wajib diisi.");
        const item = { id, name: String(body.name).trim(), price: Math.max(0, Math.floor(Number(body.price) || 0)), type: String(body.type || "custom") };
        const at = this.items.findIndex((i) => i.id === id);
        at < 0 ? rest.push(item) : rest.splice(at, 0, item);
      }
      this.items = rest;
      await this.state.storage.put("shop_v1", rest);
      return Response.json({ ok: true });
    }
    return fail("Endpoint tidak dikenal.");
  }
}
