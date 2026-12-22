const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');

const app = express();
app.use(cors({ origin: ['https://panturaremi.my.id', 'https://www.panturaremi.my.id'] }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: ['https://panturaremi.my.id', 'https://www.panturaremi.my.id'] }
});

const rooms = new Map();
let rankQueue = [];
const SUITS = ['♦', '♣', '♥', '♠'];
const RANKS = ['3','4','5','6','7','8','9','10','J','Q','K','A','2'];

function makeDeck() {
  const d = [];
  SUITS.forEach((suit, s) => RANKS.forEach((rank, r) => d.push({ id: rank + suit, rank, suit, s, r })));
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

function broadcastState(room) {
  const turn = room.players[room.turnIdx];
  room.players.forEach(p => {
    if (!p.socketId) return;
    io.to(p.socketId).emit('gameState', {
      roomCode: room.code,
      myUserId: p.userId,
      myHand: p.hand,
      turnUserId: turn?.userId,
      turnName: turn?.name,
      tablePile: room.pile,
      logs: room.logs,
      playersInfo: room.players.map(pl => ({ userId: pl.userId, name: pl.name, cardCount: pl.hand.length, isTurn: turn?.userId === pl.userId }))
    });
  });
}

function startRoom(room) {
  const deck = makeDeck();
  room.players.forEach((p, i) => { p.hand = deck.slice(i * 13, (i + 1) * 13); });
  room.started = true;
  room.turnIdx = Math.max(0, room.players.findIndex(p => p.hand.some(c => c.id === '3♦')));
  room.pile = [];
  room.logs = ['Ronde dimulai.'];
  broadcastState(room);
}

io.on('connection', (socket) => {
  socket.on('authSession', p => {
    socket.data.userId = String(p?.userId || socket.id);
    socket.data.name = String(p?.username || 'Pemain').slice(0, 14);
  });

  socket.on('createCustomRoom', () => {
    const code = Math.random().toString(36).substring(2, 6).toUpperCase();
    const room = { code, hostUserId: socket.data.userId, started: false, players: [{ socketId: socket.id, userId: socket.data.userId, name: socket.data.name, hand: [] }], pile: [], logs: [], turnIdx: 0 };
    rooms.set(code, room);
    socket.data.roomCode = code;
    socket.join(code);
    io.to(code).emit('lobbyUpdate', { roomCode: code, hostUserId: room.hostUserId, players: room.players });
  });

  socket.on('joinCustomRoom', raw => {
    const code = String(raw || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room || room.started || room.players.length >= 4) return socket.emit('errorMsg', 'Room tidak tersedia.');
    room.players.push({ socketId: socket.id, userId: socket.data.userId, name: socket.data.name, hand: [] });
    socket.data.roomCode = code;
    socket.join(code);
    io.to(code).emit('lobbyUpdate', { roomCode: code, hostUserId: room.hostUserId, players: room.players });
  });

  socket.on('joinRankQueue', () => {
    rankQueue = rankQueue.filter(x => x.userId !== socket.data.userId);
    rankQueue.push({ socketId: socket.id, userId: socket.data.userId, name: socket.data.name });
    if (rankQueue.length >= 4) {
      const group = rankQueue.splice(0, 4);
      const code = 'RNK-' + Math.random().toString(36).substring(2, 5).toUpperCase();
      const room = { code, hostUserId: group[0].userId, started: false, players: group.map(g => ({ ...g, hand: [] })), pile: [], logs: [], turnIdx: 0 };
      rooms.set(code, room);
      group.forEach(g => { const s = io.sockets.sockets.get(g.socketId); if (s) { s.data.roomCode = code; s.join(code); } });
      startRoom(room);
    }
  });

  socket.on('requestStartRoom', () => {
    const room = rooms.get(socket.data.roomCode);
    if (room && !room.started && room.players.length === 4 && room.hostUserId === socket.data.userId) startRoom(room);
  });

  socket.on('playCards', ids => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.started) return;
    const idx = room.players.findIndex(p => p.socketId === socket.id);
    if (idx !== room.turnIdx) return socket.emit('errorMsg', 'Belum giliranmu.');
    const player = room.players[idx];
    const cards = player.hand.filter(c => ids.includes(c.id));
    if (!cards.length) return;
    player.hand = player.hand.filter(c => !ids.includes(c.id));
    room.pile.push({ cards });
    room.logs.unshift(`${player.name} buang ${cards.map(c => c.id).join(' ')}`);
    if (!player.hand.length) { room.started = false; room.logs.unshift(`🏆 ${player.name} MENANG!`); }
    room.turnIdx = (room.turnIdx + 1) % room.players.length;
    broadcastState(room);
  });

  socket.on('passTurn', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.started) return;
    const idx = room.players.findIndex(p => p.socketId === socket.id);
    if (idx !== room.turnIdx) return;
    room.logs.unshift(`${room.players[idx].name} Pass.`);
    room.turnIdx = (room.turnIdx + 1) % room.players.length;
    broadcastState(room);
  });

  socket.on('roomChat', text => {
    const code = socket.data.roomCode;
    if (code && rooms.has(code)) io.to(code).emit('roomChat', { name: socket.data.name, text: String(text).slice(0, 120) });
  });

  socket.on('surrenderAndLeave', () => {
    const code = socket.data.roomCode;
    if (!code || !rooms.has(code)) return;
    const room = rooms.get(code);
    room.players = room.players.filter(p => p.socketId !== socket.id);
    socket.leave(code);
    socket.data.roomCode = null;
    if (!room.players.length) rooms.delete(code);
  });

  socket.on('disconnect', () => {
    rankQueue = rankQueue.filter(x => x.socketId !== socket.id);
    const code = socket.data.roomCode;
    if (!code || !rooms.has(code)) return;
    const room = rooms.get(code);
    room.players = room.players.filter(p => p.socketId !== socket.id);
    if (!room.players.length) rooms.delete(code);
  });
});

server.listen(process.env.PORT || 3000, '0.0.0.0', () => console.log('WS server aktif'));
