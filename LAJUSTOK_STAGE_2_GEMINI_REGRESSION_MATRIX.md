# LAJUSTOK — Stage 2: Gemini Response Integrity Regression Matrix

- **Repository:** `C:\Users\ADVAN\Projects\lajustok`
- **Branch:** `fix/prod-reliability-responsive` *(base: `origin/main` `4a5a4e257dce0861f6aa94a1d681c6ced4027cd3`)*
- **Reference Date (`Asia/Jakarta`):** `2026-12-23` (`24 Nov 2026 – 23 Des 2026`)
- **Timestamp Uji Live Terbatas:** `2026-12-23T15:13:58.570Z`
- **Catatan Metodologi:** Tabel **Local Analytics**, **Gemini Live (`HTTP 200`)**, dan **Fallback (`502`/`504`)** dipisahkan secara ketat dan **tidak digabung** menjadi satu persentase akurasi.

---

## 1. Gemini Live Production (`HTTP 200` — `5/7` Request)

| ID | Target Bug | Pertanyaan | HTTP / Latency | Model | Raw Output (Ringkas) | Raw Leaks | Raw Bad Dates | Raw Bad Nums | Guarded Result | Status |
|---|---|---|---|---|---|---:|---:|---:|---|---|
| **S2-GL-1** | BUG-01 | Berapa omzet bulan ini? | `200` / `1560 ms` (`att=1`) | `gemini-3.5-flash-lite` | `Omzet Periode 24 Nov 2026 – 23 Des 2026`: Rp10.062.500, 8 transaksi, laba kotor Rp2.428.900 (24,14%). | `0` | `0` | `0` | `final=gemini` (`leaks=0`, `badDates=0`) | **PASS** |
| **S2-GL-4** | BUG-03 | Produk apa yang paling laris berdasarkan jumlah unit terjual? | `200` / `2493 ms` (`att=1`) | `gemini-3.5-flash-lite` | Periode `24 Nov 2026 – 23 Des 2026`: **Gelas Cup PET 14 oz + Lid (Pack 50)** & **Susu UHT Full Cream Barista 1 L**, masing-masing **22 unit** (tie terdeteksi tepat). | `0` | `0` | `0` | `final=gemini` (`leaks=0`, `badDates=0`) | **PASS** |
| **S2-GL-5** | BUG-01 | Berapa total transaksi? | `200` / `1373 ms` (`att=1`) | `gemini-3.5-flash-lite` | `Total Transaksi Periode 24 Nov 2026 – 23 Des 2026`: 8 transaksi, omzet Rp10.062.500, AOV Rp1.257.813. **Error "26 Desember 2026" hilang.** | `0` | `0` | `0` | `final=gemini` (`leaks=0`, `badDates=0`) | **PASS** |
| **S2-GL-6** | BUG-02 | Bandingkan omzet bulan ini dengan bulan lalu. | `200` / `1813 ms` (`att=1`) | `gemini-3.5-flash-lite` | `24 Nov 2026 – 23 Des 2026` (Rp10.062.500, 8 tx, laba kotor Rp2.428.900 / 24,14%) vs `25 Okt 2026 – 23 Nov 2026` (0). **Key `prevRevenue`/`prevGrossProfit` hilang.** *(Catatan minor: kata `(revenue)` sekali.)* | `0` | `0` | `0` | `final=gemini` (`leaks=0`, `badDates=0`) | **PASS** |
| **S2-GL-7** | BUG-03 | Produk kontributor laba kotor terbesar? | `200` / `1470 ms` (`att=1`) | `gemini-3.5-flash-lite` | Periode `24 Nov 2026 – 23 Des 2026`: **Kopi Arabika Gayo House Blend 1 Kg**, laba kotor **Rp456.000** (margin 29,23%), 12 Pcs. **100% cocok dengan Local Analytics.** | `0` | `0` | `0` | `final=gemini` (`leaks=0`, `badDates=0`) | **PASS** |

---

## 2. Fallback Path (Upstream Error — `2/7` Request)

| ID | Target Bug | Pertanyaan | HTTP / Latency | Error Upstream | Fallback Provider | Output Akhir (Local Analytics) | Leaks | Bad Dates | Bad Nums | Status |
|---|---|---|---|---|---|---|---:|---:|---:|---|
| **S2-GL-2** | BUG-02 | Berapa risiko kedaluwarsa 30 hari? | `504` / `9027 ms` (`att=1`) | `UPSTREAM_TIMEOUT` | `local-analytics` | `1 batch kedaluwarsa & 4 batch ≤ 30 hari` — total risiko HPP Rp2.367.000 (Rp260.000 kedaluwarsa, Rp2.107.000 mendekati). | `0` | `0` | `0` | **FALLBACK PASS** *(Gemini live belum terverifikasi HTTP 200 di run ini)* |
| **S2-GL-3** | BUG-03 | Produk apa yang paling laris dan berapa stoknya? | `502` / `3531 ms` (`att=2`) | `UPSTREAM_ERROR` (`503`) | `local-analytics` | `Produk terlaris (berdasarkan omzet bersih): Mentega Tawar (Unsalted Butter) 2 Kg` (7 Pcs, Rp1.610.000, stok tersedia 13 Pcs). | `0` | `0` | `0` | **FALLBACK PASS** *(Gemini live default revenue belum terverifikasi HTTP 200 di run ini)* |

