const FIREBASE_PROJECT_ID = "pantura-remi";
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;
const SUITS = ["♦", "♣", "♥", "♠"];
const RANKS = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2"];
const BUILD_VER = "2026.12.22-singlefile-fix-v3";

const YUKI_HTML = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Yuki Admin — panturaremi.my.id/yuki</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, sans-serif; }
    body { margin: 0; background: #0f172a; color: #f8fafc; padding: 20px; }
    .wrap { max-width: 1060px; margin: 0 auto; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 14px; padding: 16px; margin-bottom: 16px; }
    h1 { margin: 0 0 6px; color: #38bdf8; }
    p { margin: 0 0 12px; color: #94a3b8; font-size: 0.9rem; }
    input { width: 100%; padding: 9px 11px; border-radius: 8px; border: 1px solid #475569; background: #0f172a; color: #fff; margin-bottom: 10px; }
    button { padding: 9px 14px; border: 0; border-radius: 8px; font-weight: 700; cursor: pointer; }
    .btn-primary { background: #38bdf8; color: #0f172a; }
    .btn-ok { background: #22c55e; color: #052e16; }
    .btn-del { background: #ef4444; color: #fff; }
    .row { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
    th, td { padding: 8px; border-bottom: 1px solid #334155; text-align: left; }
    td input { margin: 0; padding: 6px; font-size: 0.82rem; }
    #msg { position: fixed; top: 14px; right: 14px; padding: 10px 14px; border-radius: 10px; background: #22c55e; color: #052e16; font-weight: 700; display: none; z-index: 200; }
  </style>
</head>
<body>
  <div id="msg"></div>
  <div class="wrap">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <div><h1>🛡️ YUKI ADMIN</h1><p>Konfigurasi akun terdaftar Firestore • panturaremi.my.id/yuki</p></div>
      <button class="btn-del" id="logoutBtn" style="display:none" onclick="logout()">Logout</button>
    </div>
    <div class="card" id="loginCard" style="max-width:400px;margin:28px auto;">
      <h2 style="margin:0 0 12px;">Login Admin</h2>
      <input id="u" placeholder="Username" autocomplete="username" />
      <input id="p" type="password" placeholder="Password" autocomplete="current-password" />
      <button class="btn-primary" style="width:100%" onclick="login()">Masuk</button>
    </div>
    <div id="dash" style="display:none;">
      <div class="card">
        <h2 style="margin:0 0 10px;">Ganti Username & Password Admin</h2>
        <div class="row">
          <input id="nu" placeholder="Username baru (min 3)" />
          <input id="np" type="password" placeholder="Password baru (min 4)" />
          <button class="btn-ok" onclick="updateCreds()">Simpan Kredensial</button>
        </div>
      </div>
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h2 style="margin:0;">Daftar Akun Terdaftar</h2>
          <button class="btn-primary" onclick="loadPlayers()">Refresh</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>ID</th><th>Username</th><th>Status</th><th>Rank</th><th>Kredit</th><th>W</th><th>L</th><th>Password Baru</th><th>Aksi</th></tr></thead>
            <tbody id="tbody"></tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
  <script>
    let token = sessionStorage.getItem("yuki_token") || "";
    const notify = (t, err = false) => {
      const el = document.getElementById("msg");
      el.style.background = err ? "#ef4444" : "#22c55e";
      el.style.color = err ? "#fff" : "#052e16";
      el.textContent = t; el.style.display = "block";
      setTimeout(() => el.style.display = "none", 3000);
    };
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
    async function login() {
      const r = await fetch("/api/admin/login", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ username: u.value.trim(), password: p.value }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) return notify(d.error || "Login gagal", true);
      token = d.token; sessionStorage.setItem("yuki_token", token);
      nu.value = d.adminUsername || u.value.trim();
      loginCard.style.display = "none"; dash.style.display = "block"; logoutBtn.style.display = "inline-block";
      notify("Login admin berhasil"); loadPlayers();
    }
    function logout() { token = ""; sessionStorage.removeItem("yuki_token"); dash.style.display = "none"; logoutBtn.style.display = "none"; loginCard.style.display = "block"; }
    async function updateCreds() {
      const r = await fetch("/api/admin/credentials", { method:"POST", headers:{"Content-Type":"application/json", Authorization:"Bearer "+token}, body: JSON.stringify({ username: nu.value.trim(), password: np.value }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) return notify(d.error || "Gagal update kredensial", true);
      np.value = "";
      notify(d.firestoreSynced === false ? "Tersimpan di DO (cek rules Firestore)" : "Kredensial admin diperbarui");
    }
    async function loadPlayers() {
      const r = await fetch("/api/admin/players", { headers:{ Authorization:"Bearer "+token } });
      if (r.status === 401) return logout();
      const d = await r.json().catch(() => ({ players: [] }));
      tbody.innerHTML = (d.players || []).map(x => \`
        <tr data-id="\${esc(x.userId)}">
          <td>\${esc(x.userId)}</td>
          <td><input class="user" value="\${esc(x.username)}" /></td>
          <td>\${x.online ? "🟢 Online" : "⚪ Offline"}</td>
          <td><input class="rank" type="number" value="\${x.rankPoints}" style="width:74px" /></td>
          <td><input class="cred" type="number" value="\${x.creditScore}" style="width:74px" /></td>
          <td><input class="win" type="number" value="\${x.wins}" style="width:60px" /></td>
          <td><input class="loss" type="number" value="\${x.losses}" style="width:60px" /></td>
          <td><input class="pass" type="password" placeholder="Opsional" style="width:100px" /></td>
          <td style="white-space:nowrap">
            <button class="btn-ok" onclick="saveP('\${esc(x.userId)}')">Simpan</button>
            <button class="btn-del" onclick="delP('\${esc(x.userId)}','\${esc(x.username)}')">Hapus</button>
          </td>
        </tr>\`).join("") || '<tr><td colspan="9">Kosong</td></tr>';
    }
    async function saveP(userId) {
      const tr = document.querySelector(\`tr[data-id="\${userId}"]\`);
      const r = await fetch("/api/admin/players/update", {
        method:"POST", headers:{"Content-Type":"application/json", Authorization:"Bearer "+token},
        body: JSON.stringify({
          userId,
          username: tr.querySelector(".user").value.trim(),
          rankPoints: Number(tr.querySelector(".rank").value || 0),
          creditScore: Number(tr.querySelector(".cred").value || 100),
          wins: Number(tr.querySelector(".win").value || 0),
          losses: Number(tr.querySelector(".loss").value || 0),
          newPassword: tr.querySelector(".pass").value
        })
      });
      if (!r.ok) return notify("Gagal simpan akun", true);
      tr.querySelector(".pass").value = ""; notify("Akun tersimpan");
    }
    async function delP(userId, username) {
      const r = await fetch("/api/admin/players/delete", { method:"POST", headers:{"Content-Type":"application/json", Authorization:"Bearer "+token}, body: JSON.stringify({ userId, username }) });
      if (!r.ok) return notify("Gagal hapus akun", true);
      notify("Akun dihapus"); loadPlayers();
    }
    if (token) { loginCard.style.display = "none"; dash.style.display = "block"; logoutBtn.style.display = "inline-block"; loadPlayers(); }
  </script>
</body>
</html>`;

const GAME_HTML = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Rem 13 Kartu Online</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, -apple-system, sans-serif; user-select: none; }
    body { background: #0d3620; color: #fff; height: 100dvh; display: flex; flex-direction: column; overflow: hidden; }

    .overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.88); display: flex; align-items: center; justify-content: center; z-index: 120; padding: 14px; pointer-events: auto; }
    .box { position: relative; z-index: 121; background: #16472c; border: 2px solid #2e7d52; border-radius: 16px; padding: 18px; width: 100%; max-width: 440px; text-align: center; box-shadow: 0 12px 32px rgba(0,0,0,0.6); max-height: 92dvh; overflow-y: auto; pointer-events: auto; }
    h1 { font-size: 1.4rem; margin-bottom: 6px; color: #ffd54f; }
    h2 { font-size: 1.15rem; margin-bottom: 10px; color: #a5d6a7; }
    p { font-size: 0.85rem; color: #d0e8da; margin-bottom: 10px; }

    .tabs { display: flex; gap: 6px; margin-bottom: 12px; }
    .tab-btn { flex: 1; padding: 9px; border-radius: 10px; font-weight: bold; background: rgba(0,0,0,0.3); color: #b9dec9; border: none; cursor: pointer; }
    .tab-btn.active { background: #ffb300; color: #1b1b1b; }

    input { width: 100%; padding: 10px; border-radius: 10px; border: none; font-size: 0.92rem; margin-bottom: 10px; text-align: center; font-weight: bold; user-select: text; }
    button { padding: 9px 13px; border: none; border-radius: 10px; font-weight: bold; font-size: 0.88rem; cursor: pointer; transition: transform 0.1s; }
    button:active { transform: scale(0.96); }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-primary { background: #ffb300; color: #1b1b1b; width: 100%; margin-bottom: 8px; }
    .btn-rank { background: linear-gradient(135deg, #ff8f00, #ffca28); color: #1b1b1b; width: 100%; font-size: 0.98rem; padding: 13px; margin-bottom: 8px; }
    .btn-custom { background: #26a69a; color: #fff; width: 100%; margin-bottom: 8px; }
    .btn-info { background: #3949ab; color: #fff; flex: 1; }
    .btn-secondary { background: rgba(255,255,255,0.15); color: #fff; width: 100%; margin-top: 6px; }
    .btn-play { background: #2ecc71; color: #0a2917; }
    .btn-pass { background: #e74c3c; color: #fff; }
    .btn-bomb { background: #ff5722; color: #fff; animation: pulse 0.9s infinite; }
    @keyframes pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.07); } }

    .profile-badge { background: rgba(0,0,0,0.35); border: 1px solid #ffd54f; border-radius: 10px; padding: 9px 12px; margin-bottom: 8px; font-size: 0.84rem; color: #ffd54f; line-height: 1.45; }
    .online-pill { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; background: rgba(0,0,0,0.45); border: 1px solid #4ade80; color: #bbf7d0; font-size: 0.8rem; font-weight: 700; margin-bottom: 10px; }
    .room-code-box { background: #0b2918; border: 2px dashed #ffb300; border-radius: 10px; padding: 8px; font-size: 1.35rem; font-weight: bold; letter-spacing: 3px; color: #ffd54f; margin: 8px 0; }
    .player-list { list-style: none; margin: 10px 0; text-align: left; }
    .player-list li { background: rgba(0,0,0,0.25); padding: 8px 12px; border-radius: 8px; margin-bottom: 6px; display: flex; justify-content: space-between; font-size: 0.86rem; }

    .lb-table { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 0.8rem; }
    .lb-table th, .lb-table td { padding: 6px 4px; border-bottom: 1px solid rgba(255,255,255,0.15); text-align: left; }
    .lb-table th:last-child, .lb-table td:last-child { text-align: right; }
    .stat-card { background: rgba(0,0,0,0.35); border: 1px solid #4caf50; border-radius: 12px; padding: 12px; margin: 10px 0; text-align: left; font-size: 0.85rem; }
    .stat-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
    .stat-item { background: rgba(255,255,255,0.08); padding: 8px; border-radius: 8px; text-align: center; }
    .stat-val { font-size: 1.1rem; font-weight: bold; color: #ffd54f; }

    .mm-slots { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 12px 0 14px; }
    .mm-slot { padding: 10px 8px; border-radius: 10px; background: rgba(0,0,0,0.3); font-size: 0.8rem; font-weight: 700; color: #b9dec9; }
    .mm-slot.filled { background: #1b6b43; color: #d1fae5; border: 1px solid #4ade80; }

    .header-strip { display: flex; justify-content: space-between; align-items: center; background: rgba(0,0,0,0.55); padding: 6px 10px; font-size: 0.76rem; }
    .header-actions { display: flex; gap: 6px; flex-wrap: wrap; }
    .btn-mini { padding: 5px 8px; font-size: 0.73rem; border-radius: 6px; }

    .top-bar { display: flex; justify-content: space-around; padding: 6px; background: rgba(0,0,0,0.3); gap: 5px; }
    .opponent { background: rgba(255,255,255,0.1); padding: 5px 8px; border-radius: 10px; text-align: center; flex: 1; font-size: 0.75rem; border: 2px solid transparent; }
    .opponent.active-turn { border-color: #ffd54f; background: rgba(255,213,79,0.22); }
    .opp-cards { font-size: 0.98rem; font-weight: bold; color: #ffd54f; margin-top: 2px; }

    .table-center { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 6px 12px; position: relative; min-height: 0; }
    .turn-banner { background: rgba(0,0,0,0.65); padding: 5px 14px; border-radius: 20px; font-size: 0.86rem; margin-bottom: 8px; color: #ffd54f; font-weight: bold; border: 1px solid rgba(255,213,79,0.45); display: flex; align-items: center; gap: 8px; }
    .timer-pill { background: #2e7d32; color: #fff; padding: 2px 8px; border-radius: 12px; font-size: 0.78rem; font-weight: bold; }

    .pile-wrapper { position: relative; width: 100%; max-width: 420px; min-height: 126px; display: flex; align-items: center; justify-content: center; }
    .pile-layer { display: flex; flex-direction: column; gap: 4px; align-items: center; justify-content: center; }
    .pile-row { display: flex; gap: 5px; justify-content: center; flex-wrap: nowrap; }
    .pile-badge { margin-top: 2px; background: rgba(0,0,0,0.82); color: #ffd54f; font-size: 0.72rem; padding: 2px 10px; border-radius: 10px; white-space: nowrap; }
    .rem-alert { background: #d32f2f; color: #fff; padding: 5px 12px; border-radius: 8px; font-size: 0.78rem; font-weight: bold; margin-top: 6px; border: 1px solid #ffd54f; }

    .side-chat { position: fixed; right: 10px; top: 50%; transform: translateY(-50%); width: 256px; max-height: 330px; background: rgba(0,0,0,0.74); border: 1px solid rgba(255,213,79,0.35); border-radius: 10px; padding: 8px; font-size: 0.72rem; z-index: 20; display: flex; flex-direction: column; gap: 6px; }
    .side-chat.collapsed .chat-body { display: none; }
    .chat-head { display: flex; justify-content: space-between; align-items: center; font-weight: 700; color: #ffd54f; }
    .chat-messages { max-height: 150px; overflow-y: auto; line-height: 1.35; }
    .chat-line { margin-bottom: 3px; word-break: break-word; }
    .chat-name { color: #ffd54f; font-weight: bold; }
    .quick-row { display: flex; gap: 4px; flex-wrap: wrap; }
    .btn-quick { padding: 4px 6px; font-size: 0.68rem; border-radius: 6px; background: #f59e0b; color: #111827; flex: 1; }
    .chat-form { display: flex; gap: 4px; }
    .chat-input { flex: 1; margin: 0; padding: 5px 7px; border-radius: 6px; border: none; font-size: 0.74rem; text-align: left; font-weight: normal; }
    .chat-send { padding: 5px 8px; border-radius: 6px; font-size: 0.72rem; background: #22c55e; color: #052e16; }

    .card { width: 46px; height: 68px; background: #fff; border-radius: 7px; display: flex; flex-direction: column; justify-content: space-between; padding: 3px 4px; font-weight: bold; font-size: 0.88rem; box-shadow: 0 3px 7px rgba(0,0,0,0.5); border: 1px solid #bbb; transition: transform 0.14s; cursor: pointer; }
    .card.mini-pile { width: 58px; height: 84px; font-size: 0.96rem; padding: 4px 5px; border-radius: 8px; cursor: default; }
    .card.red { color: #d32f2f; }
    .card.black { color: #1a1a1a; }
    .card .suit-big { font-size: 1.2rem; text-align: center; line-height: 1; }
    .card.mini-pile .suit-big { font-size: 1.45rem; }

    .hand-section { background: rgba(0,0,0,0.52); padding: 7px 6px 10px; display: flex; flex-direction: column; align-items: center; }
    .my-identity-bar { font-size: 0.74rem; color: #a5d6a7; margin-bottom: 5px; background: rgba(255,255,255,0.08); padding: 3px 10px; border-radius: 12px; }
    .controls { display: flex; gap: 5px; margin-bottom: 7px; flex-wrap: wrap; justify-content: center; }
    .my-hand { display: grid; grid-template-columns: repeat(13, minmax(0, 1fr)); gap: 4px; width: 100%; max-width: 680px; }
    .my-hand .card { width: 100%; }
    .my-hand .card.selected { transform: translateY(-12px); border: 2px solid #ffb300; box-shadow: 0 6px 14px rgba(255,179,0,0.65); }
    .my-hand .card.swap-pick { transform: translateY(-12px); border: 2px dashed #00e5ff; }
    .my-hand.edit-active { outline: 2px dashed #00e5ff; outline-offset: 4px; border-radius: 10px; padding: 4px; }
    .btn-edit-on { background: #00acc1 !important; color: #fff !important; }
    .btn-autoskip-on { background: #ff9800 !important; color: #1b1b1b !important; }

    #toast { position: fixed; top: 52px; left: 50%; transform: translateX(-50%); background: #c62828; color: #fff; padding: 8px 16px; border-radius: 20px; font-size: 0.84rem; font-weight: bold; z-index: 250; display: none; }
    #endBanner3s { position: fixed; inset: 0; background: rgba(0,0,0,0.82); z-index: 180; display: none; align-items: center; justify-content: center; text-align: center; padding: 20px; }
    table.summary-tbl { width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 0.8rem; }
    table.summary-tbl th, table.summary-tbl td { padding: 5px; border-bottom: 1px solid rgba(255,255,255,0.2); text-align: center; }

    @media (max-width: 780px) { .side-chat { position: static; transform: none; width: 100%; max-height: none; margin: 4px 0; } }
  </style>
</head>
<body>
  <div id="toast"></div>

  <div id="endBanner3s">
    <div class="box">
      <h1 id="bannerTitle">🏆 HASIL PERTANDINGAN</h1>
      <p id="bannerSub" style="font-size:1rem;color:#ffd54f;"></p>
      <p style="font-size:0.8rem;opacity:0.8;">Menampilkan rekap dalam 3 detik...</p>
    </div>
  </div>

  <div id="menuOverlay" class="overlay">
    <div class="box" id="authBox">
      <h1>🃏 REM 13 KARTU</h1>
      <p>Rank Awal 0 (+3/-1) • Kredit 100 • Auto-Login</p>
      <div class="tabs">
        <button type="button" class="tab-btn active" id="tabLogin" onclick="switchAuthTab('LOGIN')">Login Akun</button>
        <button type="button" class="tab-btn" id="tabReg" onclick="switchAuthTab('REGISTER')">Registrasi</button>
      </div>
      <form onsubmit="submitAuth(event)">
        <input type="text" id="authUsername" placeholder="Username (3-14 karakter)" maxlength="14" autocomplete="username" />
        <input type="password" id="authPassword" placeholder="Password (min. 4 karakter)" maxlength="24" autocomplete="current-password" />
        <button type="submit" class="btn-primary" id="authSubmitBtn">🔓 Login Masuk</button>
      </form>
    </div>

    <div class="box" id="mainMenuBox" style="display:none;">
      <h1>🃏 MAIN MENU</h1>
      <div class="profile-badge" id="myProfileDisplay">Akun: -</div>
      <div class="online-pill" id="onlinePlayersBadge">🟢 Players Online: 0</div>
      <button type="button" class="btn-rank" onclick="startRankMatch()">🏆 MODE RANK (Min. Kredit 85)</button>
      <button type="button" class="btn-custom" onclick="createCustomRoom()">🏠 Buat Custom Room</button>
      <div style="display:flex; gap:6px; margin-bottom:8px;">
        <input type="text" id="roomCodeInput" placeholder="Kode Room..." maxlength="6" style="margin:0; text-transform:uppercase;" />
        <button type="button" class="btn-primary" style="width:auto; margin:0;" onclick="joinCustomRoom()">Gabung</button>
      </div>
      <div style="display:flex; gap:6px;">
        <button type="button" class="btn-info" onclick="openLeaderboard(1)">📊 Leaderboard</button>
        <button type="button" class="btn-info" onclick="openMyStats()">👤 Statistik Saya</button>
      </div>
      <button type="button" class="btn-secondary" onclick="logoutAccount()">🚪 Logout Akun</button>
    </div>

    <div class="box" id="leaderboardBox" style="display:none;">
      <h2>🏆 TOP LEADERBOARD</h2>
      <div style="display:flex; gap:6px; margin-bottom:8px;">
        <input type="text" id="searchPlayerInput" placeholder="Cari Nama atau ID Angka..." style="margin:0; font-size:0.85rem;" />
        <button type="button" class="btn-primary" style="width:auto; margin:0;" onclick="searchPlayerStats()">Cari</button>
      </div>
      <div id="searchResultArea"></div>
      <table class="lb-table">
        <thead><tr><th>#</th><th>Pemain</th><th>W / L</th><th>Rank</th></tr></thead>
        <tbody id="lbTableBody"></tbody>
      </table>
      <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
        <button type="button" class="btn-secondary" style="width:auto; margin:0; padding:6px 12px;" id="lbPrevBtn" onclick="changeLbPage(-1)">◀ Prev</button>
        <span id="lbPageInfo" style="font-size:0.8rem;">Hal 1 / 1</span>
        <button type="button" class="btn-secondary" style="width:auto; margin:0; padding:6px 12px;" id="lbNextBtn" onclick="changeLbPage(1)">Next ▶</button>
      </div>
      <button type="button" class="btn-secondary" onclick="showMenuSection('mainMenuBox')">Kembali ke Main Menu</button>
    </div>

    <div class="box" id="myStatsBox" style="display:none;">
      <h2>👤 STATISTIK PEMAIN</h2>
      <div id="myStatsContent"></div>
      <button type="button" class="btn-secondary" onclick="showMenuSection('mainMenuBox')">Kembali ke Main Menu</button>
    </div>

    <div class="box" id="rankQueueBox" style="display:none;">
      <h2>🔍 Mencari Lawan Rank...</h2>
      <p id="rankQueueText">0/4 pemain ditemukan</p>
      <div class="mm-slots" id="mmSlots"></div>
      <button type="button" class="btn-secondary" onclick="cancelRank()">Batal</button>
    </div>

    <div class="box" id="lobbyBox" style="display:none;">
      <h2>Custom Room</h2>
      <div class="room-code-box" id="displayRoomCode">----</div>
      <p id="waitStatus">Bagikan kode di atas ke teman (1/4)</p>
      <ul class="player-list" id="playerList"></ul>
      <button type="button" class="btn-primary" id="startRoomBtn" style="display:none;" onclick="requestStartRoom()">▶️ Mulai Permainan</button>
      <button type="button" class="btn-secondary" onclick="surrenderOrLeave()">Keluar Room</button>
    </div>
  </div>

  <div id="endOverlay" class="overlay" style="display:none;">
    <div class="box">
      <h1 id="winTitle">🏆 1 PEMENANG!</h1>
      <p id="winReason"></p>
      <table class="summary-tbl">
        <thead><tr><th>Pemain (ID)</th><th>Sisa</th><th>Tertinggi</th><th>Hasil</th></tr></thead>
        <tbody id="summaryBody"></tbody>
      </table>
      <p id="playAgainStatusText" style="color:#ffd54f; font-weight:bold;">Play Again: 0 / 4 Pemain Setuju</p>
      <p id="playAgainNamesText" style="font-size:0.78rem; color:#bbf7d0;">Belum ada yang setuju</p>
      <button type="button" class="btn-primary" id="btnPlayAgain" onclick="votePlayAgain()">🔄 Play Again (Setuju)</button>
      <button type="button" class="btn-secondary" onclick="goToMainMenuImmediate()">Kembali ke Main Menu</button>
    </div>
  </div>

  <div class="header-strip">
    <span id="roomInfoBadge">Room: -</span>
    <div class="header-actions">
      <button type="button" class="btn-mini btn-secondary" id="soundToggleBtn" onclick="toggleSound()">🔊 ON</button>
      <button type="button" class="btn-mini btn-pass" onclick="surrenderOrLeave()">🏳️ Menyerah</button>
    </div>
  </div>

  <div class="top-bar" id="opponentsBar"></div>

  <div class="side-chat" id="sideChat">
    <div class="chat-head">
      <span>💬 Chat</span>
      <button type="button" class="btn-mini btn-secondary" style="width:auto;margin:0;padding:2px 6px;" onclick="toggleChat()">Tutup</button>
    </div>
    <div class="chat-body">
      <div class="chat-messages" id="chatMessages"></div>
      <div class="quick-row">
        <button type="button" class="btn-quick" onclick="sendQuickChat('Well Played', 'wp')">Well Played</button>
        <button type="button" class="btn-quick" onclick="sendQuickChat('Good game', 'gg')">Good game</button>
        <button type="button" class="btn-quick" onclick="sendQuickChat('Yaelah di Rem', 'rem')">Yaelah di Rem</button>
      </div>
      <form class="chat-form" onsubmit="sendChat(event)">
        <input type="text" class="chat-input" id="chatInput" placeholder="Chat (maks 50)..." maxlength="50" autocomplete="off" />
        <button type="submit" class="chat-send">Kirim</button>
      </form>
    </div>
  </div>

  <div class="table-center">
    <div class="turn-banner">
      <span id="turnBannerText">Waiting...</span>
      <span class="timer-pill" id="turnTimerText">15s</span>
    </div>
    <div class="pile-wrapper" id="playedArea"><span style="opacity:0.5; font-size:0.85rem;">Meja kosong</span></div>
    <div id="remWarning" class="rem-alert" style="display:none;">
      💥 REM AKTIF! Bisa dilawan dengan Bom: 4 of a kind (tanpa kartu tambahan) atau 5+ seri flush
    </div>
  </div>

  <div class="hand-section">
    <div class="my-identity-bar" id="myActiveAccountBar">Akun Aktif: -</div>
    <div class="controls">
      <button type="button" class="btn-play" id="btnPlay" onclick="playSelected()">Banting Kartu</button>
      <button type="button" class="btn-bomb" id="btnBomb" style="display:none;" onclick="playSelected()">💥 NGEBOM (WIN!)</button>
      <button type="button" class="btn-pass" id="btnPass" onclick="passTurn()">Pass / Lewat</button>
      <button type="button" class="btn-mini btn-secondary" style="width:auto; margin:0;" id="btnAutoSkip" onclick="toggleAutoSkip()">⏩ Auto-Skip: OFF</button>
      <button type="button" class="btn-mini btn-secondary" style="width:auto; margin:0;" id="btnEditHand" onclick="toggleEditHand()">✏️ Edit Susunan</button>
    </div>
    <div class="my-hand" id="myHand"></div>
  </div>

  <script>
    const SID_KEY = "rem_sid";
    const VER_KEY = "rem_build_ver";
    const sid = sessionStorage.getItem(SID_KEY) || (sessionStorage.setItem(SID_KEY, crypto.randomUUID ? crypto.randomUUID() : \`\${Date.now()}-\${Math.random().toString(36).slice(2)}\`), sessionStorage.getItem(SID_KEY));
    const wsUrl = \`\${location.protocol === "https:" ? "wss://" : "ws://"}\${location.host}/ws?sid=\${encodeURIComponent(sid)}\`;
    const listeners = new Map();
    let ws = null;
    const queuedEmits = [];
    let savedCred = null;
    let authRetryTimer = null;

    const socket = {
      on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(fn); },
      emit(ev, data) {
        const raw = JSON.stringify({ event: ev, data });
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(raw);
        else queuedEmits.push(raw);
      },
    };

    function bindWS() {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        if (savedCred?.username && savedCred?.password && !myProfile) {
          ws.send(JSON.stringify({ event: "loginAccount", data: { username: savedCred.username, password: savedCred.password } }));
        }
        while (queuedEmits.length) ws.send(queuedEmits.shift());
        refreshPresenceHttp();
      };
      ws.onmessage = (e) => {
        let msg; try { msg = JSON.parse(e.data); } catch { return; }
        (listeners.get(msg.event) || []).forEach((fn) => fn(msg.data));
      };
      ws.onclose = () => { renderOnlineCount(0); setTimeout(bindWS, 1500); };
    }

    async function refreshPresenceHttp() {
      try {
        const r = await fetch(\`/api/presence?_=\${Date.now()}\`, { cache: "no-store" });
        const d = await r.json();
        if (typeof d.online === "number") renderOnlineCount(d.online);
        if (d.version) {
          const prev = localStorage.getItem(VER_KEY);
          if (prev && prev !== d.version) {
            localStorage.setItem(VER_KEY, d.version);
            location.reload();
            return;
          }
          localStorage.setItem(VER_KEY, d.version);
        }
      } catch {}
    }

    function renderOnlineCount(n) {
      const el = document.getElementById("onlinePlayersBadge");
      if (el) el.textContent = \`🟢 Players Online: \${Number(n || 0)}\`;
    }

    function renderRankSlots(count) {
      const clamped = Math.max(0, Math.min(4, Number(count || 0)));
      document.getElementById("rankQueueText").textContent = \`\${clamped}/4 pemain ditemukan\`;
      document.getElementById("mmSlots").innerHTML = Array.from({ length: 4 }, (_, i) => {
        const filled = i < clamped;
        return \`<div class="mm-slot \${filled ? "filled" : ""}">Slot \${i + 1}: \${filled ? "Terisi" : "Menunggu..."}</div>\`;
      }).join("");
    }

    let authMode = "LOGIN", myProfile = null, activeRoomCode = null, selectedIds = new Set(), currentState = null;
    let customHandOrder = [], soundEnabled = true, currentLbPage = 1, totalLbPages = 1, turnDeadline = 0;
    let isEditHandMode = false, swapSourceCardId = null, autoSkipEnabled = false, autoSkipTimer = null;
    let wasAwayFromGame = false, netReloadPending = false, lastQuickAt = 0;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const audioCtx = AudioCtx ? new AudioCtx() : null;

    function playTone(freq, dur = 0.2, type = "triangle", gainPeak = 0.35) {
      if (!soundEnabled || !audioCtx) return;
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type; osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(gainPeak, now); gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(now); osc.stop(now + dur + 0.02);
    }

    function speakLoud(text) {
      if (!soundEnabled || !("speechSynthesis" in window)) return;
      try { const u = new SpeechSynthesisUtterance(text); u.lang = "id-ID"; u.volume = 1.0; u.rate = 1.08; speechSynthesis.speak(u); } catch {}
    }

    function playSfx(type, label) {
      if (type === "PASS") { playTone(250, 0.22, "sine", 0.35); speakLoud("lewat"); }
      else if (type === "REM") { playTone(880, 0.28, "square", 0.42); speakLoud("rem"); }
      else if (type === "BOMB") { playTone(110, 0.55, "sawtooth", 0.55); speakLoud("bom"); }
      else if (type === "QUICK") { playTone(640, 0.22, "square", 0.48); speakLoud(label || ""); }
      else playTone(520, 0.14, "triangle", 0.2);
    }

    function toggleSound() { soundEnabled = !soundEnabled; document.getElementById("soundToggleBtn").textContent = soundEnabled ? "🔊 ON" : "🔇 OFF"; }
    function toggleChat() { document.getElementById("sideChat").classList.toggle("collapsed"); }

    function showToast(msg, isSuccess = false) {
      const t = document.getElementById("toast");
      t.style.background = isSuccess ? "#2e7d32" : "#c62828";
      t.textContent = msg; t.style.display = "block";
      clearTimeout(showToast._t);
      showToast._t = setTimeout(() => { t.style.display = "none"; }, 3000);
    }

    function escapeHtml(str) { return String(str ?? "").replace(/[&<>"']/g, m => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[m])); }

    function switchAuthTab(mode) {
      authMode = mode;
      document.getElementById("tabLogin").classList.toggle("active", mode === "LOGIN");
      document.getElementById("tabReg").classList.toggle("active", mode === "REGISTER");
      document.getElementById("authSubmitBtn").textContent = mode === "LOGIN" ? "🔓 Login Masuk" : "📝 Daftar Akun Baru";
    }

    function submitAuth(e) {
      if (e) e.preventDefault();
      const username = document.getElementById("authUsername").value.trim();
      const password = document.getElementById("authPassword").value.trim();
      if (!username || !password) return showToast("Isi Username dan Password dulu!");
      savedCred = { username, password };
      localStorage.setItem("rem_auth_cred", JSON.stringify(savedCred));
      const btn = document.getElementById("authSubmitBtn");
      btn.disabled = true;
      socket.emit(authMode === "REGISTER" ? "registerAccount" : "loginAccount", { username, password });
      clearTimeout(authRetryTimer);
      authRetryTimer = setTimeout(() => {
        if (!myProfile) {
          btn.disabled = false;
          showToast("Koneksi lambat / gagal respon server. Coba lagi.");
        }
      }, 4500);
    }

    function logoutAccount() {
      localStorage.removeItem("rem_auth_cred");
      savedCred = null; myProfile = null; activeRoomCode = null; currentState = null;
      document.getElementById("authPassword").value = "";
      document.getElementById("authSubmitBtn").disabled = false;
      showMenuSection("authBox");
    }

    function showMenuSection(boxId) {
      document.getElementById("menuOverlay").style.display = "flex";
      document.getElementById("endOverlay").style.display = "none";
      document.getElementById("endBanner3s").style.display = "none";
      ["authBox", "mainMenuBox", "leaderboardBox", "myStatsBox", "rankQueueBox", "lobbyBox"].forEach(id => {
        document.getElementById(id).style.display = id === boxId ? "block" : "none";
      });
    }

    function updateProfileBadge() {
      if (!myProfile) return;
      document.getElementById("myProfileDisplay").innerHTML = \`👤 <b>\${escapeHtml(myProfile.name)}</b> • ID: <b>\${myProfile.userId}</b><br>🏆 Rank: <b>\${myProfile.rankPoints ?? 0} Poin</b> • 🛡️ Kredit Skor: <b>\${myProfile.creditScore ?? 100}</b>\`;
    }

    function openLeaderboard(page = 1) { currentLbPage = page; document.getElementById("searchResultArea").innerHTML = ""; document.getElementById("searchPlayerInput").value = ""; showMenuSection("leaderboardBox"); socket.emit("getLeaderboard", { page: currentLbPage }); }
    function changeLbPage(delta) { const t = currentLbPage + delta; if (t >= 1 && t <= totalLbPages) openLeaderboard(t); }
    function searchPlayerStats() { const q = document.getElementById("searchPlayerInput").value.trim(); if (!q) return showToast("Masukkan Nama atau ID!"); socket.emit("searchPlayerStats", q); }
    function openMyStats() { if (!myProfile) return; showMenuSection("myStatsBox"); socket.emit("getMyStats"); }

    function renderStatCardHtml(stat) {
      if (!stat) return "<p>Data tidak ditemukan.</p>";
      const total = (stat.wins || 0) + (stat.losses || 0);
      const wr = total > 0 ? Math.round((stat.wins / total) * 100) : 0;
      return \`<div class="stat-card"><div><b>\${escapeHtml(stat.username)}</b> <span style="color:#ffd54f;">(ID: \${stat.userId})</span></div><div class="stat-grid"><div class="stat-item"><div class="stat-val">🏆 \${stat.rankPoints ?? 0}</div><div>Poin Rank</div></div><div class="stat-item"><div class="stat-val">🛡️ \${stat.creditScore ?? 100}</div><div>Kredit Skor</div></div><div class="stat-item"><div class="stat-val" style="color:#69f0ae;">\${stat.wins || 0}</div><div>Menang</div></div><div class="stat-item"><div class="stat-val" style="color:#ff8a80;">\${stat.losses || 0}</div><div>Kalah</div></div></div><div style="text-align:center;margin-top:8px;color:#a5d6a7;">Win Rate: <b>\${wr}%</b></div></div>\`;
    }

    function startRankMatch() { if ((myProfile?.creditScore ?? 100) < 85) return showToast("Kredit Skor minimal 85!"); renderRankSlots(1); showMenuSection("rankQueueBox"); socket.emit("joinRankQueue"); }
    function cancelRank() { socket.emit("cancelRankQueue"); goToMainMenuImmediate(); }
    function createCustomRoom() { socket.emit("createCustomRoom"); }
    function joinCustomRoom() { const code = document.getElementById("roomCodeInput").value.trim().toUpperCase(); if (!code) return showToast("Masukkan kode room!"); socket.emit("joinCustomRoom", code); }
    function requestStartRoom() { socket.emit("requestStartRoom"); }
    function votePlayAgain() { const btn = document.getElementById("btnPlayAgain"); btn.disabled = true; btn.textContent = "⏳ Menunggu Pemain Lain..."; socket.emit("votePlayAgain"); }

    function goToMainMenuImmediate() {
      clearTimeout(autoSkipTimer); activeRoomCode = null; selectedIds.clear(); customHandOrder = []; currentState = null;
      isEditHandMode = false; swapSourceCardId = null; document.getElementById("chatMessages").innerHTML = "";
      if (myProfile) { updateProfileBadge(); showMenuSection("mainMenuBox"); } else showMenuSection("authBox");
    }

    function surrenderOrLeave() { socket.emit("surrenderAndLeave"); goToMainMenuImmediate(); }

    function syncHandOrderWithServer(hand) {
      const ids = hand.map(c => c.id);
      const kept = customHandOrder.filter(id => ids.includes(id));
      const added = ids.filter(id => !kept.includes(id));
      customHandOrder = [...kept, ...added];
    }

    function getOrderedHand() {
      if (!currentState) return [];
      const map = new Map((currentState.myHand || []).map(c => [c.id, c]));
      return customHandOrder.map(id => map.get(id)).filter(Boolean);
    }

    function handleCardClick(cardId) {
      playTone(720, 0.08, "triangle", 0.15);
      if (isEditHandMode) {
        if (!swapSourceCardId) swapSourceCardId = cardId;
        else { const a = customHandOrder.indexOf(swapSourceCardId), b = customHandOrder.indexOf(cardId); if (a !== -1 && b !== -1) [customHandOrder[a], customHandOrder[b]] = [customHandOrder[b], customHandOrder[a]]; swapSourceCardId = null; }
        renderHand(); return;
      }
      if (selectedIds.has(cardId)) selectedIds.delete(cardId); else selectedIds.add(cardId);
      renderHand();
    }

    function playSelected() { if (!selectedIds.size) return showToast("Pilih kartu dulu!"); playTone(480, 0.12, "triangle", 0.25); socket.emit("playCards", { cardIds: [...selectedIds] }); selectedIds.clear(); }
    function passTurn() { playSfx("PASS"); socket.emit("passTurn"); }
    function toggleAutoSkip() { autoSkipEnabled = !autoSkipEnabled; const btn = document.getElementById("btnAutoSkip"); btn.textContent = autoSkipEnabled ? "⏩ Auto-Skip: ON" : "⏩ Auto-Skip: OFF"; btn.classList.toggle("btn-autoskip-on", autoSkipEnabled); }
    function toggleEditHand() { isEditHandMode = !isEditHandMode; swapSourceCardId = null; const btn = document.getElementById("btnEditHand"); btn.textContent = isEditHandMode ? "✅ Selesai Edit" : "✏️ Edit Susunan"; btn.classList.toggle("btn-edit-on", isEditHandMode); document.getElementById("myHand").classList.toggle("edit-active", isEditHandMode); renderHand(); }

    function sendQuickChat(text, quickKey) {
      if (!activeRoomCode) return;
      const rem = Math.ceil((10000 - (Date.now() - lastQuickAt)) / 1000);
      if (rem > 0) return showToast(\`Cooldown Quick Chat: \${rem}s\`);
      lastQuickAt = Date.now();
      socket.emit("roomChat", { text: String(text).slice(0, 50), isQuick: true, quickKey });
    }

    function sendChat(e) {
      e.preventDefault();
      const inp = document.getElementById("chatInput");
      const text = inp.value.trim().slice(0, 50);
      if (!text || !activeRoomCode) return;
      socket.emit("roomChat", text);
      inp.value = "";
    }

    function appendChatLine(msg) {
      const box = document.getElementById("chatMessages");
      const div = document.createElement("div");
      div.className = "chat-line";
      div.innerHTML = \`<span class="chat-name">\${escapeHtml(msg.name)}</span>: \${escapeHtml(String(msg.text || "").slice(0, 50))}\`;
      box.appendChild(div); box.scrollTop = box.scrollHeight;
      if (msg.isQuick) playSfx("QUICK", msg.text);
    }

    function renderHand() {
      const hand = getOrderedHand();
      document.getElementById("myHand").innerHTML = hand.map(c => {
        const cls = ["card", c.suit === "♦" || c.suit === "♥" ? "red" : "black", selectedIds.has(c.id) ? "selected" : "", swapSourceCardId === c.id ? "swap-pick" : ""].filter(Boolean).join(" ");
        return \`<div class="\${cls}" onclick="handleCardClick('\${c.id}')"><div>\${c.rank}\${c.suit}</div><div class="suit-big">\${c.suit}</div><div>\${c.rank}</div></div>\`;
      }).join("");
    }

    function updateActionButtons() {
      const isTurn = currentState?.turnUserId === currentState?.myUserId;
      document.getElementById("btnPlay").disabled = !isTurn;
      document.getElementById("btnPass").disabled = !isTurn || !currentState?.lastPlay || currentState?.requireThreeDiamond;
    }

    function applyEndPayload(d) {
      document.getElementById("endOverlay").style.display = "flex";
      document.getElementById("winTitle").textContent = d.winnerName === "TIDAK ADA" ? "🏆 TIDAK ADA MENANG!" : \`🏆 \${d.winnerName} MENANG!\`;
      document.getElementById("winReason").textContent = d.reason || "";
      document.getElementById("summaryBody").innerHTML = (d.summary || []).map(s => \`<tr><td>\${escapeHtml(s.name)} (\${s.userId})</td><td>\${s.remaining}</td><td>\${s.highestCard}</td><td>\${s.deltaText}</td></tr>\`).join("");
      document.getElementById("playAgainStatusText").textContent = \`Play Again: \${d.votesCount ?? 0} / \${d.totalPlayers ?? 4} Pemain Setuju\`;
      document.getElementById("playAgainNamesText").textContent = (d.votedNames && d.votedNames.length) ? \`Setuju: \${d.votedNames.join(", ")}\` : "Belum ada yang setuju";
      const btn = document.getElementById("btnPlayAgain"); btn.disabled = false; btn.textContent = "🔄 Play Again (Setuju)";
    }

    socket.on("presenceUpdate", ({ online }) => renderOnlineCount(online));
    socket.on("rankQueueUpdate", ({ count }) => renderRankSlots(count));
    socket.on("sfxEvent", ({ type, by }) => playSfx(type, by));
    socket.on("authSuccess", ({ profile, activeRoomCode: rCode }) => {
      clearTimeout(authRetryTimer);
      myProfile = profile; activeRoomCode = rCode; updateProfileBadge();
      document.getElementById("authSubmitBtn").disabled = false;
      document.getElementById("myActiveAccountBar").textContent = \`Akun Aktif: \${profile.name} (\${profile.userId})\`;
      if (!rCode) showMenuSection("mainMenuBox");
    });
    socket.on("authError", m => { clearTimeout(authRetryTimer); document.getElementById("authSubmitBtn").disabled = false; showToast(m); });
    socket.on("forceLogout", () => { if (localStorage.getItem("rem_auth_cred")) location.reload(); });
    socket.on("roomCreated", ({ roomCode }) => { activeRoomCode = roomCode; document.getElementById("displayRoomCode").textContent = roomCode; showMenuSection("lobbyBox"); });
    socket.on("roomJoined", ({ roomCode }) => { activeRoomCode = roomCode; document.getElementById("displayRoomCode").textContent = roomCode; showMenuSection("lobbyBox"); });
    socket.on("lobbyUpdate", d => { document.getElementById("displayRoomCode").textContent = d.roomCode; document.getElementById("waitStatus").textContent = \`Pemain (\${d.players.length}/4)\`; document.getElementById("playerList").innerHTML = d.players.map(p => \`<li><span>\${escapeHtml(p.name)}</span><span>\${p.userId === d.hostUserId ? "👑" : "Siap"}</span></li>\`).join(""); document.getElementById("startRoomBtn").style.display = d.hostUserId === myProfile?.userId ? "block" : "none"; });
    socket.on("gameState", st => {
      currentState = st; activeRoomCode = st.roomCode; turnDeadline = st.turnDeadline || Date.now() + 15000;
      document.getElementById("menuOverlay").style.display = "none"; document.getElementById("endOverlay").style.display = "none"; document.getElementById("endBanner3s").style.display = "none";
      document.getElementById("roomInfoBadge").textContent = \`Room: \${st.roomCode}\`;
      document.getElementById("turnBannerText").textContent = st.turnUserId === st.myUserId ? "🔥 Giliranmu!" : \`⏳ Giliran \${st.turnName}\`;
      document.getElementById("remWarning").style.display = st.remActive ? "block" : "none";
      document.getElementById("opponentsBar").innerHTML = (st.playersInfo || []).filter(p => p.userId !== st.myUserId).map(p => \`<div class="opponent \${p.isTurn ? "active-turn" : ""}">\${escapeHtml(p.name)}<div class="opp-cards">\${p.cardCount}</div></div>\`).join("");
      const top = (st.tablePile || []).slice(-1)[0];
      document.getElementById("playedArea").innerHTML = top ? \`<div class="pile-layer"><div class="pile-row">\${top.cards.map(c => \`<div class="card mini-pile \${c.suit === "♦" || c.suit === "♥" ? "red" : "black"}">\${c.rank}<div class="suit-big">\${c.suit}</div></div>\`).join("")}</div><div class="pile-badge">\${escapeHtml(top.by)}</div></div>\` : \`<span style="opacity:0.5;font-size:0.85rem;">Meja kosong</span>\`;
      syncHandOrderWithServer(st.myHand || []); renderHand(); updateActionButtons();
      clearTimeout(autoSkipTimer);
      if (autoSkipEnabled && st.turnUserId === st.myUserId && st.lastPlay && !st.requireThreeDiamond && !st.remActive) autoSkipTimer = setTimeout(passTurn, 2000);
    });
    socket.on("roomChat", appendChatLine);
    socket.on("gameError", m => showToast(m));
    socket.on("roomError", m => { showToast(m); goToMainMenuImmediate(); });
    socket.on("leaderboardData", ({ list, page, totalPages }) => { currentLbPage = page; totalLbPages = totalPages; document.getElementById("lbTableBody").innerHTML = (list || []).map((x, i) => \`<tr><td>#\${(page - 1) * 10 + i + 1}</td><td>\${escapeHtml(x.username)}<span style="display:block;font-size:0.7rem;color:#a5d6a7;">ID: \${x.userId}</span></td><td>\${x.wins}/\${x.losses}</td><td><b>\${x.rankPoints}</b></td></tr>\`).join("") || \`<tr><td colspan="4">Belum ada data</td></tr>\`; document.getElementById("lbPageInfo").textContent = \`Hal \${page} / \${totalPages}\`; });
    socket.on("searchPlayerResult", p => { document.getElementById("searchResultArea").innerHTML = renderStatCardHtml(p); });
    socket.on("myStatsData", p => { document.getElementById("myStatsContent").innerHTML = renderStatCardHtml(p); });
    socket.on("playAgainUpdate", ({ votesCount, totalPlayers, votedNames }) => { document.getElementById("playAgainStatusText").textContent = \`Play Again: \${votesCount} / \${totalPlayers} Pemain Setuju\`; document.getElementById("playAgainNamesText").textContent = (votedNames && votedNames.length) ? \`Setuju: \${votedNames.join(", ")}\` : "Belum ada yang setuju"; });
    socket.on("gameEndedDelayed", d => { document.getElementById("bannerTitle").textContent = d.isBom ? \`💥 KENA BOM! \${d.winnerName} MENANG!\` : \`🏆 \${d.winnerName} MENANG!\`; document.getElementById("bannerSub").textContent = d.reason || ""; document.getElementById("endBanner3s").style.display = "flex"; setTimeout(() => { document.getElementById("endBanner3s").style.display = "none"; applyEndPayload(d); }, 3000); });
    socket.on("gameEnded", applyEndPayload);

    setInterval(() => {
      if (!currentState?.started || !turnDeadline) return;
      const rem = Math.max(0, Math.ceil((turnDeadline - Date.now()) / 1000));
      const el = document.getElementById("turnTimerText");
      el.textContent = rem + "s"; el.style.background = rem <= 5 ? "#b71c1c" : "#2e7d32";
      if (rem === 0 && !netReloadPending) socket.emit("ping");
    }, 250);

    setInterval(refreshPresenceHttp, 8000);

    function showNetworkLoading(show) {
      let el = document.getElementById("netLoadingOverlay");
      if (!el) { el = document.createElement("div"); el.id = "netLoadingOverlay"; el.className = "overlay"; el.style.zIndex = "220"; el.innerHTML = '<div class="box"><h2>Loading network...</h2><p>Menyesuaikan koneksi jaringan...</p></div>'; document.body.appendChild(el); }
      el.style.display = show ? "flex" : "none";
    }
    function markOfflineBeacon() { if (!myProfile?.name) return; navigator.sendBeacon("/api/session/offline", new Blob([JSON.stringify({ username: myProfile.name, sid })], { type: "application/json" })); }
    document.addEventListener("visibilitychange", () => { if (document.hidden) { wasAwayFromGame = true; markOfflineBeacon(); } else if (wasAwayFromGame && myProfile) location.reload(); });
    window.addEventListener("pagehide", markOfflineBeacon);
    window.addEventListener("pageshow", e => { if (e.persisted && myProfile) location.reload(); });
    window.addEventListener("offline", () => { netReloadPending = true; markOfflineBeacon(); showNetworkLoading(true); });
    window.addEventListener("online", () => { showNetworkLoading(true); setTimeout(() => location.reload(), 400); });
    navigator.connection?.addEventListener("change", () => { netReloadPending = true; showNetworkLoading(true); setTimeout(() => { if (navigator.onLine) location.reload(); }, 600); });

    window.addEventListener("load", () => {
      try {
        savedCred = JSON.parse(localStorage.getItem("rem_auth_cred") || "null");
        if (savedCred?.username) document.getElementById("authUsername").value = savedCred.username;
      } catch {}
      bindWS();
    });
  </script>
</body>
</html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      "Content-Security-Policy": "default-src 'self' 'unsafe-inline' 'unsafe-eval' wss: https:; img-src 'self' data: https:;",
    };

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (url.pathname === "/api/version") {
      return Response.json({ ok: true, version: BUILD_VER }, { headers: { ...cors, "Cache-Control": "no-store" } });
    }
    if (url.pathname === "/yuki" || url.pathname === "/yuki/") {
      return new Response(YUKI_HTML, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...cors } });
    }
    if (!env.REM_ROOMS) return new Response("Missing REM_ROOMS binding", { status: 500, headers: cors });

    const stub = env.REM_ROOMS.get(env.REM_ROOMS.idFromName("global"));
    if (url.pathname.startsWith("/api/") || url.pathname === "/ws" || url.pathname.startsWith("/ws/")) {
      return stub.fetch(request);
    }
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html" || (request.headers.get("Accept") || "").includes("text/html"))) {
      return new Response(GAME_HTML, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...cors } });
    }
    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status !== 404) return assetRes;
    }
    return new Response(GAME_HTML, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...cors } });
  },
};

export class RemRoomDO {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = new Map();
    this.sockets = new Map();
    this.wsMeta = new Map();
    this.queue = new Map();
    this.rooms = new Map();
    this.adminCreds = null;
    this.loaded = false;
  }

  norm(v) { return String(v || "").trim().toLowerCase(); }
  corsHeaders() {
    return {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };
  }

  async sha256(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  async ensureLoaded() {
    if (this.loaded) return;
    for (const [k, v] of (await this.state.storage.get("sessions")) || []) this.sessions.set(k, v);
    for (const [k, v] of (await this.state.storage.get("rooms")) || []) this.rooms.set(k, v);

    let creds = await this.state.storage.get("adminCreds");
    if (!creds) {
      try {
        const res = await fetch(`${FIRESTORE_BASE}/admin_config/yuki`);
        if (res.ok) {
          const f = (await res.json()).fields || {};
          if (f.username?.stringValue && f.passHash?.stringValue) {
            creds = { username: f.username.stringValue, passHash: f.passHash.stringValue };
          }
        }
      } catch {}
    }
    if (!creds) {
      creds = { username: "admin", passHash: await this.sha256("admin:admin") };
      await this.saveAdminToFirestore(creds);
    }
    this.adminCreds = creds;
    await this.state.storage.put("adminCreds", creds);
    this.loaded = true;
  }

  async saveAdminToFirestore(creds) {
    try {
      const q = "updateMask.fieldPaths=username&updateMask.fieldPaths=passHash&updateMask.fieldPaths=updatedAt";
      const res = await fetch(`${FIRESTORE_BASE}/admin_config/yuki?${q}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: {
            username: { stringValue: creds.username },
            passHash: { stringValue: creds.passHash },
            updatedAt: { stringValue: new Date().toISOString() },
          },
        }),
      });
      return res.ok;
    } catch { return false; }
  }

  async persist() {
    await this.state.storage.put("sessions", Array.from(this.sessions.entries()));
    await this.state.storage.put("rooms", Array.from(this.rooms.entries()));
    await this.scheduleNextAlarm();
  }

  async scheduleNextAlarm() {
    let nextTs = null;
    for (const room of this.rooms.values()) {
      if (room.started && room.turnDeadline) nextTs = nextTs === null ? room.turnDeadline : Math.min(nextTs, room.turnDeadline);
      if (room.disconnectDeadlines) {
        for (const ts of Object.values(room.disconnectDeadlines)) nextTs = nextTs === null ? ts : Math.min(nextTs, ts);
      }
    }
    if (nextTs !== null) await this.state.storage.setAlarm(Math.max(Date.now() + 300, nextTs));
  }

  async alarm() {
    await this.ensureLoaded();
    await this.tickRooms();
    await this.persist();
  }

  async tickRooms() {
    const now = Date.now();
    for (const [code, room] of Array.from(this.rooms.entries())) {
      if (!room.started) continue;

      if (room.disconnectDeadlines) {
        for (const [dcKey, deadline] of Object.entries(room.disconnectDeadlines)) {
          if (!this.isUserOnline(dcKey) && now >= deadline) {
            await this.abortMatchPenalty(room, dcKey, "disconnect >30 detik");
            this.rooms.delete(code);
            break;
          }
        }
        if (!this.rooms.has(code)) continue;
      }

      if (room.turnDeadline && now >= room.turnDeadline) {
        const active = room.players[room.turnIdx];
        if (!active) continue;
        const isRemTurn = !!(room.remActive && room.remHolderKey === active.key);
        if (room.lastPlay && !room.requireThreeDiamond && !isRemTurn) {
          await this.applyPass(room, active, true);
        } else {
          const hand = room.hands[active.key] || [];
          const picked = room.requireThreeDiamond
            ? [hand.find((c) => c.id === "3♦") || hand[0]].filter(Boolean)
            : [hand[0]].filter(Boolean);
          if (picked.length) await this.applyPlay(room, active, picked, true);
        }
      }
    }
  }

  async abortMatchPenalty(room, culpritKey, reasonLabel) {
    room.started = false; room.finished = true; room.disconnectDeadlines = {};
    const all = await this.fsGetPlayers();
    const culprit = room.players.find((p) => p.key === culpritKey);
    if (culprit) {
      const doc = all.find((x) => x.userId === culprit.userId);
      if (doc) {
        const nextCredit = Math.max(0, (doc.creditScore ?? 100) - 5);
        await this.fsPatchPlayer(doc.userId, { creditScore: { integerValue: String(nextCredit) } }, ["creditScore"]);
      }
    }
    const summary = room.players.map((p) => ({
      userId: p.userId, name: p.name, remaining: (room.hands?.[p.key] || []).length,
      highestCard: "-", deltaText: p.key === culpritKey ? "Kalah (-5 Kredit)" : "Tidak Sah (0)", isWin: false,
    }));
    for (const p of room.players) {
      const s = this.sessions.get(p.key);
      if (s) s.roomCode = null;
      this.emitToUser(p.key, "gameEnded", {
        winnerName: "TIDAK ADA",
        reason: `Pertandingan dibatalkan: ${culprit?.name || "Pemain"} ${reasonLabel} (-5 kredit).`,
        summary, votesCount: 0, votedNames: [], totalPlayers: room.players.length, invalidMatch: true,
      });
    }
  }

  async fsGetPlayers() {
    const res = await fetch(`${FIRESTORE_BASE}/players?pageSize=200`);
    const data = await res.json().catch(() => ({}));
    return (data.documents || []).map((doc) => {
      const f = doc.fields || {};
      return {
        userId: f.userId?.stringValue || doc.name.split("/").pop(),
        username: f.username?.stringValue || "",
        passHash: f.passHash?.stringValue || "",
        rankPoints: Number(f.rankPoints?.integerValue ?? 0),
        creditScore: Number(f.creditScore?.integerValue ?? 100),
        wins: Number(f.wins?.integerValue ?? 0),
        losses: Number(f.losses?.integerValue ?? 0),
      };
    });
  }

  async fsCreatePlayer(p) {
    const res = await fetch(`${FIRESTORE_BASE}/players?documentId=${encodeURIComponent(p.userId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fields: {
          userId: { stringValue: p.userId },
          username: { stringValue: p.username },
          passHash: { stringValue: p.passHash },
          rankPoints: { integerValue: String(p.rankPoints) },
          creditScore: { integerValue: String(p.creditScore) },
          wins: { integerValue: String(p.wins) },
          losses: { integerValue: String(p.losses) },
        },
      }),
    });
    return res.ok;
  }

  async fsPatchPlayer(userId, fields, mask) {
    const q = mask.map((m) => `updateMask.fieldPaths=${encodeURIComponent(m)}`).join("&");
    const res = await fetch(`${FIRESTORE_BASE}/players/${encodeURIComponent(userId)}?${q}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields }),
    });
    return res.ok;
  }

  isUserOnline(key) {
    const s = this.sessions.get(key);
    if (!s || s.isOffline) return false;
    const map = this.sockets.get(key);
    if (!map) return false;
    for (const ws of map.values()) if (ws && ws.readyState === 1) return true;
    return false;
  }

  countActiveOnline() {
    let n = 0;
    for (const key of this.sessions.keys()) if (this.isUserOnline(key)) n++;
    return n;
  }

  async verifyAdminToken(request) {
    const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return false;
    const tokens = (await this.state.storage.get("adminTokens")) || {};
    const exp = tokens[token];
    if (!exp || exp < Date.now()) {
      delete tokens[token];
      await this.state.storage.put("adminTokens", tokens);
      return false;
    }
    return true;
  }

  async fetch(request) {
    await this.ensureLoaded();
    await this.tickRooms();
    const url = new URL(request.url);
    const cors = this.corsHeaders();
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    if (url.pathname === "/api/health") return Response.json({ ok: true, do: "online", version: BUILD_VER, online: this.countActiveOnline(), queue: this.queue.size, rooms: this.rooms.size }, { headers: cors });
    if (url.pathname === "/api/presence") return Response.json({ ok: true, version: BUILD_VER, online: this.countActiveOnline(), queueCount: this.queue.size }, { headers: cors });

    if (url.pathname === "/api/session/offline" && request.method === "POST") {
      let body = {};
      try { body = JSON.parse((await request.text()) || "{}"); } catch {}
      const key = this.norm(body.username);
      const s = this.sessions.get(key);
      if (s && (!body.sid || s.sessionId === body.sid)) {
        s.isOffline = true;
        this.queue.delete(key);
        this.markRoomDisconnect(key);
        this.kickOtherSessions(key, null, "SYNC_RELOAD");
        await this.persist();
        this.broadcastQueue();
        this.broadcastPresence();
      }
      return Response.json({ ok: true }, { headers: cors });
    }

    if (url.pathname === "/api/admin/login" && request.method === "POST") {
      const { username = "", password = "" } = await request.json().catch(() => ({}));
      const u = String(username).trim();
      const hash = await this.sha256(`${u.toLowerCase()}:${password}`);
      const ok = u.toLowerCase() === this.adminCreds.username.toLowerCase() &&
        (hash === this.adminCreds.passHash || (u === "admin" && password === "admin" && this.adminCreds.username === "admin"));
      if (!ok) return Response.json({ ok: false, error: "Username atau password salah" }, { status: 401, headers: cors });
      const token = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const tokens = (await this.state.storage.get("adminTokens")) || {};
      tokens[token] = Date.now() + 43200000;
      await this.state.storage.put("adminTokens", tokens);
      return Response.json({ ok: true, token, adminUsername: this.adminCreds.username }, { headers: cors });
    }

    if (url.pathname === "/api/admin/credentials" && request.method === "POST") {
      if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false, error: "Sesi admin berakhir" }, { status: 401, headers: cors });
      const { username = "", password = "" } = await request.json().catch(() => ({}));
      const u = String(username).trim();
      if (u.length < 3 || String(password).length < 4) return Response.json({ ok: false, error: "Min 3 & 4 karakter" }, { status: 400, headers: cors });
      const creds = { username: u, passHash: await this.sha256(`${u.toLowerCase()}:${password}`) };
      this.adminCreds = creds;
      await this.state.storage.put("adminCreds", creds);
      const firestoreSynced = await this.saveAdminToFirestore(creds);
      return Response.json({ ok: true, adminUsername: u, firestoreSynced }, { headers: cors });
    }

    if (url.pathname === "/api/admin/players" && request.method === "GET") {
      if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false }, { status: 401, headers: cors });
      const players = (await this.fsGetPlayers()).map((p) => ({ ...p, online: this.isUserOnline(this.norm(p.username)) }));
      return Response.json({ ok: true, players }, { headers: cors });
    }

    if (url.pathname === "/api/admin/players/update" && request.method === "POST") {
      if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false }, { status: 401, headers: cors });
      const b = await request.json().catch(() => ({}));
      const fields = {
        username: { stringValue: String(b.username || "") },
        rankPoints: { integerValue: String(Math.max(0, Number(b.rankPoints ?? 0))) },
        creditScore: { integerValue: String(Math.max(0, Number(b.creditScore ?? 100))) },
        wins: { integerValue: String(Math.max(0, Number(b.wins ?? 0))) },
        losses: { integerValue: String(Math.max(0, Number(b.losses ?? 0))) },
      };
      const mask = ["username", "rankPoints", "creditScore", "wins", "losses"];
      if (b.newPassword && String(b.newPassword).length >= 4) {
        fields.passHash = { stringValue: await this.sha256(`${String(b.username).trim().toLowerCase()}:${b.newPassword}`) };
        mask.push("passHash");
      }
      const ok = await this.fsPatchPlayer(String(b.userId || ""), fields, mask);
      return Response.json({ ok }, { status: ok ? 200 : 500, headers: cors });
    }

    if (url.pathname === "/api/admin/players/delete" && request.method === "POST") {
      if (!(await this.verifyAdminToken(request))) return Response.json({ ok: false }, { status: 401, headers: cors });
      const { userId = "", username = "" } = await request.json().catch(() => ({}));
      await fetch(`${FIRESTORE_BASE}/players/${encodeURIComponent(userId)}`, { method: "DELETE" });
      const k = this.norm(username);
      if (k) {
        this.queue.delete(k);
        this.kickOtherSessions(k, null, "SYNC_RELOAD");
        this.sessions.delete(k);
        await this.persist();
        this.broadcastQueue();
        this.broadcastPresence();
      }
      return Response.json({ ok: true }, { headers: cors });
    }

    if (url.pathname === "/ws" || url.pathname.startsWith("/ws/")) {
      if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.handleSocket(server, url.searchParams);
      return new Response(null, { status: 101, webSocket: client });
    }

    return Response.json({ ok: false }, { status: 404, headers: cors });
  }

  markRoomDisconnect(key) {
    for (const room of this.rooms.values()) {
      if (!room.started) continue;
      if (room.players.some((p) => p.key === key)) {
        room.disconnectDeadlines = room.disconnectDeadlines || {};
        if (!room.disconnectDeadlines[key]) room.disconnectDeadlines[key] = Date.now() + 30000;
      }
    }
  }

  clearRoomDisconnect(key) {
    for (const room of this.rooms.values()) {
      if (room.disconnectDeadlines && room.disconnectDeadlines[key]) delete room.disconnectDeadlines[key];
    }
  }

  kickOtherSessions(key, keepSid, message) {
    const map = this.sockets.get(key);
    if (!map) return;
    for (const [sid, sock] of map.entries()) {
      if (keepSid && sid === keepSid) continue;
      const meta = this.wsMeta.get(sock);
      if (meta) meta.isReplaced = true;
      this.sendSocket(sock, { event: "forceLogout", data: message });
      try { sock.close(4001, "SESSION_REPLACED"); } catch {}
      map.delete(sid);
    }
    if (map.size === 0) this.sockets.delete(key);
  }

  sendSocket(ws, payload) { try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(payload)); } catch {} }
  emitToUser(key, event, data) { for (const ws of (this.sockets.get(key)?.values() || [])) this.sendSocket(ws, { event, data }); }
  emitToAll(event, data) { for (const map of this.sockets.values()) for (const ws of map.values()) this.sendSocket(ws, { event, data }); }

  buildDeck() {
    const deck = [];
    for (let r = 0; r < RANKS.length; r++) for (let s = 0; s < SUITS.length; s++) deck.push({ id: `${RANKS[r]}${SUITS[s]}`, rank: RANKS[r], suit: SUITS[s], power: r * 4 + s });
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    return deck;
  }

  classifyCombo(cards) {
    if (!cards.length) return null;
    const sorted = [...cards].sort((a, b) => a.power - b.power);
    if (sorted.length === 1) return { type: "SINGLE", len: 1, top: sorted[0].power, suit: sorted[0].suit, rank: sorted[0].rank, cards: sorted };
    if (sorted.length === 2 && sorted[0].rank === sorted[1].rank) return { type: "PAIR", len: 2, top: sorted[1].power, cards: sorted };
    if (sorted.length === 3 && sorted[0].rank === sorted[1].rank && sorted[1].rank === sorted[2].rank) return { type: "TRIPLE", len: 3, top: sorted[2].power, cards: sorted };
    if (sorted.length === 4 && sorted[0].rank === sorted[1].rank && sorted[2].rank === sorted[3].rank && sorted[0].rank === sorted[3].rank) return { type: "FOUR", len: 4, top: sorted[3].power, cards: sorted };
    if (sorted.length >= 3 && sorted.every((c) => c.rank !== "2")) {
      const rIdx = sorted.map((c) => RANKS.indexOf(c.rank));
      const isSeq = rIdx.every((v, i) => i === 0 || v === rIdx[i - 1] + 1);
      if (isSeq) {
        const sameSuit = sorted.every((c) => c.suit === sorted[0].suit);
        return { type: sameSuit ? "STRAIGHT_FLUSH" : "STRAIGHT", len: sorted.length, top: sorted[sorted.length - 1].power, cards: sorted };
      }
    }
    return null;
  }

  canBeat(combo, lastPlay, room) {
    if (room?.remActive && room.remHolderKey === room.players[room.turnIdx]?.key) {
      return ["SINGLE", "TRIPLE", "STRAIGHT", "STRAIGHT_FLUSH", "FOUR"].includes(combo.type);
    }
    if (!lastPlay) return true;
    if (room?.remActive && (combo.type === "FOUR" || (combo.type === "STRAIGHT_FLUSH" && combo.len >= 5))) return true;
    if (combo.type === "SINGLE" && lastPlay.type === "SINGLE") return combo.suit === lastPlay.suit && combo.top > lastPlay.top;
    if (lastPlay.type === "STRAIGHT_FLUSH") return combo.type === "STRAIGHT_FLUSH" && combo.len === lastPlay.len && combo.top > lastPlay.top;
    if (lastPlay.type === "STRAIGHT") {
      if (combo.type === "STRAIGHT_FLUSH" && combo.len >= lastPlay.len) return true;
      return combo.type === "STRAIGHT" && combo.len === lastPlay.len && combo.top > lastPlay.top;
    }
    if (combo.type === "FOUR" && lastPlay.type === "SINGLE" && RANKS[Math.floor(lastPlay.top / 4)] === "2") return true;
    return combo.type === lastPlay.type && combo.len === lastPlay.len && combo.top > lastPlay.top;
  }

  startRoomGame(room, opts = {}) {
    const deck = this.buildDeck();
    const isRematch = !!opts.isRematch;
    room.started = true; room.finished = false; room.hands = {}; room.tablePile = []; room.lastPlay = null; room.passCount = 0;
    room.playAgainVotes = []; room.requireThreeDiamond = !isRematch;
    room.remActive = false; room.remHolderKey = null; room.disconnectDeadlines = {};

    let starterIdx = 0;
    room.players.forEach((p, idx) => {
      const hand = deck.splice(0, 13).sort((a, b) => a.power - b.power);
      room.hands[p.key] = hand;
      if (!isRematch && hand.some((c) => c.id === "3♦")) starterIdx = idx;
    });
    if (isRematch && opts.starterKey) {
      const found = room.players.findIndex((p) => p.key === opts.starterKey);
      if (found >= 0) starterIdx = found;
    }
    room.turnIdx = starterIdx;
    room.turnDeadline = Date.now() + 15000;
    this.broadcastRoomState(room);
  }

  broadcastRoomState(room) {
    const active = room.players[room.turnIdx] || room.players[0];
    const playersInfo = room.players.map((p, idx) => ({ userId: p.userId, name: p.name, cardCount: (room.hands?.[p.key] || []).length, isTurn: idx === room.turnIdx }));
    for (const p of room.players) {
      this.emitToUser(p.key, "gameState", {
        roomCode: room.code, isRank: room.isRank, started: room.started, myUserId: p.userId,
        turnUserId: active?.userId, turnName: active?.name, turnDeadline: room.turnDeadline,
        requireThreeDiamond: room.requireThreeDiamond, remActive: !!room.remActive,
        remHolderUserId: room.players.find((x) => x.key === room.remHolderKey)?.userId || null,
        lastPlay: room.lastPlay, tablePile: room.tablePile || [],
        playersInfo, myHand: room.hands?.[p.key] || [],
      });
    }
  }

  broadcastLobby(room) {
    const payload = { roomCode: room.code, hostUserId: room.players[0]?.userId || "", players: room.players.map((p) => ({ userId: p.userId, name: p.name })) };
    for (const p of room.players) this.emitToUser(p.key, "lobbyUpdate", payload);
  }

  broadcastPresence() { this.emitToAll("presenceUpdate", { online: this.countActiveOnline() }); }
  broadcastQueue() { this.emitToAll("rankQueueUpdate", { count: this.queue.size }); }

  async applyPlay(room, player, picked) {
    const combo = this.classifyCombo(picked);
    if (!combo) return this.emitToUser(player.key, "gameError", "Kombinasi kartu tidak sah!");
    if (room.requireThreeDiamond && !picked.some((c) => c.id === "3♦")) return this.emitToUser(player.key, "gameError", "Ronde pertama harus menyertakan 3♦!");
    if (!this.canBeat(combo, room.lastPlay, room)) return this.emitToUser(player.key, "gameError", "Harus kembang yang sama / lebih tinggi!");

    const hand = room.hands[player.key] || [];
    const ids = new Set(picked.map((c) => c.id));
    room.hands[player.key] = hand.filter((c) => !ids.has(c.id));
    room.requireThreeDiamond = false;
    room.tablePile.push({ by: player.name, cards: combo.cards });

    if (room.remActive && room.remHolderKey !== player.key && (combo.type === "FOUR" || (combo.type === "STRAIGHT_FLUSH" && combo.len >= 5))) {
      return this.finishMatch(room, player.key, `BOM ${combo.type} menghantam pemegang REM!`, true, room.remHolderKey);
    }
    if (room.hands[player.key].length === 0) return this.finishMatch(room, player.key, "Kartu habis!", false, null);

    if (combo.type === "SINGLE" && combo.rank === "2") {
      room.remActive = true; room.remHolderKey = player.key; room.lastPlay = combo; room.passCount = 0;
      room.turnIdx = room.players.findIndex((p) => p.key === player.key);
      room.turnDeadline = Date.now() + 25000;
      for (const p of room.players) this.emitToUser(p.key, "sfxEvent", { type: "REM", by: player.name });
    } else {
      room.lastPlay = combo; room.passCount = 0;
      room.turnIdx = (room.turnIdx + 1) % room.players.length;
      const nextP = room.players[room.turnIdx];
      room.turnDeadline = Date.now() + (room.remActive && room.remHolderKey === nextP?.key ? 25000 : 15000);
    }
    await this.persist();
    this.broadcastRoomState(room);
  }

  async applyPass(room, player) {
    room.passCount = (room.passCount || 0) + 1;
    for (const p of room.players) this.emitToUser(p.key, "sfxEvent", { type: "PASS", by: player.name });
    room.turnIdx = (room.turnIdx + 1) % room.players.length;
    if (room.passCount >= room.players.length - 1) {
      room.lastPlay = null; room.passCount = 0; room.remActive = false; room.remHolderKey = null;
    }
    const nextP = room.players[room.turnIdx];
    room.turnDeadline = Date.now() + (room.remActive && room.remHolderKey === nextP?.key ? 25000 : 15000);
    await this.persist();
    this.broadcastRoomState(room);
  }

  async finishMatch(room, winnerKey, reason, isBom = false, bombedHolderKey = null) {
    room.started = false; room.finished = true; room.disconnectDeadlines = {}; room.playAgainVotes = [];
    room.lastWinnerKey = winnerKey;
    const summary = room.players.map((p) => ({
      userId: p.userId, name: p.name, remaining: (room.hands?.[p.key] || []).length,
      highestCard: "-", deltaText: p.key === winnerKey ? "+3 Rank" : "-1 Rank", isWin: p.key === winnerKey,
    }));
    const all = await this.fsGetPlayers();
    for (const s of summary) {
      const doc = all.find((x) => x.userId === s.userId);
      if (doc) {
        const nextRank = room.isRank ? Math.max(0, doc.rankPoints + (s.isWin ? 3 : -1)) : doc.rankPoints;
        await this.fsPatchPlayer(doc.userId, { rankPoints: { integerValue: String(nextRank) }, wins: { integerValue: String(doc.wins + (s.isWin ? 1 : 0)) }, losses: { integerValue: String(doc.losses + (s.isWin ? 0 : 1)) } }, ["rankPoints", "wins", "losses"]);
      }
    }
    const payload = {
      winnerName: room.players.find((x) => x.key === winnerKey)?.name || "-",
      reason, summary, votesCount: 0, votedNames: [], totalPlayers: room.players.length,
      isBom, bombedHolderName: room.players.find((x) => x.key === bombedHolderKey)?.name || null,
    };
    for (const p of room.players) {
      if (isBom) this.emitToUser(p.key, "sfxEvent", { type: "BOMB", by: payload.winnerName });
      this.emitToUser(p.key, "gameEndedDelayed", payload);
    }
    await this.persist();
  }

  handleSocket(ws, params) {
    ws.accept();
    const sid = String(params.get("sid") || "").trim();
    const meta = { key: null, username: null, sid, isReplaced: false };
    this.wsMeta.set(ws, meta);
    this.sendSocket(ws, { event: "presenceUpdate", data: { online: this.countActiveOnline() } });

    ws.addEventListener("message", async (ev) => {
      await this.tickRooms();
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      const { event, data } = msg || {};
      if (event === "ping") return this.sendSocket(ws, { event: "pong" });

      if (event === "registerAccount" || event === "loginAccount") {
        const u = String(data?.username || "").trim();
        const p = String(data?.password || "").trim();
        if (u.length < 3 || p.length < 4) return this.sendSocket(ws, { event: "authError", data: "Username min 3, password min 4 karakter." });
        const players = await this.fsGetPlayers();
        const hash = await this.sha256(`${u.toLowerCase()}:${p}`);
        const key = this.norm(u);
        let acc = null;
        if (event === "registerAccount") {
          if (players.some((x) => this.norm(x.username) === key)) return this.sendSocket(ws, { event: "authError", data: "Username sudah terdaftar." });
          acc = { userId: String(Math.floor(100000 + Math.random() * 900000)), username: u, passHash: hash, rankPoints: 0, creditScore: 100, wins: 0, losses: 0 };
          if (!(await this.fsCreatePlayer(acc))) return this.sendSocket(ws, { event: "authError", data: "Gagal menyimpan akun." });
        } else {
          acc = players.find((x) => this.norm(x.username) === key && x.passHash === hash);
          if (!acc) return this.sendSocket(ws, { event: "authError", data: "Username atau password salah." });
        }
        const prev = this.sessions.get(key);
        const activeRoomCode = prev?.roomCode || this.findUserRoom(key) || null;
        this.kickOtherSessions(key, sid, "SYNC_RELOAD");
        meta.key = key; meta.username = acc.username;
        this.clearRoomDisconnect(key);
        this.sessions.set(key, { username: acc.username, userId: acc.userId, sessionId: sid, roomCode: activeRoomCode, isOffline: false, lastSeen: Date.now() });
        let map = this.sockets.get(key); if (!map) { map = new Map(); this.sockets.set(key, map); }
        map.set(sid, ws);
        await this.persist();
        this.sendSocket(ws, { event: "authSuccess", data: { profile: { userId: acc.userId, name: acc.username, rankPoints: acc.rankPoints, creditScore: acc.creditScore, wins: acc.wins, losses: acc.losses }, activeRoomCode } });
        this.broadcastPresence();
        if (activeRoomCode && this.rooms.has(activeRoomCode)) {
          const room = this.rooms.get(activeRoomCode);
          if (room.started) this.broadcastRoomState(room); else this.broadcastLobby(room);
        }
        return;
      }

      if (!meta.key || meta.isReplaced) return;
      const sess = this.sessions.get(meta.key);
      if (!sess || sess.sessionId !== sid) return this.sendSocket(ws, { event: "forceLogout", data: "SYNC_RELOAD" });
      sess.isOffline = false; sess.lastSeen = Date.now();
      this.clearRoomDisconnect(meta.key);

      if (event === "getLeaderboard") {
        const page = Math.max(1, Number(data?.page || 1));
        const sorted = (await this.fsGetPlayers()).sort((a, b) => b.rankPoints - a.rankPoints);
        const totalPages = Math.max(1, Math.ceil(sorted.length / 10));
        this.sendSocket(ws, { event: "leaderboardData", data: { list: sorted.slice((page - 1) * 10, page * 10), page, totalPages } });
      } else if (event === "searchPlayerStats") {
        const q = String(data || "").trim().toLowerCase();
        const found = (await this.fsGetPlayers()).find((p) => p.userId === q || p.username.toLowerCase().includes(q)) || null;
        this.sendSocket(ws, { event: "searchPlayerResult", data: found });
      } else if (event === "getMyStats") {
        const found = (await this.fsGetPlayers()).find((p) => p.userId === sess.userId) || null;
        this.sendSocket(ws, { event: "myStatsData", data: found });
      } else if (event === "createCustomRoom") {
        const code = "RM" + Math.random().toString(36).slice(2, 6).toUpperCase();
        const room = { code, isRank: false, players: [{ key: meta.key, userId: sess.userId, name: sess.username }], started: false };
        this.rooms.set(code, room); sess.roomCode = code; await this.persist();
        this.sendSocket(ws, { event: "roomCreated", data: { roomCode: code } }); this.broadcastLobby(room);
      } else if (event === "joinCustomRoom") {
        const code = String(data || "").trim().toUpperCase();
        const room = this.rooms.get(code);
        if (!room) return this.sendSocket(ws, { event: "roomError", data: "Room tidak ditemukan." });
        if (!room.players.some((p) => p.key === meta.key)) {
          if (room.players.length >= 4) return this.sendSocket(ws, { event: "roomError", data: "Room penuh." });
          room.players.push({ key: meta.key, userId: sess.userId, name: sess.username });
        }
        sess.roomCode = code; await this.persist();
        this.sendSocket(ws, { event: "roomJoined", data: { roomCode: code } }); this.broadcastLobby(room);
        if (room.started) this.broadcastRoomState(room);
      } else if (event === "requestStartRoom") {
        const room = this.rooms.get(sess.roomCode);
        if (room) { this.startRoomGame(room, { isRematch: false }); await this.persist(); }
      } else if (event === "joinRankQueue") {
        this.queue.set(meta.key, { key: meta.key, userId: sess.userId, name: sess.username });
        this.broadcastQueue();
        if (this.queue.size >= 4) {
          const batch = Array.from(this.queue.values()).slice(0, 4);
          for (const b of batch) this.queue.delete(b.key);
          const code = "RNK" + Math.floor(1000 + Math.random() * 9000);
          const room = { code, isRank: true, players: batch, started: false };
          this.rooms.set(code, room);
          for (const b of batch) { const s = this.sessions.get(b.key); if (s) s.roomCode = code; }
          this.startRoomGame(room, { isRematch: false }); await this.persist(); this.broadcastQueue();
        }
      } else if (event === "cancelRankQueue") {
        this.queue.delete(meta.key); this.broadcastQueue();
      } else if (event === "playCards") {
        const room = this.rooms.get(sess.roomCode);
        if (!room || !room.started || room.players[room.turnIdx]?.key !== meta.key) return;
        const ids = new Set(data?.cardIds || []);
        const picked = (room.hands[meta.key] || []).filter((c) => ids.has(c.id));
        await this.applyPlay(room, { key: meta.key, userId: sess.userId, name: sess.username }, picked);
      } else if (event === "passTurn") {
        const room = this.rooms.get(sess.roomCode);
        if (!room || !room.started || room.players[room.turnIdx]?.key !== meta.key || !room.lastPlay || room.requireThreeDiamond) return;
        await this.applyPass(room, { key: meta.key, userId: sess.userId, name: sess.username });
      } else if (event === "roomChat") {
        const room = this.rooms.get(sess.roomCode);
        if (!room) return;
        const rawText = typeof data === "string" ? data : data?.text || "";
        const payload = { name: sess.username, userId: sess.userId, text: String(rawText).slice(0, 50), isQuick: !!data?.isQuick, quickKey: data?.quickKey || null };
        for (const p of room.players) this.emitToUser(p.key, "roomChat", payload);
      } else if (event === "votePlayAgain") {
        const room = this.rooms.get(sess.roomCode);
        if (!room) return;
        room.playAgainVotes = room.playAgainVotes || [];
        if (!room.playAgainVotes.includes(meta.key)) room.playAgainVotes.push(meta.key);
        const votedNames = room.players.filter((p) => room.playAgainVotes.includes(p.key)).map((p) => p.name);
        for (const p of room.players) this.emitToUser(p.key, "playAgainUpdate", { votesCount: room.playAgainVotes.length, totalPlayers: room.players.length, votedNames });
        if (room.playAgainVotes.length >= room.players.length) this.startRoomGame(room, { isRematch: true, starterKey: room.lastWinnerKey });
        await this.persist();
      } else if (event === "surrenderAndLeave") {
        const room = this.rooms.get(sess.roomCode);
        if (room) {
          if (room.started) {
            await this.abortMatchPenalty(room, meta.key, "menyerah / keluar");
            this.rooms.delete(room.code);
          } else {
            room.players = room.players.filter((p) => p.key !== meta.key);
            if (room.players.length === 0) this.rooms.delete(room.code);
            else this.broadcastLobby(room);
          }
        }
        sess.roomCode = null; await this.persist();
      }
    });

    ws.addEventListener("close", async () => {
      this.wsMeta.delete(ws);
      if (!meta.key) return;
      const map = this.sockets.get(meta.key);
      if (map && map.get(sid) === ws) { map.delete(sid); if (map.size === 0) this.sockets.delete(meta.key); }
      if (!meta.isReplaced && !this.isUserOnline(meta.key)) {
        this.queue.delete(meta.key);
        this.markRoomDisconnect(meta.key);
        const s = this.sessions.get(meta.key);
        if (s) s.isOffline = true;
        if (s && !s.roomCode) this.sessions.delete(meta.key);
        await this.persist();
        this.broadcastQueue(); this.broadcastPresence();
      }
    });
  }

  findUserRoom(key) {
    for (const [code, room] of this.rooms.entries()) if (room.players.some((p) => p.key === key)) return code;
    return null;
  }
}
