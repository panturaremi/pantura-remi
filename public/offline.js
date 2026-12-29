// VS AI offline: seluruh permainan berjalan di HP, tanpa beban server.
(() => {
  const RANKS = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2"];
  const SERIES = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
  const SUITS = ["♦", "♣", "♥", "♠"];
  const $ = (id) => document.getElementById(id);
  const emit = (event, data) => window.dispatchEvent(new CustomEvent("pantura:ws-event", { detail: { event, data } }));
  const isBomb = (c) => c.type === "FOUR" || (c.type === "STRAIGHT_FLUSH" && c.len >= 5);
  let G = null, real = null, timer, myName = "Anda", level = "normal";
  window.addEventListener("pantura:ws-event", (e) => { if (e.detail.event === "authSuccess") myName = e.detail.data.profile.name; });

  function classify(cards) {
    const s = [...cards].sort((a, b) => a.power - b.power), n = s.length;
    if (!n) return null;
    const same = s.every((c) => c.rank === s[0].rank), out = (type, label, top, rank) => ({ type, label, len: n, top, rank, suit: s[0].suit, cards: s });
    if (n === 1) return out("SINGLE", "Single Card", s[0].power, s[0].rank);
    if (same && n === 3) return out("TRIPLE", `Tris ${s[0].rank}`, s[2].power, s[0].rank);
    if (same && n === 4) return out("FOUR", "Forth", s[3].power, s[0].rank);
    if (n === 5) {
      const three = s.find((c) => s.filter((x) => x.rank === c.rank).length === 3);
      const two = s.find((c) => s.filter((x) => x.rank === c.rank).length === 2);
      if (three && two && RANKS.indexOf(three.rank) > RANKS.indexOf(two.rank)) return out("FULL_HOUSE", "Oss", Math.max(...s.filter((c) => c.rank === three.rank).map((c) => c.power)), three.rank);
    }
    if (n < 3) return null;
    const seq = [...s].sort((a, b) => SERIES.indexOf(a.rank) - SERIES.indexOf(b.rank));
    if (!seq.every((c, i) => !i || SERIES.indexOf(c.rank) === SERIES.indexOf(seq[i - 1].rank) + 1)) return null;
    const flush = seq.every((c) => c.suit === seq[0].suit), high = seq[n - 1];
    // Seri dibandingkan dari kartu tertua: angka dulu, lalu jenisnya.
    return { type: flush ? "STRAIGHT_FLUSH" : "STRAIGHT", label: flush ? `Seri Flush ${n}` : `Seri ${n}`, len: n, top: SERIES.indexOf(high.rank) * 4 + SUITS.indexOf(high.suit), cards: seq };
  }

  function canBeat(c, i) {
    const last = G.last;
    // BOM hangus: Forth tidak bisa dipakai, Seri Flush 5+ tidak bisa membom.
    if (G.noBomb && c.type === "FOUR") return false;
    if (G.free === i) return true;
    if (G.rem !== null) {
      if (G.rem === i) return isBomb(c) || ["SINGLE", "TRIPLE", "FULL_HOUSE", "STRAIGHT"].includes(c.type);
      return !G.noBomb && isBomb(c);
    }
    if (!last) return true;
    const bomb = !G.noBomb && isBomb(c);
    if (last.type === "SINGLE" && last.rank === "2") return (c.type === "SINGLE" && c.rank === "2") || bomb;
    if (c.type === "SINGLE" && last.type === "SINGLE") return c.rank === "2" ? c.top > last.top : c.suit === last.suit && c.top > last.top;
    if (last.type === "STRAIGHT" && c.type === "STRAIGHT_FLUSH") return c.len === last.len && c.top > last.top;
    // Tris dan Oss: 2 paling rendah, As paling tinggi.
    if (c.type === last.type && (c.type === "TRIPLE" || c.type === "FULL_HOUSE")) return SERIES.indexOf(c.rank) > SERIES.indexOf(last.rank);
    return c.type === last.type && c.len === last.len && c.top > last.top;
  }

  // Tidak ada lawannya: Tris As, Oss As, dan seri berisi As waru (♠).
  const unbeatable = (c) => ((c.type === "TRIPLE" || c.type === "FULL_HOUSE") && c.rank === "A") ||
    ((c.type === "STRAIGHT" || c.type === "STRAIGHT_FLUSH") && c.cards.some((x) => x.id === "A♠"));

  function push() {
    const me = G.players[0], active = G.players[G.turn];
    G.botAt = Date.now() + 1500;
    emit("gameState", {
      started: true, mode: "vsai", myUserId: me.userId, turnUserId: active.userId, turnName: active.name, turnDeadline: G.deadline, preStartUntil: G.pre,
      requireThreeDiamond: G.three, freeDiscardForKey: G.free === null ? null : G.players[G.free].userId, remActive: G.rem !== null, remHolderName: G.players[G.rem]?.name || null,
      lastPlay: G.last, tablePile: G.pile, myHand: me.hand,
      playersInfo: G.players.map((p, i) => ({ userId: p.userId, name: p.name, cardCount: p.hand.length, isTurn: i === G.turn, rankPoints: 0 })),
    });
  }

  function deal(count, starter) {
    const deck = RANKS.flatMap((rank, r) => SUITS.map((suit, s) => ({ id: rank + suit, rank, suit, power: r * 4 + s })));
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    const players = Array.from({ length: count }, (_, i) => ({ userId: `off${i}`, name: i ? `Bot ${i}` : myName, hand: deck.splice(0, 13).sort((a, b) => a.power - b.power) }));
    let turn = starter;
    if (turn == null) turn = Math.max(0, players.findIndex((p) => p.hand.some((c) => c.id === "3♦")));
    const pre = Date.now() + 8000;
    G = { players, turn, last: null, leader: null, passes: 0, rem: null, free: null, noBomb: false, pile: [], pre, deadline: pre + 15000, three: starter == null && players.some((p) => p.hand.some((c) => c.id === "3♦")) };
    push();
    // Forth REM: empat kartu 2 di satu tangan langsung menang.
    const winner = players.findIndex((p) => p.hand.filter((c) => c.rank === "2").length === 4);
    if (winner < 0) return;
    const strength = (i) => Math.max(...players[i].hand.map((c) => c.power));
    const loser = players.map((_, i) => i).filter((i) => i !== winner).sort((a, b) => strength(b) - strength(a))[0];
    const round = G;
    round.over = true;
    setTimeout(() => { if (G === round) finish(winner, "Forth REM", loser); }, 3000);
  }

  const advance = (ms) => { G.turn = (G.turn + 1) % G.players.length; G.deadline = Date.now() + ms; };

  function play(i, cards) {
    const p = G.players[i], fail = (t) => { if (!i) emit("gameError", t); };
    if (G.pre) return fail("Tunggu jeda awal selesai.");
    const combo = classify(cards);
    if (!combo) return fail("Kombinasi tidak sah!");
    if (G.three && !cards.some((c) => c.id === "3♦")) return fail("Ronde pertama harus menyertakan 3♦!");
    if (G.three && combo.type !== "SINGLE") return fail("Awal game wajib 1 kartu (3♦)!");
    if (!canBeat(combo, i)) return fail("Kombinasi tidak bisa mengalahkan kartu di meja!");
    const free = G.free === i, two = combo.type === "SINGLE" && combo.rank === "2", victim = G.rem;
    emit("soundEvent", { kind: "cards", by: p.name, comboType: combo.type, ranks: combo.cards.map((c) => c.rank), isCounter: !!G.last && !free });
    p.hand = p.hand.filter((c) => !cards.some((x) => x.id === c.id));
    G.three = false; G.free = null;
    G.pile = [{ by: p.name, label: combo.label, cards: combo.cards }];
    if (G.rem === i) G.rem = null;
    const bombed = G.rem !== null && !G.noBomb && isBomb(combo);
    if (bombed && G.players.length >= 4) return finish(i, `BOM ${combo.type} menghantam pemegang REM!`, victim);
    if (!p.hand.length) return finish(i, "Kartu habis!", null);
    if (bombed) { Object.assign(G, { rem: null, last: null, leader: null, passes: 0, free: i, deadline: Date.now() + 25000 }); return push(); }
    G.leader = i; G.passes = 0;
    if (two && free) { G.last = { type: "SINGLE", len: 1, top: -1, suit: combo.suit, rank: "3" }; advance(15000); }
    // BOM sudah hangus: tidak ada yang bisa membalas REM, langsung main lagi.
    else if (two && G.noBomb) Object.assign(G, { last: null, leader: null, rem: i, free: i, deadline: Date.now() + 25000 });
    else if (G.rem === null && unbeatable(combo)) Object.assign(G, { last: null, leader: null, passes: 0, free: i, deadline: Date.now() + 25000 });
    else { G.last = combo; if (two) G.rem = i; advance(two ? 10000 : 15000); }
    push();
  }

  function pass(i) {
    if (G.pre || !G.last || G.three) return;
    emit("soundEvent", { kind: "lewat" });
    if (++G.passes >= G.players.length - 1) {
      G.turn = G.leader ?? (i + 1) % G.players.length;
      if (G.rem !== G.turn) G.rem = null;
      else if (!G.noBomb) { G.noBomb = true; emit("freeDiscardNotice", "REM tidak dibalas: BOM tidak berlaku lagi di game ini."); }
      Object.assign(G, { last: null, leader: null, passes: 0, free: G.turn, deadline: Date.now() + 25000 });
    } else advance(G.rem !== null ? 10000 : 15000);
    push();
  }

  function botMove() {
    const i = G.turn, hand = G.players[i].hand, groups = [];
    for (const c of hand) {
      groups.push([c]);
      const same = hand.filter((x) => x.rank === c.rank);
      if (same[0] === c && same.length >= 3) groups.push(same.slice(0, 3));
      if (same[0] === c && same.length === 4) groups.push(same);
    }
    for (let s = 0; s < SERIES.length; s++) for (const len of [3, 4, 5]) {
      const ranks = SERIES.slice(s, s + len);
      if (ranks.length === len) for (const suit of SUITS) {
        const run = ranks.map((r) => hand.find((c) => c.rank === r && c.suit === suit) || hand.find((c) => c.rank === r));
        if (run.every(Boolean)) groups.push(run);
      }
    }
    const options = groups.map((cards) => ({ cards, c: classify(cards) }))
      .filter(({ cards, c }) => c && canBeat(c, i) && (!G.three || (c.type === "SINGLE" && c.rank === "3" && cards[0].id === "3♦")) && (level === "easy" ? c.type === "SINGLE" && c.rank !== "2" : level === "hard" || !isBomb(c)))
      .sort((a, b) => (G.last ? 0 : b.c.len - a.c.len) || a.c.top - b.c.top);
    if (options.length) return play(i, options[0].cards);
    if (G.last && !G.three) return pass(i);
    play(i, [(G.three && hand.find((c) => c.id === "3♦")) || hand[0]]);
  }

  function tick() {
    if (window.panturaWs !== fake) { real = window.panturaWs; window.panturaWs = fake; }
    if (!G || G.over) return;
    const now = Date.now();
    if (G.pre) { if (now >= G.pre) { G.pre = 0; G.deadline = now + 15000; push(); } return; }
    if (G.turn && now >= G.botAt) return botMove();
    if (!G.turn && now >= G.deadline) G.last && !G.three && G.rem !== 0 ? pass(0) : play(0, [(G.three && G.players[0].hand.find((c) => c.id === "3♦")) || G.players[0].hand[0]]);
  }

  const layer = document.createElement("div");
  layer.className = "pm-layer";
  document.body.append(layer);
  function finish(winner, reason, victim) {
    G.over = true;
    const others = G.players.map((_, i) => i).filter((i) => i !== winner && i !== victim).sort((a, b) => G.players[a].hand.length - G.players[b].hand.length);
    const summary = [winner, ...others, victim].filter((i) => i !== null).map((i, n) => ({ name: G.players[i].name, remaining: G.players[i].hand.length, deltaText: `#${n + 1}` }));
    emit("gameEndedDelayed", { winnerName: G.players[winner].name, reason, summary });
    // Kartu tertinggi adalah As; 2 dihitung paling rendah.
    const value = (c) => (c.rank === "2" ? c.power - 100 : c.power);
    const oldest = (name) => [...G.players.find((p) => p.name === name).hand].sort((a, b) => value(b) - value(a))[0]?.id || "-";
    const panel = document.createElement("div");
    panel.className = "pm";
    const line = (tag, text) => { const n = document.createElement(tag); n.textContent = text; panel.append(n); return n; };
    line("h2", `${G.players[winner].name} menang`);
    line("div", reason);
    summary.forEach((s) => line("div", `${s.deltaText} ${s.name} (sisa ${s.remaining}, tertua ${oldest(s.name)})`));
    line("button", "Main lagi").onclick = () => { layer.style.display = "none"; deal(G.players.length, winner); };
    line("button", "Ke menu").onclick = exit;
    layer.replaceChildren(panel);
    layer.style.display = "block";
  }

  function exit() {
    clearInterval(timer);
    G = null;
    window.panturaWs = real;
    layer.style.display = "none";
    $("tb")?.classList.add("hidden");
  }

  // Pengganti koneksi server selama bermain offline.
  const fake = {
    readyState: 1,
    send(text) {
      const { event, data } = JSON.parse(text);
      if (event === "surrenderAndLeave") { emit("gameEndedDelayed", { winnerName: "-", reason: "Menyerah", summary: [] }); return exit(); }
      if (!G || G.over || G.turn !== 0) return;
      if (event === "playCards") play(0, G.players[0].hand.filter((c) => data.cardIds.includes(c.id)));
      if (event === "passTurn") pass(0);
    },
  };

  document.addEventListener("click", (e) => {
    if (e.target.closest?.("button")?.textContent.trim() !== "Mulai VS AI") return;
    e.stopImmediatePropagation();
    level = $("aiDifficulty").value;
    real = window.panturaWs;
    window.panturaWs = fake;
    clearInterval(timer);
    timer = setInterval(tick, 300);
    deal(Math.min(4, Math.max(2, Number($("aiPlayerCount").value) || 4)), null);
  }, true);
})();
