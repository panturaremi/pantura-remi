// Waktu achievement didapat, dalam WIB (UTC+7).
const WAKTU = 'function waktu(t) { return t ? new Date(t).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }) + " WIB" : "waktu tidak tercatat"; }\n';

// Kartu kelola Bot Pro di bawah panel: tambah, ubah nama dan poin, hapus.
const BOTS = `<script>
(function () {
  var host = el("div", { className: "card" });
  function row(b) {
    var name = inp("Nama bot", b.name), points = inp("Poin rank", b.points, "number");
    var parts = [name, points, btn(b.id ? "Simpan bot" : "Tambah bot", function () { save({ id: b.id, name: name.value, points: points.value }); })];
    if (b.id) parts.push(line("Menang vs pemain: " + b.wins + ", beruntun: " + b.streak + " (terbaik " + b.best + ")"), sure("Hapus bot", function () { save({ id: b.id, remove: true }); }));
    return box(parts);
  }
  function show(bots) { host.replaceChildren.apply(host, [btn("Muat ulang Bot Pro", load, "gray")].concat(bots.map(row), [row({ name: "", points: 3000 })])); }
  async function load() { if (!token) return say("Masuk dulu."); var d = await api("/api/yuki/bots"); if (d.ok) show(d.bots); }
  async function save(body) { var d = await api("/api/yuki/bots", body); if (d.ok) show(d.bots); }
  host.replaceChildren(btn("Kelola Bot Pro", load));
  document.querySelector("main").append(host);
})();
</script>`;

// Panel admin menampilkan menang beruntun tertinggi, bukan winrate.
export function withStreak(html) {
  return html
    .replace("</body></html>", () => BOTS + "</body></html>")
    .replace("function achievementTab() {", () => WAKTU + "function achievementTab() {")
    .replace('(count ? " (" + count + "x)" : "")', '(count ? " (" + count + "x), pertama: " + waktu((d.gangs.at || {})[n[0]]) : "")')
    .replace('box([stat("WR tertinggi vs Geng Cupu", duel.best == null ? "-" : duel.best + "%"), stat("WR sekarang", now)], "row"),',
      'box([stat("Beruntun tertinggi Geng Cupu", Math.max(d.gangs.cupuBest || 0, c.streak, c.done ? 10 : 0)), stat("Beruntun tertinggi Geng Berbakat", Math.max(d.gangs.berbakatBest || 0, d.gangs.berbakatStreak || 0, d.gangs.berbakatDone ? 3 : 0))], "row"),')
    .replace('line("Dihitung dari " + duel.played + " game sejak pencatatan dimulai (WR tertinggi butuh minimal 5 game)."),', '')
    .replace('["trisRem", "Tris REM"], ["ossRem", "Oss REM"]', '["trisRem", "Tris Ace"], ["ossRem", "Oss Ace"]')
    .replace('line("Geng Berbakat: menang " + b.wins + " dari " + b.played)]',
      'line("Geng Berbakat: " + (d.gangs.berbakatDone ? "Tamat 🏅" : (d.gangs.berbakatStreak || 0) + "/3 menang beruntun") + ", menang " + b.wins + " dari " + b.played), line("Tamat Geng Cupu: " + (c.done ? waktu((d.gangs.at || {}).cupu) : "belum")), line("Tamat Geng Berbakat: " + (d.gangs.berbakatDone ? waktu((d.gangs.at || {}).berbakat) : "belum"))]');
}
