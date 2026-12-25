// Checkpoint di Supabase, antarmukanya sama dengan store.js. Kunci rahasia hanya ada di server.
export function createSupabaseStore({ url, key, fetcher = (...a) => fetch(...a) }) {
  const headers = { apikey: key, "Content-Type": "application/json", ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) };
  async function call(path, { method = "GET", body, prefer } = {}) {
    const res = await fetcher(`${url.replace(/\/+$/, "")}/rest/v1/${path}`, { method, headers: prefer ? { ...headers, Prefer: prefer } : headers, body: body && JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`Supabase ${res.status}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
  const rpc = (name, body) => call(`rpc/${name}`, { method: "POST", body });
  const toRow = (r) => r && { matchId: r.match_id, roomId: r.room_id, owner: r.owner_server, epoch: r.epoch, version: Number(r.version), state: r.state, createdAt: r.created_at };
  const find = async (column, value) => toRow((await call(`active_matches?${column}=eq.${encodeURIComponent(value)}&limit=1`))[0]);

  return {
    ping: () => call("active_matches?select=match_id&limit=1"),
    async create({ matchId, roomId, owner, state }) {
      await call(`active_matches?room_id=eq.${encodeURIComponent(roomId)}`, { method: "DELETE" });
      await call("active_matches", { method: "POST", body: { match_id: matchId, room_id: roomId, mode: state.mode, player_uids: state.players.filter((p) => !p.bot).map((p) => p.id), state, owner_server: owner } });
    },
    load: async (roomId) => (await find("room_id", roomId)) || null,
    claim: async (matchId, server) => toRow((await rpc("claim_match", { p_match: matchId, p_server: server }))[0]) || null,
    save: (matchId, epoch, version, state) => rpc("save_checkpoint", { p_match: matchId, p_epoch: epoch, p_version: version, p_state: state }),
    renew: (matchId, epoch) => rpc("renew_lease", { p_match: matchId, p_epoch: epoch }),
    async finish(matchId, { mode, summary, reason }) {
      const row = await find("match_id", matchId);
      if (!row) return;
      const players = summary.map((s) => {
        const p = row.state.players.find((x) => x.id === s.id);
        return { uid: s.id, name: p?.name, is_bot: !!p?.bot, place: s.place ?? null, cards_left: s.cardsLeft, bombed: !!s.bombed };
      });
      await call("match_logs?on_conflict=match_id", { method: "POST", prefer: "resolution=ignore-duplicates", body: { match_id: matchId, mode, players, winner_uid: summary.find((s) => s.win)?.id ?? null, end_reason: reason, started_at: row.createdAt } });
      await call(`active_matches?match_id=eq.${encodeURIComponent(matchId)}`, { method: "DELETE" });
    },
  };
}
