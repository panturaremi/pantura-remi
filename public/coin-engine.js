(function () {
  const STORAGE_KEY = "pantura_coins_v1";

  function readCoins(userId = "guest") {
    try {
      const map = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      return Math.max(0, Number(map[userId] ?? 250));
    } catch {
      return 250;
    }
  }

  function writeCoins(userId, amount) {
    const next = Math.max(0, Math.floor(Number(amount) || 0));
    try {
      const map = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      map[userId || "guest"] = next;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch {}
    window.dispatchEvent(new CustomEvent("pantura:coins-changed", { detail: { userId, coins: next } }));
    return next;
  }

  function addCoins(userId, delta) {
    return writeCoins(userId, readCoins(userId) + Number(delta || 0));
  }

  function spendCoins(userId, price) {
    const cur = readCoins(userId);
    const cost = Math.max(0, Math.floor(Number(price) || 0));
    if (cur < cost) return { ok: false, coins: cur, error: "Koin tidak cukup." };
    return { ok: true, coins: writeCoins(userId, cur - cost) };
  }

  window.PanturaCoins = { get: readCoins, set: writeCoins, add: addCoins, spend: spendCoins };
})();

// Saat giliran sendiri, meja menulis "Giliran Kamu" (warna nama tetap).
let myTurn = false;
addEventListener("pantura:ws-event", (e) => {
  const { event, data } = e.detail;
  if (event === "gameState" && data.started) myTurn = data.turnUserId === data.myUserId;
});

// Nama achievement baru: Tris/Oss REM diganti Tris/Oss Ace di semua tampilan.
function renameFeats(root) {
  const fix = () => {
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const next = n.nodeValue.replace(/(Tris|Oss) REM/g, "$1 Ace");
      if (next !== n.nodeValue) n.nodeValue = next;
      const name = myTurn && n.nodeValue === "Giliran " && n.parentElement.closest("#tb") && n.nextSibling;
      if (name && name.textContent !== "Kamu") name.textContent = "Kamu";
    }
  };
  new MutationObserver(fix).observe(root, { childList: true, subtree: true, characterData: true });
  fix();
}

// Subdomain admin menampilkan panel di halaman depan; alamat lain memuat game.
if (location.hostname.startsWith("yuki.")) {
  document.head.append(Object.assign(document.createElement("meta"), { name: "robots", content: "noindex, nofollow" }));
  const frame = Object.assign(document.createElement("iframe"), { src: "/api/admin/panel", title: "Admin" });
  frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;background:#fff;z-index:2147483647";
  frame.onload = () => renameFeats(frame.contentDocument.body);
  document.documentElement.append(frame);
} else {
  if (document.body) renameFeats(document.body);
  else addEventListener("DOMContentLoaded", () => renameFeats(document.body));
  // Muat modul tampilan dan permainan.
  for (const src of ["/brand.js", "/rooms.js", "/lobby.js", "/account.js", "/polish.js", "/store/store.js", "/ui.js", "/offline.js", "/forth.js", "/extra.js", "/challenge.js", "/achievement.js", "/tweaks.js", "/pro.js", "/cadangan.js", "/fixes.js", "/afk.js", "/resync.js", "/aturan.js", "/tampilan.js", "/koin.js", "/akun.js", "/maintenance.js"]) document.head.append(Object.assign(document.createElement("script"), { src }));
}
