export const YUKI_HTML = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Yuki Admin — Pantura Remi</title>
  <style>
    body{font-family:system-ui,sans-serif;background:#0b1220;color:#e5e7eb;margin:0;padding:24px}
    .card{max-width:520px;margin:0 auto;background:#111827;border:1px solid #1f2937;border-radius:12px;padding:20px}
    input,button{width:100%;padding:10px;margin:6px 0;border-radius:8px;border:1px solid #374151;box-sizing:border-box}
    input{background:#0f172a;color:#fff}
    button{background:#eab308;color:#111827;font-weight:700;cursor:pointer;border:none}
    .msg{margin-top:10px;font-size:14px;color:#93c5fd}
    .hidden{display:none}
  </style>
</head>
<body>
  <div class="card">
    <h2>Yuki Admin Panel</h2>
    <div id="loginBox">
      <input id="loginUser" placeholder="Username admin" />
      <input id="loginPass" type="password" placeholder="Password admin" />
      <button id="btnLogin">Masuk</button>
    </div>
    <div id="panelBox" class="hidden">
      <h3>Ganti Kredensial Login Admin</h3>
      <input id="newAdminUser" placeholder="Username login baru" />
      <input id="oldAdminPass" type="password" placeholder="Password lama (wajib verifikasi)" />
      <input id="newAdminPass" type="password" placeholder="Password baru (min 4 karakter)" />
      <button id="btnSaveCreds">Simpan Username & Password</button>
      <button id="btnReboot" style="background:#ef4444;color:#fff">Reboot Server Room</button>
    </div>
    <div id="msg" class="msg"></div>
  </div>
  <script>
    let token = "";
    const $ = (id) => document.getElementById(id);
    const setMsg = (t) => { $("msg").textContent = t; };
    $("btnLogin").onclick = async () => {
      const r = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: $("loginUser").value, password: $("loginPass").value })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) return setMsg(d.error || "Login admin gagal.");
      token = d.token;
      $("newAdminUser").value = d.adminUsername || $("loginUser").value;
      $("loginBox").classList.add("hidden");
      $("panelBox").classList.remove("hidden");
      setMsg("Login berhasil.");
    };
    $("btnSaveCreds").onclick = async () => {
      const r = await fetch("/api/admin/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({
          username: $("newAdminUser").value,
          oldPassword: $("oldAdminPass").value,
          password: $("newAdminPass").value
        })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) return setMsg(d.error || "Gagal memperbarui kredensial.");
      $("oldAdminPass").value = "";
      $("newAdminPass").value = "";
      setMsg("Username dan password admin berhasil diperbarui.");
    };
    $("btnReboot").onclick = async () => {
      const r = await fetch("/api/admin/server/reboot", {
        method: "POST",
        headers: { Authorization: "Bearer " + token }
      });
      const d = await r.json().catch(() => ({}));
      setMsg(d.ok ? "Server room di-reboot." : "Gagal reboot.");
    };
  </script>
</body>
</html>`;
