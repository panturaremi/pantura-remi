import { RANKS, SERIES_RANKS, SUITS, RANK_TIERS, getRankTierInfo } from "./rules.js";

const BUILD_VER = "pantura-remi-2026.12.23-r12";
const OTP_TTL_MS = 10 * 60 * 1000;
const SECURITY_ALERT_COOLDOWN_MS = 5 * 60 * 1000;
const DEFAULT_OTP_FROM = "otp@panturaremi.my.id";
const DEFAULT_SECURITY_FROM = "security@panturaremi.my.id";

function firestoreBase(env) {
  const projectId = env?.FIREBASE_PROJECT_ID || "pantura-remi";
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
}

export class RemRoomDO {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = new Map();
    this.sockets = new Map();
    this.wsMeta = new Map();
    this.rankQueue = new Map();
    this.classicQueues = { 2: new Map(), 3: new Map(), 4: new Map() };
    this.rooms = new Map();
    this.otpStore = new Map();
    this.remoteLogoutTokens = new Map();
    this.securityAlertCooldowns = new Map();
    this.friendRequests = new Map();
    this.friendships = new Map();
    this.locations = new Map();
    this.bans = new Map();
    this.regRate = new Map();
    this.adminCreds = null;
    this.loaded = false;
    this.playersCache = null;
    this.playersCacheAt = 0;
  }

  norm(v) { return String(v || "").trim().toLowerCase(); }
  corsHeaders() { return { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization" }; }
  async sha256(text) { const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)); return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
  invalidatePlayersCache() { this.playersCache = null; this.playersCacheAt = 0; }
  escapeHtml(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  removeFromAllQueues(key) {
    this.rankQueue.delete(key);
    for (const q of Object.values(this.classicQueues)) q.delete(key);
  }

  getActiveBan(userId, username) {
    const now = Date.now();
    for (const [k, b] of Array.from(this.bans.entries())) {
      if (!b.permanent && b.until <= now) { this.bans.delete(k); continue; }
      if ((userId && b.userId === String(userId)) || (username && b.usernameKey === this.norm(username))) return b;
    }
    return null;
  }

  async verifyAdminToken(request) {
    const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return false;
    const tokens = (await this.state.storage.get("adminTokens")) || {};
    if (!tokens[token] || tokens[token] < Date.now()) { delete tokens[token]; await this.state.storage.put("adminTokens", tokens); return false; }
    return true;
  }

  async ensureLoaded() {
    if (this.loaded) return;
    for (const [k, v] of (await this.state.storage.get("sessions")) || []) this.sessions.set(k, v);
    for (const [k, v] of (await this.state.storage.get("rooms")) || []) this.rooms.set(k, v);
    for (const [k, v] of (await this.state.storage.get("otpStore")) || []) this.otpStore.set(k, v);
    for (const [k, v] of (await this.state.storage.get("remoteLogoutTokens")) || []) this.remoteLogoutTokens.set(k, v);
    for (const [k, v] of (await this.state.storage.get("securityAlertCooldowns")) || []) this.securityAlertCooldowns.set(k, v);
    for (const [k, v] of (await this.state.storage.get("friendRequests")) || []) this.friendRequests.set(k, new Map(Object.entries(v || {})));
    for (const [k, v] of (await this.state.storage.get("friendships")) || []) this.friendships.set(k, Array.isArray(v) ? v : []);
    for (const [k, v] of (await this.state.storage.get("locations")) || []) this.locations.set(k, v);
    for (const [k, v] of (await this.state.storage.get("bans")) || []) this.bans.set(k, v);
    for (const [k, v] of (await this.state.storage.get("regRate")) || []) this.regRate.set(k, v);
    let creds = await this.state.storage.get("adminCreds");
    if (!creds) {
      creds = { username: "admin", passHash: await this.sha256("admin:admin") };
      await this.state.storage.put("adminCreds", creds);
    }
    this.adminCreds = creds;
    this.loaded = true;
  }

  async persist() {
    const reqObj = {};
    for (const [k, m] of this.friendRequests.entries()) reqObj[k] = Object.fromEntries(m.entries());
    await this.state.storage.put("sessions", Array.from(this.sessions.entries()));
    await this.state.storage.put("rooms", Array.from(this.rooms.entries()));
    await this
