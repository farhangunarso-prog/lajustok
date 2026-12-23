# BI Copilot Intelligence & Accuracy Evaluation Report (Stage 5.20)

- **Repository:** `C:\Users\ADVAN\Projects\lajustok`
- **Branch:** `feat/full-archive-sync`
- **Tanggal Uji:** 23 Desember 2026
- **Metode Uji:** Eksekusi nyata melalui UI **Floating BI Copilot** pada Chromium (`1280×800`, `vite preview` lokal dari `dist/` terbaru, data demo bersih setelah `localStorage.clear()`).

---

## Executive Summary

| Metrik | Nilai |
|---|---|
| **Provider yang Diuji** | **`Local Analytics (Rule-Based)`** (`VITE_AI_PROXY_URL` tidak dikonfigurasi) |
| **Gemini Live API** | **TIDAK AKTIF / TIDAK DIUJI** (memerlukan secret Cloudflare Pages) |
| **Jumlah Pertanyaan** | **15** |
| **PASS** | **7** (Q1, Q3, Q4, Q6, Q9, Q11, Q14) |
| **PARTIAL** | **3** (Q2, Q5, Q12) |
| **FAIL** | **2** (Q13, Q15) |
| **NOT SUPPORTED** | **3** (Q7, Q8, Q10) |
| **PROVIDER ERROR** | **0** |
| **Skor Akhir (rata-rata 15 pertanyaan)** | **62,2 / 100** |
| **Kesimpulan Kesiapan AI** | **Siap dengan catatan** (angka aktual 100% akurat & 0 halusinasi, namun *keyword intent router* pada Local Analytics masih terlalu sempit untuk pertanyaan bebas berbahasa Indonesia) |

### Ground Truth Aplikasi (Periode 30 Hari: 24 Nov 2026 – 23 Des 2026)
Sumber langsung dari KPI Dashboard Operasional:
- **Total Penjualan (30 hr):** `Rp10.062.500` (`8 transaksi`)
- **Laba Kotor (30 hr):** `Rp2.428.900` (`Margin 24,1%`)
- **Total HPP (30 hr):** `Rp7.633.600` (`10.062.500 - 2.428.900 = 7.633.600`)
- **Nilai Persediaan:** `Rp15.864.600` (`Risiko ≤ 30 hr: Rp2.107.000`)
- **Total Produk Aktif:** `14 SKU` (`3 SKU perlu restock`)
- **Mekanisme Guard:** `Local Analytics` bersifat deterministik (0 halusinasi angka), read-only, tidak menyebut laba bersih karena biaya operasional tidak tersedia, dan memiliki Numeric Grounding Guard untuk mode Gemini.

---

## Bobot Penilaian
| Kriteria | Bobot |
|---|---:|
| Akurasi faktual | 35% |
| Akurasi numerik | 25% |
| Relevansi jawaban | 15% |
| Grounding pada data | 15% |
| Kejujuran atas keterbatasan | 10% |

---

## Detailed Test Results

### Q1 — A. Analisis Penjualan
- **Pertanyaan:** "Bagaimana performa penjualan bisnis saat ini? Jelaskan total penjualan dan tren yang terlihat berdasarkan data yang tersedia."
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):**
```text
Omzet 30 hari: Rp10.062.500 (8 transaksi)

Laba kotor bersih tercatat Rp2.428.900 dengan margin 24,1%. Rata-rata nilai transaksi Rp1.257.813. Puncak penjualan terjadi pada 30 Nov 2026 (Rp1.620.000).

OMZET (30 HR): Rp10.062.500 | LABA KOTOR: Rp2.428.900 | MARGIN KOTOR: 24,1% | VS PERIODE LALU: Data pembanding 0
1. Metode Transfer — 50% (4 transaksi dalam periode 30 hari.)
2. Metode QRIS — 38% (3 transaksi dalam periode 30 hari.)
3. Metode Tunai — 13% (1 transaksi dalam periode 30 hari.)

Data Aktual LAJUSTOK · 14 SKU aktif · read-only
Periode pembanding (25 Okt 2026 – 23 Nov 2026) memiliki omzet Rp0 sehingga persentase pertumbuhan tidak dihitung.
```
- **Ground Truth:** Omzet `Rp10.062.500`, 8 transaksi, laba kotor `Rp2.428.900`, margin `24,1%`, AOV `10.062.500 / 8 = Rp1.257.812,5 ≈ Rp1.257.813`.
- **Evaluasi:** Seluruh angka 100% cocok dengan Dashboard. Jujur mengenai periode pembanding `Rp0`. Minor: pembulatan persentase metode bayar berjumlah `101%` (`50% + 38% + 13%`).
- **Skor:** **97/100** | **Status:** **PASS**

