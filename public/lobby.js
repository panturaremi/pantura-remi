// Logo rank di mode Rank dan layar pencarian lawan.
(() => {
  const TIERS = [
    ["Beginner", 0, "★", "#cbd5e1"], ["Triwajik", 100, "♦♦♦", "#ff6b6b"], ["Fiveting", 200, "♣♣♣♣♣", "#3dff7a"],
    ["Sevenlop", 300, "♥♥♥♥♥♥♥", "#ffd21a"], ["Tenwaru", 700, "♠♠♠♠♠♠♠♠♠♠", "#c084fc"], ["Jack Remi", 1000, "J♦", "#f472b6"],
    ["Queen Remi", 1400, "Q♥", "#fb7185"], ["King Remi", 1900, "K♣", "#fbbf24"], ["Ace Remi", 2500, "A♠", "#fde047"],
  ].map(([name, min, logo, color], i, all) => ({ name, min, logo, color, range: i + 1 < all.length ? `${min}-${all[i + 1][1] - 1}` : `${min}+` }));
  const tierOf = (points) => [...TIERS].reverse().find((t) => points >= t.min) || TIERS[0];
  const el = (tag, text = "", css = "") => { const n = document.createElement(tag); n.textContent = text; n.style.cssText = css; return n; };

  const badge = el("div", "", "text-align:center;margin:12px 0");
  let myPoints = 0;
  function showRank(points = 0) {
    myPoints = points;
    const tier = tierOf(points);
    const circle = el("div", tier.logo, `width:170px;height:170px;margin:0 auto;border-radius:50%;border:6px solid ${tier.color};color:${tier.color};display:flex;align-items:center;justify-content:center;overflow-wrap:anywhere;padding:12px;box-sizing:border-box;font-size:${tier.logo.length > 4 ? 22 : 48}px`);
    badge.replaceChildren(circle, el("h2", tier.name, `color:${tier.color};margin:8px 0 0`), el("div", `${points} poin`),
      el("div", "Urutan rank:", "margin-top:10px;font-weight:700"),
      ...TIERS.map((t, i) => el("div", `${i + 1}. ${t.name} (${t.range} poin)`, `color:${t.color}`)));
  }
  showRank();
  const panel = document.getElementById("panelRank");
  panel?.insertBefore(badge, panel.children[1] || null);

  const overlay = el("div", "", "position:fixed;inset:0;z-index:42;background:#04160ef2;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;text-align:center");
  const time = el("div", "00:00", "font-size:56px;font-weight:800");
  const count = el("div");
  const cancel = el("button", "Batal");
  cancel.className = "btn-red";
  overlay.append(el("h2", "Mencari lawan..."), time, count, cancel);
  document.body.append(overlay);

  let start = 0, timer;
  function stop() { start = 0; clearInterval(timer); overlay.style.display = "none"; }
  cancel.onclick = () => { if (window.panturaWs?.readyState === 1) window.panturaWs.send(JSON.stringify({ event: "cancelQueue" })); stop(); };

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "authSuccess") showRank(data.profile.rankPoints);
    if (event === "profileStatsSync") showRank(data.rankPoints);
    // Samakan nama rank di jendela Profil.
    if (event === "statsData") setTimeout(() => {
      const line = document.querySelector(".pm-avatar")?.parentElement.querySelector("h3");
      const rankLine = [...(line?.parentElement.children || [])].find((n) => / · \d+ poin$/.test(n.textContent));
      if (rankLine) rankLine.textContent = `${tierOf(myPoints).name} · ${myPoints} poin`;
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
