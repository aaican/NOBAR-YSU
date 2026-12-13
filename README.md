# NOBAR AMAL "The Sun Gazer" — Aplikasi Pemesanan Tiket

Aplikasi web pemesanan tiket nonton bareng (gaya pemesanan tiket bioskop online)
untuk acara **NOBAR AMAL "The Sun Gazer"** di **CGV fX Sudirman**,
**Sabtu, 26 Desember 2026 pukul 09.30 WIB**.
Harga **Rp 100.000 per kursi** (termasuk tiket + donasi Palestina).

## Alur Pemesanan

1. **Data Pemesan** (`/`) — pembeli mengisi **nama** dan **nomor WhatsApp**.
   Nomor divalidasi dan dinormalisasi ke format `62…`.
2. **Pilih Tempat Duduk** (`/kursi`) — denah kursi sesuai gambar denah studio
   (baris J–B kursi 3–17, baris A kursi 1–18, total **138 kursi**).
   Klik nomor kursi untuk memilih (maks. 10 kursi per pesanan).
   Kursi yang sudah dipesan tampil abu-abu bergaris dan **tidak bisa diklik**.
   Denah diperbarui otomatis tiap 5 detik.
3. **Pemesanan Berhasil** (`/sukses?kode=…`) — notifikasi berhasil, e-tiket dengan
   kode pemesanan, instruksi pembayaran (Bank Muamalat 303 911 7070 a.n. Yayasan
   Satu Umat / QRIS), tombol konfirmasi WhatsApp ke panitia, dan tombol
   **Masuk Dashboard Admin**.

Server mengecek ketersediaan kursi dan menyimpan pesanan secara atomik,
sehingga dua pembeli tidak mungkin mendapatkan kursi yang sama (pembeli kedua
mendapat pesan bahwa kursinya sudah diambil).

## Dashboard Admin (`/admin`)

Login di `/admin/login`:

| Username | Password     |
|----------|--------------|
| `ysu70`  | `Bulungan70` |

Fitur:
- Ringkasan: kursi terjual/tersisa, jumlah pesanan, total nilai, total sudah dibayar.
- Tabel laporan pemesanan (kode, nama, WhatsApp, kursi, total, status, waktu)
  dengan pencarian & filter status.
- Ubah status: **Tandai Lunas**, **Batalkan** (kursi dibuka kembali), **Aktifkan**.
- Denah kursi terisi (arahkan kursor untuk melihat nama pemesan).
- **Unduh CSV** (bisa dibuka di Excel).

Halaman dan API admin hanya bisa diakses setelah login (sesi via cookie
HttpOnly, berlaku 8 jam; dibatasi 10 percobaan login gagal per 15 menit per IP).

## Menjalankan Secara Lokal

Butuh Node.js 18+.

```bash
npm install
```

```bash
npm start
```

Buka http://localhost:3000. Menjalankan tes:

```bash
npm test
```

### Konfigurasi (opsional, via environment variable)

| Variabel         | Default        | Keterangan                                          |
|------------------|----------------|-----------------------------------------------------|
| `PORT`           | `3000`         | Port server                                         |
| `DATA_DIR`       | `./data`       | Folder penyimpanan data pesanan (`bookings.json`)   |
| `ADMIN_USERNAME` | `ysu70`        | Username admin                                      |
| `ADMIN_PASSWORD` | `Bulungan70`   | Password admin                                      |
| `NODE_ENV`       | –              | `production` → cookie admin memakai flag `Secure`   |
| `TRUST_PROXY`    | –              | `1` bila berada di belakang reverse proxy           |

Data pesanan disimpan di `data/bookings.json` (tidak ikut di-commit).
Backup file ini secara berkala. Untuk hosting, gunakan server yang
**disk-nya persisten** dan jalankan **satu proses** Node.js (penyimpanan
berbasis file tidak cocok untuk hosting serverless).

## Struktur

```
server.js              # titik masuk
src/app.js             # route API & halaman, auth admin
src/store.js           # penyimpanan JSON + penguncian kursi
src/seats.js           # definisi denah kursi
src/event.js           # info acara (harga, jadwal, rekening, kontak)
public/                # halaman pembeli (index, kursi, sukses), CSS, JS, gambar
views/                 # halaman admin (login & dashboard)
test/app.test.js       # tes otomatis
```

Info acara (harga, jadwal, rekening, kontak) bisa diubah di `src/event.js`;
teks yang tampil di halaman HTML ada di `public/*.html`.
