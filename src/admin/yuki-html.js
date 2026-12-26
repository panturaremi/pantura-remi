export const YUKI_HTML = `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Yuki Admin</title>
<style>
body{font-family:system-ui,sans-serif;background:#0b1220;color:#e5e7eb;margin:0;padding:14px}
main{max-width:720px;margin:auto;display:grid;gap:12px}
h1{color:#ffd21a;margin:0;text-align:center}
.card{background:#111c31;border:1px solid #26364f;border-radius:16px;padding:14px;display:grid;gap:8px}
input,select,button{min-height:42px;border-radius:10px;border:1px solid #334155;background:#060d1c;color:#fff;padding:0 12px;box-sizing:border-box;width:100%}
button{background:#eab308;color:#111;font-weight:700;border:0}
button.red{background:#dc2626;color:#fff}button.gray{background:#334155;color:#fff}
.row{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}
.big{font-size:34px;font-weight:800;text-align:center}
#msg{position:sticky;bottom:8px;text-align:center;color:#93c5fd}
</style></head><body><main><h1>Yuki Admin</h1><div id="view"></div><div id="msg"></div></main>
<script>
var token = "", data = null, tab = "home", query = "";
function el(tag, props, kids) { var n = document.createElement(tag); Object.assign(n, props || {}); (kids || []).forEach(function (k) { n.append(k); }); return n; }
function box(kids, cls) { return el("div", { className: cls || "card" }, kids); }
function inp(ph, value, type) { return el("input", { placeholder: ph, value: value == null ? "" : value, type: type || "text" }); }
function btn(text, fn, cls) { return el("button", { textContent: text, onclick: fn, className: cls || "" }); }
function say(t) { document.getElementById("msg").textContent = t; }
async function api(path, body) {
  var r = await fetch(path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: body ? JSON.stringify(body) : undefined });
  var d = await r.json().catch(function () { return {}; });
  say(d.ok ? "Berhasil." : (d.error || "Gagal."));
  return d;
}
async function load() { var d = await api("/api/yuki/overview"); if (d.ok) { data = d; say(""); draw(); } }
async function act(path, body) { var d = await api(path, body); if (d.ok) { await load(); say("Berhasil."); } }
function sure(text, fn) { var b = btn(text, function () { if (b.dataset.ok) return fn(); b.dataset.ok = 1; b.textContent = "Yakin? Tekan lagi"; }, "red"); return b; }
function achievements(p) {
  var out = el("div", {});
  var names = [["flush5", "Seri Flush 5+"], ["trisRem", "Tris REM"], ["ossRem", "Oss REM"], ["forthAce", "Forth Ace"], ["forthRem", "Forth REM"], ["cleanCard", "Clean Card"], ["perfectCard", "Perfect Card"]];
  return box([btn("Cek achievement", async function () {
    var d = await api("/api/yuki/achievements?userId=" + encodeURIComponent(p.userId));
    if (!d.ok) return;
    say("");
    var c = d.challenge.cupu, b = d.challenge.berbakat;
    var lines = ["Tier tertinggi: " + d.tier + " (" + d.peak + " poin)",
      "Geng Cupu: " + (c.done ? "Tamat 🏅" : c.streak + "/10 menang beruntun") + ", dimainkan " + (d.gangs.cupu || 0) + " kali",
      "Geng Berbakat: menang " + b.wins + " dari " + b.played];
    names.forEach(function (n) { var count = d.feats[n[0]] || 0; lines.push((count ? "✅ " : "🔒 ") + n[1] + (count ? " (" + count + "x)" : "")); });
    out.replaceChildren.apply(out, lines.map(function (t) { return el("div", { textContent: t }); }));
  }, "gray"), out]);
}
function player(p) {
  var pass = inp("Password baru"), mail = inp("Email", p.email, "email"), coins = inp("Koin", p.coins, "number"), credit = inp("Kredit (maks 100)", p.creditScore, "number"), rank = inp("Poin rank", p.rankPoints, "number");
  var amount = inp("Lama ban", 1, "number"), unit = el("select", {}, [el("option", { value: 1, textContent: "Jam" }), el("option", { value: 24, textContent: "Hari" })]), reason = inp("Alasan ban");
  var who = { userId: p.userId, username: p.username };
  function post(name, extra) { return act("/api/admin/players/" + name, Object.assign({}, who, extra)); }
  return el("details", { className: "card" }, [
    el("summary", { textContent: (p.online ? "🟢 " : "⚪ ") + p.username + " #" + p.userId + (p.banned ? " (BANNED)" : "") }),
    box([el("label", { textContent: "Password" }), pass, el("label", { textContent: "Email" }), mail, el("label", { textContent: "Koin" }), coins, el("label", { textContent: "Kredit" }), credit, el("label", { textContent: "Poin rank" }), rank,
      btn("Simpan akun", function () { act("/api/yuki/edit", { userId: p.userId, password: pass.value, email: mail.value, coins: coins.value, creditScore: credit.value, rankPoints: rank.value }); })]),
    box([box([amount, unit], "row"), reason, box([btn("Ban", function () { post("ban", { unit: "hours", amount: Number(amount.value) * Number(unit.value), reason: reason.value || "Pelanggaran" }); }, "red"), btn("Unban", function () { post("unban"); }, "gray")], "row")]),
    box([btn("Logout semua", function () { post("logout-all"); }, "gray"), btn("Reset kuota custom", function () { post("reset-custom-quota"); }, "gray"), sure("Hapus akun", function () { post("delete"); })], "row"),
    achievements(p)
  ]);
}
function item(i) {
  var name = inp("Nama item", i.name), price = inp("Harga koin", i.price, "number"), type = inp("Tipe", i.type);
  var parts = [name, price, type, btn(i.id ? "Simpan" : "Tambah item", function () { act("/api/yuki/item", { id: i.id, name: name.value, price: price.value, type: type.value }); })];
  if (i.id) parts.push(sure("Hapus item ini", function () { act("/api/yuki/item", { id: i.id, remove: true }); }));
  return box(parts);
}
function draw() {
  var view = document.getElementById("view"), tabs = box([], "row"), body = box([], "");
  body.style.cssText = "display:grid;gap:10px;margin-top:10px";
  [["home", "Ringkasan"], ["players", "Pemain"], ["shop", "Katalog"], ["admin", "Admin"]].forEach(function (t) { tabs.append(btn(t[1], function () { tab = t[0]; draw(); }, tab === t[0] ? "" : "gray")); });
  if (tab === "home") body.append(box([el("div", { className: "big", textContent: data.online }), el("div", { textContent: "Pemain online" })]), box([el("div", { className: "big", textContent: data.total }), el("div", { textContent: "Akun terdaftar" })]), btn("Segarkan", load));
  if (tab === "players") {
    var list = box([], ""), search = inp("Cari username atau ID", query);
    list.style.cssText = "display:grid;gap:8px";
    var fill = function () { query = search.value.toLowerCase(); list.replaceChildren.apply(list, data.players.filter(function (p) { return (p.username + " " + p.userId).toLowerCase().indexOf(query) >= 0; }).map(player)); };
    search.oninput = fill; fill(); body.append(search, list);
  }
  if (tab === "shop") body.append.apply(body, data.items.map(item).concat([item({ id: "", name: "", price: "", type: "" })]));
  if (tab === "admin") {
    var u = inp("Username admin baru"), o = inp("Password lama", "", "password"), n = inp("Password baru", "", "password");
    body.append(box([u, o, n, btn("Ganti kredensial admin", function () { api("/api/admin/credentials", { username: u.value, oldPassword: o.value, password: n.value }); })]), sure("Reboot server room", function () { act("/api/admin/server/reboot", {}); }));
  }
  view.replaceChildren(tabs, body);
}
(function () {
  var u = inp("Username admin"), p = inp("Password admin", "", "password");
  document.getElementById("view").replaceChildren(box([u, p, btn("Masuk", async function () { var d = await api("/api/admin/login", { username: u.value, password: p.value }); if (d.ok) { token = d.token; load(); } })]));
})();
</script></body></html>`;
