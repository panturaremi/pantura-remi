// Tampilan rank, Road to Ace, pencarian lawan, dan muat ulang saat ada versi baru.
(() => {
  const TIERS = [
    ["Beginner", 0, "★", "#cbd5e1"], ["Triwajik", 100, "♦♦♦", "#ff6b6b"], ["Fiveting", 200, "♣♣♣♣♣", "#3dff7a"],
    ["Sevenlop", 300, "♥♥♥♥♥♥♥", "#ffd21a"], ["Tenwaru", 700, "♠♠♠♠♠ ♠♠♠♠♠", "#c084fc"], ["Jack Remi", 1000, "J♦", "#f472b6"],
    ["Queen Remi", 1400, "Q♥", "#fb7185"], ["King Remi", 1900, "K♣", "#fbbf24"], ["Ace Remi", 2500, "A♠", "#fde047"],
  ].map(([name, min, logo, color]) => ({ name, min, logo, color }));
  const tierOf = (points) => [...TIERS].reverse().find((t) => points >= t.min) || TIERS[0];
  const el = (tag, text = "", css = "") => { const n = document.createElement(tag); n.textContent = text; n.style.cssText = css; return n; };
  const btn = (text, fn, cls) => { const b = el("button", text); b.type = "button"; b.className = cls; b.onclick = fn; return b; };
  const emblem = (t, size) => el("div", t.logo, `width:${size}px;height:${size}px;margin:0 auto;flex:none;border-radius:50%;box-sizing:border-box;padding:8px;display:flex;align-items:center;justify-content:center;text-align:center;border:4px solid ${t.color};color:${t.color};background:radial-gradient(circle,${t.color}33,#0b1524 70%);box-shadow:0 0 22px ${t.color}66;font-size:${Math.round(size / (t.logo.length > 4 ? 8 : 3.6))}px`);

  let myPoints = 0;
  const badge = el("div", "", "text-align:center;margin:12px 0");
  const road = el("div", "", "position:fixed;inset:0;z-index:60;background:#04100af7;overflow:auto;padding:16px;display:none");
  function openRoad() {
    const mine = tierOf(myPoints);
    road.replaceChildren(el("h2", "Road to Ace", "text-align:center;color:#ffd21a;margin:4px 0 14px"),
      ...TIERS.map((t) => {
        const row = el("div", "", `display:flex;align-items:center;gap:14px;max-width:420px;margin:0 auto 10px;padding:10px;border-radius:16px;background:${t === mine ? "#1d2b45" : "#0f1a2e"};border:2px solid ${t === mine ? t.color : "#26364f"};opacity:${myPoints >= t.min ? 1 : 0.6}`);
        const info = el("div", "", "flex:1");
        info.append(el("b", t.name, `color:${t.color};font-size:19px`), el("div", `${t.min} poin`), el("div", t === mine ? "Rank Anda sekarang" : myPoints >= t.min ? "Sudah dilewati" : `Kurang ${t.min - myPoints} poin`, "font-size:12px;color:#9fb0cc"));
        row.append(emblem(t, 64), info);
        return row;
      }), btn("Tutup", () => (road.style.display = "none"), "btn-red"));
    road.style.display = "block";
  }
  function showRank(points = 0) {
    myPoints = points;
    const tier = tierOf(points), next = TIERS[TIERS.indexOf(tier) + 1];
    const fill = next ? Math.round(((points - tier.min) / (next.min - tier.min)) * 100) : 100;
    const track = el("div", "", "height:12px;background:#26364f;border-radius:8px;overflow:hidden;margin:10px 0 6px");
    track.append(el("div", "", `height:100%;width:${fill}%;background:${tier.color}`));
    badge.replaceChildren(emblem(tier, 160), el("h2", tier.name, `color:${tier.color};margin:12px 0 0;font-size:30px`), el("div", `${points} poin`), track,
      el("div", next ? `${next.min - points} poin lagi ke ${next.name}` : "Rank tertinggi", "font-size:13px;color:#9fb0cc;margin-bottom:10px"),
      btn("🏆 Road to Ace", openRoad, "btn-gold"));
  }
  showRank();
  document.body.append(road);
  const panel = document.getElementById("panelRank");
  panel?.insertBefore(badge, panel.children[1] || null);

  const overlay = el("div", "", "position:fixed;inset:0;z-index:42;background:#04160ef2;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;text-align:center");
  const time = el("div", "00:00", "font-size:56px;font-weight:800"), count = el("div");
  let start = 0, timer, playing = false, version = "", stale = false;
  function stop() { start = 0; clearInterval(timer); overlay.style.display = "none"; }
  overlay.append(el("h2", "Mencari lawan..."), time, count, btn("Batal", () => { if (window.panturaWs?.readyState === 1) window.panturaWs.send(JSON.stringify({ event: "cancelQueue" })); stop(); }, "btn-red"));
  document.body.append(overlay);

  // Muat ulang setelah ada deploy baru, tetapi tidak di tengah permainan.
  async function checkVersion() {
    if (document.hidden) return;
    try {
      const now = (await (await fetch("/api/version", { cache: "no-store" })).json()).version;
      if (version && now !== version) stale = true;
      version = version || now;
    } catch {}
    if (stale && !playing) location.reload();
  }
  checkVersion();
  setInterval(checkVersion, 60000);
  document.addEventListener("visibilitychange", checkVersion);

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "authSuccess") showRank(data.profile.rankPoints);
    if (event === "profileStatsSync") showRank(data.rankPoints);
    if (event === "gameState") playing = data.started;
    if (event === "gameEndedDelayed" || event === "serverReboot") playing = false;
    if (event === "serverVersion") checkVersion();
    // Samakan nama rank di jendela Profil.
    if (event === "statsData") setTimeout(() => {
      const panelBox = document.querySelector(".pm-avatar")?.parentElement;
      const line = [...(panelBox?.children || [])].find((n) => / · \d+ poin$/.test(n.textContent));
      if (line) line.textContent = `${tierOf(myPoints).name} · ${myPoints} poin`;
    }, 30);
    if ((event === "gameState" && data.started) || event === "serverVersion" || event === "serverReboot") stop();
    if (event !== "queueProgress" || data.mode !== "rank") return;
    count.textContent = `${data.current}/${data.target} pemain`;
    if (start) return;
    start = Date.now();
    time.textContent = "00:00";
    overlay.style.display = "flex";
    timer = setInterval(() => {
      const s = Math.floor((Date.now() - start) / 1000);
      time.textContent = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
    }, 500);
  });
})();
