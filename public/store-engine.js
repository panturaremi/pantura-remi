(function () {
  const CATALOG_KEY = "pantura_store_catalog_v1";
  const OWNED_KEY = "pantura_store_owned_v1";
  const DEFAULT_CATALOG = [
    { id: "card-back-gold", name: "Card Back Gold", price: 100, type: "theme" },
    { id: "badge-pantura", name: "Badge Pantura", price: 150, type: "badge" },
    { id: "effect-rem", name: "Efek REM Kilat", price: 200, type: "effect" },
  ];

  function getCatalog() {
    try {
      const saved = JSON.parse(localStorage.getItem(CATALOG_KEY) || "null");
      return Array.isArray(saved) && saved.length ? saved : DEFAULT_CATALOG.slice();
    } catch {
      return DEFAULT_CATALOG.slice();
    }
  }

  function setCatalog(items) {
    const clean = (Array.isArray(items) ? items : [])
      .filter((it) => it && it.id && it.name)
      .map((it) => ({
        id: String(it.id).trim(),
        name: String(it.name).trim(),
        price: Math.max(0, Math.floor(Number(it.price) || 0)),
        type: String(it.type || "item").trim(),
      }));
    localStorage.setItem(CATALOG_KEY, JSON.stringify(clean));
    return clean;
  }

  function getOwned(userId = "guest") {
    try {
      const map = JSON.parse(localStorage.getItem(OWNED_KEY) || "{}");
      return Array.isArray(map[userId]) ? map[userId] : [];
    } catch {
      return [];
    }
  }

  function buyItem(userId, itemId) {
    const uid = String(userId || "guest");
    const catalog = getCatalog();
    const item = catalog.find((x) => x.id === itemId);
    if (!item) return { ok: false, error: "Item tidak ditemukan." };
    const owned = new Set(getOwned(uid));
    if (owned.has(item.id)) return { ok: false, error: "Item sudah dimiliki." };
    const res = window.PanturaCoins ? window.PanturaCoins.spend(uid, item.price) : { ok: false, error: "Coin engine tidak aktif." };
    if (!res.ok) return res;
    owned.add(item.id);
    try {
      const map = JSON.parse(localStorage.getItem(OWNED_KEY) || "{}");
      map[uid] = Array.from(owned);
      localStorage.setItem(OWNED_KEY, JSON.stringify(map));
    } catch {}
    return { ok: true, item, coins: res.coins };
  }

  function openStoreModal(profile = {}) {
    const uid = String(profile.userId || "guest");
    let modal = document.getElementById("panturaStoreModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "panturaStoreModal";
      modal.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px";
      document.body.appendChild(modal);
    }
    const draw = (statusMsg = "") => {
      const coins = window.PanturaCoins ? window.PanturaCoins.get(uid) : 0;
      const owned = new Set(getOwned(uid));
      const items = getCatalog();
      modal.innerHTML = `
        <div style="width:min(540px,100%);background:#0f172a;color:#f8fafc;border:1px solid #334155;border-radius:14px;padding:20px">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <h3 style="margin:0">Store (Koin: ${coins})</h3>
            <button id="closeStoreBtn" style="background:#334155;color:#fff;border:none;border-radius:8px;padding:6px 10px;cursor:pointer">Tutup</button>
          </div>
          <div style="margin-top:12px;display:grid;gap:8px">
            ${items.map((it) => `
              <div style="display:flex;justify-content:space-between;align-items:center;background:#1e293b;padding:10px 12px;border-radius:10px">
                <div><b>${it.name}</b> <small style="color:#94a3b8">(${it.price} koin)</small></div>
                <button data-buy="${it.id}" ${owned.has(it.id) ? "disabled" : ""} style="background:#eab308;color:#111827;font-weight:700;border:none;border-radius:8px;padding:6px 12px;cursor:pointer">
                  ${owned.has(it.id) ? "Dimiliki" : "Beli"}
                </button>
              </div>`).join("")}
          </div>
          <div style="margin-top:14px;border-top:1px solid #334155;padding-top:12px;display:flex;gap:8px;flex-wrap:wrap">
            <input id="newItemName" placeholder="Nama item baru" style="flex:1;min-width:140px;padding:7px;border-radius:8px;border:1px solid #475569;background:#020617;color:#fff" />
            <input id="newItemPrice" type="number" min="0" placeholder="Harga" style="width:90px;padding:7px;border-radius:8px;border:1px solid #475569;background:#020617;color:#fff" />
            <button id="addStoreItemBtn" style="background:#16a34a;color:#fff;font-weight:700;border:none;border-radius:8px;padding:7px 12px;cursor:pointer">Tambah Jualan</button>
          </div>
          <div style="margin-top:8px;font-size:13px;color:#fde047">${statusMsg}</div>
        </div>`;
      modal.style.display = "flex";
      modal.querySelector("#closeStoreBtn").onclick = () => { modal.style.display = "none"; };
      modal.querySelectorAll("[data-buy]").forEach((btn) => {
        btn.onclick = () => {
          const r = buyItem(uid, btn.getAttribute("data-buy"));
          draw(r.ok ? `Berhasil membeli ${r.item.name}.` : r.error);
        };
      });
      modal.querySelector("#addStoreItemBtn").onclick = () => {
        const name = modal.querySelector("#newItemName").value.trim();
        const price = Number(modal.querySelector("#newItemPrice").value || 0);
        if (!name) return;
        const next = getCatalog().concat([{ id: "item-" + Date.now().toString(36), name, price, type: "custom" }]);
        setCatalog(next);
        draw(`Item "${name}" ditambahkan ke store.`);
      };
    };
    draw("");
  }

  window.PanturaStore = { getCatalog, setCatalog, getOwned, buyItem, open: openStoreModal };
})();
