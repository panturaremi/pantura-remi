(function (global) {
  const AI_STORAGE_KEY = "pantura_remi_ai_match_v1";
  const RANKS = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2"];
  const SERIES_RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
  const SUITS = ["♦", "♣", "♥", "♠"];

  const BOT_PROFILES = {
    easy: { baseName: "Bot Culun", allowRem: false, allowBomb: false, tier: { name: "Beginner", min: 0, code: "BEG", color: "#34d399", bg: "#064e3b" } },
    normal: { baseName: "Bot Ezy", allowRem: true, allowBomb: false, tier: { name: "Triwajik", min: 100, code: "TRW", color: "#22d3ee", bg: "#164e63" } },
    hard: { baseName: "Bot Gege", allowRem: true, allowBomb: true, tier: { name: "Jack Remi", min: 1000, code: "JCK", color: "#f472b6", bg: "#831843" } },
  };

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

  function classifyCombo(cards) {
    if (!cards || !cards.length) return null;
    const sorted = [...cards].sort((a, b) => a.power - b.power);
    if (sorted.length === 1) return { type: "SINGLE", label: "Single Card", len: 1, top: sorted[0].power, suit: sorted[0].suit, rank: sorted[0].rank, cards: sorted };
    if (sorted.length === 3 && sorted[0].rank === sorted[1].rank && sorted[1].rank === sorted[2].rank) return { type: "TRIPLE", label: `Tris ${sorted[0].rank}`, len: 3, top: sorted[2].power, rank: sorted[0].rank, cards: sorted };
    if (sorted.length === 4 && sorted[0].rank === sorted[1].rank && sorted[2].rank === sorted[3].rank && sorted[0].rank === sorted[3].rank) return { type: "FOUR", label: "Forth", len: 4, top: sorted[3].power, rank: sorted[0].rank, cards: sorted };
    if (sorted.length === 5) {
      const counts = new Map();
      for (const c of sorted) counts.set(c.rank, (counts.get(c.rank) || 0) + 1);
      if (counts.size === 2) {
        let tripleRank = null, pairRank = null;
        for (const [rk, cnt] of counts.entries()) {
          if (cnt === 3) tripleRank = rk;
          if (cnt === 2) pairRank = rk;
        }
        if (tripleRank && pairRank && RANKS.indexOf(tripleRank) > RANKS.indexOf(pairRank)) {
          return { type: "FULL_HOUSE", label: "Full House", len: 5, top: Math.max(...sorted.filter((c) => c.rank === tripleRank).map((c) => c.power)), rank: tripleRank, cards: sorted };
        }
      }
    }
    if (sorted.length >= 3) {
      const seq = [...cards].sort((a, b) => SERIES_RANKS.indexOf(a.rank) - SERIES_RANKS.indexOf(b.rank) || a.power - b.power);
      const rIdx = seq.map((c) => SERIES_RANKS.indexOf(c.rank));
      if (rIdx.every((v, i) => i === 0 || v === rIdx[i - 1] + 1)) {
        const isFlush = seq.every((c) => c.suit === seq[0].suit);
        return { type: isFlush ? "STRAIGHT_FLUSH" : "STRAIGHT", label: isFlush ? `Seri Flush ${seq.length}` : `Seri ${seq.length}`, len: seq.length, top: rIdx[rIdx.length - 1], cards: seq };
      }
    }
    return null;
  }

  function canBeat(combo, state) {
    const curPlayer = state.players[state.turnIdx];
    if (curPlayer && state.freeDiscardForKey === curPlayer.key) return true;
    if (state.remActive) {
      const isBomb = combo.type === "FOUR" || (combo.type === "STRAIGHT_FLUSH" && combo.len >= 5);
      if (state.remHolderKey === curPlayer?.key) return isBomb || ["SINGLE", "TRIPLE", "FULL_HOUSE", "STRAIGHT"].includes(combo.type);
      return isBomb;
    }
    const lastPlay = state.lastPlay;
    if (!lastPlay) return true;
    if (lastPlay.type === "SINGLE" && lastPlay.rank === "2") {
      return (combo.type === "SINGLE" && combo.rank === "2") || combo.type === "FOUR" || (combo.type === "STRAIGHT_FLUSH" && combo.len >= 5);
    }
    if (combo.type === "SINGLE" && lastPlay.type === "SINGLE") {
      if (combo.rank === "2") return combo.top > lastPlay.top;
      return combo.suit === lastPlay.suit && combo.top > lastPlay.top;
    }
    if (lastPlay.type === "STRAIGHT_FLUSH") return combo.type === "STRAIGHT_FLUSH" && combo.len === lastPlay.len && combo.top > lastPlay.top;
    if (lastPlay.type === "STRAIGHT") return (combo.type === "STRAIGHT_FLUSH" && combo.len >= lastPlay.len) || (combo.type === "STRAIGHT" && combo.len === lastPlay.len && combo.top > lastPlay.top);
    return combo.type === lastPlay.type && combo.len === lastPlay.len && combo.top > lastPlay.top;
  }

  class OfflineAiEngine {
    constructor(hooks) {
      this.hooks = hooks;
      this.state = null;
      this.timer = null;
    }

    clearTimer() {
      if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    }

    save() {
      try {
        if (!this.state || this.state.finished) localStorage.removeItem(AI_STORAGE_KEY);
        else localStorage.setItem(AI_STORAGE_KEY, JSON.stringify(this.state));
      } catch {}
    }

    clearStorage() {
      this.clearTimer();
      this.state = null;
      try { localStorage.removeItem(AI_STORAGE_KEY); } catch {}
    }

    restore(ownerUserId) {
      try {
        const raw = JSON.parse(localStorage.getItem(AI_STORAGE_KEY) || "null");
        if (!raw || raw.finished || raw.ownerUserId !== ownerUserId) return false;
        this.state = raw;
        this.emitState();
        this.scheduleTick();
        return true;
      } catch {
        return false;
      }
    }

    startMatch({ profile, playerCount, difficulty }) {
      this.clearTimer();
      const count = [2, 3, 4].includes(Number(playerCount)) ? Number(playerCount) : 4;
      const diff = BOT_PROFILES[difficulty] ? difficulty : "normal";
      const cfg = BOT_PROFILES[diff];
      const humanKey = `user_${profile.userId}`;
      const players = [{ key: humanKey, userId: profile.userId, name: profile.name, isBot: false, tierInfo: profile.tierInfo, rankPoints: profile.rankPoints || 0, creditScore: profile.creditScore ?? 100, wins: profile.wins || 0, losses: profile.losses || 0 }];
      for (let i = 1; i < count; i++) {
        players.push({ key: `bot_${i}`, userId: `BOT${i}`, name: `${cfg.baseName} ${i}`, isBot: true, tierInfo: cfg.tier, rankPoints: 0, creditScore: 100, wins: 0, losses: 0 });
      }
      const deck = buildDeck();
      const hands = {};
      players.forEach((p) => { hands[p.key] = deck.splice(0, 13).sort((a, b) => a.power - b.power); });
      let turnIdx = players.findIndex((p) => (hands[p.key] || []).some((c) => c.id === "3♦"));
      if (turnIdx < 0) turnIdx = 0;
      const now = Date.now();
      this.state = {
        ownerUserId: profile.userId,
        roomCode: "AI-OFFLINE",
        mode: "ai",
        difficulty: diff,
        started: true,
        finished: false,
        players,
        hands,
        turnIdx,
        tablePile: [],
        lastPlay: null,
        lastLeaderKey: null,
        passCount: 0,
        freeDiscardForKey: null,
        requireThreeDiamond: true,
        remActive: false,
        remHolderKey: null,
        preStartUntil: now + 15000,
        turnDeadline: now + 30000,
        actionDelayUntil: 0,
      };
      this.save();
      this.emitState();
      this.scheduleTick();
    }

    pushPile(entry) {
      const next = [...(this.state.tablePile || []), entry];
      this.state.tablePile = next.length > 3 ? next.slice(next.length - 3) : next;
    }

    emitState() {
      if (!this.state) return;
      const st = this.state;
      const human = st.players[0];
      const active = st.players[st.turnIdx] || human;
      const playersInfo = st.players.map((p, idx) => ({
        userId: p.userId, name: p.name, rankPoints: p.rankPoints || 0, tierInfo: p.tierInfo,
        creditScore: p.creditScore ?? 100, wins: p.wins || 0, losses: p.losses || 0,
        cardCount: (st.hands[p.key] || []).length, isTurn: idx === st.turnIdx, disconnected: false,
      }));
      const remHolder = st.players.find((p) => p.key === st.remHolderKey);
      this.hooks.onState({
        roomCode: st.roomCode, mode: "ai", allowRematch: false, started: st.started,
        myUserId: human.userId, turnUserId: active.userId, turnName: active.name,
        turnDeadline: st.turnDeadline, preStartUntil: st.preStartUntil || 0,
        requireThreeDiamond: st.requireThreeDiamond, freeDiscardForKey: st.freeDiscardForKey || null,
        remActive: !!st.remActive, remHolderUserId: remHolder?.userId || null, remHolderName: remHolder?.name || null,
        lastPlay: st.lastPlay, tablePile: st.tablePile || [], playersInfo, myHand: st.hands[human.key] || [],
      });
    }

    playCards(cardIds) {
      if (!this.state || !this.state.started) return;
      const st = this.state;
      const player = st.players[st.turnIdx];
      if (!player || player.isBot) return;
      if (st.preStartUntil && Date.now() < st.preStartUntil) return this.hooks.onError("Tunggu jeda awal 15 detik selesai!");
      const ids = new Set(cardIds || []);
      const picked = (st.hands[player.key] || []).filter((c) => ids.has(c.id));
      this.applyPlay(player, picked);
    }

    passTurn() {
      if (!this.state || !this.state.started) return;
      const st = this.state;
      const player = st.players[st.turnIdx];
      if (!player || player.isBot || !st.lastPlay || st.requireThreeDiamond) return;
      this.applyPass(player, false);
    }

    applyPlay(player, picked) {
      const st = this.state;
      const isFreeDiscard = st.freeDiscardForKey === player.key;
      const isCounter = !!st.lastPlay && !isFreeDiscard;
      const combo = classifyCombo(picked);
      if (!combo) return this.hooks.onError("Kombinasi tidak sah!");
      if (st.requireThreeDiamond && st.players.some((p) => (st.hands[p.key] || []).some((c) => c.id === "3♦")) && !picked.some((c) => c.id === "3♦")) {
        return this.hooks.onError("Ronde pertama harus menyertakan 3♦!");
      }
      if (!canBeat(combo, st)) {
        return this.hooks.onError(st.remActive ? "Sedang REM! Hanya bisa dilawan dengan BOM." : "Kombinasi tidak bisa mengalahkan kartu di meja!");
      }

      st.hands[player.key] = (st.hands[player.key] || []).filter((c) => !new Set(picked.map((x) => x.id)).has(c.id));
      st.requireThreeDiamond = false;
      this.hooks.onSound({ kind: "cards", by: player.name, comboType: combo.type, comboLen: combo.len, comboRank: combo.rank || "", ranks: combo.cards.map((c) => c.rank), isCounter });

      const isDiscardedRem = isFreeDiscard && picked.length === 1 && picked[0]?.rank === "2";
      const isRemCard = combo.type === "SINGLE" && combo.rank === "2";
      st.freeDiscardForKey = null;

      if (isDiscardedRem) {
        this.pushPile({ by: player.name, label: "Single Card", cards: combo.cards });
        if (!st.hands[player.key].length) return this.finishMatch(player.key, "Kartu habis!", null);
        st.lastPlay = { type: "SINGLE", label: "Single Card", len: 1, top: -1, suit: picked[0].suit, rank: "3", cards: combo.cards };
        st.lastLeaderKey = player.key; st.passCount = 0;
        st.turnIdx = (st.turnIdx + 1) % st.players.length;
        st.turnDeadline = Date.now() + 15000;
      } else {
        this.pushPile({ by: player.name, label: combo.label, cards: combo.cards });
        const prevRemHolder = st.remActive ? st.remHolderKey : null;
        if (st.remActive && st.remHolderKey === player.key) { st.remActive = false; st.remHolderKey = null; }
        if (st.remActive && st.remHolderKey !== player.key && (combo.type === "FOUR" || (combo.type === "STRAIGHT_FLUSH" && combo.len >= 5))) {
          return this.finishMatch(player.key, `BOM ${combo.type} menghantam pemegang REM!`, prevRemHolder);
        }
        if (!st.hands[player.key].length) return this.finishMatch(player.key, "Kartu habis!", null);
        if (isRemCard) {
          st.remActive = true; st.remHolderKey = player.key; st.lastPlay = combo; st.lastLeaderKey = player.key; st.passCount = 0;
          st.turnIdx = (st.turnIdx + 1) % st.players.length; st.turnDeadline = Date.now() + 10000;
        } else {
          st.lastPlay = combo; st.lastLeaderKey = player.key; st.passCount = 0;
          st.turnIdx = (st.turnIdx + 1) % st.players.length; st.turnDeadline = Date.now() + 15000;
        }
      }
      st.actionDelayUntil = Date.now() + 1000;
      this.save();
      this.emitState();
      this.scheduleTick();
    }

    applyPass(player, isTimeout = false) {
      const st = this.state;
      this.hooks.onSound({ kind: "lewat", by: player.name, timeout: isTimeout });
      st.passCount = (st.passCount || 0) + 1;
      if (st.passCount >= st.players.length - 1) {
        const leaderIdx = st.lastLeaderKey ? st.players.findIndex((p) => p.key === st.lastLeaderKey) : -1;
        st.turnIdx = leaderIdx >= 0 ? leaderIdx : (st.turnIdx + 1) % st.players.length;
        const freePlayer = st.players[st.turnIdx];
        st.lastPlay = null; st.lastLeaderKey = null; st.passCount = 0;
        st.freeDiscardForKey = freePlayer?.key || null;
        if (st.remHolderKey !== freePlayer?.key) { st.remActive = false; st.remHolderKey = null; }
        if (freePlayer) this.hooks.onFreeNotice(`kartu ${freePlayer.name} tidak ada yang balas, silahkan ${freePlayer.name} buang kartu apapun`);
        st.turnDeadline = Date.now() + 25000;
      } else {
        st.turnIdx = (st.turnIdx + 1) % st.players.length;
        st.turnDeadline = Date.now() + (st.remActive ? 10000 : 15000);
      }
      st.actionDelayUntil = Date.now() + 1000;
      this.save();
      this.emitState();
      this.scheduleTick();
    }

    runBotTurn(bot) {
      const st = this.state;
      const hand = st.hands[bot.key] || [];
      if (!hand.length) return;
      const cfg = BOT_PROFILES[st.difficulty] || BOT_PROFILES.normal;
      const candidates = [];
      for (const c of hand) {
        if (!cfg.allowRem && c.rank === "2") continue;
        const combo = classifyCombo([c]);
        if (combo && canBeat(combo, st)) candidates.push([c]);
      }
      const byRank = new Map();
      for (const c of hand) { const arr = byRank.get(c.rank) || []; arr.push(c); byRank.set(c.rank, arr); }
      for (const arr of byRank.values()) {
        if (arr.length >= 3) { const combo = classifyCombo(arr.slice(0, 3)); if (combo && canBeat(combo, st)) candidates.push(arr.slice(0, 3)); }
        if (arr.length === 4 && cfg.allowBomb) { const combo = classifyCombo(arr); if (combo && canBeat(combo, st)) candidates.push(arr); }
      }
      const filtered = candidates.filter((picked) => !st.requireThreeDiamond || picked.some((c) => c.id === "3♦"));
      if (filtered.length) {
        filtered.sort((a, b) => st.difficulty === "hard" ? b.length - a.length : a.length - b.length);
        const chosen = st.difficulty === "easy" ? filtered[Math.floor(Math.random() * filtered.length)] : filtered[0];
        this.applyPlay(bot, chosen);
      } else if (st.lastPlay && !st.requireThreeDiamond) {
        this.applyPass(bot, false);
      } else {
        const safeCard = !cfg.allowRem ? (hand.find((c) => c.rank !== "2") || hand[0]) : hand[0];
        this.applyPlay(bot, [safeCard]);
      }
    }

    finishMatch(winnerKey, reason, bombedKey) {
      const st = this.state;
      st.started = false; st.finished = true; st.remActive = false; st.remHolderKey = null; st.freeDiscardForKey = null;
      this.clearStorage();
      const winner = st.players.find((p) => p.key === winnerKey);
      const bombed = bombedKey ? st.players.find((p) => p.key === bombedKey) : null;
      const middle = st.players.filter((p) => p.key !== winnerKey && p.key !== bombedKey).sort((a, b) => (st.hands[a.key] || []).length - (st.hands[b.key] || []).length);
      const ranked = [winner, ...middle, bombed].filter(Boolean);
      const summary = ranked.map((p, idx) => ({
        userId: p.userId, name: p.name, remaining: (st.hands[p.key] || []).length,
        deltaText: bombedKey && p.key === bombedKey ? `#${ranked.length} (Kena Bom)` : `#${idx + 1}`,
        isWin: p.key === winnerKey,
      }));
      this.hooks.onMatchEnd({
        mode: "ai", allowRematch: false, winnerUserId: winnerKey, winnerName: winner?.name || "-",
        reason, summary, votesCount: 0, votedNames: [], totalPlayers: st.players.length, staySeconds: 30,
        isWinner: winnerKey === st.players[0].key,
      });
    }

    scheduleTick() {
      this.clearTimer();
      if (!this.state || !this.state.started) return;
      const now = Date.now();
      const waitMs = Math.max(250, Math.min(
        this.state.preStartUntil && now < this.state.preStartUntil ? this.state.preStartUntil - now : 1000,
        this.state.actionDelayUntil && now < this.state.actionDelayUntil ? this.state.actionDelayUntil - now : 1000,
        this.state.turnDeadline ? Math.max(250, this.state.turnDeadline - now) : 1000
      ));
      this.timer = setTimeout(() => {
        if (!this.state || !this.state.started) return;
        const t = Date.now();
        if (this.state.preStartUntil && t < this.state.preStartUntil) { this.emitState(); return this.scheduleTick(); }
        if (this.state.preStartUntil && t >= this.state.preStartUntil) { this.state.preStartUntil = 0; this.state.turnDeadline = t + 15000; this.emitState(); }
        if (this.state.actionDelayUntil && t < this.state.actionDelayUntil) return this.scheduleTick();
        const active = this.state.players[this.state.turnIdx];
        if (!active) return;
        if (active.isBot) return this.runBotTurn(active);
        if (this.state.turnDeadline && t >= this.state.turnDeadline) {
          const isRemTurn = !!(this.state.remActive && this.state.remHolderKey === active.key);
          if (this.state.lastPlay && !this.state.requireThreeDiamond && !isRemTurn) this.applyPass(active, true);
          else {
            const hand = this.state.hands[active.key] || [];
            const picked = this.state.requireThreeDiamond ? [hand.find((c) => c.id === "3♦") || hand[0]].filter(Boolean) : [hand[0]].filter(Boolean);
            if (picked.length) this.applyPlay(active, picked);
          }
        } else {
          this.emitState();
          this.scheduleTick();
        }
      }, waitMs);
    }
  }

  global.PanturaAiEngine = OfflineAiEngine;
})(window);
