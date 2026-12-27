// Mode Cadangan: main lewat Supabase saat server utama tidak bisa dihubungi. Uji manual: buka ?cadangan=1
(() => {
  const API = "https://jgyihplzanzzrciuajvn.supabase.co/functions/v1/remi";
  const KEY = "pantura_cadangan";
  const el = (tag, text = "", css = "") => { const n = document.createElement(tag); n.textContent = text; n.style.cssText = css; return n; };
  const btn = (text, fn, on) => { const b = el("button", text, `margin:4px;padding:10px 14px;border-radius:10px;border:0;font-weight:700;width:auto;background:${on ? "#eab308" : "#e2e8f0"};color:#0b1524`); b.type = "button"; b.onclick = fn; return b; };
  const open = el("button", "🛟 Server bermasalah? Mode Cadangan", "display:none;position:fixed;left:12px;right:12px;bottom:12px;z-index:9998;padding:12px;border:0;border-radius:12px;background:#eab308;color:#0b1524;font-weight:800");
  const layer = el("div", "", "display:none;position:fixed;inset:0;z-index:9999;overflow:auto;padding:16px;background:#0f5132;color:#fff;text-align:center");
  const down = el("div", "", "display:none;position:fixed;left:12px;right:12px;top:12px;z-index:9997;padding:14px;border-radius:12px;background:#dc2626;color:#fff;text-align:center;font-weight:800;pointer-events:none");
  document.body.append(open, layer, down);

  let session = null, game = null, picked = new Set(), error = "", busy = false, timer = null;
  try { session = JSON.parse(sessionStorage.getItem(KEY)); } catch {}
  const nameBox = el("input", "", "padding:10px;margin:4px;border-radius:8px;border:0");
  nameBox.placeholder = "Nama (min. 3 huruf)"; nameBox.maxLength = 16;
  const codeBox = el("input", "", "padding:10px;margin:4px;border-radius:8px;border:0");
  codeBox.placeholder = "Kode room"; codeBox.maxLength = 6;

  async function call(body) {
    const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return res.json();
  }

  // Aksi pemain dan penyegaran berkala.
  async function send(action, extra = {}) {
    if (busy) return;
    busy = true;
    try {
      const r = await call({ action, ...session, ...extra });
      if (action !== "state") error = r.error || "";
      if (r.code && r.token) { session = { code: r.code, token: r.token }; try { sessionStorage.setItem(KEY, JSON.stringify(session)); } catch {} }
      if (r.players) { game = r; if (!r.error && action === "play") picked.clear(); }
      else if (r.error) { error = r.error; if (action === "state") leave(); }
      else if (action === "create") { busy = false; return send("state"); }
    } catch { error = "Server cadangan tidak bisa dihubungi."; }
    busy = false;
    draw();
  }

  function leave() {
    session = null; game = null; picked.clear();
    try { sessionStorage.removeItem(KEY); } catch {}
  }

  const label = (ids) => (ids.length ? ids.join(" ") : "lewat");

  function content() {
    if (!session || !game) return [
      el("p", "Room sementara. Koin, rank, dan achievement tidak dihitung."), nameBox,
      btn("Buat room", () => send("create", { name: nameBox.value }), true), el("hr"), codeBox,
      btn("Gabung", () => send("join", { code: codeBox.value.trim().toUpperCase(), name: nameBox.value })),
    ];
    const out = [el("h3", `Kode room: ${game.code}`)];
    const dealt = game.myHand.length || game.winner !== undefined;
    game.players.forEach((p, i) => out.push(el("div", `${game.turn === i && game.winner === null ? "▶ " : ""}${p.name}${i === game.seat ? " (Anda)" : ""}${dealt ? ` — ${p.cards} kartu` : ""}`)));
    if (!dealt) {
      out.push(el("p", "Menunggu pemain..."));
      if (game.seat === 0) out.push(btn("Isi dengan bot & mulai", () => send("bots"), true));
      return out;
    }
    out.push(el("p", `Di meja: ${game.last ? label(game.last.cards.map((c) => c.id)) : "kosong"}${game.rem !== null ? " · REM" : ""}`, "font-size:20px;font-weight:800"));
    for (const move of (game.log || []).slice(-4)) out.push(el("small", `${game.players[move.seat].name}: ${label(move.cards)}`, "display:block;opacity:.75"));
    if (game.winner !== null) { out.push(el("h2", game.winner === game.seat ? "Anda menang! 🏆" : `${game.players[game.winner].name} menang`)); return out; }
    const hand = el("div", "", "margin:12px 0");
    for (const c of game.myHand) {
      const b = btn(c.id, () => { picked.has(c.id) ? picked.delete(c.id) : picked.add(c.id); draw(); }, picked.has(c.id));
      if (c.suit === "♦" || c.suit === "♥") b.style.color = "#dc2626";
      hand.append(b);
    }
    out.push(hand);
    if (game.turn === game.seat) out.push(btn("Keluarkan", () => send("play", { cards: [...picked] }), true), btn("Lewat", () => send("pass")));
    return out;
  }

  function draw() {
    if (layer.style.display === "none") return;
    const close = btn("Keluar", () => { leave(); clearInterval(timer); timer = null; layer.style.display = "none"; });
    layer.replaceChildren(el("h2", "🛟 Mode Cadangan"), ...content(), el("p", error, "color:#fde047;font-weight:700"), close);
  }

  open.onclick = () => {
    layer.style.display = "block";
    draw();
    // Penyegaran dihentikan saat layar tidak dilihat, untuk menghemat kuota Supabase.
    timer ||= setInterval(() => { if (session && !document.hidden && game?.winner == null) send("state"); }, 2500);
    if (session) send("state");
  };

  // Peringatan dan tombol muncul setelah dua kali pemeriksaan gagal berturut-turut.
  // Selama sambungan game hidup, tidak ada permintaan tambahan supaya kuota Worker hemat.
  let fails = 0, next;
  async function check() {
    clearTimeout(next);
    if (document.hidden) { next = setTimeout(check, 10000); return; }
    let ok = window.panturaWs?.readyState === 1;
    if (!ok) {
      try {
        const stop = new AbortController();
        setTimeout(() => stop.abort(), 6000);
        ok = (await fetch("/api/version", { cache: "no-store", signal: stop.signal })).ok && !window.panturaWs;
      } catch { ok = false; }
    }
    fails = ok ? 0 : fails + 1;
    down.textContent = navigator.onLine === false ? "📶 Internet Anda terputus." : "⚠️ Server sedang tidak bisa diakses. Mencoba menyambung lagi...";
    down.style.display = fails >= 2 ? "block" : "none";
    open.style.display = fails >= 2 || new URLSearchParams(location.search).has("cadangan") ? "block" : "none";
    // Tanpa sambungan game (belum masuk akun), server cukup diperiksa semenit sekali.
    next = setTimeout(check, fails ? 10000 : window.panturaWs ? 10000 : 60000);
  }
  addEventListener("offline", check);
  addEventListener("online", check);
  check();
})();
