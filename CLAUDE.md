# CLAUDE.md — Pantura Remi

Game kartu remi online (2–4 pemain, 13 kartu, tanpa joker). Dokumen ini untuk melanjutkan pekerjaan di sesi atau akun Claude lain. Kondisi per 27 Desember 2026.

## Cara bekerja
- Balas dalam Bahasa Indonesia yang sederhana. Pemilik bekerja dari HP, jadi beri langkah ketuk demi ketuk.
- Repo ini publik. Jangan commit kunci, password, atau data pemain. Jangan minta secret dikirim lewat chat.
- **Lebih dari satu orang (dan lebih dari satu sesi Claude) mengerjakan repo ini.** Tepat sebelum mengubah file, cek commit terbaru dan baca ulang file itu. Jangan menulis ulang file dari ingatan: `coin-engine.js` pernah kehilangan skrip karena ini.
- Uji kode sebelum push, dan katakan jujur mana yang belum diuji.
- **Push ke `main` langsung men-deploy game yang sedang online.**
- Build preview Cloudflare untuk branch selain `main` gagal karena `wrangler.toml` belum punya blok `previews`.
- Perbarui "Status" dan "Riwayat" di file ini setiap selesai mengerjakan sesuatu.

## Dua sistem yang berjalan berdampingan
| | Lama (online) | Baru (v2, dalam pengerjaan) |
|---|---|---|
| Worker | `pantura-remi` (panturaremi.my.id) | `pantura-remi-v2` (workers.dev) |
| Kode | `worker.js`, `src/`, `public/` | `apps/`, `packages/` |
| Data | Firestore `players`, Durable Object | Firebase Auth, Firestore `users_v2`, Supabase, RTDB `rooms` |

Sistem lama, urutan pewarisan (dari dasar): `room-engine → room-modes → room-account → room-shop → room-queue → forth-rem → challenge → achievement → mcts → room-security → room-board → room-ping → room-rules → room-guard → reveal`. Hati-hati nama method bentrok antar lapisan.

Skrip tampilan dimuat dari daftar di `public/coin-engine.js`. Halaman utama disajikan langsung dari file statis (tidak memakai kuota Worker). Panel admin hanya di subdomain khusus (lihat `worker.js`).

Akun dengan ID kurang dari 6 digit adalah cadangan nama bot dan tidak masuk leaderboard.

## Struktur v2
- `packages/game-core` — aturan murni. `packages/server-core` — room, timer, checkpoint, adapter. `packages/ai` — bot sederhana.
- `apps/server-cf` — Worker + Durable Object. Route `/tes`, `/health/db`, `/health/firestore`, `/ping`, `/ws`.
- `apps/server-node` — server cadangan (belum dipakai). `apps/web` — baru konfigurasi web Firebase.
- `firebase/database.rules.json` dipasang manual di konsol.
- Aturan baru di bawah **belum** dipindah ke v2.

Tes: `node --test` di `packages/game-core` dan `packages/server-core`.

## Aturan permainan (sistem lama)
- Urutan jenis: ♦ < ♣ < ♥ < ♠. Angka tunggal: 3 terendah, 2 tertinggi.
- Ronde awal dimulai pemegang 3♦ dan wajib 1 kartu (3♦).
- Kombinasi: tunggal (harus sejenis, kecuali 2), Tris, Oss (Full House), Forth, Seri, Seri Flush (min. 3). Tanpa pasangan.
- Oss hanya sah jika pasangannya lebih rendah dari trisnya (urutan 2 tertinggi).
- Perbandingan Tris dan Oss: **2 paling rendah, As paling tinggi**.
- Seri: 2 paling kecil, As paling tinggi. Seri biasa bisa dilawan Seri Flush hanya kalau lebih tua (angka, lalu jenis).
- Kombinasi tanpa lawan (Tris As, Oss As, seri berisi A♠): pemain lain otomatis lewat.
- Kartu 2 (Rem) memicu REM, kecuali dibuang saat bebas. Forth atau Seri Flush 5+ adalah BOM.
- BOM terhadap pemegang REM: 4 pemain = menang; 2–3 pemain = hanya mematahkan REM.
- **BOM hangus:** kalau REM dilewati semua pemain tanpa BOM, sampai game selesai Forth tidak bisa dipakai, Seri Flush 5+ tetap seri flush tanpa daya BOM, dan REM berikutnya langsung memberi giliran lagi.
- Forth REM (empat kartu 2): langsung menang.
- AFK/putus 30 detik dianggap keluar.
- Koin awal 250; menang +50, lainnya +10. Kredit maksimal 100.
- Rank: Beginner 0, Triwajik 100, Fiveting 200, Sevenlop 300, Tenwaru 700, Jack 1000, Queen 1400, King 1900, Ace Remi 2500.

## Riwayat
1. Sistem lama: login tanpa email, semua mode, bot, toko, leaderboard, teman, admin, suara, VS AI offline.
2. Upgrade v2 dimulai: `game-core`, `server-core`, server Cloudflare v2, Supabase, login Firebase, server Node.
3. Mode Challenge, Achievement, MCTS bot Challenge, Bot Pro di Rank, leaderboard bertier, profil pemain.
4. Batas percobaan login/OTP, username unik, admin di subdomain, logo dan info mesin pencari.
5. Layar menghubungkan, ping, hitung mundur AFK, mode Edit dan tampilan desktop, jeda Lewat 1 detik.
6. Aturan baru (lihat di atas), Store dua tab (efek kartu, aksesoris), Backpack, keluar otomatis saat room sudah dihapus.
7. Mode Cadangan lewat Supabase Edge Function (branch `cadangan-supabase`, tombol di `public/cadangan.js`).
8. Anti-macet (`room-guard.js`): batas tunggu database 3 detik, giliran lewat waktu dipaksa jalan, lama database dicatat di log.

## Status
- Fungsi Supabase `remi` versi awal (buat/gabung/main) teruji di Supabase asli. Versi dengan bot lewat GitHub Actions belum dipastikan. Fungsi ini belum mengikuti aturan BOM hangus dan urutan Tris baru, serta belum punya batas percobaan.
- Anti-macet: lulus tes tiruan, belum diverifikasi di game asli. Cari `db` dan `macet` di log Worker `pantura-remi` untuk membuktikan penyebab.
- Daftar pemain dibaca maksimal 200 akun dalam satu permintaan (`pageSize=200`).
- Search Console: peta situs sudah dikirim, terakhir berstatus belum bisa diambil.
- Branch belum digabung: `gaya-main` (belum terbukti lebih kuat).

## Berikutnya
1. Periksa log `db` dan `macet` setelah dipakai bermain.
2. Baca daftar pemain bertahap (lebih dari 200 akun).
3. Server cadangan yang memakai kode game yang sama (rencana: Node di Back4app, belum dibuat).
4. v2: verifikasi room dua HP, pindahkan tampilan, ISMCTS di `packages/ai`, iklan berhadiah, email Resend, panel admin, migrasi akun.
5. Bahasa Indonesia/Inggris, termasuk suara.

## Sebelum rilis
- Tinjau keamanan sistem lama.
- Pastikan Rules Firestore dan Realtime Database menolak akses publik selain yang tertulis di `firebase/`.