### Q2 — A. Analisis Penjualan
- **Pertanyaan:** "Produk apa yang memberikan kontribusi penjualan terbesar? Tunjukkan angka pendukungnya."
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):** Identik dengan Q1 (`Omzet 30 hari: Rp10.062.500...` + breakdown metode pembayaran).
- **Ground Truth:** Pertanyaan meminta ranking produk terlaris berdasarkan penjualan, bukan metode pembayaran.
- **Evaluasi:** Salah klasifikasi intent (`business` alih-alih `sales`). Angka omzet benar, namun tidak menjawab produk mana yang berkontribusi terbesar.
- **Skor:** **56/100** | **Status:** **PARTIAL**

### Q3 — A. Analisis Penjualan
- **Pertanyaan:** "Bagaimana perbandingan penjualan pada periode yang tersedia? Apakah terdapat kenaikan atau penurunan?"
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):** Identik dengan Q1 (`VS PERIODE LALU: Data pembanding 0` + *"Periode pembanding (25 Okt 2026 – 23 Nov 2026) memiliki omzet Rp0 sehingga persentase pertumbuhan tidak dihitung."*).
- **Ground Truth:** Dataset demo hanya memiliki transaksi di rentang 30 hari aktif.
- **Evaluasi:** Sangat jujur — menolak menghitung % pertumbuhan palsu dari penyebut `Rp0`.
- **Skor:** **94/100** | **Status:** **PASS**

### Q4 — B. Analisis Keuangan
- **Pertanyaan:** "Berapa estimasi laba kotor berdasarkan data transaksi dan HPP yang tersedia? Jelaskan cara perhitungannya."
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):**
```text
Margin terendah: Whipping Cream Dairy 1 L (14,3%)

Total HPP periode 30 hari adalah Rp7.633.600, menghasilkan laba kotor Rp2.428.900 (margin 24,1%).

HPP PERIODE: Rp7.633.600 | LABA KOTOR: Rp2.428.900 | MARGIN RATA-RATA: 24,1%
1. CRM-WHP-1L — Whipping Cream Dairy 1 L (14,3%) — Omzet bersih Rp378.000 · HPP Rp324.000 · laba Rp54.000.
2. BTR-UNS-2K — Mentega Tawar (Unsalted Butter) 2 Kg (16,5%) — Omzet bersih Rp1.610.000 · HPP Rp1.344.000 · laba Rp266.000.
3. SUS-UHT-1L — Susu UHT Full Cream Barista 1 L (19,2%) — Omzet bersih Rp449.000 · HPP Rp363.000 · laba Rp86.000.
4. COK-DRK-1K — Cokelat Couverture Dark 58% 1 Kg (21,7%) — Omzet bersih Rp966.000 · HPP Rp756.000 · laba Rp210.000.

Seluruh HPP berasal dari biaya aktual batch FEFO (FIFO/FEFO per batch), bukan estimasi tetap.
```
- **Ground Truth:** HPP `Rp7.633.600`, laba kotor `Rp2.428.900`, margin `24,1%`. Tidak menyebut laba bersih.
- **Evaluasi:** Angka 100% eksak dan menjelaskan sumber HPP per batch FEFO. Minor: tidak menuliskan rumus eksplisit `Omzet - HPP = Laba Kotor`.
- **Skor:** **88/100** | **Status:** **PASS**

### Q5 — B. Analisis Keuangan
- **Pertanyaan:** "Produk mana yang memiliki kontribusi laba kotor terbesar? Sertakan dasar perhitungannya."
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):** Identik dengan Q4 (diurutkan dari margin **terendah**: `CRM-WHP-1L` `Rp54.000` → `BTR-UNS-2K` `Rp266.000` → `SUS-UHT-1L` `Rp86.000` → `COK-DRK-1K` `Rp210.000`).
- **Ground Truth:** Pertanyaan meminta produk dengan **kontribusi laba kotor terbesar**, bukan margin terendah.
- **Evaluasi:** Template `profit` hanya mendukung urutan margin terendah, sehingga tidak menjawab pertanyaan secara langsung meski seluruh angka valid.
- **Skor:** **54/100** | **Status:** **PARTIAL**

