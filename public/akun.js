// Sesi lama diminta login ulang sekali, dan username yang tidak sesuai aturan wajib diganti.
(() => {
  const NAME = /^[A-Za-z0-9\-_.+]{3,12}$/;
  const CHECKED = "pantura_pwcheck", SESSION = "pantura_session";
  const get = (key) => { try { return localStorage.getItem(key); } catch { return "1"; } };
  const set = (key, value) => { try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch {} };
  const el = (tag, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
  const send = (event, data) => window.panturaWs?.send(JSON.stringify({ event, data }));

  let typed = false, playing = false, gate = null, message = null;
  const nativeSend = WebSocket.prototype?.send;
  if (nativeSend) WebSocket.prototype.send = function (text) {
    if (/"(loginAccount|registerAccount)"/.test(String(text))) typed = true;
    return nativeSend.call(this, text);
  };

  const close = () => { gate?.remove(); gate = null; };
  function rename() {
    if (gate) return;
    gate = el("div", "pm-layer");
    gate.style.cssText = "display:block;z-index:299";
    const name = Object.assign(el("input"), { placeholder: "Username baru", maxLength: 12 });
    const password = Object.assign(el("input"), { type: "password", placeholder: "Password", maxLength: 16 });
    const save = el("button", "btn-gold", "Simpan username");
    message = el("div", "", "");
    save.onclick = () => {
      if (!NAME.test(name.value.trim())) return (message.textContent = "Username 3-12 karakter: huruf, angka, atau - _ . +");
      send("changeUsername", { username: name.value.trim(), password: password.value });
    };
    const panel = el("div", "pm");
    panel.append(el("h2", "", "Ganti username"), el("div", "", "Username Anda tidak sesuai aturan: 3-12 karakter, huruf, angka, atau - _ . + tanpa spasi. Data akun tetap tersimpan."), name, password, save, message);
    gate.append(panel);
    document.body.append(gate);
  }

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "gameState" && data.started) playing = true;
    if (event === "gameEndedDelayed") playing = false;
    if (event === "renameError" && message) message.textContent = data;
    if (event === "usernameChanged") {
      set(SESSION, null);
      close();
      alert(`Username diganti menjadi ${data.username}. Silakan masuk lagi.`);
      location.reload();
    }
    if (event !== "authSuccess") return;
    if (typed) set(CHECKED, "1");
    typed = false;
    // Sesi tersimpan belum pernah dicek passwordnya: keluar sekali, kecuali sedang bermain.
    setTimeout(() => {
      if (get(CHECKED) || playing) return;
      send("logoutSession");
      set(CHECKED, "1");
      setTimeout(() => { set(SESSION, null); location.reload(); }, 800);
    }, 2000);
    if (!NAME.test(data.profile.name)) rename();
  });
})();

// Captcha Cloudflare Turnstile di halaman Masuk dan Daftar.
(() => {
  let siteKey = "", token = "", widget = null, box = null;
  const nativeSend = WebSocket.prototype?.send;
  if (nativeSend) WebSocket.prototype.send = function (text) {
    if (siteKey && /"(loginAccount|loginByName|registerAccount|registerSimple)"/.test(String(text))) {
      const message = JSON.parse(text);
      message.data = { ...message.data, captcha: token };
      text = JSON.stringify(message);
      // Token hanya sekali pakai, jadi minta yang baru.
      token = "";
      setTimeout(() => window.turnstile?.reset(widget), 500);
    }
    return nativeSend.call(this, text);
  };

  function paint() {
    const button = document.querySelector(".ov .box .btn-gold");
    if (!button || !window.turnstile || box?.isConnected) return;
    if (widget !== null) window.turnstile.remove(widget);
    box = document.createElement("div");
    box.style.cssText = "display:flex;justify-content:center;min-height:65px";
    button.before(box);
    token = "";
    widget = window.turnstile.render(box, {
      sitekey: siteKey, theme: "dark",
      callback: (value) => { token = value; },
      "expired-callback": () => { token = ""; },
    });
  }

  fetch("/api/captcha", { cache: "no-store" }).then((r) => r.json()).then((data) => {
    if (!data.siteKey) return;
    siteKey = data.siteKey;
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.onload = () => {
      new MutationObserver(paint).observe(document.body, { childList: true, subtree: true });
      paint();
    };
    document.head.append(script);
  }).catch(() => {});
})();
