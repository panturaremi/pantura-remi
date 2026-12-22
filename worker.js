const SUITS = ['♦', '♣', '♥', '♠'];
const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];

function makeDeck() {
  const deck = [];
  SUITS.forEach((suit, s) => {
    RANKS.forEach((rank, r) => {
      deck.push({ id: `${rank}${suit}`, rank, suit, s, r });
    });
  });
  for (let i = deck.length - 1; i > 0; i--) {
    const bytes = new Uint32Array(1);
    crypto.getRandomValues(bytes);
    const j = bytes[0] % (i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type'
        }
      });
    }

    if (url.pathname === '/api/room/create' && request.method === 'POST') {
      const code = Math.random().toString(36).substring(2, 6).toUpperCase();
      const id = env.REM_ROOMS.idFromName(`room:${code}`);
      const stub = env.REM_ROOMS.get(id);
      await stub.fetch('https://do/init', {
        method: 'POST',
        body: JSON.stringify({ code, mode: 'CUSTOM' })
      });
      return jsonResponse({ code });
    }

    if (url.pathname === '/api/rank/match' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const id = env.REM_ROOMS.idFromName('matchmaker');
      const stub = env.REM_ROOMS.get(id);
      const res = await stub.fetch('https://do/queue', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      return jsonResponse(await res.json());
    }

    if (url.pathname === '/ws') {
      const code = (url.searchParams.get('room') || '').trim().toUpperCase();
      if (!code) return new Response('Missing room', { status: 400 });
      const id = env.REM_ROOMS.idFromName(`room:${code}`);
      const stub = env.REM_ROOMS.get(id);
      return stub.fetch(request);
    }

    return new Response('Pantura Remi DO Worker OK', { status: 200 });
  }
};

