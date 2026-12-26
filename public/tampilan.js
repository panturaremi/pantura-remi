// Perbesar tampilan di mode desktop, dan kartu poin Mode Challenge.
(() => {
  const root = document.documentElement;
  const touch = matchMedia("(pointer: coarse)");
  // Mode desktop di HP membuat layar sangat lebar sehingga semuanya mengecil.
  function fit() {
    const w = innerWidth, h = innerHeight;
    let z = 1;
    if (touch.matches && w >= 700 && h > w) z = w / 420;
    else if (!touch.matches && w >= 1000) z = Math.min(1.5, Math.max(1, h / 620));
    root.style.zoom = z === 1 ? "" : z;
    root.style.setProperty("--z", z);
    root.classList.toggle("lebar", w >= 700);
  }
  addEventListener("resize", fit);
  fit();

  const el = (tag, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
  document.head.append(Object.assign(el("style"), { textContent: `
    html.lebar body{min-height:calc(100vh / var(--z))}
    html.lebar .pm{max-height:calc(92vh / var(--z));overflow:auto}
    html.lebar #tb .seats,html.lebar #tb .hand,html.lebar #tb .acts{width:100%;max-width:560px;margin-left:auto;margin-right:auto;box-sizing:border-box}
    .ch{display:grid;gap:8px;padding:14px;border-radius:16px;border:2px solid #eab308;background:linear-gradient(160deg,#2a2110,#111b2e);text-align:left}
    .ch.red{border-color:#ef4444;background:linear-gradient(160deg,#2d1215,#111b2e)}
    .ch-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
    .ch-top b{font-size:17px}
    .ch-score{font-size:30px;font-weight:900;color:#ffd21a}
    .ch.red .ch-score{color:#f87171}
    .ch-score small{font-size:14px;color:#9fb0cc}
    .ch-bar{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:3px;height:10px}
    .ch-bar i{border-radius:3px;background:#26364f}
    .ch-bar i.on{background:#eab308}
    .ch.red .ch-bar i.on{background:#ef4444}
    .ch-note{font-size:12px;color:#9fb0cc}` }));

  // Satu kartu per geng: angka besar, batang kemajuan, dan tombol lawan.
  function card(red, title) {
    const node = el("div", red ? "ch red" : "ch"), top = el("div", "ch-top");
    const score = el("div", "ch-score"), bar = el("div", "ch-bar"), note = el("div", "ch-note");
    top.append(el("b", "", title), score);
    node.append(top, bar, note);
    node.set = (value, max, parts, text) => {
      score.replaceChildren(String(value), el("small", "", ` / ${max}`));
      const filled = max ? Math.round((value / max) * parts) : 0;
      bar.replaceChildren(...Array.from({ length: parts }, (_, i) => el("i", i < filled ? "on" : "")));
      note.textContent = text;
    };
    return node;
  }
  const cupu = card(false, "Geng Cupu"), berbakat = card(true, "Geng Berbakat");
  cupu.set(0, 10, 10, "Menang beruntun untuk tamat");
  berbakat.set(0, 0, 10, "Belum pernah dimainkan");

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event !== "challengeData") return;
    cupu.set(data.cupu.streak, 10, 10, data.cupu.done ? "🏅 Tamat!" : `${Math.max(0, 10 - data.cupu.streak)} kemenangan beruntun lagi untuk tamat`);
    const { wins, played } = data.berbakat;
    berbakat.set(wins, played, 10, played ? `Winrate ${Math.round((wins / played) * 100)}% dari ${played} pertandingan` : "Belum pernah dimainkan");
  });

  // Pindahkan tombol asli ke dalam kartu supaya fungsinya tetap sama.
  new MutationObserver((_, observer) => {
    const buttons = [...document.querySelectorAll("#panelVsAi button")];
    const a = buttons.find((b) => b.textContent === "Lawan Geng Cupu");
    const b = buttons.find((x) => x.textContent === "Lawan Geng Berbakat");
    if (!a || !b) return;
    observer.disconnect();
    const line = a.previousElementSibling;
    if (line && line.tagName !== "H3") line.style.display = "none";
    a.before(cupu, berbakat);
    cupu.append(a);
    berbakat.append(b);
  }).observe(document.body, { childList: true, subtree: true });
})();
