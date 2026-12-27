// Menu Challenge, balon teks bot, dan leaderboard rank.
(() => {
  const send = (event, data) => { const ws = window.panturaWs; if (ws?.readyState === 1) ws.send(JSON.stringify({ event, data })); };
  const el = (tag, className = "", text = "", ...kids) => { const n = document.createElement(tag); n.className = className; n.textContent = text; n.append(...kids); return n; };
  const btn = (text, fn, className = "") => { const b = el("button", className, text); b.type = "button"; b.onclick = fn; return b; };
  document.head.append(el("style", "", `.bubble{position:fixed;z-index:48;max-width:46vw;background:#fff;color:#111;border-radius:14px;padding:8px 10px;font-size:13px;font-weight:700;box-shadow:0 4px 14px #0008;pointer-events:none}`));

  const layer = el("div", "pm-layer");
  document.body.append(layer);
  let view = "", progress = null, lastGang = null;
  const hide = () => { view = ""; layer.style.display = "none"; };
  function panel(title, ...kids) {
    layer.replaceChildren(el("div", "pm", "", el("h2", "", title), ...kids, btn("Tutup", hide, "btn-red")));
    layer.style.display = "block";
  }
  const play = (gang) => { lastGang = gang; hide(); send("createChallenge", { gang }); };

  function drawChallenge() {
    const streak = progress?.cupu.streak || 0;
    const bar = el("div");
    bar.style.cssText = "height:12px;background:#26364f;border-radius:8px;overflow:hidden";
    const fill = el("div");
    fill.style.cssText = `height:100%;width:${streak * 10}%;background:#22c55e`;
    bar.append(fill);
    panel("Challenge (vs 3 Pro Bot)",
      el("div", "pm-stat", "", el("b", "", "Geng Cupu"), el("div", "", "Jhonson, Edward, Victoria"), el("div", "", `${streak}/10 menang beruntun${progress?.cupu.done ? " · 🏅 Tamat" : ""}`), bar, btn("Lawan", () => play("cupu"), "btn-gold")),
      el("div", "pm-stat", "", el("b", "", "Geng Berbakat"), el("div", "", "Gojo, Newton, Admin"), el("div", "", `Menang ${progress?.berbakat.wins || 0} dari ${progress?.berbakat.played || 0}`), btn("Lawan", () => play("berbakat"), "btn-red")));
  }
  function drawBoard(d) {
    const row = (values, tag) => el("tr", "", "", ...values.map((v) => el(tag, "", String(v))));
    const table = el("table", "", "", row(["#", "Nama", "Poin", "Match", "M", "K"], "th"), ...d.top.map((r, i) => {
      const tr = row([i + 1, r.name, r.points, r.matches, r.wins, r.losses], "td");
      if (r.userId === d.me) tr.className = "me";
      return tr;
    }));
    panel("🏆 Leaderboard Rank", el("div", "pm-wrap", "", table));
  }

  document.addEventListener("click", (e) => {
    if (e.target.closest?.("button")?.textContent.trim() !== "Leaderboard") return;
    e.stopImmediatePropagation();
    view = "board"; panel("Memuat..."); send("getBoard");
  }, true);
  let tries = 0;
  const wait = setInterval(() => {
    const store = [...document.querySelectorAll(".sheet-box button")].find((b) => b.textContent.trim() === "Store");
    if (store) store.before(btn("⚔️ Challenge", () => { view = "challenge"; drawChallenge(); send("getChallenge"); }, "btn-gold"));
    if (store || ++tries > 100) clearInterval(wait);
  }, 100);

  function bubble(d) {
    setTimeout(() => {
      const seat = [...document.querySelectorAll("#tb .seat")].find((s) => s.querySelector("b")?.textContent === d.name);
      if (!seat) return;
      const box = seat.getBoundingClientRect(), node = el("div", "bubble", d.text);
      node.style.top = `${box.bottom - 6}px`;
      node.style.left = `${Math.min(box.left, window.innerWidth * 0.52)}px`;
      document.querySelectorAll(".bubble").forEach((b) => b.remove());
      document.body.append(node);
      setTimeout(() => node.remove(), 2800);
    }, 120);
  }

  // Di jendela hasil cukup satu tombol main lagi (yang terakhir ditambahkan).
  new MutationObserver(() => {
    const again = [...document.querySelectorAll("#tb .sheet2 button")].filter((b) => /^(Main lagi|Lawan lagi|Rematch)/.test(b.textContent));
    again.slice(0, -1).forEach((b) => b.remove());
  }).observe(document.body, { childList: true, subtree: true });

  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "botTalk") bubble(data);
    if (event === "challengeData") { progress = data; if (view === "challenge") drawChallenge(); }
    if (event === "boardData" && view === "board") drawBoard(data);
    // Room lain dibuat: hasil berikutnya bukan lagi Challenge.
    if (event === "queueProgress") lastGang = null;
    if (event !== "gameEndedDelayed") return;
    document.querySelectorAll(".bubble").forEach((b) => b.remove());
    const gang = lastGang;
    if (gang) setTimeout(() => document.querySelector("#tb .sheet2")?.append(btn("Lawan lagi", () => { document.getElementById("tb").classList.add("hidden"); document.querySelector(".table")?.classList.add("hidden"); play(gang); }, "btn-gold")), 80);
  });
})();
