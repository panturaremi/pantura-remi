// Bot untuk Classic dan Custom, aturan BOM 2-3 pemain, cari pemain dan hapus teman.
import { RemRoomDO as Base } from "./room-shop.js";
import { useServiceAccount } from "../firestore-auth.js";

const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const randomName = () => Array.from({ length: 8 }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join("");
const newBot = () => { const name = randomName(); return { key: `bot:${name}`, userId: `bot-${name}`, name, bot: true }; };

export class RemRoomDO extends Base {
  constructor(state, env) {
    super(state, env);
    this.queueTimers = {};
    useServiceAccount(env.FIREBASE_SERVICE_ACCOUNT);
  }

  handleSocket(ws, params, ...rest) {
    const sid = String(params.get("sid") || "").trim();
    // Didaftarkan sebelum listener bawaan.
    ws.addEventListener("message", async (ev) => {
      try {
        const { event, data } = JSON.parse(ev.data);
        const meta = this.wsMeta.get(ws);
        if (!meta?.key) return;
        if (event === "votePlayAgain") {
          const room = this.findRoomByPlayerKey(meta.key);
          if (room?.mode !== "classic") return;
          const bots = room.players.filter((p) => p.bot).map((p) => p.key);
          room.playAgainVotes = [...new Set([...(room.playAgainVotes || []), ...bots])];
        }
        if (!["addBot", "searchPlayers", "getFriends", "removeFriend"].includes(event)) return;
        const s = this.sessions.get(meta.key);
        if (!s || s.sessionId !== sid) return;
        if (event === "addBot") {
          const room = this.rooms.get(s.roomCode);
          if (!room || room.mode !== "custom" || room.started || room.hostKey !== meta.key || room.players.length >= room.maxPlayers) return;
          room.players.push(newBot());
          this.broadcastLobby(room);
          this.markDirty();
          return await this.persist();
        }
        const all = await this.fsGetPlayers(true);
        if (event === "searchPlayers") {
          const q = this.norm(data?.q);
          if (!q) return;
          const list = all.filter((p) => p.userId !== s.userId && (p.userId === q || this.norm(p.username).includes(q))).slice(0, 10)
            .map((p) => ({ userId: p.userId, username: p.username, rankPoints: p.rankPoints, wins: p.wins, losses: p.losses, online: this.isUserOnline(this.norm(p.username)) }));
          return this.sendSocket(ws, { event: "friendSearch", data: list });
        }
        if (event === "removeFriend") {
          const target = String(data?.targetUserId || "");
          for (const [a, b] of [[s.userId, target], [target, s.userId]]) this.friendships.set(a, (this.friendships.get(a) || []).filter((id) => id !== b));
          this.markDirty();
          await this.persist();
          const other = all.find((p) => p.userId === target);
          if (other) this.emitFriendsPayload(target, this.norm(other.username));
        }
        this.emitFriendsPayload(s.userId, meta.key);
      } catch (e) { console.error("room-queue", e); }
    });
    super.handleSocket(ws, params, ...rest);
  }

  // 2-3 pemain: BOM hanya mematahkan REM, pelempar BOM jadi dominan.
  async finishMatch(room, winnerKey, reason, bombedKey = null) {
    if (!bombedKey || room.players.length >= 4) return super.finishMatch(room, winnerKey, reason, bombedKey);
    if (!(room.hands[winnerKey] || []).length) return super.finishMatch(room, winnerKey, "Kartu habis!", null);
    const idx = room.players.findIndex((p) => p.key === winnerKey);
    Object.assign(room, { remActive: false, remHolderKey: null, lastPlay: null, lastLeaderKey: null, passCount: 0, freeDiscardForKey: winnerKey, turnIdx: idx, turnDeadline: Date.now() + 25000 });
    for (const p of room.players) this.emitToUser(p.key, "freeDiscardNotice", `BOM mematahkan REM, ${room.players[idx].name} dominan`);
    this.markDirty();
    await this.persist();
    await this.broadcastRoomState(room);
  }

  broadcastQueue() {
    for (const size of [2, 3, 4]) {
      const q = this.classicQueues[size];
      if ([...q.values()].every((p) => p.bot)) {
        q.clear();
        clearTimeout(this.queueTimers[size]);
        delete this.queueTimers[size];
      } else if (!this.queueTimers[size]) {
        this.queueTimers[size] = setTimeout(() => this.fillQueue(size).catch((e) => console.error("queue bot", e)), 20000);
      }
    }
    super.broadcastQueue();
  }

  // Setelah 20 detik, semua slot kosong langsung diisi bot.
  async fillQueue(size) {
    delete this.queueTimers[size];
    const q = this.classicQueues[size];
    if (!q.size) return;
    while (q.size < size) { const bot = newBot(); q.set(bot.key, bot); }
    const players = [...q.values()].slice(0, size);
    for (const p of players) q.delete(p.key);
    const code = "CLS" + Math.floor(1000 + Math.random() * 9000);
    const room = { code, mode: "classic", maxPlayers: size, players, started: false };
    this.rooms.set(code, room);
    for (const p of players) { const s = this.sessions.get(p.key); if (s) s.roomCode = code; }
    this.startRoomGame(room, { isRematch: false });
    this.markDirty();
    await this.persist();
    this.broadcastQueue();
  }
}
