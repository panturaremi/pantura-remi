export const YUKI_HTML = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Yuki Admin — Pantura Remi</title>
  <style>
    body{font-family:system-ui,sans-serif;background:#0b1220;color:#e5e7eb;margin:0;padding:24px}
    .wrap{max-width:920px;margin:0 auto}
    .card{background:#111827;border:1px solid #1f2937;border-radius:12px;padding:18px;margin-bottom:14px}
    .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}
    input,button{padding:9px 11px;border-radius:8px;border:1px solid #374151;box-sizing:border-box}
    input{background:#0f172a;color:#fff;width:100%}
    button{background:#eab308;color:#111827;font-weight:700;cursor:pointer;border:none}
    .btn-red{background:#dc2626;color:#fff}
    .btn-gray{background:#334155;color:#fff}
    table{width:100%;border-collapse:collapse;margin-top:10px;font-size:13px}
    th,td{border-bottom:1px solid #1f2937;padding:8px;text-align:left}
    .msg{margin-top:8px;font-size:13px;color:#93c5fd}
    .hidden{display:none}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card" id="loginCard">
      <h2>Yuki Admin Panel</h2>
      <div class="grid">
        <input id="loginUser" placeholder="Username admin" />
        <input id="loginPass" type="password" placeholder="Password admin" />
      </div>
      <div style="margin-top:10px"><button id="btnLogin">Masuk</button></div>
      <div id="loginMsg" class="msg"></div>
    </div>

    <div id="panelWrap" class="hidden">
      <div class="card">
        <h3>Kredensial Admin & Kontrol Server</h3>
        <div class="grid">
          <input id="newAdminUser" placeholder="Username login baru" />
          <input id="oldAdminPass" type="password" placeholder="Password lama (wajib)" />
          <input id="newAdminPass" type="password" placeholder="Password baru (min 4)" />
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <button id="btnSaveCreds">Simpan Username & Password</button>
          <button id="btnRefresh" class="btn-gray">Refresh Pemain</button>
          <button id="btnReboot" class="btn-red">Reboot Server Room</button>
        </div>
        <div id="panelMsg" class="msg"></div>
      </div>

      <div class="card">
        <h3>Daftar Pemain</h3>
        <table>
          <thead>
            <tr><th>User</th><th>ID</th><th>Rank</th><th>Kredit</th><th>Status</th><th>Aksi</th></tr>
          </thead>
          <tbody id="playersBody"></tbody>
        </table>
      </div>
    </div>
  </div>
  <script>
    let token = "";
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
    const headers = () => ({ "Content-Type":"application/json", Authorization:"Bearer " + token });

    async function loadPlayers() {
      const r = await fetch("/api/admin/players", { headers: { Authorization: "Bearer " + token } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) return;
      $("playersBody").innerHTML = (d.players || []).map((p) => {
        const banText = p.ban ? "BANNED" : (p.online ? "Online" : "Offline");
        return \`<tr>
          <td>\${esc(p.username)}</td>
          <td>\${esc(p.userId)}</td>
          <td>\${esc(p.rankPoints)}</td>
          <td>\${esc(Math.min(100, Number(p.creditScore ?? 100)))}</td>
          <td>\${banText}</td>
          <td style="display:flex;gap:6px;flex-wrap:wrap">
            <button class="btn-gray" onclick="logoutPlayer('\${esc(p.userId)}','\${esc(p.username)}')">Logout All</button>
            \${p.ban
              ? \`<button onclick="unbanPlayer('\${esc(p.userId)}','\${esc(p.username)}')">Unban</button>\`
              : \`<button class="btn-red" onclick="banPlayer('\${esc(p.userId)}','\${esc(p.username)}')">Ban 1j</button>\`}
          </td>
        </tr>\`;
      }).join("");
    }

    window.logoutPlayer = async (userId, username) => {
      await fetch("/api/admin/players/logout-all", { method:"POST", headers:headers(), body:JSON.stringify({ userId, username }) });
      loadPlayers();
    };
    window.banPlayer = async (userId, username) => {
      await fetch("/api/admin/players/ban", { method:"POST", headers:headers(), body:JSON.stringify({ userId, username, unit:"hours", amount:1, reason:"Admin ban" }) });
      loadPlayers();
    };
    window.unbanPlayer = async (userId, username) => {
      await fetch("/api/admin/players/unban", { method:"POST", headers:headers(), body:JSON.stringify({ userId, username }) });
      loadPlayers();
    };

    $("btnLogin").onclick = async () => {
      const r = await fetch("/api/admin/login", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ username:$("loginUser").value, password:$("loginPass").value }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) { $("loginMsg").textContent = d.error || "Login gagal."; return; }
      token = d.token;
      $("newAdminUser").value = d.adminUsername || $("loginUser").value;
      $("loginCard").classList.add("hidden");
      $("panelWrap").classList.remove("hidden");
      loadPlayers();
    };

    $("btnSaveCreds").onclick = async () => {
      const r = await fetch("/api/admin/credentials", {
        method:"POST", headers:headers(),
        body:JSON.stringify({ username:$("newAdminUser").value, oldPassword:$("oldAdminPass").value, password:$("newAdminPass").value })
      });
      const d = await r.json().catch(() => ({}));
      $("panelMsg").textContent = d.ok ? "Kredensial admin diperbarui." : (d.error || "Gagal update kredensial.");
      if (d.ok) { $("oldAdminPass").value = ""; $("newAdminPass").value = ""; }
    };

    $("btnRefresh").onclick = loadPlayers;
    $("btnReboot").onclick = async () => {
      const r = await fetch("/api/admin/server/reboot", { method:"POST", headers:headers() });
      const d = await r.json().catch(() => ({}));
      $("panelMsg").textContent = d.ok ? "Server room di-reboot." : "Gagal reboot.";
    };
  </script>
</body>
</html>`;
