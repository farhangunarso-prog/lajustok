# LAJUSTOK — Stage 5.37: AI Reliability Hardening Report

- **Repository:** `C:\Users\ADVAN\Projects\lajustok`
- **Branch:** `feat/full-archive-sync` (`origin/feat/full-archive-sync`)
- **Baseline HEAD:** `ef738246b6d4e07bc6021f41a8c8df65b6c76b4f`
- **Production URL:** `https://lajustok.pages.dev` (`POST /api/bi-copilot`)
- **Tanggal Validasi:** 23 Desember 2026

---

## 1. Executive Summary

Stage 5.37 menuntaskan penguatan keandalan BI Copilot dan proxy Gemini tanpa mengubah UI (baseline Visual QA `82/82` Stage 5.36 tetap utuh) dan tanpa deployment/commit:

- **Akar Masalah `HTTP 502` Terbukti dengan Bukti:** Probe diagnostik menangkap `upstreamStatus=503` (Google Gemini Preview *Service Unavailable* transien), bukan timeout, malformed JSON, `MAX_TOKENS`, maupun kesalahan struktur payload. Ditambahkan **`1×` retry terbatas** (`350ms` delay, budget total `10,5s`) khusus `500/502/503/504` di [bi-copilot.ts](file:///C:/Users/ADVAN/Projects/lajustok/functions/api/bi-copilot.ts).
- **`lowStockTop` Dilengkapi:** Menambahkan `name` dan `baseUnit` (non-sensitif, RBAC terjaga, tanpa duplikat). Retest live `G07` langsung menampilkan nama & satuan resmi **`Sirup Hazelnut Kafe 750 ml` (`5 Botol`, ROP `12 Botol`)**.
- **6 Blind MISS (`B04, B05, B09, B10, B11, B12`) Tertutup** dengan padanan istilah baku Bahasa Indonesia (bukan hardcoding kalimat), ditambah perbaikan 3 bug nyata yang tertangkap saat evaluasi 42-query (`\blaku\b`, `totalExpiredLossRisk + totalExpiringSoonRisk` di `collectVerifiedNumbers()`, dan multi-intent `nilai persediaan`).
- **Regresi Otomatis Lulus:** `tsc --noEmit` **`0` error**, Vitest **`11/11` file (`143/143` PASS)**, `npm run build` **PASS (`6.26s`)**, secret scan `dist/` **`0` leak**, `git diff --check` **`exit 0`**.
- **Gemini Live Production Retest (`lajustok.pages.dev`):** **`10/12 HTTP 200`** (`gemini-3.5-flash-lite`, **`0` halusinasi angka**), `2/12 HTTP 502` (`G10`, `G11`, keduanya `upstreamStatus=503`). *(Catatan: retry `1×` belum live di produksi karena deployment dilarang pada tahap ini.)*
- **Verdict Akhir:** **`READY WITH CONDITIONS`** *(menunggu persetujuan commit/push/merge & verifikasi post-deploy retry `1×` di produksi).*

---

## 2. Git Status dan Kondisi Disk

- **Branch:** `feat/full-archive-sync` (tracking `origin/feat/full-archive-sync`)
- **HEAD:** `ef738246b6d4e07bc6021f41a8c8df65b6c76b4f`
- **Ruang Disk `C:`:** `0.49 GB` free sebelum eksekusi → **`0.48 GB` free** sesudah eksekusi.
- **Kebersihan Lingkungan:** Temporary NTFS `node_modules` junction telah dilepas aman (`JUNCTION_REMOVED=true`). Tidak ada `npm install`, tidak ada penghapusan file pengguna, dan tidak ada operasi Git destruktif.

---

## 3. Temuan Penyebab `HTTP 502` (Berbasis Bukti)

Probe diagnostik terhadap 4 kasus gagal Stage 5.36 (`G05`, `G09`, `G10`, `G12`) di `https://lajustok.pages.dev/api/bi-copilot`:

| ID | HTTP | ms | Error | `upstreamStatus` | Model | Headline / Kesimpulan |
|---|---:|---:|---|---|---|
| **G05** | `200` | `7023` | — | — | `gemini-3.5-flash-lite` | *Komposisi Metode Pembayaran 30 Hari Terakhir* (pulih) |
| **G09** | `200` | `4637` | — | — | `gemini-3.5-flash-lite` | *Analisis Batch Kedaluwarsa dan Hampir Kedaluwarsa* (pulih) |
| **G10** | `502` | `2009` | `UPSTREAM_ERROR` | **`503`** | — | **Upstream Google Gemini `503 Service Unavailable`** |
| **G12** | `200` | `2529` | — | — | `gemini-3.5-flash-lite` | *Keterbatasan Data untuk Prediksi Omzet Tahunan* (pulih) |

**Klasifikasi Akar Masalah:**
- **Bukan** kesalahan endpoint/model (`gemini-3.5-flash-lite` valid untuk 12/12 skenario di gabungan Stage 5.36 + probe + Stage 5.37).
- **Bukan** payload schema / token limit / JSON malformed (`0` kejadian `MODEL_OUTPUT_TRUNCATED` / `INVALID_MODEL_RESPONSE`).
- **Bukan** timeout (`740–2009ms`, jauh di bawah `9000ms`).
- **Terbukti:** **`upstreamStatus=503` transien** dari layanan upstream Gemini API (kembali terkonfirmasi pada retest Stage 5.37 `G10` dan `G11`, keduanya `up=503`).

---

## 4. Perbaikan Gemini Live (`functions/api/bi-copilot.ts`)

Perubahan minimal & aman di [bi-copilot.ts](file:///C:/Users/ADVAN/Projects/lajustok/functions/api/bi-copilot.ts):
1. **`1×` retry terbatas** (`maxAttempts = 2`, jeda `350ms`) **hanya** untuk status upstream transien `{500, 502, 503, 504}`.
2. **Tidak ada retry** untuk `4xx` (`400`, `401`, `403`, `404`) maupun `429` (*rate limit*), sehingga tidak membebani kuota atau menyembunyikan error nyata.
3. **Batas waktu total (`TOTAL_UPSTREAM_BUDGET_MS = 10_500ms`)** dengan syarat sisa waktu `> 3_500ms` sebelum retry, agar tetap aman di bawah client timeout `12_000ms`.
4. **Transparansi diagnostik:** respons error tetap `HTTP 502` (tidak disamarkan sebagai `200`) dengan menyertakan `status` upstream dan jumlah `attempts`.
5. **Keamanan:** `x-goog-api-key` tetap server-side only, zero secret leak.

Terverifikasi lewat unit test baru di [geminiProxy.test.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/__tests__/geminiProxy.test.ts): pulih dari `503` transien pada percobaan ke-2, berhenti setelah `2` percobaan pada `503` persisten (`HTTP 502`, `status: 503`, `attempts: 2`), dan tidak retry pada `400` (`1` percobaan).

---

## 5. Perbaikan `lowStockTop`

Pada `buildStructuredPromptContext()` di [biCopilotService.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/biCopilotService.ts), setiap item `lowStockTop` kini menyertakan:
- `sku` (eksisting)
- **`name`** (nama produk resmi dari `state.products`)
- `available` (stok layak jual dari `computeMetrics`)
- **`baseUnit`** (satuan dasar resmi: `Kg`, `Botol`, `Pcs`)
- `rop` (`reorderPoint`)

Terverifikasi oleh unit test #13 ([biCopilotService.test.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/__tests__/biCopilotService.test.ts)): tidak ada duplikat SKU, seluruh item aktif & `available < rop`, tidak ada field sensitif (`wholesalePrice`, `unitCost`), dan RBAC peran Gudang tetap menyembunyikan `totalInventoryValue` serta `business.revenue`.

**Bukti nyata di Gemini Live `G07`:** berubah dari menebak *"Cream WHP 1L / Tepung PRG 1K"* (Stage 5.36) menjadi mengutip nama & satuan resmi **`Sirup Hazelnut Kafe 750 ml` (`5 Botol`, ROP `12 Botol`)**.

---

## 6. Analisis Enam Blind MISS (`B04, B05, B09, B10, B11, B12`)

| ID | Pertanyaan Asli | Intent Diharapkan | Intent Lama | Data Tersedia | Akar Masalah | Solusi Prinsipil (Bukan Hardcoding) | Status Baru |
|---|---|---|---|---|---|---|---|
| **B04** | Orang-orang lebih sering bayar pakai QRIS atau transfer sih? | `business` | `insufficient` | Ya (`paymentMix`) | Kanal pembayaran tidak terdaftar | Tambah `\bqris\b\|\btransfer\b\|\btunai\b\|\bbayar\b` + ringkasan komposisi pembayaran inline | **PASS** |
| **B05** | Berapakah total biaya pokok barang terjual dan selisihnya terhadap pemasukan bersih? | `profit` | `insufficient` | Ya (`totalCogsInPeriod`, `revenue`, `grossProfit`) | Padanan baku Indonesia HPP tidak ada | Tambah `harga pokok\|biaya pokok\|modal barang` di `PROFIT_RE` | **PASS** |
| **B09** | Total aset stok yang masih layak jual saat ini nilainya berapa? | `inventory` | `insufficient` | Ya (`totalInventoryValue`) | Sinonim `aset stok` tidak ada | Tambah `aset stok\|aset persediaan` di `INVENTORY_RE` & `isValueQuery` | **PASS** |
| **B10** | barang apa yg hrs cepet dipesan ulang ke supplier? | `inventory` | `insufficient` | Ya (`lowStockItems`) | Padanan `reorder` Indonesia tidak ada | Tambah `(?:di)?pesan ulang\|order ulang` di `INVENTORY_RE` | **PASS** |
| **B11** | Apakah ada persediaan yang menumpuk berlebihan di gudang sekarang? | `inventory` | `insufficient` | Ya (`overstockItems = 0`) | Sinonim `overstock` Indonesia tidak ada | Tambah `kelebihan stok\|stok berlebihan\|persediaan.*berlebihan\|menumpuk` | **PARTIAL** *(chip `Stok Berlebih: 0` akurat; headline tetap restock)* |
| **B12** | Berapa sisa SKU yang di bawah batas aman dan berapa estimasi dana pembeliannya? | `inventory` | `insufficient` | Ya (`3 SKU`, `Rp5.289.000`) | Padanan `ROP` Indonesia tidak ada | Tambah `batas (?:aman\|minimum)\|di bawah minimum` di `INVENTORY_RE` | **PASS** |

**3 Bug Tambahan yang Tertangkap Saat Evaluasi 42-Query & Diperbaiki:**
1. **`\blaku\b` word boundary (`SALES_RE`):** kata `melakukan` pada `N19` (*"Siapa nama kasir yang paling sering melakukan kesalahan input?"*) sebelumnya salah cocok dengan substring `laku` → kini `N19` ditolak jujur (`insufficient`).
2. **Grounding Guard `totalExpiredLossRisk + totalExpiringSoonRisk`:** angka risiko gabungan sah **`Rp2.367.000`** (`260.000 + 2.107.000`) sebelumnya belum masuk `collectVerifiedNumbers()`, sehingga berisiko menolak jawaban valid Gemini Live → kini **`0` false-positive** pada seluruh 42 query.
3. **Multi-intent `inventory` untuk `nilai persediaan` (`N17`):** branch multi-intent sebelumnya selalu mencetak daftar `stok menipis` meskipun pengguna menanyakan `nilai persediaan` → kini mengutip **`Rp15.864.600`** dengan akurat.

---

## 7. Hasil Evaluasi Local Analytics (42 Pertanyaan — Terpisah dari Gemini)

| Suite | n | PASS | PARTIAL | MISS (`insufficient`) | Halusinasi Angka | Rata-rata Latency |
|---|---:|---:|---:|---:|---:|---:|
| **Retest (`Q13`, `Q29`)** | 2 | **2** | 0 | 0 | **`0`** | `3.51 ms` |
| **Old Blind 20 (`B01–B20`)** | 20 | **13** | 7 | **0** | **`0`** | `0.71 ms` |
| **New Blind 20 (`N01–N20`)** | 20 | **16** | 2 | **2** | **`0`** | `0.46 ms` |
| **RBAC Spot Check** | 5 | **5** | 0 | 0 | — | — |

- **Detail `OLD BLIND 20`:** PASS (`B01, B04, B05, B06, B09, B10, B12, B14, B15, B17, B18, B19, B20`); PARTIAL (`B02, B03, B07, B08, B11, B13, B16`); MISS (`0`).
- **Detail `NEW BLIND 20`:**
  - **PASS (16):** `N02` (tunai/non-tunai → payment mix), `N03` (paling laku), `N05` (COGS), `N06` (margin tipis), `N08` (aset persediaan `Rp15.864.600`), `N09` (typo order ulang), `N11` (aturan FEFO), `N12` (expired & risiko `Rp2.367.000`), `N13` (`≤ 30 hr`), `N14` (5 rekomendasi prioritas), `N15` (multi-intent laba + restock), `N16` (multi-intent omzet + exp), `N17` (multi-intent typo nilai persediaan + terlaris), `N18` (OOS cuaca/kurs), `N19` (OOS kasir salah input — *fixed*), `N20` (OOS ramalan bulan depan).
  - **PARTIAL (2):** `N07` (keuntungan kotor paling besar — headline masih margin terendah), `N10` (kelebihan stok — chip `Stok Berlebih: 0` akurat namun headline restock).
  - **MISS (2):** `N01` (`nilai belanja per transaksi` → `insufficient`), `N04` (`belum terjual` → `insufficient`). *(Sengaja dibiarkan tanpa overfitting.)*

---

## 8. Hasil 12 Gemini Live Production Checks (`https://lajustok.pages.dev/api/bi-copilot`)

*(Berjalan pada versi produksi saat ini — perbaikan retry `1×` belum di-deploy.)*

| ID | Topik | HTTP | Latency | Provider | Model | Error / `up` | Fallback Aktif | Unverified |
|---|---|---:|---:|---|---|---|---|---:|
| **G01** | Omzet | `200` | `1405ms` | `gemini` | `gemini-3.5-flash-lite` | — | Tidak | `0` |
| **G02** | HPP | `200` | `1126ms` | `gemini` | `gemini-3.5-flash-lite` | — | Tidak | `0` |
| **G03** | Laba Kotor | `200` | `5151ms` | `gemini` | `gemini-3.5-flash-lite` | — | Tidak | `0` |
| **G04** | GPM vs Rasio HPP | `200` | `1553ms` | `gemini` | `gemini-3.5-flash-lite` | — | Tidak | `0` |
| **G05** | Payment Mix | `200` | `1242ms` | `gemini` | `gemini-3.5-flash-lite` | — | Tidak | `0` |
| **G06** | Produk Terlaris | `200` | `1448ms` | `gemini` | `gemini-3.5-flash-lite` | — | Tidak | `0` |
| **G07** | Stok Terendah | `200` | `1404ms` | `gemini` | `gemini-3.5-flash-lite` | — | Tidak | `0` |
| **G08** | FEFO | `200` | `1871ms` | `gemini` | `gemini-3.5-flash-lite` | — | Tidak | `0` |
| **G09** | Kedaluwarsa | `200` | `4178ms` | `gemini` | `gemini-3.5-flash-lite` | — | Tidak | `0` |
| **G10** | Rekomendasi Bisnis | `502` | `1245ms` | — | — | `UPSTREAM_ERROR` (`up=503`) | Ya (`Local Analytics`) | `0` |
| **G11** | Biaya Operasional (N/A) | `502` | `1979ms` | — | — | `UPSTREAM_ERROR` (`up=503`) | Ya (`Local Analytics`) | `0` |
| **G12** | Prediksi Masa Depan | `200` | `6666ms` | `gemini` | `gemini-3.5-flash-lite` | — | Tidak | `0` |

**Ringkasan Terpisah Gemini Live:** **`10/12 HTTP 200`** (`gemini-3.5-flash-lite`, rata-rata `2604ms` untuk 10 respons sukses), **`2/12 HTTP 502` (`upstreamStatus=503`)**, **`0` halusinasi angka**.

---

## 9. Perbandingan Stage 5.36 vs Stage 5.37

| Metrik | Stage 5.36 | Stage 5.37 | Perubahan |
|---|---|---|---|
| **Local `OLD BLIND 20`** | 7 PASS / 6 PARTIAL / 6 MISS / 1 FAIL | **13 PASS / 7 PARTIAL / 0 MISS / 0 FAIL** | **+6 PASS, −6 MISS, −1 FAIL** |
| **Local `NEW BLIND 20`** | *(belum ada)* | **16 PASS / 2 PARTIAL / 2 MISS** | Baseline baru kuat |
| **Local `Q13` & `Q29`** | 2/2 PASS | **2/2 PASS** | Dipertahankan |
| **Local Halusinasi / False-Positive Guard** | `0` halusinasi *(Rp2.367.000 belum terdaftar)* | **`0` halusinasi & `0` false-positive** | Grounding guard lebih akurat |
| **`lowStockTop` Product Name** | Tidak ada (Gemini menebak SKU) | **`name` + `baseUnit` lengkap** | Terbukti akurat di `G07` |
| **Gemini Live Production (`HTTP 200`)** | 8/12 (`0` halusinasi) | **10/12 (`0` halusinasi)** + kode retry `1×` siap | +2 sukses, root cause `503` terbukti |
| **Vitest Total** | 140/140 PASS (`11` file) | **143/143 PASS (`11` file)** | **+3 regression tests** |
| **UI Visual QA (`82/82`)** | 82/82 PASS | **Tidak berubah** (`0` UI file diubah) | Terjaga penuh |

---

## 10. Hasil Regression Tests & Build Guard

- **TypeScript (`npx tsc --noEmit -p tsconfig.json`):** **PASS (`0` error)**
- **Full Vitest (`11/11` file):** **PASS (`143/143` tests, `4.38s`)**
  - `biCopilotService.test.ts` (`12/12`), `geminiProxy.test.ts` (`8/8`), `inventoryEngine.test.ts` (`20/20`), `productCatalog.test.ts` (`26/26`), `exportUtils.test.ts` (`24/24`), `authAndRepository.test.ts` (`11/11`), `stage2Remediation.test.ts` (`11/11`), `phase3Helpers.test.ts` (`9/9`), `stage2Polish.test.ts` (`8/8`), `storage.test.ts` (`7/7`), `stage2SecurityFixes.test.ts` (`7/7`).
- **Production Build (`npm run build`):** **PASS (`6.26s`)**
- **Secret Scan (`dist/assets/*.js`, `dist/index.html`):** **`0` leak**
- **`git diff --check`:** **PASS (`exit 0`)**
- **UI Regression:** Tidak ada file UI yang disentuh pada Stage 5.37 sehingga baseline visual Stage 5.36 (`82/82 PASS`) tetap valid.

---

## 11. Daftar File Berubah (Total Uncommitted vs `ef738246`)

- **Diubah pada Stage 5.37:**
  - [functions/api/bi-copilot.ts](file:///C:/Users/ADVAN/Projects/lajustok/functions/api/bi-copilot.ts) (`1×` retry terbatas untuk `500/502/503/504`, budget `10,5s`, diagnostik `attempts`)
  - [src/services/biCopilotService.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/biCopilotService.ts) (`lowStockTop` + `name`/`baseUnit`, padanan domain Indonesia, payment mix inline, `\blaku\b`, `Rp2.367.000` di `collectVerifiedNumbers`, multi-intent `nilai persediaan`)
  - [src/services/__tests__/geminiProxy.test.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/__tests__/geminiProxy.test.ts) (+1 test suite retry `503` vs `400`)
  - [src/services/__tests__/biCopilotService.test.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/__tests__/biCopilotService.test.ts) (+2 test suite `lowStockTop`, 6 padanan istilah, RBAC, `N17`, `N19`)
- **Dipertahankan dari Stage 5.35–5.36:**
  - `src/components/copilot/BiCopilotDrawer.tsx`
  - `src/components/layout/AppShell.tsx`
  - `src/components/layout/GlobalClock.tsx`
  - `src/utils/biAnalytics.ts`
- **Laporan (untracked):**
  - `LAJUSTOK_FINAL_QA_REPORT.md`
  - `LAJUSTOK_STAGE_5_36_FINAL_VALIDATION.md`
  - `LAJUSTOK_STAGE_5_37_AI_RELIABILITY_REPORT.md` *(laporan ini)*
- **Ringkasan `git diff --stat` (sebelum laporan ini):** `8 files changed, 595 insertions(+), 157 deletions(-)`.

---

## 12. Risiko yang Masih Tersisa

1. **Upstream `503 Service Unavailable` pada `gemini-3.5-flash-lite` (eksternal):** Retry `1×` di `functions/api/bi-copilot.ts` belum aktif di produksi sampai perubahan di-merge & di-deploy. Jika gangguan upstream Google berlangsung > 1 percobaan, fallback Local Analytics otomatis mengambil alih secara aman tanpa halusinasi.
2. **Nama produk belum disertakan di `expiringSoonTop` / `topProducts`:** Saat ini `lowStockTop` sudah lengkap; `G09` Gemini masih sempat menebak nama `SAU-GUL-1L` dari kode SKU. Opsional untuk iterasi berikutnya.
3. **Batas alami regex lokal:** `2/20` blind baru (`N01`, `N04`) masih mengembalikan `insufficient` yang jujur bila Gemini sedang tidak tersedia.
4. **Ruang disk lokal `C:` rendah (`0.48 GB` free):** Disarankan mengosongkan ruang disk setelah release.

---

## 13. Verdict Akhir

**`READY WITH CONDITIONS`**

Seluruh acceptance criteria Stage 5.37 terpenuhi secara terukur: akar masalah `HTTP 502` terbukti (`upstreamStatus=503`), retry terbatas teruji unit test, `lowStockTop` terverifikasi akurat di kode dan produksi live, 6 blind MISS tertutup tanpa hardcoding/halusinasi, `Q13`/`Q29`/RBAC terjaga, dan `143/143` Vitest + `tsc` + build + secret scan lulus.

**Syarat sebelum dinyatakan produksi penuh:** persetujuan commit/push/merge `feat/full-archive-sync` → `main` dan verifikasi ulang post-deploy retry `1×` pada `https://lajustok.pages.dev/api/bi-copilot`.

**STOP — tidak ada commit, push, merge, maupun deployment yang dilakukan.**
