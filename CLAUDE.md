# CLAUDE.md — Pantura Remi

Game kartu remi online (2–4 pemain, 13 kartu, tanpa joker). Dokumen ini untuk melanjutkan pekerjaan di sesi atau akun Claude lain. Kondisi per 25 Desember 2026.

## Cara bekerja
- Balas dalam Bahasa Indonesia yang sederhana. Pemilik bekerja dari HP, jadi beri langkah ketuk demi ketuk.
- Repo ini publik. Jangan commit kunci, password, atau data pemain. Jangan minta secret dikirim lewat chat.
- Uji kode sebelum push, dan katakan jujur mana yang belum diuji.
- **Push ke `main` langsung men-deploy game yang sedang online.** Hati-hati mengubah `worker.js`, `wrangler.toml`, `public/`, dan `src/`.
- Perbarui bagian "Status" dan "Riwayat" di file ini setiap selesai mengerjakan sesuatu.

## Dua sistem yang berjalan berdampingan
| | Lama (online) | Baru (v2, dalam pengerjaan) |
|---|---|---|
| Worker | `pantura-remi` (panturaremi.my.id) | `pantura-remi-v2` (workers.dev) |
| Kode | `worker.js`, `src/`, `public/` | `apps/`, `packages/` |
| Data | Firestore `players`, Durable Object | Firebase Auth, Firestore `users_v2`, Supabase |

Sistem lama: lapisan `room-engine → room-modes → room-account → room-shop → room-queue → forth-rem`. Panel admin ada di `/yuki`.

## Struktur v2
- `packages/game-core` — aturan murni (tanpa jaringan/jam). Sumber kebenaran aturan.
- `packages/server-core` — room, timer, checkpoint dengan fencing, adapter Supabase/Firebase/Firestore.
- `packages/ai` — bot sederhana (`simple.js`). ISMCTS belum dibuat.
- `apps/server-cf` — Worker + Durable Object. Route `/tes`, `/health/db`, `/health/firestore`, `/ping`, `/ws`.
- `apps/server-node` — server cadangan untuk Render.
- `apps/web` — baru berisi konfigurasi web Firebase.
- Skema Supabase: `active_matches`, `match_logs`, `bot_adaptation_profiles`, `ad_reward_logs` beserta fungsi RPC. Sudah dijalankan di proyek Supabase.

Tes: `node --test` di `packages/game-core` dan `packages/server-core`.

## Aturan permainan
- Urutan jenis: ♦ < ♣ < ♥ < ♠. Angka: 3 terendah, 2 tertinggi (2♠ paling tinggi).
- Ronde awal dimulai pemegang 3♦ dan wajib menyertakannya.
- Kombinasi: tunggal (harus sejenis, kecuali 2), tris, Full House, Forth, Seri, Seri Flush (min. 3). Tanpa pasangan.
- Full House hanya sah jika angka tris lebih tinggi dari pasangannya (sudah dikonfirmasi pemilik).
- Di Seri, 2 paling kecil dan As paling tinggi. Dibandingkan dari kartu tertua: angka, lalu jenis.
- Kartu 2 memicu REM, kecuali dibuang saat bebas. Forth atau Seri Flush 5+ adalah BOM.
- BOM terhadap pemegang REM: 4 pemain = menang dan korban posisi terakhir; 2–3 pemain = hanya mematahkan REM, pelempar jadi dominan.
- Forth REM (empat kartu 2): langsung menang; pemilik kartu tertinggi lainnya kalah. Di Rank ada meteran 10 kalah beruntun untuk mengaktifkannya, dan dua pemain yang aktif tidak dipertemukan. Classic murni hoki.
- Waktu: jeda awal 15 dtk, giliran 15, respons REM 10, bebas 25.
- Koin awal 250; menang +50, lainnya +10. Kredit maksimal 100; menyerah atau putus −5.
- Rank: Beginner 0, Triwajik 100, Fiveting 200, Sevenlop 300, Tenwaru 700, Jack 1000, Queen 1400, King 1900, Ace Remi 2500.

## Riwayat
1. Sistem lama dilengkapi: login tanpa email, semua mode, bot, toko dan backpack, leaderboard, teman, admin, suara, VS AI offline, Road to Ace.
2. Pemilik meminta upgrade: multi-server gratis dengan failover, AI adaptif ISMCTS, iklan berhadiah. Disepakati dua server dulu (Cloudflare, Render; Koyeb tidak menerima akun gratis baru) dan email internal `username@pemain.panturaremi.my.id`.
3. `game-core`, `server-core`, server Cloudflare v2, Supabase, login Firebase, penyimpanan profil, dan server Node selesai ditulis.

## Status
- Teruji di lingkungan asli: `/health/db` tersambung; login dan main lawan bot di `/tes`.
- Ditulis, belum diverifikasi: penyimpanan `users_v2` (secret `FIREBASE_SERVICE_ACCOUNT` di v2, cek `/health/firestore`); pindah server otomatis.
- Belum di-deploy: `apps/server-node` di Render.

### Deploy Render
- New → Web Service → repo ini, region Singapore, paket Free.
- Root Directory: **kosong** (server memakai `packages/` dan `src/`).
- Build: `npm install --prefix apps/server-node`
- Start: `node apps/server-node/src/index.js`
- Env: `SUPABASE_URL`, `SUPABASE_KEY`, `FIREBASE_SERVICE_ACCOUNT`, `NODE_VERSION=22`
- Cron (mis. cron-job.org): panggil `/ping` tiap 10 menit.
- Uji: `<worker-v2>/tes?cadangan=https://<nama>.onrender.com`

## Berikutnya
1. Render + cron, verifikasi failover.
2. Simpan server aktif per room di Realtime Database supaya tamu masuk server yang sama.
3. Pindahkan tampilan game ke v2 (`apps/web`, Cloudflare Pages).
4. ISMCTS + opponent modeling, 2 persona bot, jeda 1,5–2,5 dtk, level 1–10 dari riwayat.
5. Iklan berhadiah 30 dtk (+10 koin atau +1 kredit), maks 5 per jam, jeda 30 dtk, divalidasi server.
6. Email via Resend, panel admin v2, migrasi akun lama, fitur toko/teman/Forth REM di v2.

## Sebelum rilis
- Tinjau keamanan login admin sistem lama, dan pastikan kredensial bawaan sudah diganti.
- Pastikan Rules Firestore dan Realtime Database menolak akses publik.
