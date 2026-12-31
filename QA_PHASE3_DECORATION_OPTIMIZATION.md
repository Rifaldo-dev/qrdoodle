# QA Phase 3 — Decoration Scannability Optimization Report

## 1. Penyebab Utama (Sisa Phase 2)
Pada `D:\qrdoodle\app.js` (baris 991–1008), konfigurasi default menempatkan **6–7 stiker berukuran besar (`72–76 px`)** dengan radius masker `coveredBySticker = st.size * 0.52 * scale`. Bersama banner, ini menutupi terlalu banyak modul data sehingga melebihi kapasitas ECC-H (30%).

## 2. Optimasi yang Diterapkan (`D:\qrdoodle\app.js`)
- **Jumlah stiker default**: dikurangi dari 6–7 → **2 stiker** (dengan banner) dan **3 stiker** (tanpa banner).
- **Ukuran stiker default**: diperkecil dari `70–76 px` → **`44–46 px`** dan diposisikan lebih jauh dari area kritis.
- **Radius masker `coveredBySticker`**: diperkecil dari `st.size * 0.52 * scale` → **`st.size * 0.44 * scale`**.
- **Fitur stiker**: tetap 100% utuh dan bisa ditambah/digeser/diubah skalanya oleh pengguna.

## 3. Hasil Uji Live Browser (`jsQR` — Uji 4 Kondisi)
| Konfigurasi | Sebelum (Phase 2) | Sesudah (Phase 3) | Detail |
|---|---|---|---|
| **Default (banner `"qrdoodle"` + stiker)** | `0/4` | **`4/4`** | `Tajam OK · Kecil OK · Blur OK · Pudar OK` (`4/4 SCAN OK`) |
| Tanpa banner (`kosongkan`), stiker aktif | `0/4` | **`4/4`** | `Tajam OK · Kecil OK · Blur OK · Pudar OK` |
| Tanpa stiker (`hapus semua`), banner aktif | `4/4` | **`4/4`** | `Tajam OK · Kecil OK · Blur OK · Pudar OK` |
| Console errors | `0` | **`0`** | Tidak ada error JS |

## 4. Kesimpulan
**BUG-003 resmi VERIFIED FIXED (4/4).** Identitas visual **Doodle Sketch** (banner pill + stiker lucu) tetap dipertahankan dan kini lolos uji 4 kondisi `jsQR` secara default.
