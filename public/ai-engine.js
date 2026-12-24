(function () {
  const SUITS = ["♦", "♣", "♥", "♠"];
  const RANKS = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2"];

  function buildDeck() {
    const deck = [];
    for (let r = 0; r < RANKS.length; r++) {
      for (let s = 0; s < SUITS.length; s++) {
        deck.push({ id: `${RANKS[r]}${SUITS[s]}`, rank: RANKS[r], suit: SUITS[s], power: r * 4 + s });
      }
    }
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  }

  function dealHands(playerCount = 4) {
    const n = Math.min(4, Math.max(2, Number(playerCount) || 4));
    const deck = buildDeck();
    const hands = [];
    for (let i = 0; i < n; i++) {
      hands.push(deck.splice(0, 13).sort((a, b) => a.power - b.power));
    }
    return hands;
  }

  function pickAiMove(hand, lastPlay, requireThreeDiamond = false) {
    if (!Array.isArray(hand) || hand.length === 0) return { action: "pass", cards: [] };
    if (requireThreeDiamond) {
      const threeD = hand.find((c) => c.id === "3♦");
      if (threeD) return { action: "play", cards: [threeD] };
    }
    if (!lastPlay) return { action: "play", cards: [hand[0]] };
    if (lastPlay.type === "SINGLE") {
      if (lastPlay.rank === "2") {
        const higherTwo = hand.find((c) => c.rank === "2" && c.power > lastPlay.top);
        return higherTwo ? { action: "play", cards: [higherTwo] } : { action: "pass", cards: [] };
      }
      const match = hand.find((c) => c.suit === lastPlay.suit && c.power > lastPlay.top);
      if (match) return { action: "play", cards: [match] };
      const two = hand.find((c) => c.rank === "2");
      if (two) return { action: "play", cards: [two] };
    }
    return { action: "pass", cards: [] };
  }

  function startLocalAiSession(opts = {}) {
    const count = Math.min(4, Math.max(2, Number(opts.playerCount || opts.players || 4)));
    const difficulty = String(opts.difficulty || "normal");
    const hands = dealHands(count);
    const state = {
      mode: "ai",
      difficulty,
      playerCount: count,
      hands,
      turnIdx: 0,
      lastPlay: null,
      requireThreeDiamond: true,
      started: true,
    };
    window.dispatchEvent(new CustomEvent("pantura:vs-ai-start", { detail: state }));
    if (typeof opts.onState === "function") opts.onState(state);
    return state;
  }

  function findStartButton(target) {
    if (!target || typeof target.closest !== "function") return null;
    const explicit = target.closest("#btnStartVsAi, #startVsAiBtn, [data-action='start-vs-ai'], [data-vs-ai='start']");
    if (explicit) return explicit;
    const btn = target.closest("button");
    if (!btn) return null;
    const txt = String(btn.textContent || "").trim().toLowerCase();
    return txt === "mulai vs ai" || txt.includes("mulai vs ai") ? btn : null;
  }

  document.addEventListener("click", (ev) => {
    const btn = findStartButton(ev.target);
    if (!btn) return;
    if (btn.dataset.aiBound === "1") return;
    const container = btn.closest("[data-vs-ai-panel], .vs-ai-panel, #vsAiPanel") || document;
    const countSel = container.querySelector("select[name='aiPlayers'], #aiPlayerCount, #vsAiPlayers");
    const diffSel = container.querySelector("select[name='aiDifficulty'], #aiDifficulty, #vsAiDifficulty");
    startLocalAiSession({
      playerCount: countSel ? Number(countSel.value) : 4,
      difficulty: diffSel ? String(diffSel.value) : "normal",
    });
  }, true);

  window.PanturaAiEngine = { buildDeck, dealHands, pickAiMove, startLocalAiSession };
  window.startVsAi = startLocalAiSession;
  window.initVsAi = startLocalAiSession;
})();
