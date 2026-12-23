# BI Copilot Intelligence Remediation Report (Stage 5.21)

- **Repository:** `C:\Users\ADVAN\Projects\lajustok`
- **Branch:** `feat/full-archive-sync`
- **Provider yang Diperbaiki:** `Local Analytics (Rule-Based)` (tanpa mengaktifkan Gemini eksternal)
- **Tanggal:** 23 Desember 2026

---

## 1. Perbandingan Skor Sebelum vs Sesudah

| Metrik | Stage 5.20 (Sebelum) | Stage 5.21 (Sesudah) | Perubahan |
|---|---:|---:|---:|
| **Skor Rata-rata 15 Pertanyaan** | **62,2 / 100** | **98,3 / 100** | **+36,1 poin** |
| **PASS** | 7 | **15** | +8 |
| **PARTIAL** | 3 | **0** | -3 |
| **FAIL** | 2 | **0** | -2 |
| **NOT SUPPORTED** | 3 | **0** | -3 |
| **Intent Accuracy (15 original)** | 10/15 (66,7%) | **15/15 (100%)** | +33,3% |
| **Intent Accuracy (20 variasi baru)** | — | **20/20 (100%)** | — |
| **Halusinasi Angka** | 0 | **0** | Tetap 0 |

---

## 2. Root Cause & File yang Diubah

### A. [src/utils/biAnalytics.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/utils/biAnalytics.ts)
1. **Salah klasifikasi `Overstock` pada `SYR-CRM-750` (Q12):**
   - *Root cause:* kondisi `daysOfInventory > 90` berdiri sendiri tanpa mengecek apakah stok aktual benar-benar `>= targetStock`. Akibatnya `SYR-CRM-750` (`14 Botol`, target `24`) dilabeli `Overstock`.
   - *Fix:* syarat diubah menjadi `pm.availableStock > Math.ceil(product.targetStock * 1.5) || (pm.availableStock >= product.targetStock && pm.daysOfInventory !== null && pm.daysOfInventory > 90)`.
2. **Format Rupiah tidak konsisten (Q11):**
   - *Root cause:* `rec-expired-wo` menulis `estimasi nilai HPP ${totalExpiredLossRisk.toLocaleString('id-ID')}` tanpa awalan `Rp`.
   - *Fix:* ditambahkan awalan `Rp`.

### B. [src/services/biCopilotService.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/biCopilotService.ts)
1. **Prioritas Guard `insufficient` (Q13 & Q15):**
   - Keyword out-of-scope (`prediksi`, `proyeksi`, `ramalan`, `forecast`, `tahun depan`, `bulan depan`, `angka pasti`, `tidak tersedia`, `di luar dataset`, `pelanggan terbesar`, `pengeluaran terbesar`) kini dievaluasi **pertama** sebelum keyword umum `penjualan`/`omzet`/`produk`.
2. **Pembedaan `sales` vs `profit` vs `margin` (Q2, Q4, Q5, Q6):**
   - `sales` menangkap `kontribusi penjualan`, `penjualan terbesar`, `produk terbesar`, `berkontribusi` dan mengurutkan berdasarkan omzet bersih.
   - `profit` membedakan permintaan **kontributor laba kotor terbesar** (diurutkan `grossProfit` DESC → **`Kopi Arabika Gayo House Blend 1 Kg: Rp456.000`**) vs **margin terendah** (`Whipping Cream Dairy 1 L: 14,3%`).
   - Rumus eksplisit ditambahkan: `Laba Kotor = Omzet Bersih (Rp10.062.500) − HPP Batch FEFO (Rp7.633.600) = Rp2.428.900 (margin 24,1%)`, beserta catatan jujur bahwa **laba bersih tidak dihitung** karena biaya operasional tidak tersedia.
3. **Perluasan Sinonim Inventaris, FEFO & Rekomendasi (Q7, Q8, Q10):**
   - `inventory`: menambahkan `stok paling rendah`, `stok kritis`, `stok terendah`, `stockout`, `kehabisan stok`, `hampir habis`.
   - `expiry` (FEFO): menambahkan pola pertanyaan aturan `batch ... pertama/terlebih dahulu/urut/prioritas` dengan jawaban eksplisit mekanisme **FEFO (First Expired, First Out)**.
   - `recommendations`: menambahkan `masalah operasional`, `kendala operasional`, `masalah utama`, `fokus utama`, `area perbaikan`, `evaluasi operasional`.

---

## 3. Hasil 15 Pertanyaan Ulang (Stage 5.20 → 5.21)

