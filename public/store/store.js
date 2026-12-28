// Store (tab Efek Kartu dan Aksesoris), Backpack, koin dari server, dan efek kartu.
(() => {
  const send = (event, data) => { const ws = window.panturaWs; if (ws?.readyState === 1) ws.send(JSON.stringify({ event, data })); };
  const el = (tag, text = "", ...kids) => { const n = document.createElement(tag); n.textContent = text; n.append(...kids); return n; };
  const btn = (text, fn, cls = "") => { const b = el("button", text); b.type = "button"; b.className = cls; b.onclick = fn; return b; };
  const layer = el("div"); layer.className = "pm-layer"; document.body.append(layer);
  document.head.append(el("style", `
    .fx{position:fixed;inset:0;z-index:90;pointer-events:none;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:13vw;text-align:center;animation:fx 1.8s ease-out forwards}
    .fx-oss-ace{color:#ffd21a;background:radial-gradient(circle,#ffd21a66,#0000 65%);text-shadow:0 0 30px #b45309}
    .fx-flush{color:#fff;background:linear-gradient(115deg,#0000 20%,#38bdf899 40%,#a855f799 55%,#f4729999 70%,#0000 85%);text-shadow:0 0 30px #1d4ed8}
    @keyframes fx{0%{opacity:0;transform:scale(.3)}20%{opacity:1;transform:scale(1.1)}70%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.4)}}
    .pm-layer.toko-layer{padding:0}
    .pm.toko{max-width:760px;min-height:100%;box-sizing:border-box;border:0;border-radius:0;padding:20px 16px 32px;gap:18px;align-content:start;text-align:left}
    .toko-atas{display:flex;justify-content:space-between;align-items:center;gap:10px}
    .toko-atas h2{font-size:28px}
    .toko-koin{padding:8px 14px;border-radius:999px;border:1px solid #eab308;color:#ffd21a;font-weight:800;white-space:nowrap}
    .toko-jumlah{display:grid;grid-template-columns:1fr 1fr;gap:12px}
    .toko-jumlah div{padding:12px;border-radius:14px;background:#0006;text-align:center;font-size:13px;color:#9fb0cc}
    .toko-jumlah b{display:block;font-size:26px;color:#fff}
    .toko-tab{display:grid;grid-template-columns:1fr 1fr;gap:10px}
    .toko-rak{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px}
    .toko-item{display:grid;gap:10px;align-content:space-between;padding:14px;border-radius:18px;background:#17243d;border:1px solid #26364f;text-align:center}
    .toko-item.dipakai{border-color:#22c55e}
    .toko-gambar{overflow:hidden;height:84px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:40px;background:radial-gradient(circle,#2b3a55,#0f1a2e)}
    .toko-pesan{padding:14px;border-radius:14px;background:#14532d;display:grid;gap:10px;text-align:center}`));
  const skin = el("style"); document.head.append(skin);
  let view = "", tab = "efek", shop = null;

  const kind = (item) => (item.type === "aksesoris" ? "aksesoris" : "efek");
  const icon = (item) => (item.id === "meja-hijau" ? "🟩" : item.id === "meja-coklat" ? "🟫" : kind(item) === "aksesoris" ? "🎨" : item.type === "sound" || item.trigger === "rem" ? "⚡" : item.id === "fx-flush" || item.trigger === "flush" ? "🌊" : "👑");
  const div = (cls, ...kids) => { const n = el("div", "", ...kids); n.className = cls; return n; };
  // Logo barang: hasil kodenya boleh emoji, teks SVG, alamat gambar, atau elemen HTML.
  function picture(item) {
    let out = "";
    try { if (item.iconCode) out = new Function(item.iconCode)() || ""; } catch (e) { console.error("logo " + item.id, e); }
    if (out instanceof Node) return div("toko-gambar", out);
    out = String(out).trim();
    if (out.startsWith("<svg")) out = "data:image/svg+xml," + encodeURIComponent(out);
    if (!/^(https:|data:image\/|\/)/.test(out)) return div("toko-gambar", out.slice(0, 12) || icon(item));
    const img = el("img");
    img.src = out;
    img.alt = "";
    img.style.cssText = "max-width:100%;max-height:100%";
    return div("toko-gambar", img);
  }
  const close = () => { view = ""; layer.style.display = "none"; layer.classList.remove("toko-layer"); };

  function draw() {
    if (!view || !shop) return;
    const store = view === "store";
    const owned = shop.items.filter((i) => shop.owned.includes(i.id));
    // Papan meja bawaan tidak dihitung sebagai barang yang dibeli.
    const bought = owned.filter((i) => i.id !== "meja-hijau").length;
    const items = shop.items.filter((i) => kind(i) === tab && (store || shop.owned.includes(i.id)));
    const cards = items.map((i) => {
      const has = shop.owned.includes(i.id), on = shop.equipped.includes(i.id);
      const action = !store ? btn(on ? "Lepas" : "Pakai", () => send("equipItem", { id: i.id }), on ? "" : "btn-gold")
        : has ? btn("✅ Ada di Backpack", () => open("bag", kind(i)))
        : btn(`Beli ${i.price} koin`, () => send("buyItem", { id: i.id }), "btn-gold");
      return div(!store && on ? "toko-item dipakai" : "toko-item", picture(i), el("b", i.name), action);
    });
    const tabs = div("toko-tab", ...[["efek", "Efek Kartu"], ["aksesoris", "Aksesoris"]].map(([key, name]) => btn(name, () => { tab = key; draw(); }, tab === key ? "btn-gold" : "")));
    const count = (label, n) => div("", el("b", String(n)), label);
    const hint = tab === "efek" ? "Efek kartu terlihat oleh semua pemain." : "Aksesoris hanya terlihat oleh Anda.";
    const extra = [];
    if (store && shop.message?.startsWith("Berhasil")) extra.push(div("toko-pesan", "Berhasil dibeli! Barang ini bisa digunakan di Backpack.", btn("Buka Backpack", () => open("bag", tab), "btn-gold")));
    else if (shop.message) extra.push(el("div", shop.message));
    const panel = div("pm toko",
      div("toko-atas", el("h2", store ? "🛒 Store" : "🎒 Backpack"), div("toko-koin", `🪙 ${shop.coins}`)),
      div("toko-jumlah", count("Barang dibeli", bought), count("Isi Backpack", owned.length)),
      tabs, el("small", hint), ...extra,
      cards.length ? div("toko-rak", ...cards) : el("div", "Belum ada item."),
      btn("Tutup", close, "btn-red"));
    const top = layer.scrollTop;
    layer.replaceChildren(panel); layer.classList.add("toko-layer"); layer.style.display = "block"; layer.scrollTop = top;
  }
  const open = (name, at = "efek") => { view = name; tab = at; if (shop) shop.message = ""; draw(); layer.scrollTop = 0; send("getShop"); };

  document.addEventListener("click", (e) => {
    if (e.target.closest?.("button")?.textContent.trim() !== "Store") return;
    e.stopImmediatePropagation();
    open("store");
  }, true);
  let tries = 0;
  const wait = setInterval(() => {
    const store = [...document.querySelectorAll(".sheet-box button")].find((b) => b.textContent.trim() === "Store");
    if (store) store.after(btn("Backpack", () => open("bag")));
    if (store || ++tries > 100) clearInterval(wait);
  }, 100);

  function petir() {
    const a = new (window.AudioContext || window.webkitAudioContext)(), buf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) { const t = i / a.sampleRate; d[i] = (Math.random() * 2 - 1) * (t < 0.12 ? 1 : 0.6 * Math.exp(-2 * t) * (1 + Math.sin(t * 40)) / 2); }
    const src = a.createBufferSource(); src.buffer = buf; src.connect(a.destination); src.onended = () => a.close(); src.start();
  }
  function effect(id) {
    const n = el("div", id === "fx-oss-ace" ? "👑 OSS ACE" : "🌊 SERI FLUSH");
    n.className = `fx ${id}`;
    document.body.append(n);
    setTimeout(() => n.remove(), 1900);
  }
  function chip() {
    const node = [...document.querySelectorAll("body *")].find((n) => !n.children.length && !layer.contains(n) && n.textContent.startsWith("Koin:"));
    if (node && shop) node.textContent = `Koin: ${shop.coins}`;
  }
  // Aksesoris hanya mengubah tampilan di perangkat pemiliknya.
  function dress() {
    skin.textContent = shop.equipped.includes("meja-coklat") ? "#tb,.table{background:radial-gradient(ellipse,#8b5a2b,#3b2212)!important}" : "";
  }
  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "authSuccess") setTimeout(() => send("getShop"), 500);
    if (event === "gameEndedDelayed") setTimeout(() => send("getShop"), 1000);
    if (event === "shopData") { shop = data; chip(); dress(); draw(); }
    if (event === "remFx") petir();
    if (event === "cardFx") effect(data);
  });
})();
