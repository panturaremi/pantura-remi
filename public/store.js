// Toko, backpack, koin dari server, dan efek petir.
(() => {
  const send = (event, data) => { const ws = window.panturaWs; if (ws?.readyState === 1) ws.send(JSON.stringify({ event, data })); };
  const el = (tag, text = "", ...kids) => { const n = document.createElement(tag); n.textContent = text; n.append(...kids); return n; };
  const btn = (text, fn, cls = "") => { const b = el("button", text); b.type = "button"; b.className = cls; b.onclick = fn; return b; };
  const layer = el("div"); layer.className = "pm-layer"; document.body.append(layer);
  let view = "", shop = null;
  function draw() {
    if (!view || !shop) return;
    const items = shop.items.filter((i) => view === "store" || shop.owned.includes(i.id));
    const cards = items.map((i) => {
      const owned = shop.owned.includes(i.id), on = shop.equipped.includes(i.id);
      const action = view === "store"
        ? btn(owned ? "Sudah dimiliki" : `Beli ${i.price} koin`, () => send("buyItem", { id: i.id }), owned ? "" : "btn-gold")
        : btn(on ? "Lepas" : "Pakai", () => send("equipItem", { id: i.id }), on ? "" : "btn-gold");
      const card = el("div", "", el("b", i.name), action); card.className = "pm-stat"; card.style.cssText = "display:grid;gap:8px";
      return card;
    });
    const panel = el("div", "", el("h2", view === "store" ? "Store" : "Backpack"), el("div", `Koin: ${shop.coins}`), ...(cards.length ? cards : [el("div", "Belum ada item.")]), el("div", shop.message || ""),
      btn("Tutup", () => { view = ""; layer.style.display = "none"; }, "btn-red"));
    panel.className = "pm"; layer.replaceChildren(panel); layer.style.display = "block";
  }
  const open = (name) => { view = name; draw(); send("getShop"); };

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
  function chip() {
    const node = [...document.querySelectorAll("body *")].find((n) => !n.children.length && !layer.contains(n) && n.textContent.startsWith("Koin:"));
    if (node && shop) node.textContent = `Koin: ${shop.coins}`;
  }
  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "authSuccess") setTimeout(() => send("getShop"), 500);
    if (event === "gameEndedDelayed") setTimeout(() => send("getShop"), 1000);
    if (event === "shopData") { shop = data; chip(); draw(); }
    if (event === "remFx") petir();
  });
})();
