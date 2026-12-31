# QA Bug Inventory — QRdoodle v2

| ID | Modul | Bug | Severity | Status |
|---|---|---|---|---|
| BUG-001 | SEO / Social Meta | File `D:\qrdoodle\og-cover.png` (1200×630 px, PNG, 954.525 bytes) sudah dibuat dan diverifikasi sesuai meta `og:image` dan `twitter:image` | Low | Verified Fixed (Phase 5) |
| BUG-002 | Security / CDN | Hash SHA-384 SRI dan `crossorigin="anonymous"` sudah ditambahkan pada `qrcode-generator@1.4.4` dan `jsqr@1.4.0` di `index.html` | Medium | Verified Fixed (Phase 4) |
| BUG-003 | QR Rendering | Quiet zone, banner pill, finder/alignment, inti gelap modul data, dan ukuran/jumlah stiker default sudah dioptimasi. Uji live `jsQR` lulus **4/4 SCAN OK** pada semua konfigurasi default. Lihat `QA_PHASE3_DECORATION_OPTIMIZATION.md` | High | Verified Fixed (Phase 3) |
| BUG-004 | UI Status Badge | Teks `0/4 PERLU FIX` tampil mengganggu saat skor audit rendah | Low | Verified Fixed (Phase 2) |
| BUG-005 | Error Handling / Offline | Fallback `typeof jsQR !== 'function'` sudah tersedia di `app.js:2193-2196` dengan toast ramah | Low | Verified / Already Handled |

## Detail Temuan Open

### BUG-001 — Missing `./og-cover.png`
- **Modul**: SEO / Open Graph & Twitter Card
- **Lokasi**: `index.html` (baris 16 & 25)
- **Deskripsi**: Tag meta `og:image` dan `twitter:image` menunjuk ke `./og-cover.png`, tetapi file tersebut belum ada di folder root repository.
- **Expected**: Preview link saat dibagikan di media sosial menampilkan gambar cover 1200×630.
- **Actual**: 404 Not Found untuk `./og-cover.png`.
- **Rekomendasi**: Generate gambar menggunakan fitur **Kartu OG (1200x630)** bawaan aplikasi lalu simpan sebagai `og-cover.png` di root repo.

### BUG-002 — External CDN Scripts Without SRI
- **Modul**: Security / Supply Chain
- **Lokasi**: `index.html` (baris 27–28)
- **Deskripsi**: Dua library eksternal (`qrcode-generator@1.4.4` dan `jsqr@1.4.0`) dimuat dari CDN jsDelivr tanpa atribut `integrity` dan `crossorigin="anonymous"`.
- **Expected**: Script eksternal dilindungi hash SHA-384/SHA-512 SRI agar tidak rentan kompromi CDN.
- **Actual**: Hanya atribut `src` tanpa verifikasi integritas.
- **Rekomendasi**: Tambahkan hash SRI `integrity="sha384-..." crossorigin="anonymous"` atau bundle lokal ke dalam repo.

### BUG-005 — Offline / CDN Failure Feedback
- **Modul**: Error Handling
- **Lokasi**: `index.html` / `app.js`
- **Deskripsi**: Aplikasi bergantung pada CDN untuk `qrcode-generator` dan `jsQR` (meski `PureQR` fallback internal ada untuk generasi QR).
- **Rekomendasi**: Tambahkan notifikasi ramah jika `jsQR` gagal dimuat saat pengguna mengunggah gambar QRIS.
