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
#msg{position:fixed;left:0;right:0;bottom:8px;z-index:30;text-align:center;color:#93c5fd;pointer-events:none}
#modal{position:fixed;inset:0;z-index:20;background:rgba(2,6,16,.85);overflow:auto;padding:14px}
.sheet{max-width:480px;margin:auto;background:#111c31;border:1px solid #ffd21a;border-radius:20px;padding:16px;display:grid;gap:10px;text-align:center}
.avatar{width:84px;height:84px;margin:auto;border-radius:50%;background:linear-gradient(135deg,#ffd21a,#b45309);color:#111;font-size:40px;font-weight:800;display:flex;align-items:center;justify-content:center}
.ring{width:120px;height:120px;margin:auto;border-radius:50%;display:flex;align-items:center;justify-content:center}
.ring div{width:92px;height:92px;border-radius:50%;background:#111c31;display:grid;align-content:center}
.tabs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}
.pane{display:grid;gap:8px;text-align:left}
.stat{background:#060d1c;border:1px solid #26364f;border-radius:12px;padding:10px;text-align:center}
.stat b{display:block;font-size:20px}
</style></head><body><main><h1>Yuki Admin</h1><div id="view"></div><div id="msg"></div></main>
<script>
var token = "", data = null, tab = "home", query = "", openId = "", sheetTab = "akun", detail = null;
var TIERS = [[0, "Beginner"], [100, "Triwajik"], [200, "Fiveting"], [300, "Sevenlop"], [700, "Tenwaru"], [1000, "Jack"], [1400, "Queen"], [1900, "King"], [2500, "Ace Remi"]];
function el(tag, props, kids) { var n = document.createElement(tag); Object.assign(n, props || {}); (kids || []).forEach(function (k) { n.append(k); }); return n; }
function box(kids, cls) { return el("div", { className: cls || "card" }, kids); }
function inp(ph, value, type) { return el("input", { placeholder: ph, value: value == null ? "" : value, type: type || "text" }); }
function btn(text, fn, cls) { return el("button", { textContent: text, onclick: fn, className: cls || "" }); }
function line(text) { return el("div", { textContent: text }); }
function stat(label, value) { return box([line(label), el("b", { textContent: value })], "stat"); }
function say(t) { document.getElementById("msg").textContent = t; }
async function api(path, body) {
  var r = await fetch(path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: body ? JSON.stringify(body) : undefined });
  var d = await r.json().catch(function () { return {}; });
  say(d.ok ? "Berhasil." : (d.error || "Gagal."));
  return d;
}
async function load() { var d = await api("/api/yuki/overview"); if (d.ok) { data = d; say(""); draw(); } }
async function act(path, body) { var d = await api(path, body); if (d.ok) { await load(); if (openId) await fetchDetail(openId); say("Berhasil."); } }
function sure(text, fn) { var b = btn(text, function () { if (b.dataset.ok) return fn(); b.dataset.ok = 1; b.textContent = "Yakin? Tekan lagi"; }, "red"); return b; }

// Jendela akun: menimpa panel, dengan tab Akun, Hukuman, dan Achievement.
async function fetchDetail(id) {
  var all = await api("/api/admin/players"), ach = await api("/api/yuki/achievements?userId=" + encodeURIComponent(id));
  if (openId !== id) return;
  var full = (all.players || []).filter(function (p) { return p.userId === id; })[0] || {};
  detail = { wins: full.wins || 0, losses: full.losses || 0, ban: full.ban, ach: ach.ok ? ach : null };
  say("");
  modal();
}
function openPlayer(id) { openId = id; sheetTab = "akun"; detail = null; modal(); fetchDetail(id); }
function closePlayer() { openId = ""; modal(); }
function accountTab(p) {
  var pass = inp("Password baru"), mail = inp("Email", p.email, "email"), coins = inp("Koin", p.coins, "number"), credit = inp("Kredit (maks 100)", p.creditScore, "number"), rank = inp("Poin rank", p.rankPoints, "number");
  return [el("label", { textContent: "Password" }), pass, el("label", { textContent: "Email" }), mail, el("label", { textContent: "Koin" }), coins, el("label", { textContent: "Kredit" }), credit, el("label", { textContent: "Poin rank" }), rank,
    btn("Simpan akun", function () { act("/api/yuki/edit", { userId: p.userId, password: pass.value, email: mail.value, coins: coins.value, creditScore: credit.value, rankPoints: rank.value }); }),
    btn("Logout semua", function () { act("/api/admin/players/logout-all", { userId: p.userId, username: p.username }); }, "gray"),
    btn("Reset kuota custom", function () { act("/api/admin/players/reset-custom-quota", { userId: p.userId, username: p.username }); }, "gray"),
    sure("Hapus akun", function () { openId = ""; modal(); act("/api/admin/players/delete", { userId: p.userId, username: p.username }); })];
}
function banTab(p) {
  var amount = inp("Lama ban", 1, "number"), unit = el("select", {}, [el("option", { value: 1, textContent: "Jam" }), el("option", { value: 24, textContent: "Hari" })]), reason = inp("Alasan ban");
  var who = { userId: p.userId, username: p.username }, ban = detail && detail.ban;
  var status = !p.banned ? "Status: tidak sedang diban" : "Status: DIBAN" + (ban ? " (" + ban.reason + (ban.permanent ? ", permanen" : ", sampai " + new Date(ban.until).toLocaleString("id-ID")) + ")" : "");
  return [line(status), box([amount, unit], "row"), reason,
    btn("Ban", function () { act("/api/admin/players/ban", Object.assign({ unit: "hours", amount: Number(amount.value) * Number(unit.value), reason: reason.value || "Pelanggaran" }, who)); }, "red"),
    btn("Unban", function () { act("/api/admin/players/unban", who); }, "gray")];
}
function achievementTab() {
  var d = detail && detail.ach;
  if (!d) return [line(detail ? "Achievement tidak bisa dimuat." : "Memuat...")];
  var names = [["flush5", "Seri Flush 5+"], ["trisRem", "Tris REM"], ["ossRem", "Oss REM"], ["forthAce", "Forth Ace"], ["forthRem", "Forth REM"], ["cleanCard", "Clean Card"], ["perfectCard", "Perfect Card"]];
  var c = d.challenge.cupu, b = d.challenge.berbakat, duel = d.gangs.cupuDuel || { played: 0, wins: 0, best: null };
  var now = duel.played ? Math.round(duel.wins / duel.played * 100) + "%" : "-";
  return [line("Tier tertinggi: " + d.tier + " (" + d.peak + " poin)"),
    box([stat("WR tertinggi vs Geng Cupu", duel.best == null ? "-" : duel.best + "%"), stat("WR sekarang", now)], "row"),
    line("Dihitung dari " + duel.played + " game sejak pencatatan dimulai (WR tertinggi butuh minimal 5 game)."),
    line("Geng Cupu: " + (c.done ? "Tamat 🏅" : c.streak + "/10 menang beruntun") + ", total dimainkan " + (d.gangs.cupu || 0) + " kali"),
    line("Geng Berbakat: menang " + b.wins + " dari " + b.played)]
    .concat(names.map(function (n) { var count = d.feats[n[0]] || 0; return line((count ? "✅ " : "🔒 ") + n[1] + (count ? " (" + count + "x)" : "")); }));
}
function modal() {
  var old = document.getElementById("modal"), scroll = old ? old.scrollTop : 0;
  if (old) old.remove();
  var p = openId && data.players.filter(function (x) { return x.userId === openId; })[0];
  document.body.style.overflow = p ? "hidden" : "";
  if (!p) return;
  var tier = TIERS.filter(function (t) { return p.rankPoints >= t[0]; }).pop()[1];
  var total = detail ? detail.wins + detail.losses : 0, wr = total ? Math.round(detail.wins / total * 100) : 0;
  var ring = box([box([el("b", { textContent: wr + "%" }), line("Winrate")], "")], "ring");
  ring.style.background = "conic-gradient(#22c55e " + wr + "%, #26364f 0)";
  var tabs = box([["akun", "Akun"], ["hukum", "Hukuman"], ["rekor", "Achievement"]].map(function (t) { return btn(t[1], function () { sheetTab = t[0]; modal(); }, sheetTab === t[0] ? "" : "gray"); }), "tabs");
  var pane = box(sheetTab === "akun" ? accountTab(p) : sheetTab === "hukum" ? banTab(p) : achievementTab(), "pane");
  var sheet = box([box([p.username.charAt(0).toUpperCase()], "avatar"), el("h2", { textContent: p.username }), line(tier + " · " + p.rankPoints + " poin"),
    line("ID " + p.userId + " · " + (p.online ? "Online" : "Offline") + (p.banned ? " · BANNED" : "")), ring,
    box([stat("Menang", detail ? detail.wins : "-"), stat("Kalah", detail ? detail.losses : "-"), stat("Koin", p.coins), stat("Kredit", p.creditScore)], "row"),
    tabs, pane, btn("Tutup", closePlayer, "red")], "sheet");
  var layer = el("div", { id: "modal", onclick: function (e) { if (e.target === layer) closePlayer(); } }, [sheet]);
  document.body.append(layer);
  layer.scrollTop = scroll;
}
function player(p) {
  return btn((p.online ? "🟢 " : "⚪ ") + p.username + " #" + p.userId + (p.banned ? " (BANNED)" : ""), function () { openPlayer(p.userId); }, "gray");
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
  if (openId) modal();
}
(function () {
  var u = inp("Username admin"), p = inp("Password admin", "", "password");
  document.getElementById("view").replaceChildren(box([u, p, btn("Masuk", async function () { var d = await api("/api/admin/login", { username: u.value, password: p.value }); if (d.ok) { token = d.token; load(); } })]));
})();
</script></body></html>`;
