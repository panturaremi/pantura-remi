// Auto Skip mati lagi di game baru, sebutan Oss, dan kolom kartu tertua di hasil.
(() => {
  // Sisakan ruang di kiri kotak pemain supaya ikon ping tidak menimpa nama.
  document.head.append(Object.assign(document.createElement("style"), {
    textContent: "#tb .seat{padding-left:48px!important;padding-right:8px!important;overflow-wrap:anywhere}#tb .seat .ping{left:6px!important}",
  }));
  let reset = false, oldest = {};
  window.addEventListener("pantura:ws-event", (e) => {
    const { event, data } = e.detail;
    if (event === "oldest") oldest = data;
    if (event === "gameEndedDelayed" || event === "serverReboot") stop();
    if (event === "gameState" && data.preStartUntil > Date.now()) oldest = {};
  });
  function stop() {
    reset = true;
    try { localStorage.setItem("pantura_autoskip", "0"); } catch {}
  }

  const synth = window.speechSynthesis;
  if (synth) {
    const speak = synth.speak.bind(synth);
    synth.speak = (u) => { u.text = u.text.replace(/ful+ ?h(au|ou)se?/i, "oss"); speak(u); };
  }

  function paint() {
    const table = document.getElementById("tb");
    if (table) {
      // Menyerah juga mengakhiri game bagi pemain ini.
      const skip = [...table.querySelectorAll(".acts button")].find((b) => b.textContent.includes("Auto Skip"));
      if (skip && reset) {
        reset = false;
        if (skip.textContent.includes("ON")) skip.onclick();
      }
    }
    for (const node of document.querySelectorAll("#tb div")) {
      if (!node.children.length && node.textContent.includes("Full House")) node.textContent = node.textContent.replace("Full House", "Oss");
    }
    const names = Object.keys(oldest);
    if (!names.length) return;
    for (const result of document.querySelectorAll("table.res")) {
      if (result.dataset.oldest || !result.rows.length) continue;
      result.dataset.oldest = "1";
      [...result.rows].forEach((row, i) => {
        const cell = document.createElement(i ? "td" : "th");
        const card = i ? oldest[row.cells[1].textContent] || "-" : "Kartu tertua";
        cell.textContent = card;
        if (i && /[♦♥]/.test(card)) cell.style.color = "#f87171";
        row.append(cell);
      });
    }
  }
  window.addEventListener("click", (e) => {
    if (e.target.closest?.("button")?.textContent.startsWith("Yakin")) stop();
  }, true);
  new MutationObserver(paint).observe(document.body, { childList: true, subtree: true });
})();
