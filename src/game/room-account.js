// Daftar/masuk tanpa email, email pemulihan, statistik, leaderboard, hitungan kena BOM.
import { RemRoomDO as Base } from "./room-modes.js";

const EVENTS = ["registerSimple", "loginByName", "getStats", "requestEmailOtp", "confirmEmail"];

export class RemRoomDO extends Base {
  handleSocket(ws, params, ...rest) {
    const sid = String(params.get("sid") || "").trim();
    ws.addEventListener("message", async (ev) => {
      try {
        const { event, data } = JSON.parse(ev.data);
        const meta = this.wsMeta.get(ws);
        if (!meta || !EVENTS.includes(event)) return;
        await this.ensureLoaded();
        if (event === "registerSimple" || event === "loginByName") return await this.enter(ws, meta, sid, event, data);
        const s = this.sessions.get(meta.key);
        if (!meta.key || meta.isReplaced || !s || s.sessionId !== sid) return;
        if (event === "getStats") return await this.sendStats(ws, s.userId);
        await this.recoveryEmail(ws, meta.key, event, data);
      } catch (e) { console.error("room-account", e); }
    });
    super.handleSocket(ws, params, ...rest);
  }

  fail(ws, text) { this.sendSocket(ws, { event: "authError", data: text }); }

  async enter(ws, meta, sid, event, data) {
    const name = String(data?.username || "").trim(), key = this.norm(name), password = String(data?.password || "").trim();
    const players = await this.fsGetPlayers(true);
    let acc;
    if (event === "registerSimple") {
      if (!/^[A-Za-z0-9_ ]{3,16}$/.test(name) || password.length < 4) return this.fail(ws, "Username 3-16 huruf/angka, password minimal 4 karakter.");
      if (players.some((p) => this.norm(p.username) === key)) return this.fail(ws, "Username sudah dipakai.");
      let userId;
      do { userId = String(Math.floor(100000 + Math.random() * 900000)); } while (players.some((p) => p.userId === userId));
      acc = { userId, username: name, email: "", passHash: await this.sha256(`${key}:${password}`), rankPoints: 0, creditScore: 100, wins: 0, losses: 0 };
      if (!(await this.fsCreatePlayer(acc))) return this.fail(ws, "Gagal menyimpan akun.");
    } else {
      // Akun lama boleh masuk dengan email.
      for (const p of players.filter((x) => this.norm(x.username) === key || (x.email && this.norm(x.email) === key))) {
        if (p.passHash === (await this.sha256(`${this.norm(p.username)}:${password}`))) { acc = p; break; }
      }
      if (!acc) return this.fail(ws, "Username atau password salah.");
    }
    const k = this.norm(acc.username);
    const old = this.sessions.get(k);
    if (old && old.sessionId !== sid && this.isUserOnline(k)) return this.fail(ws, "Akun sedang login di perangkat lain.");
    this.sessions.set(k, { username: acc.username, userId: acc.userId, sessionId: sid, roomCode: null, isOffline: false, lastSeen: Date.now() });
    await this.resume(ws, meta, sid, { username: acc.username });
  }

  async sendStats(ws, userId) {
    const bombed = (await this.state.storage.get("bombed_v1")) || {};
    const rows = (await this.fsGetPlayers(true)).map((p) => {
      const total = p.wins + p.losses, bom = bombed[p.userId] || 0;
      const pct = (n) => (total ? Math.round((n / total) * 100) : 0);
      return { userId: p.userId, name: p.username, total, wins: p.wins, losses: p.losses, winrate: pct(p.wins), bom, bomRate: pct(bom) };
    });
    const top = [...rows].sort((a, b) => b.wins - a.wins || b.winrate - a.winrate).slice(0, 20);
    this.sendSocket(ws, { event: "statsData", data: { me: rows.find((r) => r.userId === userId), top } });
  }

  async recoveryEmail(ws, key, event, data) {
    const note = (message) => this.sendSocket(ws, { event: "accountNote", data: message });
    const email = this.norm(data?.email);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return note("Email tidak valid.");
    const players = await this.fsGetPlayers(true);
    const acc = players.find((p) => this.norm(p.username) === key);
    if (!acc) return;
    if (players.some((p) => p.userId !== acc.userId && this.norm(p.email) === email)) return note("Email sudah dipakai akun lain.");
    const id = `EMAIL:${key}`, rec = this.otpStore.get(id);
    if (event === "requestEmailOtp") {
      if (rec && Date.now() - rec.sentAt < 60000) return note("Tunggu 1 menit sebelum minta OTP lagi.");
      const code = String(Math.floor(100000 + Math.random() * 900000));
      this.otpStore.set(id, { email, code, sentAt: Date.now(), tries: 0 });
      const res = await this.sendOtpEmail(email, acc.username, code);
      return note(res.ok ? "OTP dikirim, cek email Anda." : res.error);
    }
    if (!rec || rec.email !== email || Date.now() - rec.sentAt > 600000 || ++rec.tries > 5 || rec.code !== String(data?.otp || "").trim()) return note("OTP salah atau kedaluwarsa.");
    this.otpStore.delete(id);
    const ok = await this.fsPatchPlayer(acc.docId, { email: { stringValue: email } }, ["email"]);
    note(ok ? "Email pemulihan tersimpan." : "Gagal menyimpan email.");
  }

  async finishMatch(room, winnerKey, reason, bombedKey = null) {
    const victim = bombedKey && room.players.find((p) => p.key === bombedKey && !p.bot);
    if (victim) {
      const bombed = (await this.state.storage.get("bombed_v1")) || {};
      bombed[victim.userId] = (bombed[victim.userId] || 0) + 1;
      await this.state.storage.put("bombed_v1", bombed);
    }
    return super.finishMatch(room, winnerKey, reason, bombedKey);
  }
}