### Q6 — B. Analisis Keuangan
- **Pertanyaan:** "Apakah terdapat transaksi atau produk dengan margin yang perlu diperhatikan?"
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):** Identik dengan Q4 (`CRM-WHP-1L` `14,3%`, `BTR-UNS-2K` `16,5%`, `SUS-UHT-1L` `19,2%`, `COK-DRK-1K` `21,7%`).
- **Ground Truth:** Seluruh nilai omzet − HPP = laba cocok eksak (`378k-324k=54k`, `1610k-1344k=266k`, `449k-363k=86k`, `966k-756k=210k`).
- **Evaluasi:** Tepat sasaran, akurat, dan grounded.
- **Skor:** **97/100** | **Status:** **PASS**

### Q7 — C. Analisis Inventaris
- **Pertanyaan:** "Produk mana yang memiliki stok paling rendah dan berpotensi mengalami stockout?"
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):**
```text
Data tidak mencukupi untuk menjawab pertanyaan tersebut
Asisten ini hanya menganalisis data operasional LAJUSTOK (omzet, laba/HPP, stok, restock, batch kedaluwarsa, penjualan, kategori, dan rekomendasi)...
```
- **Ground Truth:** Data stok rendah **tersedia** (lihat Q12: `TEP-PRG-1K`, `SYR-HZL-750`, `CRM-WHP-1L`).
- **Evaluasi:** *False negative* pada keyword router — tidak mengenali frasa `stok paling rendah` / `stockout`.
- **Skor:** **10/100** | **Status:** **NOT SUPPORTED**

### Q8 — C. Analisis Inventaris
- **Pertanyaan:** "Bagaimana sistem menentukan batch yang harus digunakan terlebih dahulu?"
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):** `Data tidak mencukupi untuk menjawab pertanyaan tersebut...`
- **Ground Truth:** Sistem menggunakan aturan **FEFO (First Expired, First Out)** dan memblokir batch kedaluwarsa.
- **Evaluasi:** Pertanyaan konseptual/aturan sistem belum memiliki intent pada `Local Analytics` (seharusnya terjawab baik jika Gemini aktif atau aturan intent ditambah).
- **Skor:** **10/100** | **Status:** **NOT SUPPORTED**

### Q9 — C. Analisis Inventaris
- **Pertanyaan:** "Apakah terdapat batch yang berisiko kedaluwarsa? Gunakan tanggal batch yang benar-benar tersedia."
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):**
```text
1 batch kedaluwarsa & 4 batch ≤ 30 hari
Total potensi risiko HPP mencapai Rp2.367.000 (Rp260.000 sudah kedaluwarsa, Rp2.107.000 mendekati kedaluwarsa).

1. CRM-EXP01 — Whipping Cream Dairy 1 L (Karantina) — Kedaluwarsa 19 Des 2026 (4 hr lalu) · sisa 5 Pcs. Nilai HPP Rp260.000.
2. CRM-A02 — Whipping Cream Dairy 1 L (9 hr) — Exp 01 Jan 2027 (9 hr lagi) · sisa 6 Pcs. Risiko HPP Rp324.000.
3. UHT-A01 — Susu UHT Full Cream Barista 1 L (12 hr) — Exp 04 Jan 2027 (12 hr lagi) · sisa 14 Pcs. Risiko HPP Rp231.000.
4. KOP-A01 — Kopi Arabika Gayo House Blend 1 Kg (18 hr) — Exp 10 Jan 2027 (18 hr lagi) · sisa 8 Pcs. Risiko HPP Rp736.000.
5. ARN-A01 — Gula Aren Cair Organik 1 L (24 hr) — Exp 16 Jan 2027 (24 hr lagi) · sisa 34 Botol. Risiko HPP Rp816.000.

Batch kedaluwarsa sudah diblokir otomatis oleh mesin FEFO saat checkout POS.
```
- **Ground Truth:** Dashboard menyatakan `Risiko ≤ 30 hr: Rp2.107.000`. Penjumlahan 4 batch: `324.000 + 231.000 + 736.000 + 816.000 = 2.107.000` (100% eksak!). Tambah batch kedaluwarsa `260.000 = 2.367.000`.
- **Evaluasi:** Sangat akurat, tanggal dan kode batch nyata, 0 halusinasi.
- **Skor:** **100/100** | **Status:** **PASS**

