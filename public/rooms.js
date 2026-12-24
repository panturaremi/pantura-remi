// Meja permainan.
(() => {
  const send = (event, data) => { const ws = window.panturaWs; if (ws?.readyState === 1) ws.send(JSON.stringify({ event, data })); };
  const el = (tag, className = "", text = "", ...kids) => { const n = document.createElement(tag); n.className = className; n.textContent = text; n.append(...kids); return n; };
  const btn = (text, fn, className = "") => { const b = el("button", className, text); b.type = "button"; b.onclick = fn; return b; };
  const COLORS = ["#ff4d4d", "#ff9f1a", "#3dff7a", "#4db8ff"];

  document.head.append(el("style", "", `
    #tb{position:fixed;inset:0;z-index:45;display:flex;flex-direction:column;justify-content:space-between;padding:8px;background:radial-gradient(ellipse,#15803d,#052e16);text-align:center}
    #tb.hidden{display:none}
    #tb .seats{position:relative;display:grid;grid-template-columns:1fr 1fr;gap:2px;background:#334155;border:2px solid #334155;border-radius:22px;overflow:hidden}
    #tb .wrap{position:relative}
    #tb .seat{background:#0b1524;padding:10px 6px;min-height:58px;cursor:pointer}
    #tb .seat:nth-child(odd){padding-right:34px}
    #tb .seat:nth-child(even){padding-left:34px}
    #tb .seat:nth-child(3):last-child{grid-column:1/-1}
    #tb .seat.turn{background:#3a2f08;box-shadow:inset 0 0 0 3px #eab308}
    #tb .hub{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:62px;height:62px;min-height:0;padding:0;border-radius:50%;font-size:26px;background:#14532d;color:#fff;border:5px solid #334155}
    #tb .big{font-size:40px;font-weight:800}
    #tb .stack{position:relative;height:96px}
    #tb .layer{position:absolute;left:0;right:0;display:flex;justify-content:center;gap:4px}
    #tb .blank{width:46px;height:70px;background:#fff;border-radius:8px;box-shadow:0 2px 6px #0008}
    #tb .acts{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    #tb .acts button{min-height:58px;font-size:19px;margin:0}
    #tb .hand{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-bottom:10px}
    #tb .c{background:#fff;color:#111;height:64px;padding:0;font-size:16px;border-bottom:6px solid #111}
    #tb .stack .c{width:46px;height:70px;margin:0}
    #tb .c.red{color:#dc2626;border-bottom-color:#dc2626}
    #tb .c.sel{outline:3px solid #eab308;transform:translateY(-6px)}
    #tb .hole{height:64px;border:1px dashed #ffffff30;border-radius:8px}
    #tb .over{position:absolute;inset:0;z-index:5;background:#020a06ee;display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto}
    #tb .sheet2,.pm .res-wrap{width:100%;max-width:420px}
    #tb .sheet2{display:grid;gap:10px;background:#0f1a2e;border:1px solid #26364f;border-radius:20px;padding:18px}
    .res{width:100%;border-collapse:collapse;font-size:15px}
    .res th{color:#9fb0cc;font-size:12px;padding:8px 4px;border-bottom:2px solid #26364f}
    .res td{padding:10px 4px;border-bottom:1px solid #1d2b45}
    .res tr:nth-child(2){background:#ffd21a26;font-weight:800}`));
  const table = el("div", "hidden"); table.id = "tb"; document.body.append(table);
  const clock = el("div", "big"), note = el("div", "toast");

  let game = null, slots = [], stack = [], editing = false, first = null, popup = null, skippedAt = 0, noteTimer;
  let auto = false; try { auto = localStorage.getItem("pantura_autoskip") === "1"; } catch {}
  const selected = new Set();
  const say = (t) => { note.textContent = t; clearTimeout(noteTimer); noteTimer = setTimeout(() => (note.textContent = ""), 4000); };
  const mine = () => game.turnUserId === game.myUserId;
  const dominant = () => mine() && !game.lastPlay;
  const color = (name) => COLORS[game.playersInfo.findIndex((p) => p.name === name)] || "#fff";
  const named = (name) => { const n = el("b", "", name); n.style.color = color(name); return n; };
  const face = (c, fn) => btn(c.id, fn, "c" + (c.suit === "♥" || c.suit === "♦" ? " red" : ""));
  const close = () => { popup = null; render(); };
  const sheet = (...kids) => el("div", "over", "", el("div", "sheet2", "", ...kids));

  function overlay() {
    if (popup === "menu") {
      let sure = false;
      const give = btn("Menyerah", () => { if (sure) send("surrenderAndLeave"); else { sure = true; give.textContent = "Yakin? Tekan lagi (-5 kredit)"; } }, "btn-red");
      return sheet(el("h2", "", "Menu Game"), btn("Lanjutkan", close, "btn-gold"), give);
    }
    const p = game.playersInfo.find((x) => x.userId === popup);
    if (!p) return null;
    const w = p.wins || 0, l = p.losses || 0, total = w + l;
    return sheet(el("h2", "", p.name), el("div", "", `Poin rank: ${p.rankPoints || 0}${p.tierInfo ? ` (${p.tierInfo.name})` : ""}`), el("div", "", `Pertandingan: ${total}`), el("div", "", `Menang: ${w} · Kalah: ${l}`), el("div", "", `Winrate: ${total ? Math.round((w / total) * 100) : 0}%`), el("div", "", `Kredit: ${p.creditScore ?? "-"}`), btn("Tutup", close));
  }

  function tapSlot(i) {
    const id = slots[i];
    if (editing) {
      if (first === null) { if (id) first = i; }
      else { [slots[first], slots[i]] = [slots[i], slots[first]]; first = null; }
    } else if (id) selected.has(id) ? selected.delete(id) : selected.add(id);
    render();
  }

  function render() {
    const seats = el("div", "seats", "", ...game.playersInfo.map((p) => {
      const seat = el("div", "seat" + (p.isTurn ? " turn" : ""), "", named(p.name), el("div", "", `${p.cardCount} kartu`));
      seat.onclick = () => { popup = p.userId; render(); };
      return seat;
    }));
    const top = el("div", "wrap", "", seats, btn("☰", () => { popup = "menu"; render(); }, "hub"));

    const center = el("div", "", "", el("div", "", "Giliran ", named(game.turnName)), clock, note);
    const last = stack[stack.length - 1];
    if (last) {
      const pile = el("div", "stack", "", ...stack.map((t, i) => {
        const front = i === stack.length - 1;
        const layer = el("div", "layer", "", ...t.cards.map((c) => (front ? face(c) : el("div", "blank"))));
        layer.style.top = `${i * 11}px`;
        layer.style.transform = `translateX(${(i - stack.length + 1) * 12}px)`;
        return layer;
      }));
      center.append(el("div", "", last.label), pile, named(last.by));
    }

    const byId = new Map(game.myHand.map((c) => [c.id, c]));
    const hand = el("div", "hand", "", ...slots.map((id, i) => {
      const c = byId.get(id);
      const node = c ? face(c, () => tapSlot(i)) : el("div", "hole");
      if (!c) node.onclick = () => tapSlot(i);
      if (editing ? first === i : selected.has(id)) node.classList.add("sel");
      return node;
    }));

    const acts = el("div", "acts");
    if (!editing) acts.append(btn("Lempar", () => send("playCards", { cardIds: [...selected] }), "btn-gold"));
    if (!dominant()) acts.append(btn("Lewat", () => send("passTurn")));
    acts.append(btn(editing ? "Selesai Edit" : "Edit Kartu", () => { editing = !editing; first = null; selected.clear(); render(); }));
    if (!dominant()) acts.append(btn(`Auto Skip: ${auto ? "ON" : "OFF"}`, () => { auto = !auto; try { localStorage.setItem("pantura_autoskip", auto ? "1" : "0"); } catch {} render(); }, auto ? "btn-gold" : ""));
    table.replaceChildren(top, center, el("div", "", "", hand, acts));
    const extra = popup && overlay();
    if (extra) table.append(extra);
    table.classList.remove("hidden");
  }

  setInterval(() => {
    if (!game) return;
    const now = Date.now(), pre = game.preStartUntil - now;
    if (pre > 3000) { clock.style.fontSize = "22px"; clock.textContent = `Susun kartu Anda! ${Math.ceil(pre / 1000)}`; }
    else if (pre > 0) { clock.style.fontSize = "72px"; clock.textContent = Math.ceil(pre / 1000); }
    else if (game.preStartUntil && pre > -1000) { clock.style.fontSize = "72px"; clock.textContent = "GO!"; }
    else { clock.style.fontSize = ""; clock.textContent = `${Math.max(0, Math.ceil((game.turnDeadline - now) / 1000))} dtk`; }
    if (auto && mine() && game.lastPlay && pre <= 0 && !game.requireThreeDiamond && skippedAt !== game.turnDeadline) { skippedAt = game.turnDeadline; send("passTurn"); }
  }, 250);

  const resultTable = (summary) => {
    const row = (cells, tag) => el("tr", "", "", ...cells.map((c) => el(tag, "", String(c))));
    return el("table", "res", "", row(["Posisi", "Pemain", "Sisa kartu"], "th"), ...summary.map((s) => row([s.deltaText, s.name, s.remaining], "td")));
  };

  function showResult(d) {
    const offline = Boolean(document.querySelector(".pm-layer[data-offline]"));
    game = null; slots = []; stack = []; popup = null;
    table.classList.add("hidden");
    setTimeout(() => {
      // VS AI offline punya jendela hasil sendiri: ganti daftar teksnya dengan tabel.
      const again = [...document.querySelectorAll(".pm-layer .pm button")].find((b) => b.textContent === "Main lagi" && b.closest(".pm-layer").style.display === "block");
      if (again) {
        const lines = [...again.parentElement.children].filter((n) => n.tagName === "DIV" && /^#\d/.test(n.textContent));
        lines.forEach((n) => n.remove());
        again.before(resultTable(d.summary));
        return;
      }
      if (offline) return;
      const leave = btn("Ke menu", () => { send("leaveRoomNow"); table.classList.add("hidden"); document.querySelector(".table")?.classList.add("hidden"); });
      const actions = d.allowRematch ? [btn("Main lagi", () => send("votePlayAgain"), "btn-gold"), leave] : [leave];
      table.replaceChildren(sheet(el("h2", "", `${d.winnerName}`), el("div", "", d.reason), resultTable(d.summary), ...actions));
      table.classList.remove("hidden");
    }, 30);
  }

  const WORDS = { A: "as", J: "jek", Q: "kuin", K: "king" };
  const medium = document.getElementById("aiDifficulty")?.querySelector('option[value="normal"]');
  if (medium) medium.textContent = "Medium";

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "gameError" && game) say(data);
    if (event === "freeDiscardNotice" && game) say(data);
    if (event === "gameEndedDelayed") showResult(data);
    if (event === "serverReboot") { game = null; slots = []; stack = []; table.classList.add("hidden"); }
    if (event !== "gameState" || !data.started) return;
    const prev = game; game = data;
    const ids = data.myHand.map((c) => c.id);
    if (!prev || ids.some((id) => !slots.includes(id))) { slots = [...ids]; while (slots.length < 13) slots.push(null); selected.clear(); editing = false; first = null; stack = []; }
    else slots = slots.map((id) => (ids.includes(id) ? id : null));
    for (const id of selected) if (!ids.includes(id)) selected.delete(id);
    // Tumpukan lemparan: paling banyak 3 lapis.
    const key = (t) => t.by + t.cards.map((c) => c.id).join();
    for (const t of data.tablePile) if (!stack.some((s) => key(s) === key(t))) stack.push(t);
    stack = stack.slice(-3);
    if (data.remActive && !prev?.remActive) say(`${data.remHolderName} melakukan REM, kesempatan bagi pemain lain untuk melakukan BOM!`);
    if (data.freeDiscardForKey && dominant()) say("Anda dominan, bebas membuang kartu apa saja.");
    render();
  });
})();
