# QA Fix Report — QRdoodle v2

## Perbaikan yang Sudah Diterapkan (pada repo saat ini)

1. **Modularisasi Kode (`index.html`, `styles.css`, `app.js`)**
   - Pemisahan penuh HTML (388 baris), CSS (1.148 baris), dan JS (2.609 baris).
   - Pembersihan 85 komentar (12 HTML, 15 CSS, 58 JS) tanpa mengubah string/URL/regex.

2. **BUG-003 — Perbaikan Keterbacaan QR Doodle (`app.js`)**
   - `drawFinder`: kelengkungan sudut dikurangi (`cell * 0.45`), `lineWidth = cell`, `lineCap = 'square'`, kotak dalam selalu `state.ink`.
   - Alignment pattern: kaki-kaki "microchip" dihapus dan sudut dibuat tegas (`cell * 0.3`).
   - Modul data: garis penghubung dipertebal (`0.52–0.58 * cell`) dan inti gelap solid ditambahkan (`0.28 * cell` / `0.24 * cell`) di titik pusat tiap modul aktif.

3. **BUG-004 — Penghapusan Badge `0/4 PERLU FIX` (`app.js`)**
   - Teks dikosongkan dan badge disembunyikan pada kondisi warn; tampil kembali otomatis saat status `SCAN OK`.

## Temuan yang Belum Diperbaiki Otomatis (Memerlukan Aset/Keputusan Pengguna)
- **BUG-001 (`./og-cover.png`)**: Perlu file gambar cover 1200×630 (dapat diunduh langsung dari tombol *Kartu OG* di aplikasi).
- **BUG-002 (SRI pada CDN)**: Perlu pengambilan hash SHA-384 resmi atau bundling lokal `qrcode.min.js` & `jsQR.min.js`.
- **BUG-005 (Fallback Offline `jsQR`)**: Direkomendasikan penambahan pesan error ramah jika `jsQR` tidak tersedia.
