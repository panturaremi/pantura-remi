// Perbesar tampilan di mode desktop, dan kartu poin Mode Challenge.
(() => {
  const root = document.documentElement;
  const touch = matchMedia("(pointer: coarse)");
  // Mode desktop di HP membuat layar sangat lebar sehingga semuanya mengecil.
  function fit() {
    const w = innerWidth, h = innerHeight;
    let z = 1;
    if (touch.matches && w >= 700 && h > w) z = w / 420;
    else if (!touch.matches && w >= 1000) z = Math.min(1.5, Math.max(1, h / 620));
    root.style.zoom = z === 1 ? "" : z;
    root.style.setProperty("--z", z);
    root.classList.toggle("lebar", w >= 700);
  }
  addEventListener("resize", fit);
  fit();

  const el = (tag, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
  document.head.append(Object.assign(el("style"), { textContent: `
    html.lebar body{min-height:calc(100vh / var(--z))}
    html.lebar .pm{max-height:calc(92vh / var(--z));overflow:auto}
    html.lebar #tb .seats,html.lebar #tb .hand,html.lebar #tb .acts{width:100%;max-width:560px;margin-left:auto;margin-right:auto;box-sizing:border-box}
    .ch{display:grid;gap:8px;padding:14px;border-radius:16px;border:2px solid #eab308;background:linear-gradient(160deg,#2a2110,#111b2e);text-align:left}
    .ch.red{border-color:#ef4444;background:linear-gradient(160deg,#2d1215,#111b2e)}
    .ch-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
    .ch-top b{font-size:17px}
    .ch-score{font-size:30px;font-weight:900;color:#ffd21a}
    .ch.red .ch-score{color:#f87171}
    .ch-score small{font-size:14px;color:#9fb0cc}
    .ch-bar{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:3px;height:10px}
    .ch-bar i{border-radius:3px;background:#26364f}
    .ch-bar i.on{background:#eab308}
    .ch.red .ch-bar i.on{background:#ef4444}
    .ch-note{font-size:12px;color:#9fb0cc}
    .ch-wr{display:flex;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:10px;background:#0006;font-size:13px}
    .ch-wr b{color:#ffd21a;font-size:16px}
    .ch .ch-help{width:26px;height:26px;min-height:0;padding:0;margin-left:8px;border-radius:50%;border:1px solid #9fb0cc;background:#0006;color:#fff;font-weight:900}` }));

  // Satu kartu per geng: angka besar, batang kemajuan, dan tombol lawan.
  function card(red, title) {
    const node = el("div", red ? "ch red" : "ch"), top = el("div", "ch-top");
    const score = el("div", "ch-score"), bar = el("div", "ch-bar"), note = el("div", "ch-note");
    top.append(el("b", "", title), score);
    node.append(top, bar, note);
    node.set = (value, max, parts, text) => {
      score.replaceChildren(String(value), el("small", "", ` / ${max}`));
      const filled = max ? Math.round((value / max) * parts) : 0;
      bar.replaceChildren(...Array.from({ length: parts }, (_, i) => el("i", i < filled ? "on" : "")));
      note.textContent = text;
    };
    return node;
  }
  const cupu = card(false, "Geng Cupu"), berbakat = card(true, "Geng Berbakat");
  // Tombol ? di sebelah nama geng menjelaskan kekuatan botnya.
  function help(node, text) {
    const button = el("button", "ch-help", "?"), note = el("div", "ch-note", text);
    button.type = "button";
    note.style.display = "none";
    button.onclick = () => { note.style.display = note.style.display ? "" : "none"; };
    node.querySelector(".ch-top b").append(button);
    node.querySelector(".ch-top").after(note);
  }
  help(cupu, "Jhonson, Edward, Victoria. Kekuatan mengikuti menang beruntun Anda. 0-2: sering asal jalan. 3-8: makin jarang salah dan mulai menghitung langkah, makin tinggi makin dalam. 9: berpikir penuh.");
  help(berbakat, "Gojo, Newton, Admin. Selalu berpikir penuh sejak game pertama: mensimulasikan banyak kemungkinan sebelum melempar kartu.");
  cupu.set(0, 10, 10, "Menang beruntun untuk tamat");
  berbakat.set(0, 3, 3, "Menang beruntun untuk tamat");

  // Rangkaian menang beruntun tertinggi yang pernah diraih.
  const record3 = (node) => {
    const row = el("div", "ch-wr"), value = el("b", "", "0");
    row.append(el("span", "", "Menang beruntun tertinggi"), value);
    node.append(row);
    return value;
  };
  const bestCupu = record3(cupu), bestBerbakat = record3(berbakat);
  const streaks = (d) => {
    const g = d?.gangs || {}, c = d?.challenge?.cupu || { streak: 0, done: false }, now = g.berbakatStreak || 0;
    return {
      cupu: Math.max(g.cupuBest || 0, c.streak || 0, c.done ? 10 : 0),
      berbakat: Math.max(g.berbakatBest || 0, now, g.berbakatDone ? 3 : 0),
      now, done: !!g.berbakatDone,
    };
  };
  const ask = (ms) => setTimeout(() => {
    const ws = window.panturaWs;
    if (ws?.readyState === 1) ws.send(JSON.stringify({ event: "getAchievement" }));
  }, ms);

  // Tab Challenge di profil sendiri, di samping Rank dan Classic.
  let record = null;
  function fill(pane) {
    if (!record) {
      const note = el("div", "ch-note", "Memuat data challenge...");
      const retry = el("button", "btn-gold", "Coba Lagi");
      retry.type = "button";
      retry.onclick = () => ask(0);
      pane.replaceChildren(note, retry);
      ask(0);
      return;
    }
    const s = streaks(record), c = record?.challenge?.cupu || { streak: 0, done: false };
    const box = (red, title, ...lines) => {
      const node = el("div", red ? "ch red" : "ch");
      node.append(el("b", "", title), ...lines.map((t) => el("div", "", t)));
      return node;
    };
    pane.replaceChildren(
      box(false, "Geng Cupu", `Menang beruntun tertinggi: ${s.cupu}`, c.done ? "🏅 Tamat 10 menang beruntun" : `Saat ini: ${c.streak || 0}/10`),
      box(true, "Geng Berbakat", `Menang beruntun tertinggi: ${s.berbakat}`, s.done ? "🏅 Tamat 3 menang beruntun" : `Saat ini: ${s.now}/3`));
  }
  function profileTab() {
    const seg = document.querySelector(".pm .seg");
    // Ditandai lewat data, karena tombol Rank/Classic menimpa class semua tombol di baris ini.
    if (!seg || seg.querySelector("[data-ch]")) return;
    const panel = seg.parentElement, tab = el("button", "", "Challenge"), pane = el("div", "ch-pane");
    tab.type = "button";
    tab.dataset.ch = "1";
    pane.style.cssText = "display:none;gap:8px";
    const show = (on) => {
      pane.style.display = on ? "grid" : "none";
      for (const node of panel.querySelectorAll(":scope > .pm-ring, :scope > .pm-grid")) node.style.display = on ? "none" : "";
      tab.classList.toggle("btn-gold", on);
    };
    seg.addEventListener("click", (e) => {
      const button = e.target.closest("button");
      if (!button) return;
      if (button !== tab) return show(false);
      seg.querySelectorAll("button").forEach((b) => b.classList.remove("btn-gold"));
      show(true);
      fill(pane);
      ask(0);
    });
    seg.append(tab);
    seg.style.gridTemplateColumns = "repeat(3,1fr)";
    seg.after(pane);
  }
  new MutationObserver(profileTab).observe(document.body, { childList: true, subtree: true });

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "gameEndedDelayed") ask(3000);
    if (event === "achievementData") {
      record = data;
      document.querySelectorAll(".ch-pane").forEach(fill);
      const x = streaks(data);
      bestCupu.textContent = x.cupu;
      bestBerbakat.textContent = x.berbakat;
      berbakat.set(x.done ? 3 : x.now, 3, 3, x.done ? "🏅 Tamat!" : `${3 - x.now} kemenangan beruntun lagi untuk tamat`);
    }
    if (event !== "challengeData") return;
    ask(500);
    cupu.set(data.cupu.streak, 10, 10, data.cupu.done ? "🏅 Tamat!" : `${Math.max(0, 10 - data.cupu.streak)} kemenangan beruntun lagi untuk tamat`);
  });

  // Password di bawah 6 karakter wajib diganti setelah masuk.
  const WEAK = "pantura_weakpw";
  const store = (value) => { try { value ? localStorage.setItem(WEAK, "1") : localStorage.removeItem(WEAK); } catch {} };
  const weak = () => { try { return localStorage.getItem(WEAK) === "1"; } catch { return false; } };
  const nativeSend = WebSocket.prototype?.send;
  let typedShort = false, gate = null, message = null;
  if (nativeSend) WebSocket.prototype.send = function (text) {
    if (String(text).includes('"loginAccount"')) typedShort = String(JSON.parse(text).data?.password || "").trim().length < 6;
    return nativeSend.call(this, text);
  };
  const close = () => { gate?.remove(); gate = null; };
  function force() {
    if (gate) return;
    gate = el("div", "pm-layer");
    gate.style.cssText = "display:block;z-index:300";
    const input = (placeholder) => Object.assign(el("input"), { type: "password", placeholder, maxLength: 16 });
    const oldPass = input("Password lama"), newPass = input("Password baru (6-16)"), again = input("Ulangi password baru");
    const save = el("button", "btn-gold", "Simpan password");
    message = el("div", "ch-note", "");
    save.onclick = () => {
      const n = newPass.value.trim().length;
      if (n < 6 || n > 16) return (message.textContent = "Password 6-16 karakter.");
      if (newPass.value !== again.value) return (message.textContent = "Ulangi password tidak sama.");
      window.panturaWs?.send(JSON.stringify({ event: "changePassword", data: { oldPassword: oldPass.value, newPassword: newPass.value } }));
    };
    const panel = el("div", "pm");
    panel.append(el("h2", "", "Ganti password"), el("div", "", "Password Anda kurang dari 6 karakter. Ganti dulu untuk melanjutkan."), oldPass, newPass, again, save, message);
    gate.append(panel);
    document.body.append(gate);
  }
  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "authSuccess") {
      if (typedShort) store(true);
      typedShort = false;
      if (weak()) force();
    }
    if (event === "authError") close();
    if (event === "accountUpdated" && gate) { store(false); close(); }
    if (event === "gameError" && gate) message.textContent = data;
  });

  // Pindahkan tombol asli ke dalam kartu supaya fungsinya tetap sama.
  new MutationObserver((_, observer) => {
    const buttons = [...document.querySelectorAll("#panelVsAi button")];
    const a = buttons.find((b) => b.textContent === "Lawan Geng Cupu");
    const b = buttons.find((x) => x.textContent === "Lawan Geng Berbakat");
    if (!a || !b) return;
    observer.disconnect();
    const line = a.previousElementSibling;
    if (line && line.tagName !== "H3") line.style.display = "none";
    a.before(cupu, berbakat);
    cupu.append(a);
    berbakat.append(b);
  }).observe(document.body, { childList: true, subtree: true });
})();
