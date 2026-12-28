// Server cadangan: menjalankan worker.js dan Durable Object yang SAMA di Node, lewat tiruan kecil API Cloudflare.
import http from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { WebSocketServer } from "ws";

const root = path.resolve(import.meta.dirname, "../..");
const DATA = process.env.DATA_FILE || path.join(root, "backup-data.json");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".css": "text/css", ".json": "application/json", ".txt": "text/plain", ".xml": "application/xml" };

// Cloudflare mengizinkan Response 101 berisi WebSocket; Node tidak.
const NodeResponse = globalThis.Response;
globalThis.Response = class extends NodeResponse {
  constructor(body, init = {}) {
    super(init.status === 101 ? null : body, init.status === 101 ? { ...init, status: 200 } : init);
    if (init.status === 101) this.webSocket = init.webSocket;
  }
};

// Ujung server dari pasangan WebSocket; disambungkan ke soket asli setelah upgrade.
class Socket {
  listeners = { message: [], close: [], error: [] };
  queue = [];
  real = null;
  accept() {}
  addEventListener(type, fn) { this.listeners[type]?.push(fn); }
  send(data) { this.real ? this.real.send(data) : this.queue.push(data); }
  close(code, reason) { this.real?.close(code, reason); }
  get readyState() { return this.real ? this.real.readyState : 1; }
  emit(type, event) { for (const fn of this.listeners[type]) Promise.resolve(fn(event)).catch((e) => console.error(type, e)); }
  attach(real) {
    this.real = real;
    real.on("message", (data) => this.emit("message", { type: "message", data: data.toString() }));
    real.on("close", (code) => this.emit("close", { type: "close", code }));
    real.on("error", (error) => this.emit("error", { type: "error", error }));
    for (const data of this.queue.splice(0)) real.send(data);
  }
}
globalThis.WebSocketPair = class { constructor() { this[0] = new Socket(); this[1] = this[0]; } };

// Penyimpanan Durable Object dalam satu file. Di hosting gratis file ini bisa hilang saat restart.
let saved = {};
try { saved = JSON.parse(await readFile(DATA, "utf8")); } catch {}
let writing = null, alarmAt = null, alarmTimer = null, room = null;
const flush = () => (writing ||= new Promise((done) => setTimeout(async () => {
  writing = null;
  await writeFile(DATA, JSON.stringify(saved)).catch((e) => console.error("simpan", e));
  done();
}, 500)));
const copy = (v) => (v === undefined ? v : structuredClone(v));
const storage = {
  async get(key) { return Array.isArray(key) ? new Map(key.filter((k) => k in saved).map((k) => [k, copy(saved[k])])) : copy(saved[key]); },
  async put(key, value) { Object.assign(saved, typeof key === "string" ? { [key]: copy(value) } : copy(key)); flush(); },
  async delete(key) { for (const k of [key].flat()) delete saved[k]; flush(); return true; },
  async list({ prefix = "" } = {}) { return new Map(Object.keys(saved).filter((k) => k.startsWith(prefix)).map((k) => [k, copy(saved[k])])); },
  async getAlarm() { return alarmAt; },
  async deleteAlarm() { clearTimeout(alarmTimer); alarmAt = null; },
  async setAlarm(time) {
    clearTimeout(alarmTimer);
    alarmAt = Number(time);
    alarmTimer = setTimeout(() => { alarmAt = null; Promise.resolve(room.alarm?.()).catch((e) => console.error("alarm", e)); }, Math.max(0, alarmAt - Date.now()));
  },
};

export async function start(worker, RoomClass, port) {
  let ready = Promise.resolve();
  const state = { storage, blockConcurrencyWhile: (fn) => (ready = fn()), waitUntil: (p) => p.catch?.((e) => console.error(e)) };
  const env = { ...process.env };
  env.ASSETS = {
    async fetch(request) {
      let file = decodeURIComponent(new URL(request.url).pathname);
      if (file.endsWith("/")) file += "index.html";
      const full = path.join(root, "public", path.normalize(file));
      try { return new Response(await readFile(full), { headers: { "Content-Type": TYPES[path.extname(full)] || "application/octet-stream" } }); }
      catch { return new Response("Not Found", { status: 404 }); }
    },
  };
  room = new RoomClass(state, env);
  await ready;
  env.REM_ROOMS = { idFromName: (name) => name, get: () => ({ fetch: (input, init) => room.fetch(input instanceof Request && !init ? input : new Request(input, init)) }) };

  const toRequest = (req, body) => {
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) headers.set(key, [value].flat().join(", "));
    headers.set("CF-Connecting-IP", String(req.headers["x-forwarded-for"] || req.socket.remoteAddress).split(",")[0].trim());
    return new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, body: body?.length ? body : undefined });
  };
  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) { if ((size += chunk.length) > 1e6) return res.writeHead(413).end(); chunks.push(chunk); }
      const out = await worker.fetch(toRequest(req, Buffer.concat(chunks)), env, state);
      res.writeHead(out.status, Object.fromEntries(out.headers));
      res.end(Buffer.from(await out.arrayBuffer()));
    } catch (e) { console.error(e); res.writeHead(500).end("error"); }
  });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on("upgrade", async (req, socket, head) => {
    try {
      const out = await worker.fetch(toRequest(req), env, state);
      if (!out.webSocket) return socket.destroy();
      sockets.handleUpgrade(req, socket, head, (ws) => out.webSocket.attach(ws));
    } catch (e) { console.error(e); socket.destroy(); }
  });
  await new Promise((done) => server.listen(port, done));
  return server;
}

if (process.argv[1] === import.meta.filename) {
  const { default: worker, RemRoomDO } = await import("../../worker.js");
  await start(worker, RemRoomDO, Number(process.env.PORT) || 8080);
  console.log("server cadangan siap");
}
