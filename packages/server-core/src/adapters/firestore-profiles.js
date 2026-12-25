// Profil pemain versi baru di Firestore. Token service account ditambahkan oleh firestore-auth.js.
export function createProfiles({ projectId, fetcher = (...a) => fetch(...a) }) {
  const root = `projects/${projectId}/databases/(default)/documents`;
  const int = (n) => ({ integerValue: String(n) });
  // false = syarat "belum ada" tidak terpenuhi (sudah pernah ditulis).
  async function commit(writes) {
    const res = await fetcher(`https://firestore.googleapis.com/v1/${root}:commit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ writes }) });
    if (res.ok) return true;
    const text = await res.text();
    if (res.status === 409 || text.includes("ALREADY_EXISTS")) return false;
    throw new Error(`Firestore ${res.status}: ${text.slice(0, 200)}`);
  }
  const create = (path, fields) => ({ update: { name: `${root}/${path}`, fields }, currentDocument: { exists: false } });
  // Tambah lalu batasi, dalam satu operasi.
  const add = (fieldPath, n, max) => [
    { fieldPath, increment: int(n) },
    { fieldPath, maximum: int(0) },
    ...(max ? [{ fieldPath, minimum: int(max) }] : []),
  ];

  const ensure = (uid, name) => commit([create(`users_v2/${uid}`, { name: { stringValue: name }, coins: int(250), credit: int(100), rankPoints: int(0), wins: int(0), losses: int(0), bombed: int(0) })]);

  // Aman dipanggil ulang: dokumen rewards membuat satu pertandingan hanya dihitung sekali.
  async function apply(matchId, summary, invalid = false) {
    for (const s of summary) {
      if (s.id.startsWith("bot-")) continue;
      await ensure(s.id, "Pemain");
      await commit([
        create(`rewards/${matchId}_${s.id}`, { uid: { stringValue: s.id }, matchId: { stringValue: matchId } }),
        { transform: { document: `${root}/users_v2/${s.id}`, fieldTransforms: [
          ...add("coins", invalid ? 0 : s.win ? 50 : 10),
          ...add("credit", s.creditDelta || 0, 100),
          ...add("rankPoints", s.rankDelta || 0),
          ...add("wins", !invalid && s.win ? 1 : 0),
          ...add("losses", !invalid && !s.win ? 1 : 0),
          ...add("bombed", s.bombed ? 1 : 0),
        ] } },
      ]);
    }
  }
  return { ensure, apply };
}
