# GEMINI.md — Panduan Navigasi & Peta File Pantura Remi

Dokumen ini merangkum struktur folder, nama file, dan fungsi utama setiap komponen/menu dalam proyek **Pantura Remi** agar agen AI dapat langsung mengetahui file mana yang harus dibaca atau diedit.

---

## 1. File Root (Konfigurasi Utama)
- `worker.js`: Titik masuk Cloudflare Worker sistem lama (routing, API backend, integrasi room game & panel admin).
- `wrangler.toml`: Konfigurasi deployment Cloudflare Worker utama (`pantura-remi`).
- `firebase.json` & `firestore.rules`: Konfigurasi Firebase dan aturan keamanan Firestore.
- `CLAUDE.md`: Catatan operasional & riwayat pengembangan proyek.

---

## 2. Direktori `public/` (Frontend & Menu Statis)
Halaman web utama dimuat dari `index.html` dan skrip klien yang diatur dalam `coin-engine.js`:

- **Halaman & Menu Utama:**
  - `index.html`: Tampilan utama game (Lobi, Meja permainan, Menu).
  - `app.js`: Inskripsi & pengendali logika utama antarmuka klien.
  - `ui.js`: Komponen UI umum, modal, dan notifikasi.
  - `tampilan.js`: Pengaturan tema, visual, dan layout grafis game.
  - `brand.js` & `logo.svg`: Identitas visual dan logo.
  - `aturan.js`: Halaman / panel aturan permainan.
  - `bahasa.js`: Pengelola multibahasa (ID/EN).
  - `info/index.html` & `store/index.html`: Halaman info dan toko terpisah.

- **Fitur & Modul Game Klien:**
  - `lobby.js`: Pengelolaan lobi dan daftar meja game.
  - `rooms.js`: Antarmuka pemilihan dan pembuatan room/meja.
  - `challenge.js`: Menu tantangan harian / misi.
  - `achievement.js`: Pencapaian dan lencana pemain.
  - `store-engine.js` & `store/store.js`: Sistem toko item/koin.
  - `koin.js` & `coin-engine.js`: Manajemen koin, transaksi, & daftar skrip tampilan.
  - `akun.js` & `account.js`: Profil pemain & manajemen akun.
  - `profile-engine.js`: Pengelola data profil sisi klien.
  - `ai-engine.js`: Integrasi permainan lawan AI offline.
  - `pro.js`: Fitur Bot Pro & langganan/status pro.
  - `afk.js`: Deteksi pemain *Away From Keyboard* (AFK).
  - `forth.js`: Modul animasi / aturan Forth / BOM khusus klien.
  - `cadangan.js`: Mode server cadangan Supabase sisi klien.
  - `maintenance.js` & `offline.js`: Penanganan mode pemeliharaan & status offline.
  - `resync.js`: Sinkronisasi ulang koneksi terputus.
  - `fixes.js` & `tweaks.js`: Perbaikan bug UI dan penyesuaian kecil.
  - `extra.js`: Fitur tambahan (suara, efek, dll).

---

## 3. Direktori `src/` (Backend Legacy & Game Core)
Sistem lama berjalan berlapis, diimpor berjenjang dari `worker.js` -> `room-bots.js` hingga `room-engine.js`.

- **Root Backend:**
  - `src/package.json`
  - `firestore-auth.js`: Autentikasi berbasis Firestore.

- **`src/admin/` (Panel Admin):**
  - `admin-routes.js`: Route endpoint khusus admin.
  - `panel-streak.js`: Pengelolaan streak / bonus harian admin.
  - `panel-tools.js`: Alat bantu panel admin & konfigurasi Bot Pro.
  - `yuki-html.js`: Render HTML antarmuka panel admin.

- **`src/auth/` (Otentikasi):**
  - `auth-routes.js`: Route otentikasi login/register.
  - `otp.js`: Pengiriman & verifikasi kode OTP.

- **`src/game/` (Mesin & Aturan Permainan):**
  - `room-engine.js`: Mesin utama room & state game (file inti terbesar, mencakup seluruh alur permainan remi).
  - `room-bots.js`: Logika pengendali bot (termasuk Bot Pro & Bot Berbakat).
  - `room-board.js`: Pengelolaan papan kartu & giliran meja.
  - `room-coins.js`: Transaksi koin & taruhan di room.
  - `room-match.js`: Penjodohan / pencocokan pemain di meja.
  - `room-modes.js`: Pengaturan mode permainan.
  - `room-queue.js`: Antrean masuk meja.
  - `room-rules.js` & `rules.js`: Penegakan aturan kartu & kombinasi sah.
  - `room-security.js` & `room-guard.js`: Validasi keamanan & anti-cheat room.
  - `room-health.js`: Pemantauan kesehatan koneksi room.
  - `room-ping.js` & `room-usage.js`: Ping keep-alive & pencatatan kuota pemakaian.
  - `room-store.js` & `room-shop.js`: Integrasi toko di dalam room.
  - `room-account.js`: Interaksi akun pemain dalam room.
  - `achievement.js`: Validasi pencapaian sisi server.
  - `challenge.js`: Logika tantangan harian sisi server.
  - `forth-rem.js`: Evaluasi aturan khusus Forth, REM, dan BOM.
  - `mcts.js`: Algoritma Monte Carlo Tree Search untuk AI.
  - `ranks.js`: Sistem perhitungan rank & kredit skor.
  - `reveal.js`: Logika buka kartu / akhir ronde.

---

## 4. Direktori `apps/` & `packages/` (Arsitektur V2 / Modern)
- **`apps/server-cf/`**: Cloudflare Worker v2 (`pantura-remi-v2`).
- **`apps/server-node/`**: Server Node.js alternatif.
- **`apps/web/`**: Konfigurasi aplikasi web (Firebase config).
- **`packages/ai/`**: Modul AI modular.
- **`packages/game-core/`**: Aturan inti game murni (dengan unit test di `test/rules.test.js`).
- **`packages/server-core/`**: Inti server, room, store, dan adapter database (`firebase-auth.js`, `firestore-profiles.js`, `supabase-store.js`) dengan unit test di `test/room.test.js`.

---

## 5. Direktori Pendukung Lainnya
- `firebase/database.rules.json`: Aturan Firebase Realtime Database.
- `supabase/usage.sql`: Skema SQL untuk Supabase (pencatatan kuota & v2).
- `scripts/sound-list.cjs`: Daftar file aset suara.
- `.github/workflows/deploy-worker.yml`: CI/CD deployment ke Cloudflare Worker.
