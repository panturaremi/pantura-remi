// Tombol "Buat Room" dan "Gabung" untuk Rank, Classic, dan VS AI.
(() => {
  const $ = (id) => document.getElementById(id);
  const send = (event, data) => {
    const ws = window.panturaWs;
    if (ws?.readyState !== 1) { $("menuToast").textContent = "Belum terhubung."; return; }
    ws.send(JSON.stringify({ event, data }));
  };
  function addRow(panelId, mode) {
    const row = document.createElement("div");
    row.className = "row";
    row.style.marginTop = "12px";
    const create = Object.assign(document.createElement("button"), { type: "button", className: "btn-gold", textContent: "Buat Room" });
    const code = Object.assign(document.createElement("input"), { placeholder: "Kode 6 digit", maxLength: 6 });
    const join = Object.assign(document.createElement("button"), { type: "button", textContent: "Gabung" });
    create.onclick = () => send("createModeRoom", {
      mode,
      maxPlayers: Number(mode === "classic" ? $("classicSize").value : mode === "vsai" ? $("aiPlayerCount").value : 4),
      difficulty: $("aiDifficulty").value,
    });
    join.onclick = () => send("joinCustomRoom", code.value.trim().toUpperCase());
    row.append(create, code, join);
    $(panelId).append(row);
  }
  addRow("panelRank", "rank");
  addRow("panelClassic", "classic");
  addRow("panelVsAi", "vsai");
  const medium = $("aiDifficulty").querySelector('option[value="normal"]');
  if (medium) medium.textContent = "Medium";
})();