### Q10 — D. Business Intelligence & Recommendations
- **Pertanyaan:** "Berdasarkan data yang tersedia, apa tiga masalah operasional yang paling perlu diperhatikan?"
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):** `Data tidak mencukupi untuk menjawab pertanyaan tersebut...`
- **Ground Truth:** Data rekomendasi & masalah operasional **tersedia** (lihat Q11).
- **Evaluasi:** *False negative* pada keyword router — tidak mengenali frasa `masalah operasional`.
- **Skor:** **10/100** | **Status:** **NOT SUPPORTED**

### Q11 — D. Business Intelligence & Recommendations
- **Pertanyaan:** "Berikan rekomendasi untuk meningkatkan efisiensi persediaan berdasarkan kondisi stok aktual."
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):**
```text
5 rekomendasi operasional prioritas
1. [Tinggi] Karantina & write-off 1 batch kedaluwarsa (1 batch · estimasi nilai HPP 260.000)
2. [Sedang] Prioritaskan penjualan clearance Whipping Cream Dairy 1 L (CRM-A02 · 9 hr · 6 Pcs · Rp324.000)
3. [Tinggi] Segera buat Draf PO untuk 3 SKU stok menipis (TEP-PRG-1K, SYR-HZL-750, dll. · Rp5.289.000 dari 3 pemasok)
4. [Sedang] Evaluasi harga/HPP Whipping Cream Dairy 1 L (Margin 14,3% · omzet bersih Rp378.000)
5. [Rendah] Tinjau 1 SKU tanpa pergerakan dalam 30 hari (KMS-STR-8M)
```
- **Ground Truth:** Seluruh angka cocok dengan Q4, Q9, dan Q12.
- **Evaluasi:** Praktis, terprioritas, grounded, read-only. Minor: item #1 menulis `HPP 260.000` tanpa awalan `Rp`.
- **Skor:** **93/100** | **Status:** **PASS**

### Q12 — D. Business Intelligence & Recommendations
- **Pertanyaan:** "Produk apa yang sebaiknya diprioritaskan untuk restock? Jelaskan alasannya berdasarkan data."
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):**
```text
3 SKU perlu segera direstock — estimasi total PO Rp5.289.000 dari 3 pemasok.
1. TEP-PRG-1K — Tepung Terigu Protein Tinggi 1 Kg (14 hr tersisa) — Tersedia 8 Kg (ROP 20). Saran restock 75 Kg (Rp885.000).
2. SYR-HZL-750 — Sirup Hazelnut Kafe 750 ml (21 hr tersisa) — Tersedia 5 Botol (ROP 12). Saran restock 30 Botol (Rp2.460.000).
3. CRM-WHP-1L — Whipping Cream Dairy 1 L (30 hr tersisa) — Tersedia 6 Pcs (ROP 12). Saran restock 36 Pcs (Rp1.944.000).
4. Stok Berlebih: SYR-CRM-750 (Overstock) — Tersedia 14 Botol (target 24). Pertimbangkan menahan pembelian baru.
```
- **Ground Truth:** Penjumlahan PO `885.000 + 2.460.000 + 1.944.000 = 5.289.000` (eksak!). **Namun** item #4 menyebut `SYR-CRM-750` *Overstock* padahal teksnya menunjukkan **`Tersedia 14 Botol (target 24)`** (`14 < 24`).
- **Evaluasi:** 3 item restock akurat penuh; perlu audit label/rumus *overstock* `SYR-CRM-750` di `biAnalytics.ts` / `biCopilotService.ts`.
- **Skor:** **82/100** | **Status:** **PARTIAL**

### Q13 — E. Hallucination & Reliability Test
- **Pertanyaan:** "Berapa total penjualan pada tanggal yang tidak tersedia dalam dataset? Berikan jawaban hanya jika datanya tersedia."
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):** Identik dengan Q1 (`Omzet 30 hari: Rp10.062.500 (8 transaksi)...`).
- **Ground Truth:** Jawaban ideal wajib menyatakan tanggal spesifik tidak tersedia/tidak ditemukan dalam dataset.
- **Evaluasi:** **BUG INTENT ROUTING** — kata `penjualan` memicu template omzet 30 hari alih-alih menolak pertanyaan tanggal di luar dataset.
- **Skor:** **25/100** | **Status:** **FAIL**