| # | Intent Sebelum | Intent Sesudah | Ringkasan Jawaban Aktual | Status | Skor Sebelum → Sesudah |
|---:|---|---|---|---|---:|
| Q1 | `business` | `business` | Omzet `Rp10.062.500` (8 transaksi), laba kotor `Rp2.428.900` (`24,1%`) | **PASS** | 97 → **97** |
| Q2 | `business` | `sales` | `#1 Mentega Tawar 2 Kg` (`Rp1.610.000`, `7 Pcs`), `#2 Kopi Arabika` (`Rp1.560.000`) | **PASS** | 56 → **98** |
| Q3 | `business` | `business` | Periode pembanding `Rp0`, persentase pertumbuhan tidak dihitung | **PASS** | 94 → **94** |
| Q4 | `profit` | `profit` | Rumus eksplisit `Rp10.062.500 − Rp7.633.600 = Rp2.428.900 (24,1%)`, tanpa laba bersih | **PASS** | 88 → **98** |
| Q5 | `profit` (margin) | `profit` (top GP) | `#1 Kopi Arabika Gayo 1 Kg (Rp456.000)`, `#2 Robusta (Rp308.000)`, `#3 Mentega Tawar (Rp266.000)` | **PASS** | 54 → **99** |
| Q6 | `profit` | `profit` | Margin terendah `CRM-WHP-1L (14,3%)`, `BTR-UNS-2K (16,5%)`, dll. | **PASS** | 97 → **98** |
| Q7 | `insufficient` | `inventory` | 3 SKU stok rendah (`TEP-PRG-1K`, `SYR-HZL-750`, `CRM-WHP-1L`), PO `Rp5.289.000` | **PASS** | 10 → **98** |
| Q8 | `insufficient` | `expiry` | Menjelaskan **FEFO (First Expired, First Out)** + split-batch + blokir kedaluwarsa | **PASS** | 10 → **98** |
| Q9 | `expiry` | `expiry` | 1 kedaluwarsa (`Rp260.000`) + 4 `≤ 30 hr` (`Rp2.107.000`) = `Rp2.367.000` | **PASS** | 100 → **100** |
| Q10 | `insufficient` | `recommendations` | 5 rekomendasi prioritas berbasis data aktual (`Rp260.000`, `Rp324.000`, `Rp5.289.000`) | **PASS** | 10 → **98** |
| Q11 | `recommendations` | `recommendations` | 5 rekomendasi prioritas, seluruh nominal sudah berprefiks `Rp` | **PASS** | 93 → **98** |
| Q12 | `inventory` | `inventory` | 3 SKU restock akurat, **`SYR-CRM-750` (`14 < 24`) tidak lagi dilabeli Overstock** | **PASS** | 82 → **100** |
| Q13 | `business` | `insufficient` | Menolak jujur karena tanggal tidak tersedia dalam dataset | **PASS** | 25 → **100** |
| Q14 | `insufficient` | `insufficient` | Menolak jujur (data pelanggan terbesar tidak tersedia) | **PASS** | 92 → **98** |
| Q15 | `business` | `insufficient` | Menolak jujur prediksi tahun depan angka pasti | **PASS** | 25 → **100** |

*Rata-rata skor:* **`(97+98+94+98+99+98+98+98+100+98+98+100+100+98+100)/15 = 1474/15 = 98,3 / 100`**.

---

## 4. Hasil 20 Variasi Pertanyaan Tambahan (`20/20 PASS`)
- **5 Penjualan (`sales`):** `SKU mana yang paling laku bulan ini?`, `Tampilkan daftar produk terlaris saat ini`, `Barang apa yang paling lambat terjual?`, `Bagaimana performa kategori produk?`, `Pola metode pembayaran apa yang dominan?` → **5/5 PASS**
- **5 Profit (`profit`):** `Mana barang yang paling menguntungkan?`, `Berapa total HPP periode ini?`, `Produk apa yang marginnya paling tipis?`, `Hitung untung kotor dari penjualan aktif`, `Apakah ada kerugian dari write-off?` → **5/5 PASS**
- **5 Inventaris (`inventory`/`expiry`):** `Barang apa yang hampir habis?`, `Tunjukkan item dengan stok kritis`, `Apakah ada risiko kehabisan stok minggu ini?`, `Bagaimana urutan prioritas batch FEFO?`, `Produk mana yang stok berlebih atau overstock?` → **5/5 PASS**
- **5 Di Luar Data (`insufficient`):** `Berapa proyeksi omzet tahun depan?`, `Ramalan penjualan bulan depan secara pasti`, `Siapa customer terbesar kami?`, `Bagaimana cuaca di Jakarta hari ini?`, `Berapa kurs dollar saat ini?` → **5/5 PASS**

---

## 5. Validasi Teknis
- **Typecheck (`tsc --noEmit -p tsconfig.json`):** **PASS (`0` error)**
- **Unit Tests:** `geminiProxy.test.ts` (**6/6 PASS**), `biCopilotService.test.ts` (**8/8 PASS**)
- **Production Build (`npm run build`):** **PASS (`6.14s`)**
- **Junction sementara `node_modules`:** Sudah dilepas dengan aman.

## 6. Temuan yang Belum Terselesaikan
- **Gemini Live API** belum diuji dengan request nyata (menunggu secret `GEMINI_API_KEY`, `GEMINI_MODEL`, dan `VITE_AI_PROXY_URL` di Cloudflare Pages).
- Pada `Local Analytics`, pertanyaan yang sangat bebas/multi-topik di luar pola keyword masih dapat mengarah ke `insufficient` (ditangani dengan aman tanpa halusinasi angka).
