// Form masuk/daftar baru, profil, leaderboard, dan pengaturan akun.
(() => {
  const send = (event, data) => { const ws = window.panturaWs; if (ws?.readyState === 1) { ws.send(JSON.stringify({ event, data })); return true; } return false; };
  const el = (tag, text = "", ...kids) => { const n = document.createElement(tag); n.textContent = text; n.append(...kids); return n; };
  const btn = (text, fn, className = "") => { const b = el("button", text); b.type = "button"; b.className = className; b.onclick = fn; return b; };
  const input = (placeholder, type = "text") => Object.assign(document.createElement("input"), { placeholder, type });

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

  const layer = el("div");
  layer.style.cssText = "position:fixed;inset:0;z-index:70;background:#04160ef5;display:none;overflow:auto;padding:16px;text-align:center";
  document.body.append(layer);
  function modal(heading, ...kids) {
    const box = el("div", "", el("h2", heading), ...kids, btn("Tutup", () => (layer.style.display = "none"), "btn-red"));
    box.style.cssText = "display:grid;gap:10px;max-width:420px;margin:auto";
    layer.replaceChildren(box);
    layer.style.display = "block";
  }

  let view = "profile";
  const note = el("div");
  function settings() {
    const oldP = input("Password lama", "password"), newP = input("Password baru", "password"), email = input("Email pemulihan", "email"), otp = input("Kode OTP");
    note.textContent = "";
    modal("Pengaturan Akun",
      el("b", "Ganti password"), oldP, newP, btn("Simpan password", () => send("changePassword", { oldPassword: oldP.value, newPassword: newP.value }), "btn-gold"),
      el("b", "Email pemulihan"), email, btn("Kirim OTP", () => send("requestEmailOtp", { email: email.value })), otp,
      btn("Verifikasi email", () => send("confirmEmail", { email: email.value, otp: otp.value }), "btn-gold"), note);
  }
  const stats = (v) => { view = v; modal("Memuat..."); send("getStats"); };

  const menu = [...document.querySelectorAll("button")];
  const profileBtn = menu.find((b) => b.textContent.trim() === "Profil & Bio");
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
    if (event === "authError") msg.textContent = data;
    if (event === "accountBanned") msg.textContent = `Akun diblokir: ${data.reason}`;
    if (event === "accountNote") note.textContent = data;
    if (event === "accountUpdated") note.textContent = data.message;
    if (event === "gameError") note.textContent = data;
    if (event !== "statsData" || layer.style.display === "none") return;
    const m = data.me;
    if (view === "profile" && m) {
      modal(`Profil ${m.name}`, el("div", `Total pertandingan: ${m.total}`), el("div", `Menang: ${m.wins}`), el("div", `Kalah: ${m.losses}`), el("div", `Winrate: ${m.winrate}%`), el("div", `Kena BOM: ${m.bom} (${m.bomRate}%)`));
    } else {
      modal("Leaderboard", ...data.top.map((r, i) => el("div", `${i + 1}. ${r.name} · ${r.total} main · ${r.wins} menang · ${r.losses} kalah · ${r.winrate}% · BOM ${r.bom}`)));
    }
  });
})();
