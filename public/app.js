(() => {
  const KEY = "pantura_session";
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const save = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
  let session = load();
  if (!session.sid) { session = { sid: crypto.randomUUID() }; save(session); }

  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const input = (placeholder, type = "text") => el("input", { placeholder, type });
  const button = (text, onclick, className = "") => el("button", { type: "button", textContent: text, onclick, className });

  document.head.append(el("style", { textContent: `
    .ov{position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:#04160e;padding:16px;overflow:auto}
    .box{display:grid;gap:10px;width:min(380px,100%);text-align:center}
    .table{position:fixed;inset:0;z-index:40;display:flex;flex-direction:column;justify-content:space-between;padding:12px;background:radial-gradient(ellipse,#15803d,#052e16)}
    .seats,.pile,.hand,.acts{display:flex;justify-content:center;gap:8px;flex-wrap:wrap}
    .seat{padding:8px 16px;border-radius:0 0 40px 40px;background:#0b1524;border:2px solid #334155;text-align:center}
    .seat.turn{border-color:#eab308}
    .hand{flex-wrap:nowrap;justify-content:safe center;overflow-x:auto;padding:18px 0 4px;gap:0}
    .c{background:#fff;color:#111;min-width:46px;height:70px;margin-left:-8px;font-size:18px;border-bottom:6px solid #111}
    .c.red{color:#dc2626;border-bottom-color:#dc2626}.c.sel{transform:translateY(-14px);outline:3px solid #eab308}` }));
  const card = (c) => button(c.id, null, "c" + (c.suit === "♥" || c.suit === "♦" ? " red" : ""));

  // ---------- Login / Daftar / Lupa password ----------
  const email = input("Email", "email"), pass = input("Password", "password"), pass2 = input("Ulangi password", "password");
  const nick = input("Nickname (min 3)"), otp = input("Kode OTP"), msg = el("div", { className: "toast" });
  let mode = "login";
  const title = el("h2"), submit = button("", onSubmit, "btn-gold"), otpBtn = button("Kirim OTP", sendOtp);
  const auth = el("div", { className: "ov" }, el("div", { className: "box" }, title, nick, email, pass, pass2, otpBtn, otp, submit, msg,
    button("Masuk", () => setMode("login")), button("Daftar", () => setMode("register")), button("Lupa password", () => setMode("forgot")), el("small", { textContent: "♠ PANTURA REMI" })));
  document.body.append(auth);
  function setMode(m) {
    mode = m; msg.textContent = "";
    title.textContent = { login: "Masuk", register: "Daftar", forgot: "Reset Password" }[m];
    submit.textContent = title.textContent;
    nick.classList.toggle("hidden", m !== "register");
    for (const n of [pass2, otp, otpBtn]) n.classList.toggle("hidden", m === "login");
  }
  async function post(path, body) {
    try { const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return await r.json(); }
    catch { return { ok: false, error: "Jaringan bermasalah." }; }
  }
  async function sendOtp() {
    msg.textContent = "Mengirim...";
    const r = await post("/api/auth/send-otp", { purpose: mode === "register" ? "REGISTER" : "FORGOT_PASSWORD", username: nick.value.trim(), email: email.value.trim() });
    msg.textContent = r.ok ? `OTP dikirim ke ${r.maskedEmail}` : r.error;
  }
  async function onSubmit() {
    if (mode !== "login" && pass.value !== pass2.value) return (msg.textContent = "Verifikasi password tidak sama.");
    if (mode === "forgot") {
      const r = await post("/api/auth/reset-password", { email: email.value.trim(), otp: otp.value.trim(), newPassword: pass.value });
      return (msg.textContent = r.ok ? "Password diperbarui, silakan masuk." : r.error);
    }
    const ok = send(mode === "login" ? "loginAccount" : "registerAccount", { username: nick.value.trim(), email: email.value.trim(), password: pass.value, otp: otp.value.trim() });
    if (!ok) msg.textContent = "Belum terhubung, coba lagi.";
  }
  setMode("login");

  // ---------- Meja game ----------
  let game = null; const selected = new Set();
  const table = el("div", { className: "table hidden" }); document.body.append(table);
  const clock = el("b");
  setInterval(() => {
    if (!game) return;
    const end = game.preStartUntil > Date.now() ? game.preStartUntil : game.turnDeadline;
    clock.textContent = ` ${Math.max(0, Math.ceil((end - Date.now()) / 1000))} dtk`;
  }, 500);
  function render() {
    const mine = game.turnUserId === game.myUserId;
    const seats = el("div", { className: "seats" }, ...game.playersInfo.map((p) => el("div", { className: "seat" + (p.isTurn ? " turn" : "") }, el("b", { textContent: p.name }), el("div", { textContent: `${p.cardCount} kartu · ${p.rankPoints} poin` }))));
    const center = el("div", { className: "box", style: "margin:auto" },
      el("div", {}, game.remActive ? `REM oleh ${game.remHolderName}! ` : "", mine ? "Giliran Anda" : `Giliran ${game.turnName}`, clock),
      ...game.tablePile.slice(-1).map((t) => el("div", {}, el("div", { textContent: `${t.by}: ${t.label}` }), el("div", { className: "pile" }, ...t.cards.map(card)))));
    const hand = el("div", { className: "hand" }, ...game.myHand.map((c) => {
      const b = card(c); b.classList.toggle("sel", selected.has(c.id));
      b.onclick = () => { selected.has(c.id) ? selected.delete(c.id) : selected.add(c.id); b.classList.toggle("sel"); };
      return b;
    }));
    const acts = el("div", { className: "acts" }, button("Buang", () => send("playCards", { cardIds: [...selected] }), "btn-gold"), button("Lewat", () => send("passTurn")),
      button("Menyerah", (e) => { if (e.target.dataset.sure) send("surrenderAndLeave"); else { e.target.dataset.sure = 1; e.target.textContent = "Yakin? (-5 kredit)"; } }, "btn-red"));
    table.replaceChildren(seats, center, el("div", {}, hand, acts));
    table.classList.remove("hidden");
  }
  function showResult(d) {
    game = null;
    table.replaceChildren(el("div", { className: "box", style: "margin:auto" }, el("h2", { textContent: d.winnerName }), el("div", { textContent: d.reason }),
      ...d.summary.map((s) => el("div", { textContent: `${s.name}: ${s.deltaText} (sisa ${s.remaining})` })),
      ...(d.allowRematch ? [button("Main lagi", () => send("votePlayAgain"), "btn-gold")] : []),
      button("Ke menu", () => { send("leaveRoomNow"); table.classList.add("hidden"); })));
    table.classList.remove("hidden");
  }

  // ---------- WebSocket ----------
  let ws;
  function send(event, data) { if (ws?.readyState !== 1) return false; ws.send(JSON.stringify({ event, data })); return true; }
  function signOut() { save({}); location.reload(); }
  window.logoutAccount = () => { send("logoutSession"); signOut(); };
  function connect() {
    ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws?sid=${session.sid}`);
    window.panturaWs = ws;
    ws.onopen = () => { if (session.username) send("resumeSession", { username: session.username }); };
    ws.onclose = () => { auth.classList.remove("hidden"); setTimeout(connect, 2000); };
    ws.onmessage = (ev) => {
      const { event, data } = JSON.parse(ev.data);
      if (event === "authSuccess") { session.username = data.profile.name; save(session); auth.classList.add("hidden"); }
      if (event === "authError") { if (data === "SESI_HABIS") return signOut(); msg.textContent = data; }
      if (event === "accountBanned") { msg.textContent = `Akun diblokir: ${data.reason}`; auth.classList.remove("hidden"); }
      if (event === "forceLogout") return signOut();
      if (event === "gameState" && data.started) {
        game = data; const ids = new Set(data.myHand.map((c) => c.id));
        for (const id of selected) if (!ids.has(id)) selected.delete(id);
        render();
      }
      if (event === "gameEndedDelayed") showResult(data);
      if (event === "gameError" && game) clock.after(el("div", { className: "toast", textContent: data }));
      if (event === "customInvite") { document.getElementById("joinCustomCodeInput").value = data.roomCode; document.getElementById("menuToast").textContent = `Undangan dari ${data.fromName}: tab Custom, lalu Gabung.`; }
      window.dispatchEvent(new CustomEvent("pantura:ws-event", { detail: { event, data } }));
    };
  }
  connect();
})();
