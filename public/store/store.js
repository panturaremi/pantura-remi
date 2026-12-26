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
    @keyframes fx{0%{opacity:0;transform:scale(.3)}20%{opacity:1;transform:scale(1.1)}70%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.4)}}`));
  const skin = el("style"); document.head.append(skin);
  let view = "", tab = "efek", shop = null;

  const kind = (item) => (item.type === "aksesoris" ? "aksesoris" : "efek");
  function draw() {
    if (!view || !shop) return;
    const items = shop.items.filter((i) => kind(i) === tab && (view === "store" || shop.owned.includes(i.id)));
    const cards = items.map((i) => {
      const owned = shop.owned.includes(i.id), on = shop.equipped.includes(i.id);
      const action = view === "store"
        ? btn(owned ? "Sudah dimiliki" : `Beli ${i.price} koin`, () => send("buyItem", { id: i.id }), owned ? "" : "btn-gold")
        : btn(on ? "Lepas" : "Pakai", () => send("equipItem", { id: i.id }), on ? "" : "btn-gold");
      const card = el("div", "", el("b", i.name), action); card.className = "pm-stat"; card.style.cssText = "display:grid;gap:8px";
      return card;
    });
    const tabs = el("div", "", ...[["efek", "Efek Kartu"], ["aksesoris", "Aksesoris"]].map(([key, name]) => btn(name, () => { tab = key; draw(); }, tab === key ? "btn-gold" : "")));
    tabs.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:6px";
    const hint = tab === "efek" ? "Efek kartu terlihat oleh semua pemain." : "Aksesoris hanya terlihat oleh Anda.";
    const panel = el("div", "", el("h2", view === "store" ? "Store" : "Backpack"), el("div", `Koin: ${shop.coins}`), tabs, el("small", hint),
      ...(cards.length ? cards : [el("div", "Belum ada item.")]), el("div", shop.message || ""), btn("Tutup", () => { view = ""; layer.style.display = "none"; }, "btn-red"));
    panel.className = "pm"; layer.replaceChildren(panel); layer.style.display = "block";
  }
  const open = (name) => { view = name; tab = "efek"; draw(); send("getShop"); };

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
