// Logo rank di mode Rank dan layar pencarian lawan.
(() => {
  const TIERS = [
    { name: "Beginner", min: 0, range: "0-99", logo: "★", color: "#cbd5e1" },
    { name: "Triwajik", min: 100, range: "100-199", logo: "♦♦♦", color: "#ff6b6b" },
    { name: "Fiveting", min: 200, range: "200-299", logo: "♣♣♣♣♣", color: "#3dff7a" },
    { name: "Sevenlop", min: 300, range: "300+", logo: "♥♥♥♥♥♥♥", color: "#ffd21a" },
  ];
  const el = (tag, text = "", css = "") => { const n = document.createElement(tag); n.textContent = text; n.style.cssText = css; return n; };

  const badge = el("div", "", "text-align:center;margin:12px 0");
  function showRank(points = 0) {
    const tier = [...TIERS].reverse().find((t) => points >= t.min) || TIERS[0];
    const circle = el("div", tier.logo, `width:170px;height:170px;margin:0 auto;border-radius:50%;border:6px solid ${tier.color};color:${tier.color};display:flex;align-items:center;justify-content:center;font-size:${tier.logo.length > 4 ? 22 : 48}px`);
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
