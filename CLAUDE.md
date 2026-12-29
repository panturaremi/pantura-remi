# CLAUDE.md — Pantura Remi

Game kartu remi online (2–4 pemain, 13 kartu, tanpa joker). Dokumen ini untuk melanjutkan pekerjaan di sesi atau akun Claude lain. Kondisi per 30 Desember 2026.

## Cara bekerja
- Balas dalam Bahasa Indonesia yang sederhana. Pemilik bekerja dari HP, jadi beri langkah ketuk demi ketuk.
- Repo ini publik. Jangan commit kunci, password, atau data pemain. Jangan minta secret dikirim lewat chat.
- **Lebih dari satu orang (dan lebih dari satu sesi Claude) mengerjakan repo ini.** Tepat sebelum mengubah file, cek commit terbaru dan baca ulang file itu. Jangan menulis ulang file dari ingatan.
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

Sistem lama berlapis lewat pewarisan kelas. Lapisan teratas `src/game/room-bots.js` (diimpor `worker.js`); ikuti `import` ke bawah sampai `room-engine.js`. Hati-hati nama method bentrok antar lapisan.

Skrip tampilan dimuat dari daftar di `public/coin-engine.js`. Halaman utama disajikan dari file statis. Panel admin hanya di subdomain khusus (lihat `worker.js`); tambahan panel ada di `src/admin/panel-*.js`.

Salinan data pemain disimpan di Durable Object dan dipakai sampai sehari, supaya read Firestore hemat. Edit langsung di Firebase Console tidak segera terbaca.

Akun dengan ID kurang dari 6 digit adalah cadangan nama bot dan tidak masuk leaderboard.

## Struktur v2
- `packages/game-core` (aturan murni), `packages/server-core`, `packages/ai`.
- `apps/server-cf` (route `/tes`, `/health/db`, `/health/firestore`, `/ping`, `/ws`), `apps/server-node`, `apps/web`.
- Aturan baru di bawah belum dipindah ke v2.

Tes: `node --test` di `packages/game-core` dan `packages/server-core`.

## Aturan permainan (sistem lama)
- Urutan jenis: ♦ < ♣ < ♥ < ♠. Angka tunggal: 3 terendah; 2 adalah REM.
- Ronde awal dimulai pemegang 3♦ dan wajib 1 kartu (3♦).
- Kombinasi: tunggal (harus sejenis, kecuali 2), Tris, Oss (Full House), Forth, Seri, Seri Flush (min. 3). Tanpa pasangan.
- Tris dan Oss: 2 paling rendah, As paling tinggi. Info "kartu tertua" di hasil juga menganggap As tertinggi.
- Seri biasa bisa dilawan Seri Flush hanya kalau jumlah kartu sama dan lebih tua (angka, lalu jenis).
- Tris As, Oss As, dan seri berisi A♠ tidak ada lawannya: pelempar langsung jalan lagi.
- Buang 2 lagi sesudah REM saat bebas: jadi kartu biasa, bukan REM, tidak membuat dominan.
- BOM: Forth hanya untuk membalas REM pertama lawan. Seri Flush 5+ membom REM pertama, atau REM berikutnya hanya kalau REM pertama dibom.
- REM yang dilewati tanpa BOM menghanguskan BOM; REM berikutnya langsung memberi giliran lagi.
- Forth REM (empat kartu 2): langsung menang.
- Kredit skor (maks 100): Rank minimal 85, Challenge minimal 80. Game Classic yang diselesaikan +1.
- Koin awal 250; menang +50, lainnya +10.
- Rank: Beginner 0, Triwajik 100, Fiveting 200, Sevenlop 300, Tenwaru 700, Jack 1000, Queen 1400, King 1900, Ace Remi 2500.

## Riwayat
1. Sistem lama: semua mode, bot, toko, leaderboard, teman, admin, suara, VS AI offline.
2. Upgrade v2 dimulai.
3. Challenge, Achievement (dengan waktu WIB), MCTS, Bot Pro, profil pemain.
4. Batas percobaan login, admin di subdomain, logo dan info mesin pencari.
5. Store, Backpack, ping, AFK, anti-macet, maintenance, catatan kuota.
6. Bot Pro dikelola di panel admin (awal 3000 poin), tab Bot Pro di leaderboard, peringatan dan syarat kredit skor.
7. Bot Berbakat menahan 2 selama lawan masih mungkin memegang BOM.

## Status
- Banyak perubahan terbaru hanya lulus tes tiruan, belum diverifikasi di game asli: aturan REM, bot, leaderboard bot, panel bot, syarat dan pemulihan kredit.
- Server cadangan: Mode Cadangan Supabase (`public/cadangan.js`) berjalan tetapi aturannya tertinggal. Back4app ditolak (alamat gratis hanya 60 menit). Branch `cadangan-node` (kode game asli di Node) belum diuji dengan kode asli; login dan daftar gagal saat dicoba.
- Supabase juga dipakai untuk catatan kuota dan v2. Jangan dihapus.
- Search Console: peta situs sudah dikirim, terakhir berstatus belum bisa diambil.

## Berikutnya
1. Verifikasi fitur terbaru di game asli.
2. Poin Ranked baru: disarankan +20 / 0 / −8 / −12; menunggu nama 7 tier, cara konversi poin lama, dan keputusan poin di meja berisi bot.
3. Perbarui atau ganti server cadangan.
4. v2: room dua HP, tampilan, ISMCTS, iklan berhadiah, email, panel admin, migrasi akun.
5. Bahasa Indonesia/Inggris, termasuk suara.

## Sebelum rilis
- Tinjau keamanan sistem lama.
- Pastikan Rules Firestore dan Realtime Database menolak akses publik selain yang tertulis di `firebase/`.
