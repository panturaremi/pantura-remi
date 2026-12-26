// @ts-nocheck
// Wasit cadangan Pantura Remi: satu room 4 pemain, aturan dasar. Aksi: create, join, bots, state, play, pass.
import { createClient } from "npm:@supabase/supabase-js@2";

const RANKS = ["3","4","5","6","7","8","9","10","J","Q","K","A","2"];
const SERIES = ["2","3","4","5","6","7","8","9","10","J","Q","K","A"];
const SUITS = ["♦","♣","♥","♠"];
const URL_ = Deno.env.get("SUPABASE_URL"), KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const db = createClient(URL_, KEY);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const rand = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const isBomb = (c) => c.type === "FOUR" || (c.type === "STRAIGHT_FLUSH" && c.len >= 5);

function classify(cards) {
  const s = [...cards].sort((a, b) => a.power - b.power), n = s.length;
  if (n === 1) return { type: "SINGLE", len: 1, top: s[0].power, suit: s[0].suit, rank: s[0].rank, cards: s };
  const count = {};
  for (const c of s) count[c.rank] = (count[c.rank] || 0) + 1;
  const ranks = Object.keys(count);
  if ((n === 3 || n === 4) && ranks.length === 1) return { type: n === 3 ? "TRIPLE" : "FOUR", len: n, top: s[n - 1].power, rank: ranks[0], cards: s };
  if (n === 5 && ranks.length === 2) {
    const t = ranks.find((r) => count[r] === 3), p = ranks.find((r) => count[r] === 2);
    if (t && p && RANKS.indexOf(t) > RANKS.indexOf(p)) return { type: "FULL_HOUSE", len: 5, top: Math.max(...s.filter((c) => c.rank === t).map((c) => c.power)), rank: t, cards: s };
  }
  if (n < 3) return null;
  const q = [...cards].sort((a, b) => SERIES.indexOf(a.rank) - SERIES.indexOf(b.rank));
  if (!q.every((c, i) => !i || SERIES.indexOf(c.rank) === SERIES.indexOf(q[i - 1].rank) + 1)) return null;
  const high = q[n - 1];
  return { type: q.every((c) => c.suit === q[0].suit) ? "STRAIGHT_FLUSH" : "STRAIGHT", len: n, top: SERIES.indexOf(high.rank) * 4 + SUITS.indexOf(high.suit), cards: q };
}

function canBeat(c, last, g, seat) {
  if (g.free === seat) return true;
  if (g.rem !== null) return g.rem === seat ? isBomb(c) || ["SINGLE","TRIPLE","FULL_HOUSE","STRAIGHT"].includes(c.type) : isBomb(c);
  if (!last) return true;
  if (last.type === "SINGLE" && last.rank === "2") return (c.type === "SINGLE" && c.rank === "2" && c.top > last.top) || isBomb(c);
  if (c.type === "SINGLE" && last.type === "SINGLE") return c.top > last.top && (c.rank === "2" || c.suit === last.suit);
  // Seri biasa dilawan seri flush hanya kalau lebih tua (angka, lalu kembang).
  if (last.type === "STRAIGHT") return (c.type === "STRAIGHT_FLUSH" && c.len >= last.len && c.top > last.top) || (c.type === "STRAIGHT" && c.len === last.len && c.top > last.top);
  return c.type === last.type && c.len === last.len && c.top > last.top;
}

