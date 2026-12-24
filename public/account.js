// Form masuk/daftar, profil, leaderboard, pengaturan akun, dan gaya tampilan.
(() => {
  const send = (event, data) => { const ws = window.panturaWs; if (ws?.readyState === 1) { ws.send(JSON.stringify({ event, data })); return true; } return false; };
  const el = (tag, text = "", ...kids) => { const n = document.createElement(tag); n.textContent = text; n.append(...kids); return n; };
  const div = (cls, text = "", ...kids) => { const n = el("div", text, ...kids); n.className = cls; return n; };
  const btn = (text, fn, className = "") => { const b = el("button", text); b.type = "button"; b.className = className; b.onclick = fn; return b; };
  const input = (placeholder, type = "text") => Object.assign(document.createElement("input"), { placeholder, type });

  document.head.append(el("style", `
    button{min-height:44px;border-radius:12px;font-weight:700;transition:transform .1s}
    button:active{transform:scale(.96)}
    input,select{min-height:44px;border-radius:12px;box-sizing:border-box;max-width:100%}
    #panelRank,#panelClassic,#panelVsAi{border-radius:20px;box-shadow:0 8px 24px #0006}
    .ov .box{background:#0f1a2e;border:1px solid #26364f;border-radius:20px;padding:22px;box-shadow:0 12px 40px #0008}
    .ov input,.pm input{background:#060d1c;color:#fff;border:1px solid #2b3a55;padding:0 14px;width:100%}
    .pm-layer{position:fixed;inset:0;z-index:70;background:#020a06e6;display:none;overflow:auto;padding:16px}
    .pm{max-width:440px;margin:auto;background:#0f1a2e;border:1px solid #26364f;border-radius:20px;padding:18px;display:grid;gap:12px;text-align:center;color:#fff}
    .pm h2{margin:0;color:#ffd21a}
    .pm-avatar{width:84px;height:84px;margin:auto;border-radius:50%;background:linear-gradient(135deg,#ffd21a,#b45309);color:#111;font-size:40px;font-weight:800;display:flex;align-items:center;justify-content:center}
    .pm-ring{width:130px;height:130px;margin:auto;border-radius:50%;display:flex;align-items:center;justify-content:center}
    .pm-ring div{width:102px;height:102px;border-radius:50%;background:#0f1a2e;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:12px}
    .pm-ring b{font-size:28px}
    .pm-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
    .pm-stat{background:#16233b;border-radius:14px;padding:10px 4px;font-size:12px;color:#9fb0cc}
    .pm-stat b{display:block;font-size:24px;color:#fff}
    .pm-wrap{overflow-x:auto}
    .pm table{width:100%;border-collapse:collapse;font-size:13px}
    .pm th{color:#9fb0cc;font-size:11px;padding:6px 4px;border-bottom:2px solid #26364f}
    .pm td{padding:9px 4px;border-bottom:1px solid #1d2b45}
    .pm td:nth-child(2){text-align:left;font-weight:700;max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .pm tr.me{background:#ffd21a26}`));

  const user = input("Username"), pass = input("Password", "password"), again = input("Ulangi password", "password"), msg = el("div");
  let register = false;
  const title = el("h2"), submit = btn("", () => {
    if (register && pass.value !== again.value) return (msg.textContent = "Password tidak sama.");
    msg.textContent = send(register ? "registerSimple" : "loginByName", { username: user.value.trim(), password: pass.value }) ? "Memproses..." : "Belum terhubung.";
  }, "btn-gold");
  const toggle = btn("", () => { register = !register; paint(); });
  function paint() {
    title.textContent = submit.textContent = register ? "Daftar" : "Masuk";
    toggle.textContent = register ? "Sudah punya akun? Masuk" : "Belum punya akun? Daftar";
    again.style.display = register ? "" : "none";
    msg.textContent = "";
  }

  const layer = div("pm-layer");
  document.body.append(layer);
  function modal(heading, ...kids) {
    layer.replaceChildren(div("pm", "", el("h2", heading), ...kids, btn("Tutup", () => (layer.style.display = "none"), "btn-red")));
    layer.style.display = "block";
  }

  // Lupa password memakai endpoint OTP yang sudah ada.
  const forgot = btn("Lupa password", () => {
    const email = input("Email pemulihan", "email"), otp = input("Kode OTP"), fresh = input("Password baru", "password"), info = el("div");
    const post = async (path, body) => (await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
    modal("Lupa Password", email,
      btn("Kirim OTP", async () => { const r = await post("/api/auth/send-otp", { purpose: "FORGOT_PASSWORD", email: email.value.trim() }); info.textContent = r.ok ? "OTP dikirim." : r.error; }),
      otp, fresh,
      btn("Ganti password", async () => { const r = await post("/api/auth/reset-password", { email: email.value.trim(), otp: otp.value.trim(), newPassword: fresh.value }); info.textContent = r.ok ? "Berhasil, silakan masuk." : r.error; }, "btn-gold"),
      info);
  });

  const wait = setInterval(() => {
    const box = document.querySelector(".ov .box");
    if (!box) return;
    clearInterval(wait);
    box.replaceChildren(title, user, pass, again, submit, msg, toggle, forgot);
    paint();
  }, 100);

  let view = "profile", points = 0;
  const note = el("div");
  function settings() {
    const oldP = input("Password lama", "password"), newP = input("Password baru", "password"), email = input("Email pemulihan", "email"), otp = input("Kode OTP");
    note.textContent = "";
    modal("Pengaturan Akun",
      el("b", "Ganti password"), oldP, newP, btn("Simpan password", () => send("changePassword", { oldPassword: oldP.value, newPassword: newP.value }), "btn-gold"),
      el("b", "Email pemulihan"), email, btn("Kirim OTP", () => send("requestEmailOtp", { email: email.value })), otp,
      btn("Verifikasi email", () => send("confirmEmail", { email: email.value, otp: otp.value }), "btn-gold"), note);
  }

  function profile(m) {
    const rank = points >= 300 ? "Sevenlop" : points >= 200 ? "Fiveting" : points >= 100 ? "Triwajik" : "Beginner";
    const ring = div("pm-ring", "", div("", "", el("b", `${m.winrate}%`), el("span", "Winrate")));
    ring.style.background = `conic-gradient(#22c55e ${m.winrate}%, #26364f 0)`;
    const stat = (label, value) => div("pm-stat", label, el("b", String(value)));
    modal("Profil", div("pm-avatar", m.name.charAt(0).toUpperCase()), el("h3", m.name), el("div", `${rank} · ${points} poin`), ring,
      div("pm-grid", "", stat("Pertandingan", m.total), stat("Menang", m.wins), stat("Kalah", m.losses), stat("Kena BOM", m.bom), stat("Persentase BOM", `${m.bomRate}%`), stat("Poin Rank", points)));
  }

  function board(top, me) {
    const row = (cells, tag) => el("tr", "", ...cells.map((c) => el(tag, String(c))));
    const table = el("table", "", row(["#", "Nama", "Main", "M", "K", "WR", "BOM"], "th"), ...top.map((r, i) => {
      const tr = row([["🥇", "🥈", "🥉"][i] || i + 1, r.name, r.total, r.wins, r.losses, `${r.winrate}%`, r.bom], "td");
      if (r.userId === me?.userId) tr.className = "me";
      return tr;
    }));
    modal("🏆 Leaderboard", div("pm-wrap", "", table));
  }

  const stats = (v) => { view = v; modal("Memuat..."); send("getStats"); };
  const profileBtn = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Profil & Bio");
  profileBtn?.after(btn("Leaderboard", () => stats("board")));
  // Menggantikan jendela lama pada tombol Profil dan Pengaturan Akun.
  document.addEventListener("click", (e) => {
    const label = e.target.closest?.("button")?.textContent.trim();
    if (label !== "Profil & Bio" && label !== "Pengaturan Akun") return;
    e.stopImmediatePropagation();
    label === "Profil & Bio" ? stats("profile") : settings();
  }, true);

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "authSuccess") points = data.profile.rankPoints;
    if (event === "profileStatsSync") points = data.rankPoints;
    if (event === "authError") msg.textContent = data;
    if (event === "accountBanned") msg.textContent = `Akun diblokir: ${data.reason}`;
    if (event === "accountNote" || event === "gameError") note.textContent = data;
    if (event === "accountUpdated") note.textContent = data.message;
    if (event !== "statsData" || layer.style.display === "none") return;
    if (view === "profile" && data.me) profile(data.me);
    else board(data.top, data.me);
  });
})();
