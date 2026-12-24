// Meja permainan (menutupi meja lama di app.js) dan VS AI.
(() => {
  const $ = (id) => document.getElementById(id);
  const send = (event, data) => { const ws = window.panturaWs; if (ws?.readyState === 1) ws.send(JSON.stringify({ event, data })); };
  const el = (tag, className = "", text = "", ...kids) => { const n = document.createElement(tag); n.className = className; n.textContent = text; n.append(...kids); return n; };
  const btn = (text, fn, className = "") => { const b = el("button", className, text); b.type = "button"; b.onclick = fn; return b; };
  const COLORS = ["#ff4d4d", "#ff9f1a", "#3dff7a", "#4db8ff"];

  document.head.append(el("style", "", `
    #tb{position:fixed;inset:0;z-index:45;display:flex;flex-direction:column;justify-content:space-between;padding:8px;background:radial-gradient(ellipse,#15803d,#052e16);text-align:center}
    #tb.hidden{display:none}
    #tb .seats{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    #tb .seat{padding:8px;border-radius:0 0 40px 40px;background:#0b1524;border:2px solid #334155}
    #tb .seat.turn{border-color:#eab308}
    #tb .give{position:absolute;top:6px;left:50%;transform:translateX(-50%);z-index:2}
    #tb .big{font-size:40px;font-weight:800}
    #tb .pile,#tb .acts{display:flex;justify-content:center;gap:6px;flex-wrap:wrap}
    #tb .hand{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-bottom:8px}
    #tb .c{background:#fff;color:#111;height:64px;padding:0;font-size:16px;border-bottom:6px solid #111}
    #tb .c.red{color:#dc2626;border-bottom-color:#dc2626}
    #tb .c.sel{outline:3px solid #eab308;transform:translateY(-6px)}
    #tb .hole{height:64px;border:1px dashed #ffffff30;border-radius:8px}`));
  const table = el("div", "hidden"); table.id = "tb"; document.body.append(table);
  const clock = el("div", "big"), note = el("div", "toast");

  let game = null, slots = [], editing = false, first = null, sure = false, skippedAt = 0, noteTimer;
  let auto = false; try { auto = localStorage.getItem("pantura_autoskip") === "1"; } catch {}
  const selected = new Set();
  const say = (t) => { note.textContent = t; clearTimeout(noteTimer); noteTimer = setTimeout(() => (note.textContent = ""), 4000); };
  const mine = () => game.turnUserId === game.myUserId;
  const dominant = () => mine() && !game.lastPlay;
  const waiting = () => game.preStartUntil > Date.now();
  const color = (name) => COLORS[game.playersInfo.findIndex((p) => p.name === name)] || "#fff";
  const named = (name) => { const n = el("b", "", name); n.style.color = color(name); return n; };
  const face = (c, fn) => btn(c.id, fn, "c" + (c.suit === "♥" || c.suit === "♦" ? " red" : ""));

  function tapSlot(i) {
    const id = slots[i];
    if (editing) {
      if (first === null) { if (id) first = i; }
      else { [slots[first], slots[i]] = [slots[i], slots[first]]; first = null; }
    } else if (id) selected.has(id) ? selected.delete(id) : selected.add(id);
    render();
  }

  function render() {
    const seats = el("div", "seats", "", ...game.playersInfo.map((p) => el("div", "seat" + (p.isTurn ? " turn" : ""), "", named(p.name), el("div", "", `${p.cardCount} kartu · ${p.rankPoints} poin`))));
    const give = btn(sure ? "Yakin? (-5 kredit)" : "Menyerah", () => { if (sure) send("surrenderAndLeave"); else { sure = true; render(); } }, "btn-red give");
    const last = game.tablePile[game.tablePile.length - 1];
    const center = el("div", "", "", el("div", "", "Giliran ", named(game.turnName)), clock, note);
    if (last) center.append(el("div", "", last.label), el("div", "pile", "", ...last.cards.map((c) => face(c))), named(last.by));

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
    table.replaceChildren(seats, give, center, el("div", "", "", hand, acts));
    table.classList.remove("hidden");
  }

  setInterval(() => {
    if (!game) return;
    const now = Date.now(), pre = game.preStartUntil - now;
    if (pre > 3000) { clock.style.fontSize = "22px"; clock.textContent = `Susun kartu Anda! ${Math.ceil(pre / 1000)}`; }
    else if (pre > 0) { clock.style.fontSize = "72px"; clock.textContent = Math.ceil(pre / 1000); }
    else if (game.preStartUntil && pre > -1000) { clock.style.fontSize = "72px"; clock.textContent = "GO!"; }
    else { clock.style.fontSize = ""; clock.textContent = `${Math.max(0, Math.ceil((game.turnDeadline - now) / 1000))} dtk`; }
    if (auto && mine() && game.lastPlay && !waiting() && !game.requireThreeDiamond && skippedAt !== game.turnDeadline) { skippedAt = game.turnDeadline; send("passTurn"); }
  }, 250);

  const WORDS = { A: "as", J: "jek", Q: "kuin", K: "king", 2: "dua", 3: "tiga", 4: "empat", 5: "lima", 6: "enam", 7: "tujuh", 8: "delapan", 9: "sembilan", 10: "sepuluh" };
  function speak(d) {
    if (d.kind !== "cards" || !window.speechSynthesis) return;
    const text = d.comboType === "SINGLE" && d.ranks[0] === "2" && d.isCounter ? "rem" : [...new Set(d.ranks)].map((r) => WORDS[r] || r).join(", ");
    const u = new SpeechSynthesisUtterance(text); u.lang = "id-ID";
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }

  let startAi = false;
  window.startGameVsAi = () => { startAi = true; send("createModeRoom", { mode: "vsai", maxPlayers: Number($("aiPlayerCount").value), difficulty: $("aiDifficulty").value }); };
  const medium = $("aiDifficulty")?.querySelector('option[value="normal"]');
  if (medium) medium.textContent = "Medium";

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "roomCreated" && startAi) { startAi = false; send("requestStartRoom"); }
    if (event === "soundEvent") speak(data);
    if (event === "gameError" && game) say(data);
    if (event === "gameEndedDelayed" || event === "serverReboot") { game = null; slots = []; table.classList.add("hidden"); }
    if (event !== "gameState" || !data.started) return;
    const prev = game; game = data; sure = false;
    const ids = data.myHand.map((c) => c.id);
    if (!prev || ids.some((id) => !slots.includes(id))) { slots = [...ids]; while (slots.length < 13) slots.push(null); selected.clear(); editing = false; first = null; }
    else slots = slots.map((id) => (ids.includes(id) ? id : null));
    for (const id of selected) if (!ids.includes(id)) selected.delete(id);
    if (data.remActive && !prev?.remActive) say(`${data.remHolderName} melakukan REM, kesempatan bagi pemain lain untuk melakukan BOM!`);
    if (data.freeDiscardForKey && dominant()) say("Anda dominan, bebas membuang kartu apa saja.");
    render();
  });
})();
