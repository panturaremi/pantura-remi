// Achievement di Profil, Challenge di VS AI, kilat REM, dan notifikasi yang menetap.
(() => {
  const el = (tag, className = "", text = "", ...kids) => { const n = document.createElement(tag); n.className = className; n.textContent = text; n.append(...kids); return n; };
  const btn = (text, fn, className = "") => { const b = el("button", className, text); b.type = "button"; b.onclick = fn; return b; };
  const menuButton = (word) => [...document.querySelectorAll(".sheet-box button")].find((b) => b.textContent.includes(word));
  document.head.append(el("style", "", `
    .alert-bar{background:#b91c1c;color:#fff;border:2px solid #fca5a5;border-radius:12px;padding:8px 10px;margin:0 auto 8px;max-width:420px;font-weight:800;font-size:15px}
    .alert-bar.free{background:#a16207;border-color:#fde047}
    .kilat{position:fixed;inset:0;z-index:90;pointer-events:none;background:#eaf6ff;display:flex;align-items:center;justify-content:center;font-size:45vw;animation:kilat 1.4s ease-out forwards}
    @keyframes kilat{0%{opacity:0}5%{opacity:.95}15%{opacity:.1}25%{opacity:.9}40%{opacity:.15}50%{opacity:.75}100%{opacity:0}}`));

  // ---------- Challenge di panel VS AI ----------
  let skipLobby = false, info = "";
  const progressLine = el("div");
  function challenge(index) {
    const open = menuButton("Challenge");
    if (!open) return;
    open.click();
    const fight = [...document.querySelectorAll(".pm-layer button")].filter((b) => b.textContent === "Lawan");
    fight[index]?.click();
  }
  window.addEventListener("click", (e) => {
    const text = e.target.closest?.("button")?.textContent;
    if (text === "Lawan" || text === "Lawan lagi") skipLobby = true;
  }, true);

  // ---------- Penempatan tombol ----------
  let placed = false, tries = 0;
  const wait = setInterval(() => {
    const panel = document.getElementById("panelVsAi"), a = menuButton("Achievement"), c = menuButton("Challenge");
    if (panel && a && c) {
      a.style.display = "none";
      c.style.display = "none";
      const box = el("div", "", "", el("h3", "", "⚔️ Mode Challenge (vs 3 Pro Bot)"), progressLine,
        btn("Lawan Geng Cupu", () => challenge(0), "btn-gold"), btn("Lawan Geng Berbakat", () => challenge(1), "btn-red"));
      box.style.cssText = "display:grid;gap:10px;margin-top:18px;text-align:center";
      panel.append(box);
      placed = true;
    }
    if (placed || ++tries > 150) clearInterval(wait);
  }, 150);

  new MutationObserver(() => {
    const profile = document.querySelector(".pm-avatar")?.parentElement;
    if (!profile || profile.querySelector(".to-ach")) return;
    profile.querySelector("h3")?.after(btn("🏅 Achievement", () => {
      profile.lastElementChild.click();
      menuButton("Achievement")?.click();
    }, "btn-gold to-ach"));
  }).observe(document.body, { childList: true, subtree: true });

  // ---------- Notifikasi REM dan dominan ----------
  let game = null, watching = false;
  function alertBar() {
    const table = document.getElementById("tb"), center = table?.children[1];
    if (!center) return;
    let text = "", free = false;
    if (game?.remActive && game.turnName !== game.remHolderName) text = `⚡ ${game.remHolderName} melakukan REM! Pemain lain berkesempatan melakukan BOM.`;
    else if (game?.freeDiscardForKey && !game.lastPlay) {
      free = true;
      text = game.turnUserId === game.myUserId ? "👑 Anda dominan, bebas membuang kartu apa saja." : `👑 ${game.turnName} dominan, bebas membuang kartu.`;
    }
    const toast = center.querySelector(".toast");
    if (toast && /melakukan REM|Anda dominan/.test(toast.textContent)) toast.textContent = "";
    const old = center.querySelector(".alert-bar");
    if (old?.textContent === text) return;
    old?.remove();
    if (text) center.prepend(el("div", free ? "alert-bar free" : "alert-bar", text));
  }

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    // Room Challenge langsung dimulai, jadi jendela room tidak ditampilkan.
    if (event === "roomCreated" && skipLobby) { skipLobby = false; e.stopImmediatePropagation(); return; }
    if (event === "authSuccess") setTimeout(() => window.panturaWs?.send(JSON.stringify({ event: "getChallenge" })), 800);
    if (event === "challengeData") {
      info = `Geng Cupu ${data.cupu.streak}/10 beruntun · Geng Berbakat menang ${data.berbakat.wins}/${data.berbakat.played}`;
      progressLine.textContent = info;
    }
    if (event === "remFx") {
      const flash = el("div", "kilat", "⚡");
      document.body.append(flash);
      setTimeout(() => flash.remove(), 1500);
    }
    if (event === "gameEndedDelayed") game = null;
    if (event !== "gameState" || !data.started) return;
    game = data;
    setTimeout(() => {
      const table = document.getElementById("tb");
      if (table && !watching) { watching = true; new MutationObserver(alertBar).observe(table, { childList: true }); }
      alertBar();
    });
  }, true);
})();
