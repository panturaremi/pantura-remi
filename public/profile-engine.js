(function () {
  const BIO_KEY = "pantura_profile_bio_v1";

  function getBio(userId = "guest") {
    try {
      const map = JSON.parse(localStorage.getItem(BIO_KEY) || "{}");
      return String(map[userId] || "");
    } catch {
      return "";
    }
  }

  function setBio(userId, bio) {
    const clean = String(bio || "").trim().slice(0, 180);
    try {
      const map = JSON.parse(localStorage.getItem(BIO_KEY) || "{}");
      map[userId || "guest"] = clean;
      localStorage.setItem(BIO_KEY, JSON.stringify(map));
    } catch {}
    window.dispatchEvent(new CustomEvent("pantura:bio-changed", { detail: { userId, bio: clean } }));
    return clean;
  }

  function renderProfileModal(profile = {}) {
    const userId = String(profile.userId || "guest");
    const name = String(profile.name || "Pemain");
    const coins = window.PanturaCoins ? window.PanturaCoins.get(userId) : 0;
    let modal = document.getElementById("panturaProfileModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "panturaProfileModal";
      modal.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px";
      document.body.appendChild(modal);
    }
    modal.innerHTML = `
      <div style="width:min(440px,100%);background:#0f172a;color:#f8fafc;border:1px solid #334155;border-radius:14px;padding:20px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <h3 style="margin:0">Profil Pemain</h3>
          <button id="closeProfileBtn" style="background:#334155;color:#fff;border:none;border-radius:8px;padding:6px 10px;cursor:pointer">Tutup</button>
        </div>
        <p style="margin:10px 0 4px"><b>Nickname:</b> ${name} (#${userId})</p>
        <p style="margin:0 0 12px"><b>Koin:</b> <span id="profileCoinVal">${coins}</span></p>
        <label style="display:block;font-size:13px;margin-bottom:6px">Bio</label>
        <textarea id="profileBioInput" rows="3" maxlength="180" style="width:100%;box-sizing:border-box;border-radius:8px;border:1px solid #475569;background:#020617;color:#fff;padding:8px">${getBio(userId)}</textarea>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
          <button id="saveProfileBioBtn" style="background:#eab308;color:#111827;font-weight:700;border:none;border-radius:8px;padding:8px 14px;cursor:pointer">Simpan Bio</button>
        </div>
      </div>`;
    modal.style.display = "flex";
    modal.querySelector("#closeProfileBtn").onclick = () => { modal.style.display = "none"; };
    modal.querySelector("#saveProfileBioBtn").onclick = () => {
      setBio(userId, modal.querySelector("#profileBioInput").value);
      modal.style.display = "none";
    };
  }

  window.PanturaProfile = { getBio, setBio, open: renderProfileModal };
})();
