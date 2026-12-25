// Penyimpanan checkpoint dengan fencing, sama perilakunya dengan fungsi SQL Supabase.
// "kv" cukup punya get/put/delete async (Map untuk tes, storage Durable Object di Cloudflare).
const LEASE = 15000;
export function createStore(kv, clock = Date.now) {
  const read = async (key) => structuredClone(await kv.get(key));
  const write = (key, value) => kv.put(key, structuredClone(value));
  const update = async (matchId, ok, change) => {
    const row = await read(matchId);
    if (!row || !ok(row)) return null;
    Object.assign(row, change(row), { leaseUntil: clock() + LEASE });
    await write(matchId, row);
    return row;
  };
  return {
    async create(row) { await write(row.matchId, { ...row, leaseUntil: clock() + LEASE }); await write("room:" + row.roomId, row.matchId); },
    async load(roomId) { const id = await read("room:" + roomId); return id ? (await read(id)) || null : null; },
    claim: (matchId, server) => update(matchId, (r) => r.owner === server || r.leaseUntil < clock(), (r) => ({ owner: server, epoch: r.epoch + 1 })),
    save: async (matchId, epoch, version, state) => !!(await update(matchId, (r) => r.epoch === epoch && r.version === version - 1, () => ({ version, state }))),
    renew: async (matchId, epoch) => !!(await update(matchId, (r) => r.epoch === epoch, () => ({}))),
    async finish(matchId, log) { const row = await read(matchId); if (!row) return; await write("log:" + matchId, log); await kv.delete(matchId); await kv.delete("room:" + row.roomId); },
  };
}
