export const YUKI_HTML = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Yuki Admin — Pantura Remi</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 20px; }
    .card { max-width: 1220px; margin: 0 auto 16px; background: #1e293b; border-radius: 12px; padding: 16px; border: 1px solid #334155; }
    .stats { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
    .stat { background: #0f172a; border: 1px solid #334155; border-radius: 10px; padding: 10px 14px; font-weight: 700; }
    input, select, button { padding: 7px 10px; border-radius: 8px; border: 1px solid #475569; margin: 2px; font-size: 0.82rem; }
    input, select { background: #f8fafc; color: #0f172a; }
    button { background: #22c55e; color: #052e16; font-weight: 700; cursor: pointer; }
    .info { background: #0ea5e9; color: #fff; } .warn { background: #f59e0b; color: #0f172a; } .danger { background: #ef4444; color: #fff; } .ghost { background: #334155; color: #f8fafc; }
    table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
    th, td { border-bottom: 1px solid #334155; padding: 8px 6px; text-align: left; }
    #notice { position: fixed; top: 14px; right: 14px; background: #0ea5e9; color: #fff; padding: 10px 14px; border-radius: 8px; display: none; z-index: 90; font-weight: 700; }
  </style>
</head>
<body>
  <div id="notice"></div>
  <div class="card" id="loginCard">
    <h2>Yuki Admin Login</h2>
    <input id="admUser" placeholder="Username" />
    <input id="admPass" type="password" placeholder="Password" />
    <button onclick="loginAdmin()">Masuk</button>
  </div>
  <div class="card" id="dash" style="display:none;">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
      <h2 style="margin:0;">Dashboard Player</h2>
      <div>
        <button class="warn" onclick="rebootServer()">Reboot Server</button>
        <button class="info" onclick="loadPlayers()">Refresh</button>
        <button class="danger" onclick="logoutAdmin()">Logout Admin</button>
      </div>
    </div>
    <div class="stats">
      <div class="stat">Total Online: <span id="statOnline">0</span></div>
      <div class="stat">Total Terdaftar: <span id="statTotal">0</span></div>
    </div>
    <div style="overflow-x:auto;"><table><thead><tr><th>UserID</th><th>Nickname</th><th>Email</th><th>Rank</th><th>Kredit</th><th>W/L</th><th>Ban</th><th>Aksi</th></tr></thead><tbody id="tbody"></tbody></table></div>
  </div>
  <script>
    let token = localStorage.getItem("yuki_token") || "";
    function notify(msg, err = false) { const el = document.getElementById("notice"); el.textContent = msg; el.style.background = err ? "#ef4444" : "#16a34a"; el.style.display = "block"; clearTimeout(notify._t); notify._t = setTimeout(() => el.style.display = "none", 3200); }
    async function loginAdmin() { const r = await fetch("/api/admin/login", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ username: admUser.value, password: admPass.value }) }); const d = await r.json().catch(() => ({})); if (!r.ok || !d.ok) return notify(d.error || "Login gagal", true); token = d.token; localStorage.setItem("yuki_token", token); loginCard.style.display = "none"; dash.style.display = "block"; loadPlayers(); }
    function logoutAdmin() { localStorage.removeItem("yuki_token"); location.reload(); }
    async function rebootServer() { if (!confirm("Reboot server global?")) return; const r = await fetch("/api/admin/server/reboot", { method:"POST", headers:{ Authorization:"Bearer "+token } }); const d = await r.json().catch(() => ({})); notify(d.ok ? "Server di-reboot" : (d.error || "Gagal"), !d.ok); loadPlayers(); }
    async function loadPlayers() { const r = await fetch("/api/admin/players", { headers: { Authorization: "Bearer " + token } }); if (r.status === 401) return logoutAdmin(); const d = await r.json().catch(() => ({})); const list = d.players || []; statOnline.textContent = String(list.filter(p => p.online).length); statTotal.textContent = String(list.length); tbody.innerHTML = list.map(p => \`<tr><td>\${p.userId}</td><td>\${p.username}</td><td>\${p.email || "-"}</td><td>\${p.rankPoints}</td><td>\${p.creditScore}</td><td>\${p.wins}/\${p.losses}</td><td>\${p.ban ? "BANNED" : "-"}</td><td><button class="danger" onclick="delPlayer('\${p.userId}','\${p.docId}','\${p.username}')">Hapus</button></td></tr>\`).join(""); }
    async function delPlayer(userId, docId, username) { const r = await fetch("/api/admin/players/delete", { method:"POST", headers:{"Content-Type":"application/json", Authorization:"Bearer "+token}, body: JSON.stringify({ userId, docId, username }) }); const d = await r.json().catch(() => ({})); notify(d.ok ? "Dihapus" : (d.error || "Gagal"), !d.ok); loadPlayers(); }
    if (token) { loginCard.style.display = "none"; dash.style.display = "block"; loadPlayers(); }
  </script>
</body>
</html>`;
