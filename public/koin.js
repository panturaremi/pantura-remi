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

// Kode game, statistik posisi #1-#4 di profil dan leaderboard, dan isi tab Bot Pro.
(() => {
  const el = (tag, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
  const send = (data) => { const ws = window.panturaWs; if (ws?.readyState === 1) ws.send(JSON.stringify({ event: "getPositions", data })); };
  const cache = {};
  let own = null, other = "", gameCode = "", bots = null;
  const percent = (list, i) => { const total = list.reduce((a, b) => a + b, 0); return total ? Math.round((list[i] / total) * 100) : 0; };

  function block(title, list) {
    const node = el("div", "posisi");
    node.style.cssText = "display:grid;grid-template-columns:repeat(4,1fr);gap:6px;text-align:center";
    node.append(Object.assign(el("b", "", title), { style: "grid-column:1/-1" }),
      ...list.map((n, i) => {
        const cell = el("div", "pm-stat", `#${i + 1}`);
        cell.append(el("b", "", `${percent(list, i)}%`), el("small", "", `${n}x`));
        cell.style.cssText = "display:grid";
        return cell;
      }));
    return node;
  }

  // Data bot ikut dikirim bersama leaderboard pemain, jadi tab Bot Pro tidak perlu menunggu.
  function paintBots() {
    const title = [...document.querySelectorAll(".pm h2")].find((h) => h.textContent === "🏆 Leaderboard Rank");
    const wrap = title?.parentElement.querySelector(".pm-wrap");
    if (!bots || wrap?.textContent !== "Memuat...") return;
    const row = (values, tag) => { const tr = el("tr"); tr.append(...values.map((v) => el(tag, "", String(v)))); return tr; };
    const table = el("table");
    table.append(row(["Bot", "Poin", "Kalahkan pemain", "Beruntun"], "th"), ...bots.map((b) => row([b.name, b.points, `${b.wins}×`, `${b.streak} (terbaik ${b.best})`], "td")));
    wrap.replaceChildren(bots.length ? table : el("div", "", "Belum ada Bot Pro."));
  }

  function paint() {
    paintBots();
    // Profil sendiri: ikut tab Rank atau Classic.
    const seg = document.querySelector(".pm .seg");
    const mode = seg?.querySelector("button.btn-gold")?.dataset.mode;
    const old = seg?.parentElement.querySelector(":scope > .posisi");
    if (seg && own && mode) {
      const stamp = mode + own[mode].join();
      if (old?.dataset.stamp !== stamp) {
        old?.remove();
        const node = block(`Posisi akhir ${mode === "rank" ? "Rank" : "Classic"}`, own[mode]);
        node.dataset.stamp = stamp;
        seg.parentElement.lastElementChild.before(node);
      }
    } else if (old) old.remove();
    // Profil pemain lain. Panel profil sendiri (ada .seg) dilewati: kalau tidak, di tab Challenge
    // blok ini ditambah dan dihapus terus-menerus sampai halaman membeku.
    const p = cache[other];
    if (p) {
      const title = [...document.querySelectorAll(".pm h3")].find((h) => h.textContent === p.name && !h.parentElement.querySelector(".seg"));
      const box = title?.parentElement;
      if (box && p.pos && !box.querySelector(".posisi")) box.querySelector("button")?.before(block("Posisi akhir Rank", p.pos));
    }
    const table = document.getElementById("tb");
    if (table && gameCode) {
      let label = table.querySelector(":scope > .kode-game");
      if (!label) {
        label = el("small", "kode-game");
        label.style.cssText = "position:absolute;right:8px;bottom:2px;opacity:.7;font:600 10px monospace;pointer-events:none";
        table.append(label);
      }
      if (label.textContent !== gameCode) label.textContent = gameCode;
    }
  }
  new MutationObserver(paint).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "authSuccess") setTimeout(() => send({}), 1500);
    if (event === "gameEndedDelayed") setTimeout(() => send({}), 2000);
    if (event === "gameState") gameCode = data.gameCode ? `Game ${data.gameCode}` : "";
    if (event === "playerProfile" && !data.bot) { other = data.userId; cache[other] = { name: data.name }; send({ userId: other }); }
    if (event === "positionsData") {
      if (data.own) own = data;
      if (data.userId === other) cache[other].pos = data.rank;
      paint();
    }
    // Leaderboard digambar modul lain dulu, baru ditambah persentasenya.
    if (event === "topData") setTimeout(() => {
      bots = data.bots || bots;
      const title = [...document.querySelectorAll(".pm h2")].find((h) => h.textContent === "🏆 Leaderboard Rank");
      const rows = title?.parentElement.querySelectorAll("tr");
      data.top.forEach((row, i) => {
        const cell = rows?.[i + 1]?.cells[1];
        if (!cell || !row.pos || cell.querySelector("small")) return;
        const line = el("small", "", row.pos.map((_, n) => `#${n + 1} ${percent(row.pos, n)}%${n === 1 ? "\n" : n < 3 ? " · " : ""}`).join(""));
        line.style.cssText = "display:block;white-space:pre-line;font-size:10px;opacity:.7";
        cell.append(line);
      });
      paintBots();
    }, 0);
  });
})();
