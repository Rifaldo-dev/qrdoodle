# QA Regression Report — QRdoodle v2

| Pemeriksaan | Perintah / Metode | Hasil |
|---|---|---|
| Validasi Sintaks JS | `node --check app.js` / `vm.Script` | PASS (0 error) |
| Konsistensi DOM ID | Audit statis 68 `getElementById` vs 76 `id` | PASS (0 mismatch) |
| Audit XSS (`innerHTML`) | Pemeriksaan seluruh 6 baris `innerHTML` | PASS (100% statis) |
| Asset Check | Cek keberadaan file lokal | WARN (`./og-cover.png` belum ada) |
| Git Integrity | `git status` & `git log -n 5` | PASS (`main` bersih di `fd46af7`) |

Tidak ditemukan regresi fungsional maupun sintaksis dari perubahan yang sudah diterapkan.
