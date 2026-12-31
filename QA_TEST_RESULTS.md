# QA Test Results — QRdoodle v2

## Ringkasan Teknologi
- **Arsitektur**: Pure Static Frontend (HTML5, CSS3, Vanilla JS — tanpa backend, tanpa database, tanpa server-side auth).
- **File Utama**: `index.html` (388 baris), `styles.css` (1.148 baris), `app.js` (2.609 baris), `LICENSE` (MIT).
- **Library Eksternal**: `qrcode-generator@1.4.4`, `jsqr@1.4.0`, Google Fonts.

## Inventarisasi Fitur & Hasil Uji

| ID | Modul / Fitur | Skenario Uji | Status | Catatan |
|---|---|---|---|---|
| TC-001 | Static Syntax | `node --check app.js` & `vm.Script` | PASS | Tidak ada error sintaks JS |
| TC-002 | DOM Integrity | Verifikasi 68 `getElementById` di `app.js` terhadap 76 `id` di `index.html` | PASS | `0` ID yang hilang/mismatch |
| TC-003 | QR Generator | PureQR internal + `drawFinder` + alignment + inti gelap modul data | PASS | Diperbaiki pada commit `fd46af7` |
| TC-004 | Status Badge | Penghapusan teks `0/4 PERLU FIX` | PASS | Badge disembunyikan saat warn, tampil saat `SCAN OK` |
| TC-005 | Security — XSS | Audit seluruh 6 penggunaan `innerHTML` di `app.js` | PASS | Semua statis/hardcoded, tanpa input pengguna |
| TC-006 | Security — Dangerous APIs | Pencarian `eval`, `new Function`, `document.write`, `fetch`, `localStorage`, `postMessage` | PASS | 0 temuan |
| TC-007 | Security — SRI CDN | Pemeriksaan atribut `integrity` pada script eksternal | FAIL | `BUG-002`: belum ada SRI pada jsDelivr |
| TC-008 | Asset Integrity | Pemeriksaan referensi lokal (`styles.css`, `app.js`, `./og-cover.png`) | FAIL | `BUG-001`: `./og-cover.png` tidak ditemukan |
| TC-009 | Responsive CSS | Audit media queries (`1060px`, `980px`, `760px`, `600px`, `420px`) | PASS | 6 aturan `@media` mencakup mobile s/d desktop |
| TC-010 | Auth / Backend / DB | Pengujian login, CRUD server, SQLi, IDOR, CSRF | BLOCKED | N/A — aplikasi 100% client-side statis tanpa backend/DB |
| TC-011 | Cross-Browser / Visual | Pengujian visual langsung di Chrome/Edge/Firefox | BLOCKED | Browser automation tidak dijalankan pada sesi ini |

**Ringkasan**: Total **11** test case — **7 PASS**, **2 FAIL**, **2 BLOCKED/N/A**.
