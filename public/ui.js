// Header ringkas, pindah mode kiri-kanan, pencarian Classic, bot di Custom.
(() => {
  const el = (tag, className = "", text = "") => { const n = document.createElement(tag); n.className = className; n.textContent = text; return n; };
  const btn = (text, fn, className = "") => { const b = el("button", className, text); b.type = "button"; b.onclick = fn; return b; };
  const buttons = () => [...document.querySelectorAll("button")];

  document.head.append(el("style", "", `
    #menuToast{display:none!important}
    body{padding-bottom:90px}
    .title-row{display:flex;align-items:center;justify-content:space-between;gap:10px}
    .title-row>*{margin:0!important}
    .title-row .menu-open{width:auto!important}
    .mode-bar{position:fixed;left:0;right:0;bottom:0;z-index:30;display:flex;align-items:center;gap:10px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));background:#0b1524;border-top:1px solid #26364f}
    .mode-bar button{width:64px;min-height:52px;font-size:22px}
    .mode-bar b{flex:1;text-align:center;font-size:18px;color:#ffd21a}
    .add-bot{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:52;display:none}
    .invite{position:fixed;top:10px;left:10px;right:10px;z-index:80;background:#eab308;color:#111;border-radius:12px;padding:12px;text-align:center;font-weight:700}`));

  let chips = [], headerDone = false, barDone = false, tries = 0;
  const wait = setInterval(() => {
    const menu = document.querySelector(".menu-open");
    const title = [...document.querySelectorAll("h1,h2,h3,div,span")].find((n) => !n.closest(".ov") && n.textContent.trim().length < 20 && /Pantura Remi$/.test(n.textContent.trim()));
    if (!headerDone && menu && title) {
      const row = el("div", "title-row");
      title.before(row);
      row.append(title, menu);
      chips = [...document.querySelectorAll("body *")].filter((n) => !n.children.length && /^(Akun|Kredit|Koin|Kuota Custom):/.test(n.textContent.trim()) && !n.closest(".pm-layer"));
      chips.forEach((c) => (c.style.display = "none"));
      headerDone = true;
    }
    const tabs = ["Rank (", "Classic (", "Custom (", "VS AI ("].map((t) => buttons().find((b) => b.textContent.trim().startsWith(t)));
    if (!barDone && tabs.every(Boolean)) {
      let i = 0;
      const label = el("b");
      const show = (next) => { i = (next + tabs.length) % tabs.length; tabs[i].click(); label.textContent = tabs[i].textContent; };
      const bar = el("div", "mode-bar");
      bar.append(btn("◀", () => show(i - 1)), label, btn("▶", () => show(i + 1)));
      document.body.append(bar);
      tabs.forEach((t) => (t.style.display = "none"));
      show(0);
      barDone = true;
    }
    if ((headerDone && barDone) || ++tries > 100) clearInterval(wait);
  }, 150);

  const addBot = btn("+ Tambah Bot (AI)", () => window.panturaWs?.send(JSON.stringify({ event: "addBot" })), "btn-gold add-bot");
  document.body.append(addBot);
  let myId = "";

  // Fase capture supaya antrean Classic memakai layar pencarian yang sama dengan Rank.
  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "queueProgress" && data.mode === "classic") {
      e.stopImmediatePropagation();
      window.dispatchEvent(new CustomEvent("pantura:ws-event", { detail: { event, data: { ...data, mode: "rank" } } }));
      return;
    }
    if (event === "authSuccess") myId = data.profile.userId;
    if (event === "lobbyUpdate") addBot.style.display = data.mode === "custom" && data.hostUserId === myId && data.players.length < data.maxPlayers ? "block" : "none";
    if (event === "customRoomDeleted" || event === "leftCustomRoom" || (event === "gameState" && data.started)) addBot.style.display = "none";
    if (event === "customInvite") {
      const note = el("div", "invite", `Undangan dari ${data.fromName}, kode room ${data.roomCode}`);
      document.body.append(note);
      setTimeout(() => note.remove(), 8000);
    }
    // Info akun yang tadinya di header ditampilkan di Profil.
    if (event === "statsData") setTimeout(() => {
      const panel = document.querySelector(".pm-avatar")?.parentElement;
      if (!panel || panel.querySelector(".acc-info")) return;
      const info = el("div", "acc-info pm-stat");
      info.append(...chips.map((c) => el("div", "", c.textContent)));
      panel.querySelector("h3")?.after(info);
    });
  }, true);
})();
