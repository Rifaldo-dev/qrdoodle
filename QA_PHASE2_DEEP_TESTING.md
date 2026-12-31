# QA Phase 2 Deep Testing Report — QRdoodle v2

## Ringkasan Pengujian Live Browser
- **URL Uji**: `http://127.0.0.1:4173` (Node.js static HTTP server lokal)
- **Browser Automation**: Terverifikasi (kunjungan origin `http://127.0.0.1:4173`, screenshot tersimpan)
- **Console Errors**: **0 error**
- **Network Errors**: **0 gagal** pada aset lokal (`/`, `/styles.css`, `/app.js` seluruhnya HTTP 200 OK)

## Hasil Functional Testing (Live)
| ID | Fitur | Hasil | Catatan |
|---|---|---|---|
| P2-001 | Initial Page Load & Skeleton | PASS | Skeleton overlay hilang, canvas render normal (447.3×447.3 desktop, 321.3×321.3 mobile) |
| P2-002 | Preset Tabs (`URL`, `WiFi`, `WA`, `Teks`, `QRIS`) | PASS | Semua 5 tab mengubah input & placeholder dengan benar |
| P2-003 | Input URL & Matrix Update | PASS | `https://qrdoodle.test/qa` mengubah readout dari `33x33 · ECC-H` ke `29x29 · ECC-H` |
| P2-004 | Status Badge (`0/4 PERLU FIX`) | PASS | Tidak muncul di DOM maupun UI (`BUG-004` terverifikasi FIXED) |
| P2-005 | Galeri 18 Gaya Modal | PASS | Modal terbuka, filter kategori & kartu gaya tampil, tutup normal |
| P2-006 | Export Modal | PASS | Semua 5 opsi ekspor tampil (`GIF Animasi`, `PNG HD`, `SVG Vektor`, `Kartu OG`, `Video Animasi Goresan`) |
| P2-007 | Uji 4 Kondisi (`jsQR` decoder) | **FAIL** | Toast melaporkan `Uji 4 Kondisi (0/4): Tajam X · Kecil X · Blur X · Pudar X` |
| P2-008 | Responsive Mobile `375×667` | PASS | 0 horizontal overflow (`body` 360px), header & canvas rapi |
| P2-009 | Responsive Laptop `1366×768` | PASS | 0 horizontal overflow (`body` 1350.67px), layout 3 kolom rapi |

## Verifikasi Ulang Bug Fase 1
- **BUG-001 (`./og-cover.png`)**: **Open** — file belum ada di root repo (tidak menyebabkan error saat page load karena hanya di `<meta>` tag).
- **BUG-002 (SRI CDN)**: **Open** — script CDN belum memakai atribut `integrity` dan `crossorigin`.
- **BUG-003 (QR Scannability)**: **Reopened (High)** — meski `drawFinder`, alignment, dan inti gelap sudah diperbaiki, pengujian live `uji 4 kondisi` menggunakan `jsQR` masih menghasilkan **0/4** pada gaya default (`Doodle Sketch` dengan banner & stiker).
- **BUG-004 (`0/4 PERLU FIX` badge)**: **Verified Fixed** — teks tidak muncul lagi di DOM/UI.
- **BUG-005 (Fallback `jsQR` offline)**: **Verified / Already Handled** — `decodeQrisImageFile` (`app.js:2193-2196`) sudah memiliki pengecekan `typeof jsQR !== 'function'` dengan toast ramah.

## Status Akhir Fase 2
**NOT READY** (karena fitur inti *scannability* QR pada gaya default masih menghasilkan `0/4` pada uji decoder independen `jsQR`). Disarankan menggunakan mode render modul yang lebih tegas atau menurunkan ukuran/jumlah stiker & banner pada gaya default lalu menguji ulang `uji 4 kondisi` hingga minimal `3/4` atau `4/4 SCAN OK`.
