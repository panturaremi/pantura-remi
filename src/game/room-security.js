// Lapisan keamanan: tolak kredensial admin bawaan dan abaikan kunci kiriman klien.
import { RemRoomDO as Base } from "./mcts.js";

const BLOCKED_HEADERS = ["X-Resend-Key", "X-Otp-From", "X-Security-From", "X-Security-Secret"];
const BLOCKED_PARAMS = ["rk", "sf", "ss"];

export class RemRoomDO extends Base {
  async ensureLoaded() {
    if (this.loaded) return;
    await super.ensureLoaded();
    let changed = false;
    // Sesi admin lama dikeluarkan satu kali.
    if (!(await this.state.storage.get("adminSecV2"))) {
      this.adminTokens = {};
      await this.state.storage.put("adminSecV2", true);
      changed = true;
    }
    if (this.adminCreds?.passHash === (await this.sha256("admin:admin"))) {
      const password = String(this.env?.ADMIN_PASSWORD || "");
      const username = String(this.env?.ADMIN_USERNAME || "admin").trim();
      // Tanpa secret ADMIN_PASSWORD (min. 8 karakter), login admin terkunci.
      const passHash = password.length >= 8 ? await this.sha256(`${username.toLowerCase()}:${password}`) : "";
      this.adminCreds = { username, passHash };
      this.adminTokens = {};
      changed = true;
    }
    if (changed) await this.persist(true);
  }

  async fetch(request) {
    const url = new URL(request.url);
    for (const p of BLOCKED_PARAMS) url.searchParams.delete(p);
    const clean = new Request(url.toString(), request);
    for (const h of BLOCKED_HEADERS) clean.headers.delete(h);

    const login = url.pathname === "/api/admin/login";
    if (clean.method === "POST" && (login || url.pathname === "/api/admin/credentials")) {
      const body = await clean.clone().json().catch(() => ({}));
      if (String((login ? body.password : body.oldPassword) || "") === "admin") {
        return Response.json({ ok: false, error: "Password bawaan tidak berlaku." }, { status: 401, headers: this.corsHeaders() });
      }
      if (!login && String(body.password || "").length < 8) {
        return Response.json({ ok: false, error: "Password baru minimal 8 karakter." }, { status: 400, headers: this.corsHeaders() });
      }
    }
    return super.fetch(clean);
  }
}
