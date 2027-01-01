// Aturan matchmaking Rank (murni: tanpa jaringan dan timer).
export const TIER_MIN = [0, 100, 200, 300, 700, 1000, 1400, 1900, 2500]; // Beginner .. Ace Remi
export const SAME_TIER_MS = 10_000;
export const MAX_WAIT_MS = 20_000;
export const SEATS = 4;

export const tierOf = (points) => TIER_MIN.reduce((tier, min, i) => (points >= min ? i : tier), 0);
// 0 Pemula (Beginner), 1 Jago (Triwajik..Tenwaru), 2 Puncak (Jack Remi..Ace Remi).
export const zoneOf = (tier) => (tier === 0 ? 0 : tier <= 4 ? 1 : 2);
export const botSource = (tier) => (tier <= 3 ? "berbakat" : ["adaptasi", "profesor", "cheater", "hacker", "boundless"][tier - 4]);

// entries: [{ key, points, joinedAt }]. Tiap pemain paling banyak masuk satu pertandingan.
export function findMatches(entries, now) {
  const matches = [];
  for (const zone of [0, 1, 2]) {
    let waiting = entries.filter((e) => zoneOf(tierOf(e.points)) === zone).sort((a, b) => a.joinedAt - b.joinedAt);
    const take = (players) => {
      const lowest = Math.min(...players.map((p) => tierOf(p.points)));
      matches.push({ players, bots: SEATS - players.length, tier: lowest, source: botSource(lowest) });
      waiting = waiting.filter((e) => !players.includes(e));
    };
    // Empat orang satu tier: langsung mulai.
    for (let tier = 0; tier < TIER_MIN.length; tier++) {
      let same = waiting.filter((e) => tierOf(e.points) === tier);
      for (; same.length >= SEATS; same = same.slice(SEATS)) take(same.slice(0, SEATS));
    }
    // Sudah menunggu 10 detik: boleh beda tier dalam zona. Sudah 20 detik: sisa kursi diisi bot.
    while (waiting.length) {
      const waited = now - waiting[0].joinedAt;
      if (waited >= MAX_WAIT_MS || (waited >= SAME_TIER_MS && waiting.length >= SEATS)) take(waiting.slice(0, SEATS));
      else break;
    }
  }
  return matches;
}

// Waktu berikutnya antrean perlu diperiksa lagi (null kalau kosong).
export function nextCheck(entries, now) {
  const times = entries.flatMap((e) => [e.joinedAt + SAME_TIER_MS, e.joinedAt + MAX_WAIT_MS]).filter((t) => t > now);
  return times.length ? Math.min(...times) : null;
}
