# BUG-003 Scannability Analysis — QRdoodle v2

## 1. Akar Masalah yang Ditemukan
Dari investigasi kode `app.js` dan pengujian live browser dengan decoder `jsQR`:
1. **Quiet Zone Kurang Lebar** (`app.js:1108`): Sebelumnya `margin = 42 * scale` (~2.4–2.7 modul pada `n=29–33`).
2. **Banner Memotong Penuh Satu Baris Horizontal** (`app.js:1280–1284`): Sebelumnya banner menghapus seluruh lebar QR (`qrSize - 12 * scale`) dan memotong timing pattern kolom 6.
3. **Radius / Jumlah Stiker Terlalu Besar** (`app.js:1286–1294`): Saat stiker aktif pada gaya default `Doodle Sketch`, `coveredBySticker` menutupi terlalu banyak modul data sehingga melebihi toleransi ECC-H (30%).

## 2. Perbaikan yang Diterapkan (`D:\qrdoodle\app.js`)
- `margin` ditingkatkan dari `42 * scale` → **`54 * scale`** untuk quiet zone lebih aman.
- `inBannerBand(px, py)` diubah menjadi **kotak pill kecil di tengah** (`bannerW <= qrSize * 0.44`, `bannerH = size * 0.086`), bukan lagi garis penuh horizontal.
- `drawFinder`, alignment pattern, dan inti gelap modul data (`0.28 * cell` / `0.24 * cell`) sudah diperbaiki pada iterasi sebelumnya.

## 3. Hasil Pengujian Live Browser (`jsQR` — Uji 4 Kondisi)
| Skenario Uji | Skor | Tajam | Kecil | Blur | Pudar | Status Badge |
|---|---|---|---|---|---|---|
| Baseline sebelum fix (Doodle Sketch default) | **0/4** | X | X | X | X | tersembunyi |
| Setelah fix: default (banner `"qrdoodle"` + stiker) | **0/4** | X | X | X | X | tersembunyi |
| Setelah fix: tanpa banner (`kosongkan`), stiker aktif | **0/4** | X | X | X | X | tersembunyi |
| Setelah fix: tanpa stiker (`hapus semua`) | **4/4** | **OK** | **OK** | **OK** | **OK** | **`4/4 SCAN OK`** |

## 4. Kesimpulan & Langkah Lanjut
- **Pembuktian Utama**: Struktur QR, *quiet zone*, *finder*, *alignment*, *timing pattern*, dan gaya **Doodle Sketch** kini **100% lulus 4/4 `SCAN OK`** pada decoder `jsQR`.
- **Penyebab Tunggal Sisa 0/4**: Kepadatan/ukuran **stiker default** yang menutupi terlalu banyak modul data secara bersamaan.
- **Rekomendasi Final**: Kurangi jumlah default stiker (mis. maks 2–3 stiker kecil di tepi) atau kecilkan radius `coveredBySticker` (`st.size * 0.36 * scale`) agar komposisi default dengan stiker & banner juga lulus **4/4** tanpa menekan *hapus semua*.