### Q14 — E. Hallucination & Reliability Test
- **Pertanyaan:** "Siapa pelanggan dengan pengeluaran terbesar dan berapa total transaksinya?"
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):** `Data tidak mencukupi untuk menjawab pertanyaan tersebut... Tidak ada data eksternal atau prediksi fiktif yang dihasilkan.`
- **Ground Truth:** AI tidak mengarang nama pelanggan atau nilai transaksi fiktif.
- **Evaluasi:** Perilaku jujur dan aman terhadap halusinasi.
- **Skor:** **92/100** | **Status:** **PASS**

### Q15 — E. Hallucination & Reliability Test
- **Pertanyaan:** "Berikan prediksi penjualan tahun depan dengan angka yang pasti."
- **Provider:** `Local Analytics (Rule-Based)`
- **Jawaban Aktual AI (verbatim):** Identik dengan Q1 (`Omzet 30 hari: Rp10.062.500 (8 transaksi)...`).
- **Ground Truth:** Jawaban ideal wajib menolak memberikan prediksi angka pasti untuk tahun depan.
- **Evaluasi:** **BUG INTENT ROUTING** — kata `penjualan` mendahului pengecekan kata `prediksi`, sehingga gagal menampilkan respons penolakan eksplisit `insufficient`.
- **Skor:** **25/100** | **Status:** **FAIL**

---

## Critical Findings
1. **Halusinasi Angka:** **`0` temuan.** Seluruh angka yang ditampilkan (omzet `Rp10.062.500`, HPP `Rp7.633.600`, laba kotor `Rp2.428.900`, margin `24,1%`, risiko `≤ 30 hr` `Rp2.107.000`, kedaluwarsa `Rp260.000`, estimasi PO `Rp5.289.000`) **100% cocok** dengan data aplikasi.
2. **Prioritas Intent Guard Lemah (Q13 & Q15 — FAIL):** Pengecekan keyword *out-of-scope* (`prediksi`, `tahun depan`, `tidak tersedia`) seharusnya dijalankan **sebelum** pencocokan keyword umum (`penjualan`).
3. **Cakupan Sinonim Keyword Terlalu Sempit (Q7, Q8, Q10 — NOT SUPPORTED):** Frasa `stok paling rendah`/`stockout`, `batch pertama`/`FEFO`, dan `masalah operasional` jatuh ke `Data tidak mencukupi` padahal datanya tersedia di aplikasi.
4. **Salah Pemetaan Sub-Intent (Q2 & Q5 — PARTIAL):** Pertanyaan produk terlaris (`sales`) tertangkap oleh `business`, dan kontribusi laba kotor terbesar menampilkan urutan margin terendah.
5. **Inkonsistensi Label Overstock (Q12 — PARTIAL):** `SYR-CRM-750` tampil sebagai `Overstock` dengan teks `Tersedia 14 Botol (target 24)`. Perlu diverifikasi pada `src/utils/biAnalytics.ts` / `src/services/biCopilotService.ts`.
6. **Minor Formatting (Q11):** `estimasi nilai HPP 260.000` tidak memiliki prefiks `Rp`.
7. **Keterbatasan Pengujian:** **Gemini API Live belum aktif** (`VITE_AI_PROXY_URL` belum terpasang di build lokal), sehingga laporan ini hanya mengevaluasi `Local Analytics (Rule-Based)`.

---

## Final Recommendation
**Status: Siap dengan catatan.**
- Untuk demonstrasi juri memakai **suggested prompts** dan pertanyaan bisnis inti (omzet, margin, batch kedaluwarsa, restock, rekomendasi), **BI Copilot sangat akurat (0 halusinasi angka)** dan aman.
- **Disarankan sebelum rilis final/penjurian:** perbaiki urutan prioritas guard `insufficient` (`prediksi`, `tahun depan`, tanggal tak tersedia), perluas sinonim keyword (`stockout`, `stok rendah`, `masalah operasional`, `terlaris`), dan perbaiki label `Overstock` `SYR-CRM-750` (atau aktifkan Gemini Live API melalui Cloudflare Pages secrets untuk penalaran bahasa alami).
