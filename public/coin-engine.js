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

// Subdomain admin menampilkan panel di halaman depan; alamat lain memuat game.
if (location.hostname.startsWith("yuki.")) {
  document.head.append(Object.assign(document.createElement("meta"), { name: "robots", content: "noindex, nofollow" }));
  const frame = Object.assign(document.createElement("iframe"), { src: "/api/admin/panel", title: "Admin" });
  frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;background:#fff;z-index:2147483647";
  document.documentElement.append(frame);
} else if (location.hostname.startsWith("store.")) {
  // Subdomain store: halaman admin untuk mengelola toko.
  window.stop();
  location.replace("/store/");
} else if (location.hostname.startsWith("info.")) {
  // Subdomain info hanya berisi halaman statis.
  window.stop();
  location.replace("/info/");
} else {
  // Sudah login: langsung menu utama. Belum login: halaman login di /login.
  let session = {};
  try { session = JSON.parse(localStorage.getItem("pantura_session")) || {}; } catch {}
  const root = document.documentElement;
  const go = (path) => { if (location.pathname !== path) history.replaceState(null, "", path + location.search); };
  go(session.username ? "/" : "/login");
  if (session.username) root.classList.add("punya-sesi");
  document.head.append(Object.assign(document.createElement("style"), { textContent: "html.punya-sesi .ov{display:none!important}" }));
  window.addEventListener("pantura:ws-event", (e) => {
    const { event } = e.detail;
    if (event === "authSuccess") go("/");
    if (event === "authError" || event === "accountBanned") { root.classList.remove("punya-sesi"); go("/login"); }
  });
  // Tanda "Menghubungkan" cukup kecil di bawah, tidak menutupi menu.
  new MutationObserver((changes) => {
    for (const node of changes.flatMap((c) => [...c.addedNodes])) {
      if (node.textContent === "Menghubungkan...") node.style.cssText = "position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:200;padding:8px 16px;border-radius:999px;background:#000c;color:#ffd21a;font:700 13px system-ui;pointer-events:none";
    }
  }).observe(document.body, { childList: true });

  // Urutan kartu di tangan: 2 paling kiri (terendah), As paling kanan (tertinggi). Dipasang sebelum modul meja.
  // Salinan baru, supaya urutan asli di permainan VS AI tidak berubah.
  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event !== "gameState" || !data.myHand) return;
    const value = (card) => (card.rank === "2" ? card.power - 100 : card.power);
    data.myHand = [...data.myHand].sort((a, b) => value(a) - value(b));
  }, true);

  // Muat modul tampilan dan permainan.
  for (const src of ["/brand.js", "/rooms.js", "/lobby.js", "/account.js", "/polish.js", "/store/store.js", "/api/store/items.js", "/ui.js", "/offline.js", "/forth.js", "/extra.js", "/challenge.js", "/achievement.js", "/tweaks.js", "/pro.js", "/cadangan.js", "/fixes.js", "/afk.js", "/resync.js", "/aturan.js", "/tampilan.js", "/koin.js", "/akun.js", "/maintenance.js", "/bahasa.js"]) document.head.append(Object.assign(document.createElement("script"), { src }));
  // Nama achievement baru, dan ID pemain lain disembunyikan. ID sendiri ("Akun: ...") tetap tampil.
  new MutationObserver(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.nodeValue;
      let next = /(Tris|Oss) REM$/.test(text.trim()) ? text.replace(/(Tris|Oss) REM/, "$1 Ace") : text;
      if (!next.trim().startsWith("Akun:")) next = next.replace(/\bID \d+( · )?/, "").replace(/\s*\(#\d{6}\)|\s*#\d{6}\b/g, "");
      if (next !== text) n.nodeValue = next;
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
}
