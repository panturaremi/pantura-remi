// Ikon Forth REM di mode Rank, statistik per mode, dan suara lewat.
(() => {
  const send = (event) => { const ws = window.panturaWs; if (ws?.readyState === 1) ws.send(JSON.stringify({ event })); };
  const el = (tag, text = "", css = "") => { const n = document.createElement(tag); n.textContent = text; n.style.cssText = css; return n; };
  const card = el("div", "", "margin:12px 0;padding:12px;border:2px solid #ffd21a;border-radius:16px;text-align:center");
  const bar = el("div", "", "height:12px;width:0;background:#ffd21a;border-radius:8px");
  const track = el("div", "", "background:#26364f;border-radius:8px;margin:8px 0");
  track.append(bar);
  const info = el("div", "0/10 kalah beruntun");
  const activate = el("button", "Aktifkan Forth REM");
  activate.type = "button";
  activate.className = "btn-gold";
  activate.disabled = true;
  activate.onclick = () => send("activateForthRem");
  card.append(el("b", "🃏 Forth REM"), track, info, activate);
  document.getElementById("panelRank")?.append(card);

  let latest = null;
  function addStats() {
    const panel = document.querySelector(".pm-avatar")?.parentElement;
    if (!panel || !latest) return;
    panel.querySelector(".mode-stats")?.remove();
    const box = el("div", "", "display:grid;grid-template-columns:1fr 1fr;gap:8px");
    box.className = "mode-stats";
    for (const [name, s] of [["Rank", latest.stats.rank], ["Classic", latest.stats.classic]]) {
      const total = s.w + s.l, item = el("div", "");
      item.className = "pm-stat";
      item.append(el("b", name), el("div", `${total} main`), el("div", `${s.w} menang, ${s.l} kalah`), el("div", `Winrate ${total ? Math.round((s.w / total) * 100) : 0}%`));
      box.append(item);
    }
    panel.lastElementChild.before(box);
  }

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "authSuccess") send("getForthRem");
    if (event === "statsData") { send("getForthRem"); setTimeout(addStats, 50); }
    if (event === "forthRem") {
      latest = data;
      bar.style.width = `${(data.streak / data.need) * 100}%`;
      info.textContent = data.active ? "Aktif untuk match Rank berikutnya" : `${data.streak}/${data.need} kalah beruntun`;
      activate.disabled = data.active || data.streak < data.need;
      addStats();
    }
    if (event === "soundEvent" && data.kind === "lewat" && window.speechSynthesis) {
      const english = navigator.language.startsWith("en");
      const u = new SpeechSynthesisUtterance(english ? "skip" : "lewat");
      u.lang = english ? "en-US" : "id-ID";
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    }
  });
})();