function deal(g) {
  const deck = RANKS.flatMap((rank, r) => SUITS.map((suit, s) => ({ id: rank + suit, rank, suit, power: r * 4 + s })));
  for (let i = deck.length - 1; i > 0; i--) { const j = rand(i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  g.hands = [0,1,2,3].map((i) => deck.slice(i * 13, i * 13 + 13).sort((a, b) => a.power - b.power));
  g.turn = g.hands.findIndex((h) => h.some((c) => c.id === "3♦"));
  Object.assign(g, { three: true, last: null, leader: null, passes: 0, rem: null, free: null, winner: null, log: [], deadline: Date.now() + 30000 });
}

function nextTurn(g, ms = 15000) { g.turn = (g.turn + 1) % 4; g.deadline = Date.now() + ms; }

function play(g, seat, ids) {
  const cards = g.hands[seat].filter((c) => ids.includes(c.id));
  if (!cards.length || cards.length !== ids.length) return "Kartu tidak ada di tangan.";
  const combo = classify(cards);
  if (!combo) return "Kombinasi tidak sah!";
  if (g.three && !ids.includes("3♦")) return "Ronde pertama harus menyertakan 3♦!";
  if (!canBeat(combo, g.last, g, seat)) return "Tidak bisa mengalahkan kartu di meja!";
  const discard = g.free === seat && cards.length === 1 && cards[0].rank === "2";
  g.hands[seat] = g.hands[seat].filter((c) => !ids.includes(c.id));
  record(g, seat, cards);
  g.three = false; g.free = null;
  if (!discard) {
    if (g.rem === seat) g.rem = null;
    else if (g.rem !== null && isBomb(combo)) g.winner = seat;
  }
  if (!g.hands[seat].length) g.winner = seat;
  const rem = !discard && combo.type === "SINGLE" && combo.rank === "2";
  if (rem) g.rem = seat;
  g.last = discard ? { type: "SINGLE", len: 1, top: -1, suit: cards[0].suit, rank: "3", cards } : combo;
  g.leader = seat; g.passes = 0; nextTurn(g, rem ? 10000 : 15000);
}

function pass(g) {
  if (!g.last || g.three) return "Belum boleh lewat.";
  record(g, g.turn, []);
  if (++g.passes < 3) return nextTurn(g, g.rem !== null ? 10000 : 15000);
  g.turn = g.leader; g.free = g.leader; g.last = null; g.leader = null; g.passes = 0; g.deadline = Date.now() + 25000;
  if (g.rem !== g.turn) g.rem = null;
}

// Semua kombinasi yang mungkin dari satu tangan (cukup untuk bot sederhana).
function combos(hand) {
  const by = {};
  for (const c of hand) (by[c.rank] ||= []).push(c);
  const out = hand.map((c) => [c]);
  for (const g of Object.values(by)) {
    if (g.length < 3) continue;
    out.push(g.slice(0, 3));
    if (g.length === 4) out.push(g);
    for (const p of Object.values(by)) if (p !== g && p.length >= 2) out.push([...g.slice(0, 3), ...p.slice(0, 2)]);
  }
  for (let i = 0; i < 13; i++) for (let len = 3; i + len <= 13; len++) {
    const run = SERIES.slice(i, i + len);
    if (!run.every((r) => by[r])) break;
    out.push(run.map((r) => by[r][0]));
    for (const first of by[run[0]]) {
      const flush = run.map((r) => by[r].find((c) => c.suit === first.suit));
      if (flush.every(Boolean)) out.push(flush);
    }
  }
  return out.map((cards) => ({ cards, combo: classify(cards) })).filter((o) => o.combo);
}

// Bot: keluarkan yang paling murah; saat memimpin, utamakan kombinasi panjang.
function botTurn(g) {
  const seat = g.turn;
  const cost = (o) => o.cards.reduce((n, c) => n + c.power + (c.rank === "2" ? 40 : 0), 0) / o.cards.length - (g.last ? 0 : o.cards.length * 12);
  const options = combos(g.hands[seat]).filter((o) => (!g.three || o.cards.some((c) => c.id === "3♦")) && canBeat(o.combo, g.last, g, seat)).sort((a, b) => cost(a) - cost(b));
  if (options.length) play(g, seat, options[0].cards.map((c) => c.id));
  else pass(g);
}

function runBots(g) {
  let moved = false;
  for (let i = 0; i < 200 && g.hands && g.winner === null && g.players[g.turn].bot; i++) { botTurn(g); moved = true; }
  return moved;
}

function record(g, seat, cards) {
  g.log = [...(g.log || []), { seat, cards: cards.map((c) => c.id) }].slice(-8);
}

// Waktu habis diproses saat ada permintaan berikutnya.
function timeout(g) {
  if (!g.hands || g.winner !== null || Date.now() < g.deadline) return false;
  if (g.last && !g.three && g.rem !== g.turn) pass(g);
  else play(g, g.turn, [(g.three ? g.hands[g.turn].find((c) => c.id === "3♦") : g.hands[g.turn][0]).id]);
  return true;
}

// Setiap pemain hanya menerima kartunya sendiri.
function view(g, seat) {
  const { players, hands, ...rest } = g;
  return { ...rest, seat, players: players.map((p, i) => ({ name: p.name, cards: hands?.[i].length || 0 })), myHand: hands?.[seat] || [] };
}

const notify = (code, v) => fetch(`${URL_}/realtime/v1/api/broadcast`, {
  method: "POST", headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
  body: JSON.stringify({ messages: [{ topic: `room:${code}`, event: "changed", payload: { v } }] }),
}).catch(() => {});

const reply = (body, status = 200) => Response.json(body, { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const b = await req.json().catch(() => ({}));
  const name = String(b.name || "").trim().slice(0, 16);
  if (b.action === "create") {
    if (name.length < 3) return reply({ error: "Nama minimal 3 huruf." }, 400);
    const code = Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[rand(32)]).join("");
    const token = crypto.randomUUID();
    const { error } = await db.from("remi_rooms").insert({ code, state: { players: [{ name, token }] } });
    return error ? reply({ error: "Gagal membuat room." }, 500) : reply({ code, token });
  }
  const code = String(b.code || "").toUpperCase();
  // Coba lagi kalau pemain lain menyimpan di saat yang sama.
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: row } = await db.from("remi_rooms").select("version,state").eq("code", code).maybeSingle();
    if (!row) return reply({ error: "Room tidak ditemukan." }, 404);
    const g = row.state;
    let seat = g.players.findIndex((p) => typeof b.token === "string" && p.token === b.token), error, token, changed = timeout(g);
    if (b.action === "join") {
      if (name.length < 3 || g.players.length >= 4) return reply({ error: "Nama terlalu pendek atau room penuh." }, 400);
      token = crypto.randomUUID(); seat = g.players.push({ name, token }) - 1; changed = true;
      if (g.players.length === 4) deal(g);
    } else if (seat < 0) return reply({ error: "Bukan pemain room ini." }, 403);
    else if (b.action === "bots") {
      if (seat !== 0 || g.hands) error = "Hanya pembuat room, sebelum kartu dibagikan.";
      else {
        while (g.players.length < 4) g.players.push({ name: `Bot ${g.players.length}`, bot: true });
        deal(g); changed = true;
      }
    }
    else if (b.action === "play" || b.action === "pass") {
      if (!g.hands || g.winner !== null || g.turn !== seat) error = "Bukan giliran Anda.";
      else error = b.action === "play" ? play(g, seat, Array.isArray(b.cards) ? b.cards : []) : pass(g);
      if (!error) changed = true;
    }
    if (runBots(g)) changed = true;
    if (changed) {
      const { data: saved } = await db.from("remi_rooms").update({ state: g, version: row.version + 1, updated_at: new Date().toISOString() })
        .eq("code", code).eq("version", row.version).select("code");
      if (!saved?.length) continue;
      await notify(code, row.version + 1);
    }
    return reply({ ...view(g, seat), token, code, error });
  }
  return reply({ error: "Server sibuk, coba lagi." }, 409);
});
