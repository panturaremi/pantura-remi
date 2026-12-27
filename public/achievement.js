// Halaman Achievement: tab Rank, Ingame, Challenge.
(() => {
  const el = (tag, className = "", text = "", ...kids) => { const n = document.createElement(tag); n.className = className; n.textContent = text; n.append(...kids); return n; };
  const btn = (text, fn, className = "") => { const b = el("button", className, text); b.type = "button"; b.onclick = fn; return b; };
  const TIERS = [[0, "Beginner"], [100, "Triwajik"], [200, "Fiveting"], [300, "Sevenlop"], [700, "Tenwaru"], [1000, "Jack"], [1400, "Queen"], [1900, "King"], [2500, "Ace Remi"]];
  const FEATS = [["flush5", "Seri Flush 5+"], ["trisRem", "Tris Ace"], ["ossRem", "Oss Ace"], ["forthAce", "Forth Ace"], ["forthRem", "Forth REM"], ["cleanCard", "Clean Card (urut 2 sampai As)"], ["perfectCard", "Perfect Card (urut 2 sampai As, sejenis)"]];
  const card = (title, ...lines) => el("div", "pm-stat", "", el("b", "", title), ...lines.map((t) => el("div", "", t)));
  const layer = el("div", "pm-layer");
  document.body.append(layer);
  let data = null, tab = "Rank", open = false;

  function content() {
    if (!data) return [el("div", "", "Memuat...")];
    if (tab === "Rank") return [card("Tier tertinggi", `${TIERS.filter((t) => data.peak >= t[0]).pop()[1]} (${data.peak} poin)`)];
    if (tab === "Ingame") return FEATS.map(([id, name]) => card(name, data.feats[id] ? `🏅 ${data.feats[id]} kali` : "🔒 Belum pernah"));
    const { cupu, berbakat } = data.challenge, g = data.gangs, streak = g.berbakatStreak || 0;
    return [
      card("Geng Cupu", `Dimainkan ${g.cupu || 0} kali`, cupu.done ? "🏅 Tamat: 10 menang beruntun" : `🔒 ${cupu.streak}/10 menang beruntun`),
      card("Geng Berbakat", `Dimainkan ${berbakat.played} kali, menang ${berbakat.wins}`, g.berbakatDone ? "🏅 Tamat: 3 menang beruntun" : `🔒 ${streak}/3 menang beruntun`),
    ];
  }
  function draw() {
    const tabs = el("div", "", "", ...["Rank", "Ingame", "Challenge"].map((t) => btn(t, () => { tab = t; draw(); }, t === tab ? "btn-gold" : "")));
    layer.replaceChildren(el("div", "pm", "", el("h2", "", "🏅 Achievement"), tabs, ...content(), btn("Tutup", () => { open = false; layer.style.display = "none"; }, "btn-red")));
    layer.style.display = "block";
  }
  function show() {
    open = true; tab = "Rank"; data = null; draw();
    const ws = window.panturaWs;
    if (ws?.readyState === 1) ws.send(JSON.stringify({ event: "getAchievement" }));
  }
  window.addEventListener("pantura:ws-event", (e) => {
    if (e.detail.event !== "achievementData") return;
    data = e.detail.data;
    if (open) draw();
  });
  let tries = 0;
  const wait = setInterval(() => {
    const store = [...document.querySelectorAll(".sheet-box button")].find((b) => b.textContent.trim() === "Store");
    if (store) store.before(btn("🏅 Achievement", show, "btn-gold"));
    if (store || ++tries > 100) clearInterval(wait);
  }, 100);
})();
