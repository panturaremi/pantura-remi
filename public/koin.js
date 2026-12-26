// Koin di menu utama dan tombol klaim hadiah di menu Achievement.
(() => {
  const el = (tag, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
  const badge = el("span", "koin-badge", "🪙 -");
  badge.style.cssText = "display:inline-flex;align-items:center;margin-left:6px;padding:6px 8px;font-size:13px;border-radius:999px;background:#0006;border:1px solid #eab308;color:#ffd21a;font-weight:800;white-space:nowrap";
  let rewards = null;
  const send = (event, data) => { const ws = window.panturaWs; if (ws?.readyState === 1) ws.send(JSON.stringify({ event, data })); };
  const ask = (ms) => setTimeout(() => send("getRewards"), ms);
  const coins = (n) => { badge.textContent = `🪙 ${n.toLocaleString("id-ID")}`; };

  function paint() {
    const menu = document.querySelector(".menu-open");
    if (menu && menu.nextElementSibling !== badge) menu.after(badge);
    const title = [...document.querySelectorAll(".pm h2")].find((h) => h.textContent === "🏅 Achievement");
    const panel = title?.parentElement;
    if (!panel || panel.querySelector(".klaim")) return;
    const tab = [...panel.querySelectorAll("button.btn-gold")][0]?.textContent;
    const box = el("div", "klaim");
    box.style.cssText = "display:grid;gap:6px";
    box.append(el("b", "", "Hadiah koin"));
    if (!rewards) box.append(el("div", "", "Memuat..."));
    for (const r of rewards?.filter((x) => x.tab === tab) || []) {
      const row = el("div", "pm-stat"), button = el("button", r.unlocked && !r.claimed ? "btn-gold" : "", r.claimed ? "✅ Sudah diklaim" : r.unlocked ? `Klaim ${r.coins} koin` : `🔒 ${r.coins} koin`);
      button.type = "button";
      button.disabled = r.claimed || !r.unlocked;
      button.onclick = () => { button.disabled = true; send("claimReward", { id: r.id }); };
      row.append(el("div", "", r.name), button);
      box.append(row);
    }
    panel.lastElementChild.before(box);
  }
  new MutationObserver(paint).observe(document.body, { childList: true, subtree: true });

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "authSuccess") { ask(800); ask(3000); }
    if (event === "achievementData") ask(0);
    if (event === "gameEndedDelayed") ask(3000);
    if (event === "shopData") coins(data.coins);
    if (event !== "rewardsData") return;
    rewards = data.items;
    coins(data.coins);
    document.querySelectorAll(".klaim").forEach((n) => n.remove());
    paint();
  });
})();
