// Leaderboard 100 besar, profil pemain, dan posisi leaderboard di tab Rank.
(() => {
  const send = (event, data) => { const ws = window.panturaWs; if (ws?.readyState === 1) ws.send(JSON.stringify({ event, data })); };
  const el = (tag, className = "", text = "", ...kids) => { const n = document.createElement(tag); n.className = className; n.textContent = text; n.append(...kids); return n; };
  const btn = (text, fn, className = "") => { const b = el("button", className, text); b.type = "button"; b.onclick = fn; return b; };
  const layer = el("div", "pm-layer");
  document.body.append(layer);
  document.head.append(el("style", "", ".pro-avatar{width:84px;height:84px;margin:auto;border-radius:50%;background:linear-gradient(135deg,#ffd21a,#b45309);color:#111;font-size:40px;font-weight:800;display:flex;align-items:center;justify-content:center}"));
  let view = "", board = null, myId = "", myPosition = 0;

  const hide = () => { view = ""; layer.style.display = "none"; };
  function show(...kids) {
    layer.replaceChildren(el("div", "pm", "", ...kids));
    layer.style.display = "block";
  }
  const openBoard = () => { view = "board"; show(el("h2", "", "Memuat..."), btn("Tutup", hide, "btn-red")); send("getTop"); };

  function drawBoard() {
    const row = (values, tag) => el("tr", "", "", ...values.map((v) => el(tag, "", String(v))));
    const table = el("table", "", "", row(["#", "Nama", "Tier", "Poin"], "th"), ...board.top.map((r, i) => {
      const tr = row([i + 1, r.name, r.tier, r.points], "td");
      if (r.userId === board.me) tr.className = "me";
      tr.style.cursor = "pointer";
      tr.onclick = () => { view = r.userId; send("getProfile", { userId: r.userId }); };
      return tr;
    }));
    show(el("h2", "", "🏆 Leaderboard Rank"), el("div", "pm-wrap", "", table), btn("Tutup", hide, "btn-red"));
  }

  // Achievement pemain, terlihat juga oleh orang lain.
  const FEATS = [["flush5", "Seri Flush 5+"], ["trisRem", "Tris Ace"], ["ossRem", "Oss Ace"], ["forthAce", "Forth Ace"], ["forthRem", "Forth REM"], ["cleanCard", "Clean Card"], ["perfectCard", "Perfect Card"]];
  // Waktu pertama didapat, dalam WIB (UTC+7).
  const when = (t) => (t ? `${new Date(t).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })} WIB` : "Waktu tidak tercatat");
  function badges(a) {
    if (!a) return [];
    const at = a.at || {}, entry = (text, id) => el("div", "", text, el("small", "", when(at[id])));
    const got = FEATS.filter(([id]) => a.feats[id]).map(([id, name]) => entry(`🏅 ${name} ×${a.feats[id]}`, id));
    if (a.cupu) got.push(entry("🏅 Menamatkan Geng Cupu", "cupu"));
    if (a.tamatBerbakat) got.push(entry("🏅 Menamatkan Geng Berbakat", "berbakat"));
    if (a.berbakat) got.push(el("div", "", `🏅 Mengalahkan Geng Berbakat ×${a.berbakat}`));
    got.forEach((node) => { const time = node.querySelector("small"); if (time) time.style.cssText = "display:block;opacity:.7"; });
    return [el("div", "pm-stat", "", el("b", "", "Achievement"), el("div", "", `Tier tertinggi: ${a.best}`), ...(got.length ? got : [el("div", "", "Belum ada rekor lain")]))];
  }

  // Isi profil, sama dengan tampilan profil sendiri.
  function body(p) {
    const head = [el("div", "pro-avatar", p.name.charAt(0).toUpperCase()), el("h3", "", p.name)];
    if (p.bot) return [...head, el("div", "", "Bot Pro"), el("div", "", `${p.gang} · ${p.tier}`)];
    const total = p.wins + p.losses, pct = (n) => (total ? Math.round((n / total) * 100) : 0);
    const ring = el("div", "pm-ring", "", el("div", "", "", el("b", "", `${pct(p.wins)}%`), el("span", "", "Winrate")));
    ring.style.background = `conic-gradient(#22c55e ${pct(p.wins)}%, #26364f 0)`;
    const stat = (label, value) => el("div", "pm-stat", label, el("b", "", String(value)));
    return [...head, el("div", "", `${p.tier} · ${p.points} poin`), el("div", "", `ID ${p.userId} · ${p.online ? "Online" : "Offline"}`), ring,
      el("div", "pm-grid", "", stat("Pertandingan", total), stat("Menang", p.wins), stat("Kalah", p.losses), stat("Kena BOM", p.bom),
        stat("Persentase BOM", `${pct(p.bom)}%`), stat("Poin Rank", p.points), stat("Posisi Leaderboard", `#${p.position}`)), ...badges(p.achievement)];
  }

  function decorate() {
    // Profil dari menu Teman.
    for (const line of document.querySelectorAll(".pm > div")) {
      const id = /^ID (\d+) · (Online|Offline)$/.exec(line.textContent)?.[1];
      const box = line.parentElement;
      if (!id || box.dataset.pro || layer.contains(box)) continue;
      box.dataset.pro = "1";
      send("getProfile", { userId: id });
    }
    // Posisi leaderboard di tab Rank.
    const seg = document.querySelector(".pm .seg");
    if (!seg) return;
    const box = seg.parentElement, grid = box.querySelector(".pm-grid");
    const rankTab = seg.querySelector('[data-mode="rank"]')?.classList.contains("btn-gold");
    let item = grid?.querySelector(".pro-position");
    if (!grid) return;
    if (!item) {
      item = el("div", "pm-stat pro-position", "Posisi Leaderboard", el("b", "", myPosition ? `#${myPosition}` : "..."));
      grid.append(item);
      send("getProfile", { userId: myId });
    }
    const display = rankTab ? "" : "none";
    if (item.style.display !== display) item.style.display = display;
  }

  // Ganti isi profil Teman, tombol aslinya tetap dipakai.
  function fillFriend(p) {
    for (const box of document.querySelectorAll('.pm[data-pro="1"]')) {
      const title = box.querySelector("h2");
      if (title?.textContent !== p.name) continue;
      const buttons = [...box.children].filter((n) => n.tagName === "BUTTON");
      box.dataset.pro = "2";
      box.replaceChildren(...body(p), ...buttons);
    }
  }

  window.addEventListener("click", (e) => {
    if (e.target.closest?.("button")?.textContent.trim() !== "Leaderboard") return;
    e.stopImmediatePropagation();
    openBoard();
  }, true);

  new MutationObserver(decorate).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "authSuccess") myId = data.profile.userId;
    if (event === "topData" && view === "board") { board = data; drawBoard(); }
    if (event !== "playerProfile") return;
    if (data.userId === myId) {
      myPosition = data.position;
      const value = document.querySelector(".pro-position b");
      if (value) value.textContent = `#${data.position}`;
    }
    if (view === data.userId) show(...body(data), btn("Kembali", () => { view = "board"; drawBoard(); }), btn("Tutup", hide, "btn-red"));
    else fillFriend(data);
  });
})();