---

## 3. Local Analytics Semantic & Automated Regression Suite

| Kelompok Uji | Sumber / Test Case | Hasil | Bukti Utama |
|---|---|---|---|
| **Baseline 115 Kasus Adversarial** | `comp-ai-115.mjs` (termasuk `BUS-28`, `BUS-37`) | **`115/115 PASS`** | `0 PARTIAL`, `0 MISS`, `0 FAIL`, `0 hallucinations`, `0 rbacLeaks` |
| **Audit Kebocoran & Tanggal 115 Kasus** | `findLeakedInternalFields` + `findUnverifiedDates` | **`115/115 BERSIH`** | `AUDIT_115_DONE leaks=0 badDates=0 total=115` |
| **BUG-01 Temporal Accuracy & Date Guard** | `biCopilotService.test.ts` #19 | **PASS** | Hari ini, kemarin, minggu ini, bulan ini (dari toggle 7 hr), bulan lalu, 30 hr, pergantian bulan (`2026-03-01`), pergantian tahun (`2027-01-01`), batas WIB (`16:59:59Z` vs `17:30:00Z`), guard menolak `26 Desember 2026` / `2026-12-26` / `26/12/2026` |
| **BUG-02 Field Leakage Normalization** | `biCopilotService.test.ts` #20 & `geminiProxy.test.ts` #9 | **PASS** | Server & klien membersihkan `expiringSoon`, `atRiskValue`, `prevRevenue`, `prevGrossProfit`, `totalInventoryValue`, `lowStockTop`, `hppRatioPct`, `grossProfitMarginPct`, `revenueDeltaPct`, `totalExpiredLossRisk` tanpa merusak angka |
| **BUG-03 Ranking Semantic Consistency** | `biCopilotService.test.ts` #21 | **PASS** | `qty` vs `revenue` (default) vs `grossProfit`, high-qty low-rev vs high-rev low-qty, retur `SELLABLE` menggeser ranking, produk 0 penjualan dikecualikan, tie-breaker alfabetis deterministik, `availableStock` tersedia di context & UI |
| **RBAC, Greeting, Multi-Intent, Null/NaN** | `biCopilotService.test.ts` #1–#18 | **PASS** | `19/19` test di `biCopilotService.test.ts` & `9/9` di `geminiProxy.test.ts` |
| **Full Vitest Suite** | `11` test files | **`151/151 PASS`** | `4.20s` |
| **TypeScript & Build & Secret Scan** | `tsc` + `npm run build` + `dist/` scan | **PASS** | `TSC_EXIT=0`, build `6.13s`, `SECRET_LEAKS=0`, `DIFF_CHECK_EXIT=0` |

---

## 4. Ringkasan Cakupan Semantik Tambahan

| Topik Wajib | Local Analytics | Gemini Live / Guard | Status |
|---|---|---|---|
| Omzet bulan ini | Rp10.062.500 (30 hr) | `S2-GL-1` HTTP 200 | **PASS** |
| Omzet bulan lalu | Rp0 (`25 Okt – 23 Nov 2026`) | Test #19 + `S2-GL-6` HTTP 200 | **PASS** |
| Perbandingan omzet | `revenueDeltaPct=null` (pembanding 0) | `S2-GL-6` HTTP 200 | **PASS** |
| Laba kotor & margin | Rp2.428.900 (`24,1%`) | `S2-GL-1` & `S2-GL-6` (`24,14%`) | **PASS** |
| Nilai persediaan | Rp15.864.600 | Baseline `115/115` + Test #17 | **PASS** |
| Risiko kedaluwarsa | Rp2.367.000 (`260k` exp + `2.107k` soon) | `S2-GL-2` fallback aman | **PASS (Fallback)** |
| Stok kritis | 3 SKU (PO Rp5.289.000) | Baseline `115/115` | **PASS** |
| Rekomendasi FEFO (`BUS-28`, `BUS-37`) | PASS | Baseline `115/115` + Test #18 | **PASS** |
| Terlaris kuantitas | `Gelas Cup PET` (22 Pack) | `S2-GL-4` HTTP 200 (keduanya 22 unit) | **PASS** |
| Terlaris omzet (default) | `Mentega Tawar` (Rp1.610.000, stok 13) | `S2-GL-3` fallback aman | **PASS (Fallback)** |
| Kontributor laba terbesar | `Kopi Arabika Gayo` (Rp456.000) | `S2-GL-7` HTTP 200 (identik) | **PASS** |
| Multi-intent, Greeting, Ambigu, Data kosong, RBAC | PASS | Baseline `115/115` + Test #16, #18 | **PASS** |
