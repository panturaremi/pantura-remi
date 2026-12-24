// Tab profil Rank/Classic, tombol Start, teman, suara klik, soundtrack, mode Arcade, hitungan.
(() => {
  const $ = (id) => document.getElementById(id);
  const send = (event, data) => { const ws = window.panturaWs; if (ws?.readyState === 1) ws.send(JSON.stringify({ event, data })); };
  const el = (tag, className = "", text = "", ...kids) => { const n = document.createElement(tag); n.className = className; n.textContent = text; n.append(...kids); return n; };
  const btn = (text, fn, className = "") => { const b = el("button", className, text); b.type = "button"; b.onclick = fn; return b; };
  const byText = (text, root = document) => [...root.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(text));

  document.head.append(el("style", "", `
    .mode-stats{display:none!important}
    .seg{display:grid;grid-template-columns:1fr 1fr;gap:6px;background:#16233b;padding:5px;border-radius:14px}
    .rank-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
    .rank-head>*{margin:0!important}
    .f-row{display:flex;align-items:center;gap:8px;background:#16233b;border-radius:14px;padding:8px}
    .f-row span{flex:1;text-align:left;font-weight:700}
    .f-row button{width:auto;padding:0 12px}`));

  // ---------- Suara klik dan soundtrack ----------
  let ctx;
  const music = new Audio(); music.loop = true; music.volume = 0.4;
  let tracks = [], track = "";
  try { track = localStorage.getItem("pantura_track") || ""; } catch {}
  const playMusic = () => {
    if (track === "off" || !tracks.length) return music.pause();
    const src = "/sound/" + encodeURIComponent(tracks.includes(track) ? track : tracks[0]);
    if (!music.src.endsWith(src)) music.src = src;
    music.play().catch(() => {});
  };
  fetch("/sound/list.json", { cache: "no-store" }).then((r) => r.json()).then((list) => (tracks = Array.isArray(list) ? list : [])).catch(() => {});
  window.addEventListener("click", (e) => {
    if (!e.target.closest?.("button")) return;
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume();
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = "triangle"; o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(300, t + 0.06);
    g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.08);
    if (music.paused) playMusic();
  }, true);

  // ---------- Profil (Rank/Classic) dan pilihan musik ----------
  let stats = null, mode = "rank";
  function paintProfile(panel) {
    if (!stats) return;
    const s = stats[mode], total = s.w + s.l, rate = total ? Math.round((s.w / total) * 100) : 0;
    const values = { Pertandingan: total, Menang: s.w, Kalah: s.l };
    panel.querySelectorAll(".pm-grid .pm-stat").forEach((box) => {
      const label = box.firstChild.textContent;
      if (label in values) box.querySelector("b").textContent = values[label];
    });
    const ring = panel.querySelector(".pm-ring");
    ring.style.background = `conic-gradient(#22c55e ${rate}%, #26364f 0)`;
    ring.querySelector("b").textContent = `${rate}%`;
    panel.querySelectorAll(".seg button").forEach((b) => (b.className = b.dataset.mode === mode ? "btn-gold" : ""));
  }
  function decorate() {
    const panel = document.querySelector(".pm-avatar")?.parentElement;
    if (panel && !panel.querySelector(".seg")) {
      const seg = el("div", "seg", "", ...[["rank", "Rank"], ["classic", "Classic"]].map(([key, name]) => {
        const b = btn(name, () => { mode = key; paintProfile(panel); });
        b.dataset.mode = key;
        return b;
      }));
      panel.querySelector(".pm-ring").before(seg);
      paintProfile(panel);
      send("getForthRem");
    }
    const heading = [...document.querySelectorAll(".pm h2")].find((h) => h.textContent === "Pengaturan Akun");
    if (heading && !heading.parentElement.querySelector("select")) {
      const select = el("select", "", "", ...[...tracks, "off"].map((t) => Object.assign(el("option", "", t === "off" ? "Tanpa musik" : t), { value: t })));
      select.value = tracks.includes(track) || track === "off" ? track : tracks[0] || "off";
      select.onchange = () => { track = select.value; try { localStorage.setItem("pantura_track", track); } catch {} playMusic(); };
      heading.after(el("b", "", tracks.length ? "Soundtrack" : "Soundtrack (folder sound masih kosong)"), select);
    }
  }
  new MutationObserver(decorate).observe(document.body, { childList: true, subtree: true });

  // ---------- Teman ----------
  const layer = el("div", "pm-layer");
  document.body.append(layer);
  let friends = [], requests = [], found = [], detail = null, open = false, message = "";
  const query = Object.assign(el("input"), { placeholder: "Cari username atau ID" });
  function row(p, ...actions) { return el("div", "f-row", "", el("span", "", `${p.online ? "🟢" : "⚪"} ${p.username || p.name}`), ...actions); }
  const view = (id) => { detail = id; send("searchPlayers", { q: id }); };
  const isFriend = (id) => friends.some((f) => f.userId === id);
  function draw() {
    if (!open) return;
    const panel = el("div", "pm");
    const p = detail && found.find((x) => x.userId === detail);
    if (p) {
      const total = p.wins + p.losses;
      panel.append(el("h2", "", p.username), el("div", "", `ID ${p.userId} · ${p.online ? "Online" : "Offline"}`), el("div", "", `${p.rankPoints} poin rank`),
        el("div", "", `${total} main · ${p.wins} menang · ${p.losses} kalah`), el("div", "", `Winrate ${total ? Math.round((p.wins / total) * 100) : 0}%`),
        isFriend(p.userId) ? btn("Hapus teman", () => send("removeFriend", { targetUserId: p.userId }), "btn-red") : btn("Tambah teman", () => send("sendFriendRequest", { targetUserId: p.userId }), "btn-gold"),
        btn("Kembali", () => { detail = null; draw(); }));
    } else {
      panel.append(el("h2", "", "Teman"), query, btn("Cari", () => send("searchPlayers", { q: query.value }), "btn-gold"),
        ...found.map((x) => row(x, btn("Profil", () => view(x.userId)))));
      if (requests.length) panel.append(el("b", "", "Permintaan masuk"), ...requests.map((r) => row({ name: r.fromName },
        btn("Terima", () => send("respondFriendRequest", { fromUserId: r.fromUserId, accept: true }), "btn-gold"),
        btn("Tolak", () => send("respondFriendRequest", { fromUserId: r.fromUserId, accept: false })))));
      panel.append(el("b", "", `Daftar teman (${friends.length})`), ...friends.map((f) => row(f,
        btn("Profil", () => view(f.userId)),
        btn("Undang", () => send("inviteFriendToCustom", { targetUserId: f.userId })))));
    }
    panel.append(el("div", "", message), btn("Tutup", () => { open = false; layer.style.display = "none"; }, "btn-red"));
    layer.replaceChildren(panel);
    layer.style.display = "block";
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest?.("button")?.textContent.trim() !== "Teman") return;
    e.stopImmediatePropagation();
    open = true; detail = null; found = []; message = "";
    draw();
    send("getFriends");
  }, true);

  // ---------- Hitungan 3, 2, 1, GO ----------
  let counted = 0;
  const say = (text) => { if (!window.speechSynthesis) return; const u = new SpeechSynthesisUtterance(text); u.lang = "id-ID"; speechSynthesis.cancel(); speechSynthesis.speak(u); };
  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "gameState" && data.started && data.preStartUntil > Date.now() && data.preStartUntil !== counted) {
      counted = data.preStartUntil;
      ["tiga", "dua", "satu", "go"].forEach((word, i) => { const wait = counted - Date.now() - (3 - i) * 1000; if (wait >= 0) setTimeout(() => say(word), wait); });
    }
    if (event === "forthRem") { stats = data.stats; const panel = document.querySelector(".pm-avatar")?.parentElement; if (panel?.querySelector(".seg")) paintProfile(panel); }
    if (event === "friendsData") { friends = data.friends; requests = data.requests; draw(); }
    if (event === "friendSearch") { found = data; draw(); }
    if ((event === "friendToast" || event === "gameError") && open) { message = data; draw(); }
  });

  // ---------- Panel Rank dan mode Arcade ----------
  let rankDone = false, barDone = false, tries = 0;
  const wait = setInterval(() => {
    const rank = $("panelRank"), start = rank && byText("Cari Match Rank", rank);
    if (!rankDone && start) {
      start.textContent = "Start";
      start.style.minWidth = "180px";
      start.parentElement.style.justifyContent = "center";
      const cancel = byText("Batal", start.parentElement);
      if (cancel) cancel.style.display = "none";
      const title = [...rank.querySelectorAll("h1,h2,h3,h4")].find((n) => n.textContent.includes("Mode Rank"));
      if (title) {
        const head = el("div", "rank-head");
        title.before(head);
        head.append(title, btn("🏆 Road to Ace", () => byText("🏆 Road to Ace", $("panelRank").children[1])?.click()));
      }
      const hideInner = () => rank.querySelectorAll("button").forEach((b) => { if (b.textContent.includes("Road to Ace") && !b.closest(".rank-head")) b.style.display = "none"; });
      new MutationObserver(hideInner).observe(rank, { childList: true, subtree: true });
      hideInner();
      rankDone = true;
    }
    const oldBar = document.querySelector(".mode-bar"), custom = $("joinCustomCodeInput")?.closest('[id^="panel"]');
    if (!barDone && oldBar && custom) {
      const classic = $("panelClassic"), modes = [["Rank (4P)", "Rank ("], ["Mode Arcade", "Classic ("], ["VS AI (2-4P)", "VS AI ("]];
      let i = 0;
      const label = el("b");
      const show = (next) => {
        i = (next + modes.length) % modes.length;
        byText(modes[i][1])?.click();
        label.textContent = modes[i][0];
        const arcade = i === 1;
        custom.classList.toggle("hidden", !arcade);
        custom.style.display = arcade ? "" : "none";
        if (arcade) classic.after(custom);
      };
      const bar = el("div", "mode-bar", "", btn("◀", () => show(i - 1)), label, btn("▶", () => show(i + 1)));
      oldBar.replaceWith(bar);
      show(0);
      barDone = true;
    }
    if ((rankDone && barDone) || ++tries > 100) clearInterval(wait);
  }, 200);
})();
