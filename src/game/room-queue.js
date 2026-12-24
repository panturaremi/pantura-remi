// Classic: jika 20 detik pemain belum cukup, tambah 1 bot bernama acak.
import { RemRoomDO as Base } from "./room-account.js";
import { useServiceAccount } from "../firestore-auth.js";

const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const randomName = () => Array.from({ length: 8 }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join("");

export class RemRoomDO extends Base {
  constructor(state, env) {
    super(state, env);
    this.queueTimers = {};
    useServiceAccount(env.FIREBASE_SERVICE_ACCOUNT);
  }

  handleSocket(ws, params, ...rest) {
    // Bot otomatis setuju main lagi. Didaftarkan sebelum listener bawaan.
    ws.addEventListener("message", (ev) => {
      try {
        if (JSON.parse(ev.data).event !== "votePlayAgain") return;
        const room = this.findRoomByPlayerKey(this.wsMeta.get(ws)?.key);
        if (!room || room.mode !== "classic") return;
        const bots = room.players.filter((p) => p.bot).map((p) => p.key);
        room.playAgainVotes = [...new Set([...(room.playAgainVotes || []), ...bots])];
      } catch {}
    });
    super.handleSocket(ws, params, ...rest);
  }

  broadcastQueue() {
    for (const size of [2, 3, 4]) {
      const q = this.classicQueues[size];
      if ([...q.values()].every((p) => p.bot)) {
        q.clear();
        clearTimeout(this.queueTimers[size]);
        delete this.queueTimers[size];
      } else if (!this.queueTimers[size]) {
        this.queueTimers[size] = setTimeout(() => this.addQueueBot(size).catch((e) => console.error("queue bot", e)), 20000);
      }
    }
    super.broadcastQueue();
  }

  async addQueueBot(size) {
    delete this.queueTimers[size];
    const q = this.classicQueues[size];
    if (!q.size) return;
    const name = randomName();
    q.set(`bot:${name}`, { key: `bot:${name}`, userId: `bot-${name}`, name, bot: true });
    if (q.size >= size) {
      const players = [...q.values()].slice(0, size);
      for (const p of players) q.delete(p.key);
      const code = "CLS" + Math.floor(1000 + Math.random() * 9000);
      const room = { code, mode: "classic", maxPlayers: size, players, started: false };
      this.rooms.set(code, room);
      for (const p of players) { const s = this.sessions.get(p.key); if (s) s.roomCode = code; }
      this.startRoomGame(room, { isRematch: false });
      this.markDirty();
      await this.persist();
    }
    this.broadcastQueue();
  }
}