export class RemRoomDO {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sockets = new Map(); // ws -> { userId, name }
    this.queue = [];
    this.room = null;
  }

  async ensureLoaded() {
    if (this.room === null) {
      this.room = (await this.state.storage.get('room')) || null;
    }
    if (this.queue.length === 0) {
      this.queue = (await this.state.storage.get('queue')) || [];
    }
  }

  async saveRoom() {
    await this.state.storage.put('room', this.room);
  }

  broadcast(payload) {
    const raw = JSON.stringify(payload);
    for (const [ws] of this.sockets.entries()) {
      try { ws.send(raw); } catch {}
    }
  }

  broadcastGameState() {
    if (!this.room) return;
    const turnPlayer = this.room.players[this.room.turnIdx];
    for (const [ws, meta] of this.sockets.entries()) {
      const me = this.room.players.find(p => p.userId === meta.userId);
      const stateMsg = {
        type: 'gameState',
        roomCode: this.room.code,
        mode: this.room.mode,
        started: this.room.started,
        myUserId: meta.userId,
        myHand: me ? me.hand : [],
        turnUserId: turnPlayer?.userId,
        turnName: turnPlayer?.name,
        turnDeadline: this.room.turnDeadline,
        tablePile: this.room.pile,
        logs: this.room.logs,
        playersInfo: this.room.players.map(p => ({
          userId: p.userId,
          name: p.name,
          cardCount: p.hand.length,
          isTurn: turnPlayer?.userId === p.userId
        }))
      };
      try { ws.send(JSON.stringify(stateMsg)); } catch {}
    }
  }

  broadcastLobby() {
    if (!this.room) return;
    this.broadcast({
      type: 'lobbyUpdate',
      roomCode: this.room.code,
      hostUserId: this.room.hostUserId,
      players: this.room.players.map(p => ({ userId: p.userId, name: p.name }))
    });
  }

  startMatch() {
    const deck = makeDeck();
    this.room.players.forEach((p, idx) => {
      p.hand = deck.slice(idx * 13, (idx + 1) * 13);
    });
    this.room.started = true;
    const starter = this.room.players.findIndex(p => p.hand.some(c => c.id === '3♦'));
    this.room.turnIdx = starter >= 0 ? starter : 0;
    this.room.pile = [];
    this.room.logs = [`Ronde dimulai. ${this.room.players[this.room.turnIdx].name} pegang 3♦.`];
    this.room.turnDeadline = Date.now() + 15000;
    this.state.storage.setAlarm(this.room.turnDeadline);
    this.saveRoom();
    this.broadcastGameState();
  }

  async alarm() {
    await this.ensureLoaded();
    if (!this.room || !this.room.started || !this.room.players.length) return;
    const current = this.room.players[this.room.turnIdx];
    this.room.logs.unshift(`⏰ Waktu habis! ${current.name} otomatis Pass.`);
    this.room.logs = this.room.logs.slice(0, 8);
    this.room.turnIdx = (this.room.turnIdx + 1) % this.room.players.length;
    this.room.turnDeadline = Date.now() + 15000;
    await this.state.storage.setAlarm(this.room.turnDeadline);
    await this.saveRoom();
    this.broadcastGameState();
  }

  async fetch(request) {
    await this.ensureLoaded();
    const url = new URL(request.url);

    if (url.pathname === '/init' && request.method === 'POST') {
      const { code, mode } = await request.json();
      if (!this.room) {
        this.room = {
          code,
          mode: mode || 'CUSTOM',
          hostUserId: null,
          started: false,
          players: [],
          pile: [],
          logs: [],
          turnIdx: 0,
          turnDeadline: 0
        };
        await this.saveRoom();
      }
      return new Response('OK');
    }

    if (url.pathname === '/queue' && request.method === 'POST') {
      const player = await request.json();
      this.queue = this.queue.filter(q => q.userId !== player.userId);
      this.queue.push({ userId: player.userId, name: player.username });
      if (this.queue.length >= 4) {
        const matched = this.queue.splice(0, 4);
        await this.state.storage.put('queue', this.queue);
        const code = 'RNK-' + Math.random().toString(36).substring(2, 5).toUpperCase();
        const roomId = this.env.REM_ROOMS.idFromName(`room:${code}`);
        const stub = this.env.REM_ROOMS.get(roomId);
        await stub.fetch('https://do/seed-rank', {
          method: 'POST',
          body: JSON.stringify({ code, players: matched })
        });
        return new Response(JSON.stringify({ matched: true, code }));
      }
      await this.state.storage.put('queue', this.queue);
      return new Response(JSON.stringify({ matched: false, count: this.queue.length }));
    }

    if (url.pathname === '/seed-rank' && request.method === 'POST') {
      const { code, players } = await request.json();
      this.room = {
        code,
        mode: 'RANK',
        hostUserId: players[0].userId,
        started: false,
        players: players.map(p => ({ userId: p.userId, name: p.name, hand: [] })),
        pile: [],
        logs: [],
        turnIdx: 0,
        turnDeadline: 0
      };
      this.startMatch();
      return new Response('OK');
    }

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 });
    }

    const userId = url.searchParams.get('userId') || crypto.randomUUID().slice(0, 6);
    const name = (url.searchParams.get('name') || 'Pemain').slice(0, 14);
    const code = (url.searchParams.get('room') || '').toUpperCase();

    if (!this.room) {
      this.room = {
        code,
        mode: code.startsWith('RNK-') ? 'RANK' : 'CUSTOM',
        hostUserId: userId,
        started: false,
        players: [],
        pile: [],
        logs: [],
        turnIdx: 0,
        turnDeadline: 0
      };
    }

    if (!this.room.players.some(p => p.userId === userId)) {
      if (this.room.players.length >= 4) {
        return new Response('Room penuh', { status: 403 });
      }
      this.room.players.push({ userId, name, hand: [] });
      if (!this.room.hostUserId) this.room.hostUserId = userId;
      await this.saveRoom();
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    this.sockets.set(server, { userId, name });

    if (this.room.started) {
      this.broadcastGameState();
    } else {
      this.broadcastLobby();
    }

    server.addEventListener('message', async (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }

      if (msg.type === 'chat') {
        const text = String(msg.text || '').trim().slice(0, 120);
        if (text) this.broadcast({ type: 'chat', name, text });
        return;
      }

      if (msg.type === 'start') {
        if (!this.room.started && this.room.players.length === 4 && this.room.hostUserId === userId) {
          this.startMatch();
        }
        return;
      }

      if (msg.type === 'pass') {
        if (!this.room.started) return;
        const idx = this.room.players.findIndex(p => p.userId === userId);
        if (idx !== this.room.turnIdx) return;
        this.room.logs.unshift(`${name} Pass.`);
        this.room.logs = this.room.logs.slice(0, 8);
        this.room.turnIdx = (this.room.turnIdx + 1) % this.room.players.length;
        this.room.turnDeadline = Date.now() + 15000;
        await this.state.storage.setAlarm(this.room.turnDeadline);
        await this.saveRoom();
        this.broadcastGameState();
        return;
      }

      if (msg.type === 'play') {
        if (!this.room.started) return;
        const idx = this.room.players.findIndex(p => p.userId === userId);
        if (idx !== this.room.turnIdx) return;
        const player = this.room.players[idx];
        const ids = Array.isArray(msg.cardIds) ? msg.cardIds : [];
        const cards = player.hand.filter(c => ids.includes(c.id));
        if (!cards.length) return;
        player.hand = player.hand.filter(c => !ids.includes(c.id));
        this.room.pile.push({ cards });
        this.room.logs.unshift(`${name} buang ${cards.map(c => c.id).join(' ')}`);
        if (!player.hand.length) {
          this.room.started = false;
          this.room.logs.unshift(`🏆 ${name} MENANG!`);
          await this.state.storage.deleteAlarm();
        } else {
          this.room.turnIdx = (this.room.turnIdx + 1) % this.room.players.length;
          this.room.turnDeadline = Date.now() + 15000;
          await this.state.storage.setAlarm(this.room.turnDeadline);
        }
        this.room.logs = this.room.logs.slice(0, 8);
        await this.saveRoom();
        this.broadcastGameState();
      }
    });

    server.addEventListener('close', () => {
      this.sockets.delete(server);
    });

    return new Response(null, { status: 101, webSocket: client });
  }
};
