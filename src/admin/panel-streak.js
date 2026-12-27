// Panel admin menampilkan menang beruntun tertinggi, bukan winrate.
export function withStreak(html) {
  return html
    .replace('box([stat("WR tertinggi vs Geng Cupu", duel.best == null ? "-" : duel.best + "%"), stat("WR sekarang", now)], "row"),',
      'box([stat("Beruntun tertinggi Geng Cupu", Math.max(d.gangs.cupuBest || 0, c.streak, c.done ? 10 : 0)), stat("Beruntun tertinggi Geng Berbakat", Math.max(d.gangs.berbakatBest || 0, d.gangs.berbakatStreak || 0, d.gangs.berbakatDone ? 3 : 0))], "row"),')
    .replace('line("Dihitung dari " + duel.played + " game sejak pencatatan dimulai (WR tertinggi butuh minimal 5 game)."),', '')
    .replace('["trisRem", "Tris REM"], ["ossRem", "Oss REM"]', '["trisRem", "Tris Ace"], ["ossRem", "Oss Ace"]')
    .replace('line("Geng Berbakat: menang " + b.wins + " dari " + b.played)]',
      'line("Geng Berbakat: " + (d.gangs.berbakatDone ? "Tamat 🏅" : (d.gangs.berbakatStreak || 0) + "/3 menang beruntun") + ", menang " + b.wins + " dari " + b.played)]');
}
