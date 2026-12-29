// Tambahan panel admin: tab Store dan catatan kuota di Ringkasan.
const SCRIPT = `var storeBox = null;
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
    .replace("function draw() {", () => SCRIPT + "function draw() {")
    .replace('box([stat("Beruntun tertinggi Geng Cupu"', 'posBox(d.positions), box([stat("Beruntun tertinggi Geng Cupu"')
    .replace('["shop", "Katalog"]', '["shop", "Store"]')
    .replace('btn("Segarkan", load));', 'btn("Segarkan", load), usageBox());')
    .replace('if (tab === "shop") body.append.apply(body, data.items.map(item).concat([item({ id: "", name: "", price: "", type: "" })]));', 'if (tab === "shop") body.append(storeFrame());');
}
