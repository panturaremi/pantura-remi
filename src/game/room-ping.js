// Meneruskan ping tiap pemain ke pemain lain di meja yang sama.
import { RemRoomDO as Base } from "./room-board.js";

export class RemRoomDO extends Base {
  handleSocket(ws, params, ...rest) {
    const sid = String(params.get("sid") || "").trim();
    ws.addEventListener("message", (ev) => {
      try {
        const { event, data } = JSON.parse(ev.data);
        if (event !== "myPing") return;
        const meta = this.wsMeta.get(ws);
        const s = meta?.key ? this.sessions.get(meta.key) : null;
        const room = s && s.sessionId === sid ? this.rooms.get(s.roomCode) : null;
        const ms = Math.round(Number(data?.ms));
        if (!room?.started || !(ms >= 0)) return;
        for (const p of room.players) if (!p.bot) this.emitToUser(p.key, "roomPing", { userId: s.userId, ms: Math.min(ms, 9999) });
      } catch (e) { console.error("room-ping", e); }
    });
    super.handleSocket(ws, params, ...rest);
  }
}
