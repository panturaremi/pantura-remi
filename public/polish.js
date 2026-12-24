// Judul di layar login, menu utama ringkas, dan suara permainan.
(() => {
  const el = (tag, className, text = "") => { const n = document.createElement(tag); n.className = className; n.textContent = text; return n; };
  document.head.append(el("style", "", `
    .ov{background:radial-gradient(ellipse at top,#14532d,#04160e 70%)!important}
    .ov .box{padding:20px!important;gap:12px!important}
    .ov .box h2{margin:0;font-size:18px;color:#9fb0cc}
    .brand{text-align:center}
    .brand-suits{font-size:34px;letter-spacing:6px}
    .brand-suits i{font-style:normal;color:#ff4d4d}
    .brand-name{font-size:32px;font-weight:900;letter-spacing:3px;color:#ffd21a;text-shadow:0 3px 0 #7c4a03}
    .menu-open{width:100%;margin-top:8px}
    .sheet{position:fixed;inset:0;z-index:55;background:#000a;display:none;align-items:flex-end}
    .sheet-box{width:100%;background:#0f1a2e;border-radius:22px 22px 0 0;padding:18px;display:grid;grid-template-columns:1fr 1fr;gap:10px;max-height:80vh;overflow:auto}
    .sheet-box h3{grid-column:1/-1;margin:0;text-align:center;color:#ffd21a}
    .sheet-box button{width:100%;min-height:56px;margin:0}`));

  // ---------- Judul login dan menu ----------
  const ITEMS = ["Profil & Bio", "Leaderboard", "Store", "Teman", "Pengaturan Akun", "Keluar"];
  let branded = false, menued = false, tries = 0;
  const wait = setInterval(() => {
    const box = document.querySelector(".ov .box");
    if (!branded && box?.querySelector('input[placeholder="Username"]')) {
      const suits = el("div", "brand-suits");
      suits.append("♠", el("i", "", "♥"), "♣", el("i", "", "♦"));
      const brand = el("div", "brand");
      brand.append(suits, el("div", "brand-name", "PANTURA REMI"));
      box.prepend(brand);
      branded = true;
    }
    const found = ITEMS.map((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t));
    if (!menued && found[0] && found[1]) {
      const sheet = el("div", "sheet"), inner = el("div", "sheet-box");
      const open = el("button", "menu-open", "☰ Menu");
      found[0].before(open);
      inner.append(el("h3", "", "Menu"), ...found.filter(Boolean), el("button", "", "Tutup"));
      sheet.append(inner);
      document.body.append(sheet);
      open.onclick = () => (sheet.style.display = "flex");
      // Tutup lembar menu setelah tombol mana pun dipilih.
      window.addEventListener("click", (e) => { if (e.target === sheet || (sheet.contains(e.target) && e.target.closest("button"))) setTimeout(() => (sheet.style.display = "none")); }, true);
      menued = true;
    }
    if ((branded && menued) || ++tries > 100) clearInterval(wait);
  }, 100);

  // ---------- Suara ----------
  let ctx, myName = "";
  const audio = () => { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); return ctx; };
  document.addEventListener("click", audio, { once: true });
  function say(text) {
    if (!window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "id-ID";
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }
  function tone(type, from, to, start, length) {
    const a = audio(), o = a.createOscillator(), g = a.createGain(), t = a.currentTime + start;
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    o.connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + length);
  }
  function boom() {
    const a = audio(), buffer = a.createBuffer(1, a.sampleRate * 1.4, a.sampleRate), d = buffer.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    const src = a.createBufferSource(), low = a.createBiquadFilter();
    low.type = "lowpass"; low.frequency.value = 600;
    src.buffer = buffer;
    src.connect(low).connect(a.destination);
    src.start();
    tone("sine", 120, 30, 0, 1);
  }
  // Nada "wah wah waaah" untuk pemain yang kena bom.
  const troll = () => [[330, 300, 0, 0.35], [311, 280, 0.4, 0.35], [294, 260, 0.8, 0.35], [277, 150, 1.2, 1.1]].forEach((n) => tone("sawtooth", ...n));

  const WORDS = { A: "as", J: "jek", Q: "kuin", K: "king", 2: "dua", 3: "tiga", 4: "empat", 5: "lima", 6: "enam", 7: "tujuh", 8: "delapan", 9: "sembilan", 10: "sepuluh" };
  function describe(d) {
    const ranks = d.ranks.map(String), n = ranks.length;
    const count = {};
    for (const r of ranks) count[r] = (count[r] || 0) + 1;
    const top = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
    const word = WORDS[top] || top;
    if (n === 1) return top === "2" && d.isCounter ? "rem" : word;
    if (count[top] === n) return n === 3 ? `tris ${word}` : n === 4 ? `for ${word}` : `${n} ${word}`;
    if (n === 5 && count[top] === 3 && Object.keys(count).length === 2) return `ful haus ${word}`;
    return String(d.comboType).includes("FLUSH") ? `${n} seri flas` : `seri ${n}`;
  }

  // Fase capture: menggantikan suara lama di rooms.js.
  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "authSuccess") myName = data.profile.name;
    if (event === "soundEvent" && data.kind === "cards") { e.stopImmediatePropagation(); say(describe(data)); }
    if (event !== "gameEndedDelayed") return;
    const bombed = String(data.reason).includes("BOM");
    const victim = bombed && data.summary[data.summary.length - 1]?.name === myName;
    if (bombed) boom();
    if (victim) setTimeout(troll, 1300);
    setTimeout(() => say(data.winnerName === myName ? "victory" : "defeat"), victim ? 3800 : bombed ? 1500 : 300);
  }, true);
})();
