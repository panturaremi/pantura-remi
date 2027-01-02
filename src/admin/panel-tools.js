// Tambahan panel admin: tab Store dan catatan kuota di Ringkasan.
const SCRIPT = `var storeBox = null;
function botsTab() {
  var host = box([line("Memuat...")]);
  function form(b) {
    var name = inp("Nama bot", b.name), id = inp("ID bot (1-5 angka)", b.botId, "number"), points = inp("Poin rank", b.points, "number");
    var parts = [line("Nama"), name, line("ID"), id, line("Poin rank"), points,
      btn(b.id ? "Simpan bot" : "Tambah akun Bot Pro", function () { send({ id: b.id, name: name.value, botId: id.value, points: points.value }); })];
    if (b.id) {
      var places = b.places || [0, 0, 0, 0], total = places.reduce(function (x, y) { return x + y; }, 0);
      parts.push(el("b", { textContent: "Achievement" }),
        box([stat("Mengalahkan pemain", (b.beaten || 0) + "x"), stat("Menang #1", b.wins + "x")], "row"),
        box([stat("BOM ke pemain", (b.given || 0) + "x"), stat("Kena BOM", (b.taken || 0) + "x")], "row"),
        line("Beruntun: " + b.streak + " (terbaik " + b.best + ")"),
        el("b", { textContent: "Total pertandingan: " + total }),
        box(places.map(function (n, i) { return stat("Posisi " + (i + 1), n + "x (" + (total ? Math.round(n / total * 100) : 0) + "%)"); }), "row"),
        sure("Hapus bot dan akunnya", function () { send({ id: b.id, remove: true }); }));
    }
    return box(parts);
  }
  function show(bots) {
    var list = bots.map(function (b) { return el("details", { className: "card" }, [el("summary", { textContent: b.name + " #" + (b.botId || "?") + " \u00b7 " + b.points + " poin" }), form(b)]); });
    host.replaceChildren.apply(host, [el("details", { className: "card" }, [el("summary", { textContent: "\u2795 Tambah akun Bot Pro" }), form({ name: "", botId: "", points: 3000 })])].concat(list));
  }
  async function load() { var d = await api("/api/yuki/bots"); if (d.ok) { say(""); show(d.bots); } }
  async function send(body) { var d = await api("/api/yuki/bots", body); if (d.ok) show(d.bots); }
  load();
  return host;
}
function posBox(p) {
  var out = [];
  [["rank", "Rank"], ["classic", "Classic"]].forEach(function (m) {
    var list = (p && p[m[0]]) || [0, 0, 0, 0], total = list.reduce(function (a, b) { return a + b; }, 0);
    out.push(el("b", { textContent: "Posisi akhir " + m[1] }));
    out.push(el("div", { textContent: list.map(function (n, i) { return "#" + (i + 1) + ": " + n + "x (" + (total ? Math.round(n / total * 100) : 0) + "%)"; }).join(" · ") }));
  });
  return box(out);
}
function storeFrame() {
  if (storeBox) return storeBox;
  storeBox = el("iframe", { src: "/store/", title: "Store" });
  storeBox.style.cssText = "width:100%;height:80vh;border:0;border-radius:14px";
  storeBox.onload = function () {
    var page = storeBox.contentWindow, send = page.fetch.bind(page);
    // Halaman store memakai sesi admin panel ini, jadi tidak perlu login lagi.
    page.fetch = function (path, init) { init = init || {}; init.headers = Object.assign({}, init.headers, { Authorization: "Bearer " + token }); return send(path, init); };
    page.load();
  };
  return storeBox;
}
function usageBox() {
  var out = box([el("b", { textContent: "Pemakaian kuota" }), el("div", { textContent: "Memuat..." })]);
  api("/api/yuki/usage").then(function (d) {
    if (!d.ok) return;
    say("");
    var today = d.days[0] || { requests: 0, reads: 0, writes: 0 };
    var line = function (text) { return el("div", { textContent: text }); };
    var sb = d.supabase;
    var rows = [el("b", { textContent: "Pemakaian kuota (perkiraan dari server)" }),
      line("Hari ini: " + today.requests + " / 100.000 request Cloudflare"),
      line("Firebase: " + today.reads + " / 50.000 read, " + today.writes + " / 20.000 write"),
      line(!sb.ready ? "Supabase belum disambungkan (secret SUPABASE_URL dan SUPABASE_KEY)." : sb.error ? "Supabase: " + sb.error : "Database Supabase: " + (sb.dbBytes ? (sb.dbBytes / 1048576).toFixed(1) + " / 500 MB" : "menunggu sinkron")),
      line("Egress Supabase: lihat di dashboard Supabase, menu Usage."),
      el("b", { textContent: "Log harian (30 hari)" })];
    d.days.forEach(function (x) { rows.push(line(x.day + " · " + x.requests + " request · " + x.reads + " read · " + x.writes + " write")); });
    out.replaceChildren.apply(out, rows);
  });
  return out;
}
`;

export function withTools(html) {
  return html
    // Kartu Bot Pro di bawah panel dipindah menjadi tab sendiri.
    .replace(/<script>\s*\(function \(\) \{\s*var host[\s\S]*?<\/script>/, "")
    .replace("function draw() {", () => SCRIPT + "function draw() {")
    .replace('box([stat("Beruntun tertinggi Geng Cupu"', 'posBox(d.positions), box([stat("Beruntun tertinggi Geng Cupu"')
    .replace('["shop", "Katalog"]', '["shop", "Store"]')
    .replace('["admin", "Admin"]]', '["bots", "Bot Pro"], ["admin", "Admin"]]')
    .replace('if (tab === "admin") {', 'if (tab === "bots") body.append(botsTab());\n  if (tab === "admin") {')
    .replace('btn("Segarkan", load));', 'btn("Segarkan", load), usageBox());')
    .replace('if (tab === "shop") body.append.apply(body, data.items.map(item).concat([item({ id: "", name: "", price: "", type: "" })]));', 'if (tab === "shop") body.append(storeFrame());');
}
