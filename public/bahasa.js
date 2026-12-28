// Bahasa Indonesia/Inggris/Jepang (teks dan suara) serta tab Akun dan General di Pengaturan.
// Teks asli tidak diubah (skrip lain mencarinya); terjemahan hanya ditampilkan lewat CSS.
(() => {
  let lang = "id";
  try { lang = localStorage.getItem("pantura_lang") || "id"; } catch {}
  const col = lang === "ja" ? 1 : 0;

  const DICT = {
    "Masuk": ["Log in", "ログイン"], "Daftar": ["Sign up", "登録"], "Lupa password": ["Forgot password", "パスワードを忘れた"],
    "Belum punya akun? Daftar": ["No account? Sign up", "アカウントを作成"], "Sudah punya akun? Masuk": ["Have an account? Log in", "ログインへ"],
    "☰ Menu": ["☰ Menu", "☰ メニュー"], "Menu": ["Menu", "メニュー"], "Profil & Bio": ["Profile & Bio", "プロフィール"], "Profil": ["Profile", "プロフィール"],
    "Leaderboard": ["Leaderboard", "ランキング"], "Store": ["Store", "ショップ"], "Backpack": ["Backpack", "バックパック"], "Teman": ["Friends", "フレンド"],
    "Keluar": ["Log out", "ログアウト"], "Tutup": ["Close", "閉じる"], "Batal": ["Cancel", "キャンセル"], "Kembali": ["Back", "戻る"],
    "Mode Rank (4P)": ["Ranked Mode (4P)", "ランク対戦 (4人)"], "Rank (4P)": ["Ranked (4P)", "ランク (4人)"], "Mode Arcade": ["Arcade Mode", "アーケード"],
    "Mulai VS AI": ["Start VS AI", "AI対戦を開始"], "Lempar": ["Play", "出す"], "Lewat": ["Pass", "パス"], "Edit Kartu": ["Arrange", "並べ替え"], "Selesai Edit": ["Done", "完了"],
    "Auto Skip: ON": ["Auto Pass: ON", "自動パス: ON"], "Auto Skip: OFF": ["Auto Pass: OFF", "自動パス: OFF"], "Menyerah": ["Surrender", "降参"], "Menu Game": ["Game Menu", "ゲームメニュー"],
    "Lanjutkan": ["Resume", "続ける"], "Giliran": ["Turn:", "手番:"], "Main lagi": ["Play again", "もう一度"], "Lawan lagi": ["Rematch", "再戦"], "Ke menu": ["Main menu", "メニューへ"],
    "Posisi": ["Place", "順位"], "Pemain": ["Player", "プレイヤー"], "Sisa kartu": ["Cards left", "残り枚数"], "Pertandingan": ["Matches", "対戦数"], "Menang": ["Wins", "勝ち"],
    "Kalah": ["Losses", "負け"], "Kena BOM": ["Bombed", "爆弾被弾"], "Poin Rank": ["Rank points", "ランクポイント"], "Mencari lawan...": ["Finding players...", "対戦相手を検索中..."],
    "Cari": ["Search", "検索"], "Undang": ["Invite", "招待"], "Tambah teman": ["Add friend", "フレンド追加"], "Hapus teman": ["Remove friend", "フレンド削除"],
    "Pengaturan Akun": ["Settings", "設定"], "Pengaturan": ["Settings", "設定"], "Akun": ["Account", "アカウント"], "General": ["General", "一般"], "Bahasa": ["Language", "言語"],
    "Ganti password": ["Change password", "パスワード変更"], "Simpan password": ["Save password", "保存"], "Email pemulihan": ["Recovery email", "復旧用メール"],
    "Kirim OTP": ["Send code", "コード送信"], "Verifikasi email": ["Verify email", "メール認証"], "Pakai": ["Equip", "装備"], "Lepas": ["Unequip", "外す"],
    "Password lama": ["Old password", "現在のパスワード"], "Password baru": ["New password", "新しいパスワード"], "Ulangi password": ["Repeat password", "パスワード確認"], "Kode OTP": ["Code", "認証コード"], "Cari username atau ID": ["Search username or ID", "名前またはID"],
  };
  const PATTERNS = [
    [/^(\d+) kartu$/, "$1 cards", "$1枚"], [/^(\d+) dtk$/, "$1 s", "$1秒"], [/^Susun kartu Anda! (\d+)$/, "Arrange your cards! $1", "カードを並べて！$1"],
    [/^Daftar teman \((\d+)\)$/, "Friends ($1)", "フレンド ($1)"], [/^Beli (\d+) koin$/, "Buy for $1 coins", "$1コインで購入"], [/^Koin: (\d+)$/, "Coins: $1", "コイン: $1"],
    [/^Kredit: (\d+)$/, "Credit: $1", "クレジット: $1"], [/^(\d+) poin$/, "$1 points", "$1ポイント"],
  ];
  function translate(text) {
    const t = text.trim();
    if (!t) return "";
    if (lang === "id") return t === "Pengaturan Akun" ? "Pengaturan" : "";
    if (t.startsWith("⛔ ")) { const inner = translate(t.slice(2)); return inner ? `⛔ ${inner}` : ""; }
    if (DICT[t]) return DICT[t][col];
    for (const [re, en, ja] of PATTERNS) if (re.test(t)) return t.replace(re, col ? ja : en);
    return "";
  }

  document.head.append(Object.assign(document.createElement("style"), { textContent: "[data-t]{font-size:0!important}[data-t]::after{content:attr(data-t);font-size:var(--fs)}.set-tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px}" }));

  function apply(node) {
    if (/^(SCRIPT|STYLE|IFRAME)$/.test(node.tagName)) return;
    if (node.children.length) {
      // Teks lepas di samping elemen lain dibungkus supaya bisa diterjemahkan.
      for (const child of [...node.childNodes]) {
        if (child.nodeType === 3 && translate(child.nodeValue)) { const span = document.createElement("span"); child.replaceWith(span); span.append(child); }
      }
      for (const child of node.children) apply(child);
      return;
    }
    if (node.tagName === "INPUT") { const p = translate(node.placeholder); if (p) node.placeholder = p; return; }
    const out = translate(node.textContent);
    if (node.tagName === "OPTION") { if (out && out !== node.textContent) node.textContent = out; return; }
    if (!out || out === node.textContent.trim()) return node.removeAttribute("data-t");
    if (!node.hasAttribute("data-t")) node.style.setProperty("--fs", getComputedStyle(node).fontSize);
    if (node.getAttribute("data-t") !== out) node.setAttribute("data-t", out);
  }

  // ---------- Tab Akun dan General ----------
  function settingsTabs() {
    const heading = [...document.querySelectorAll(".pm h2")].find((h) => h.textContent.startsWith("Pengaturan"));
    const panel = heading?.parentElement;
    if (!panel || panel.querySelector(".set-tabs")) return;
    const make = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
    const bar = make("div", ""), general = make("div", ""), select = document.createElement("select");
    bar.className = "set-tabs";
    for (const [value, label] of [["id", "Bahasa Indonesia"], ["en", "English"], ["ja", "日本語"]]) select.append(new Option(label, value));
    select.value = lang;
    select.onchange = () => { try { localStorage.setItem("pantura_lang", select.value); } catch {} location.reload(); };
    general.style.cssText = "display:none;gap:10px";
    general.append(make("b", "Bahasa"), select);
    const account = make("button", "Akun"), other = make("button", "General");
    const show = (isGeneral) => {
      for (const child of panel.children) {
        if (child !== heading && child !== bar && child !== general && child !== panel.lastElementChild) child.style.display = isGeneral ? "none" : "";
      }
      general.style.display = isGeneral ? "grid" : "none";
      account.className = isGeneral ? "" : "btn-gold";
      other.className = isGeneral ? "btn-gold" : "";
    };
    account.type = other.type = "button";
    account.onclick = () => show(false);
    other.onclick = () => show(true);
    bar.append(account, other);
    heading.textContent = "Pengaturan";
    heading.after(bar, general);
    show(false);
  }

  const run = () => { settingsTabs(); apply(document.body); };
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; run(); });
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  run();

  // ---------- Suara ----------
  const WORDS = {
    "seri flas": ["straight flush", "ストレートフラッシュ"], "ful haus": ["full house", "フルハウス"], seri: ["straight", "ストレート"], tris: ["triple", "スリーカード"], for: ["four", "フォーカード"],
    sepuluh: ["ten", "じゅう"], sembilan: ["nine", "きゅう"], delapan: ["eight", "はち"], tujuh: ["seven", "なな"], enam: ["six", "ろく"], lima: ["five", "ご"], empat: ["four", "よん"], tiga: ["three", "さん"], dua: ["two", "に"], satu: ["one", "いち"],
    kuin: ["queen", "クイーン"], king: ["king", "キング"], jek: ["jack", "ジャック"], as: ["ace", "エース"], rem: ["brake", "レム"], lewat: ["pass", "パス"], skip: ["pass", "パス"], go: ["go", "ゴー"], victory: ["victory", "勝利"], defeat: ["defeat", "敗北"],
  };
  const words = new RegExp(`\\b(${Object.keys(WORDS).join("|")})\\b`, "gi");
  if (lang !== "id" && window.speechSynthesis) {
    const speak = speechSynthesis.speak.bind(speechSynthesis);
    speechSynthesis.speak = (u) => {
      u.text = u.text.replace(words, (w) => WORDS[w.toLowerCase()][col]);
      u.lang = col ? "ja-JP" : "en-US";
      speak(u);
    };
  }
})();
