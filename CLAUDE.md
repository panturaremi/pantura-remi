# CLAUDE.md — Pantura Remi

Game kartu remi online (2–4 pemain, 13 kartu, tanpa joker). Dokumen ini untuk melanjutkan pekerjaan di sesi atau akun Claude lain. Kondisi per 26 Desember 2026.

## Cara bekerja
- Balas dalam Bahasa Indonesia yang sederhana. Pemilik bekerja dari HP, jadi beri langkah ketuk demi ketuk.
- Repo ini publik. Jangan commit kunci, password, atau data pemain. Jangan minta secret dikirim lewat chat.
- Lebih dari satu orang mengerjakan repo ini: cek commit terbaru sebelum mengubah file.
- Uji kode sebelum push, dan katakan jujur mana yang belum diuji.
- **Push ke `main` langsung men-deploy game yang sedang online.** Hati-hati mengubah `worker.js`, `wrangler.toml`, `public/`, dan `src/`.
- Build preview Cloudflare untuk branch selain `main` gagal karena `wrangler.toml` belum punya blok `previews`.
- Perbarui "Status" dan "Riwayat" di file ini setiap selesai mengerjakan sesuatu.

## Dua sistem yang berjalan berdampingan
| | Lama (online) | Baru (v2, dalam pengerjaan) |
|---|---|---|
| Worker | `pantura-remi` (panturaremi.my.id) | `pantura-remi-v2` (workers.dev) |
| Kode | `worker.js`, `src/`, `public/` | `apps/`, `packages/` |
| Data | Firestore `players`, Durable Object | Firebase Auth, Firestore `users_v2`, Supabase, RTDB `rooms` |

Sistem lama, urutan pewarisan: `room-engine → room-modes → room-account → room-shop → room-queue → forth-rem → challenge → achievement → mcts → room-security → room-board → reveal`. Hati-hati nama method bentrok antar lapisan (pernah terjadi pada `record`). Panel admin hanya dilayani di subdomain khusus (lihat `worker.js`). Skrip tampilan dimuat dari `public/coin-engine.js`.

Akun dengan ID kurang dari 6 digit adalah cadangan nama bot dan tidak masuk leaderboard.

## Struktur v2
- `packages/game-core` — aturan murni (tanpa jaringan/jam). Sumber kebenaran aturan.
- `packages/server-core` — room, timer, checkpoint dengan fencing, adapter Supabase/Firebase/Firestore.
- `packages/ai` — bot sederhana (`simple.js`). ISMCTS belum dipindah ke v2 (ada di `src/game/mcts.js`).
- `apps/server-cf` — Worker + Durable Object. Route `/tes`, `/health/db`, `/health/firestore`, `/ping`, `/ws`.
- `apps/server-node` — server cadangan.
- `apps/web` — baru berisi konfigurasi web Firebase.
- `firebase/database.rules.json` — Rules Realtime Database (dipasang manual di konsol).
- Skema Supabase (`active_matches`, `match_logs`, `bot_adaptation_profiles`, `ad_reward_logs`) sudah dijalankan.

Tes: `node --test` di `packages/game-core` dan `packages/server-core`.

## Aturan permainan
- Urutan jenis: ♦ < ♣ < ♥ < ♠. Angka: 3 terendah, 2 tertinggi.
- Ronde awal dimulai pemegang 3♦ dan wajib menyertakannya.
- Kombinasi: tunggal (harus sejenis, kecuali 2), tris, Full House (Oss), Forth, Seri, Seri Flush (min. 3). Tanpa pasangan.
- Full House hanya sah jika angka tris lebih tinggi dari pasangannya.
- Di Seri, 2 paling kecil dan As paling tinggi; dibandingkan dari kartu tertua.
- Seri biasa bisa dilawan Seri Flush hanya kalau lebih tua (angka, lalu jenis). Sudah di sistem lama; v2 belum diperiksa.
- Kartu 2 (Rem) memicu REM, kecuali dibuang saat bebas. Forth atau Seri Flush 5+ adalah BOM.
- BOM terhadap pemegang REM: 4 pemain = menang; 2–3 pemain = hanya mematahkan REM.
- Forth REM (empat kartu 2): langsung menang.
- Waktu: jeda awal 15 dtk, giliran 15, respons REM 10, bebas 25.
- Koin awal 250; menang +50, lainnya +10. Kredit maksimal 100; menyerah atau putus −5.
- Rank: Beginner 0, Triwajik 100, Fiveting 200, Sevenlop 300, Tenwaru 700, Jack 1000, Queen 1400, King 1900, Ace Remi 2500.

## Riwayat
1. Sistem lama: login tanpa email, semua mode, bot, toko, leaderboard, teman, admin, suara, VS AI offline.
2. Upgrade v2 dimulai: `game-core`, `server-core`, server Cloudflare v2, Supabase, login Firebase, server Node.
3. Sistem lama: mode Challenge, Achievement, MCTS untuk bot Challenge, kartu penutup dan animasi Forth REM, kilat REM, notifikasi menetap.
4. v2: buat/gabung room di `/tes`, server tiap room dicatat di RTDB. Server cadangan dilewati dulu (Render meminta kartu).
5. Sistem lama: Geng Cupu level tinggi memakai MCTS, batas percobaan login/OTP, username unik, aturan Seri vs Seri Flush, admin dipindah ke subdomain, logo dan info mesin pencari.

## Status
- Teruji di lingkungan asli: `/health/db`; login dan main lawan bot di `/tes`; subdomain admin bisa dibuka (sebelum `/yuki` di domain utama ditutup).
- Ditulis, belum diverifikasi: `users_v2` (cek `/health/firestore`), room lewat RTDB, pindah server otomatis, perubahan terbaru di sistem lama.
- Search Console: peta situs sudah dikirim, terakhir berstatus belum bisa diambil.
- Branch belum digabung: `gaya-main` (bot mempelajari gaya pemain, belum terbukti lebih kuat), `cadangan-supabase` (wasit cadangan versi kecil di Edge Function; lulus tes tiruan, belum dipasang di Supabase).
- Server cadangan: Supabase Edge Function dipilih. `apps/server-node` di Render ditunda.

## Berikutnya
1. Pasang tabel `remi_rooms` dan fungsi `remi` di Supabase, lalu uji (branch `cadangan-supabase`).
2. Verifikasi room mabar v2 dengan dua HP.
3. Pindahkan tampilan game ke v2 (`apps/web`, Cloudflare Pages).
4. ISMCTS + opponent modeling di `packages/ai`, 2 persona bot, jeda 1,5–2,5 dtk, level 1–10 dari riwayat.
5. Iklan berhadiah 30 dtk (+10 koin atau +1 kredit), maks 5 per jam, jeda 30 dtk, divalidasi server.
6. Email via Resend, panel admin v2, migrasi akun lama, fitur lama di v2.
7. Bahasa Indonesia/Inggris (belum dibuat di sistem mana pun).

## Sebelum rilis
- Tinjau keamanan sistem lama, termasuk login admin.
- Pastikan Rules Firestore dan Realtime Database menolak akses publik selain yang tertulis di `firebase/`.
