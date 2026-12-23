# LAJUSTOK — Stage 2: Gemini Response Integrity & Semantic Consistency Report

- **Repository:** `C:\Users\ADVAN\Projects\lajustok`
- **Branch:** `fix/prod-reliability-responsive` *(base: `origin/main` `4a5a4e257dce0861f6aa94a1d681c6ced4027cd3`)*
- **Production Endpoint Diuji:** `https://lajustok.pages.dev/api/bi-copilot` *(server proxy masih versi sebelum commit lokal ini; client-side guard & structured context baru diuji end-to-end)*
- **Tanggal Laporan:** 23 Desember 2026 (`Asia/Jakarta`)
- **Status Git:** **STOP — belum di-commit, belum di-push, belum di-merge, belum di-deploy.**

---

## 1. Root Cause Ketiga Bug

| Bug | Gejala Sebelum Perbaikan | Root Cause Sebenarnya (End-to-End Pipeline) |
|---|---|---|
| **BUG-01** *(Temporal Accuracy)* | `GL-6` menjawab *"hingga 26 Desember 2026"* padahal `referenceDate` = `23 Des 2026` | 1) `buildStructuredPromptContext()` hanya mengirim `referenceDate` & `periodDays` tanpa `timezone: "Asia/Jakarta"`, `referenceDateLabel`, `periodStartDate/EndDate`, `periodRangeLabel`, atau `prevPeriodRangeLabel`. 2) `SYSTEM_INSTRUCTION` di `functions/api/bi-copilot.ts` tidak melarang model mengarang/menggeser tanggal. 3) Tidak ada date grounding guard (`findUnverifiedDates()`) di sisi klien sehingga tanggal halusinasi lolos. 4) `detectTemporalOverride()` belum memaksa rentang 30 hari untuk pertanyaan eksplisit *"bulan ini"* saat toggle drawer bernilai `7`/`14` hari. |
| **BUG-02** *(Raw Internal Field Leakage)* | `GL-4` & `GL-8` menampilkan key mentah: `expiringSoon`, `atRiskValue`, `prevRevenue`, `prevGrossProfit` | 1) `buildStructuredPromptContext()` mengirim key camelCase teknis tanpa larangan eksplisit di `SYSTEM_INSTRUCTION`. 2) Tidak ada lapisan normalisasi teks (`normalizeUserFacingText` / `sanitizeProxyText`) di server maupun klien. 3) Tidak ada detektor kebocoran (`findLeakedInternalFields()`) untuk mencegah key debug lolos ke UI. |
| **BUG-03** *(Product Ranking Semantic Inconsistency)* | `GL-5`: Gemini mengurutkan terlaris berdasarkan kuantitas (`Kopi Robusta 13 Pcs`), Local Analytics memakai omzet bersih (`Mentega Tawar`) | 1) `biAnalytics.ts` hanya menghitung satu daftar `topProducts` (sorted by `netRevenue`) dan tidak menyediakan `topProductsByQty` maupun `topProductsByGrossProfit`, serta tidak menyertakan `availableStock` pada item produk. 2) `buildStructuredPromptContext()` tidak menandai `defaultRankingMetric` / `requestedRankingMetric`, sehingga Gemini mengurutkan ulang sendiri. 3) `Local Analytics` tidak memisahkan kueri kuantitas vs omzet bersih dan tidak menyebutkan dasar pengurutan secara eksplisit. *(Catatan domain: `Transaction` bersifat immutable tanpa field status batal/void; koreksi dilakukan lewat `ReturnRecord` `SELLABLE` / `DAMAGED`.)* |

---

## 2. File yang Diubah (Stage 2)

1. [biAnalytics.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/utils/biAnalytics.ts) — tambah `availableStock` pada `BiProductPerformance`, tambah precomputed `topProductsByRevenue`, `topProductsByQty`, `topProductsByGrossProfit` dengan tie-breaker deterministik (`a.name.localeCompare(b.name, 'id-ID')`).
2. [biCopilotService.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/biCopilotService.ts) — tambah `detectRankingMetric()`, `INTERNAL_FIELD_LABELS`, `normalizeUserFacingText()`, `findLeakedInternalFields()`, `collectVerifiedIsoDates()`, `findUnverifiedDates()`, temporal context lengkap (`Asia/Jakarta`), ranking context eksplisit + `availableStock`, override *"bulan ini"* konsisten 30 hari, serta integrasi normalisasi & date/leak guard di `queryBiCopilot()`.
3. [bi-copilot.ts](file:///C:/Users/ADVAN/Projects/lajustok/functions/api/bi-copilot.ts) — perbarui `SYSTEM_INSTRUCTION` (aturan tanggal `Asia/Jakarta`, larangan nama field internal, konsistensi ranking produk) dan tambah `sanitizeProxyText()` server-side untuk `headline`, `summary`, dan `recommendations`.
4. [biCopilotService.test.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/__tests__/biCopilotService.test.ts) — tambah Test #19 (BUG-01), Test #20 (BUG-02), dan Test #21 (BUG-03).
5. [geminiProxy.test.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/__tests__/geminiProxy.test.ts) — tambah test sanitasi field internal server-side dan verifikasi `SYSTEM_INSTRUCTION`.

---

## 3. Perbaikan yang Diterapkan (Full Pipeline)

`User Query → Intent & Ranking Detection → Temporal Override (Asia/Jakarta) → Precomputed Analytics → Structured Context → Gemini → Server Sanitization → Client Normalization → Numeric Guard + Date Guard + Leak Guard → Safe Fallback → UI`

- **BUG-01:** Satu sumber waktu aplikasi (`referenceDate` berbasis `Asia/Jakarta`). Konteks mengirim `timezone`, `referenceDate`, `referenceDateLabel`, `periodStartDate`, `periodEndDate`, `periodRangeLabel`, `prevPeriodStartDate`, `prevPeriodEndDate`, `prevPeriodRangeLabel`. Jawaban Gemini dengan tanggal di luar himpunan terverifikasi (`DD Bulan YYYY`, `DD/MM/YYYY`, `YYYY-MM-DD`) **ditolak otomatis** dan fallback ke Local Analytics.
- **BUG-02:** Defense-in-depth dua lapis (proxy & klien): menghapus echo debug dalam tanda kurung seperti `(expiringSoon)` atau `(prevRevenue dan prevGrossProfit)` tanpa merusak angka/tata bahasa, lalu memetakan sisa key internal camelCase ke label Bahasa Indonesia alami. `findLeakedInternalFields()` bertindak sebagai gate akhir.
- **BUG-03:** Definisi eksplisit dan terpisah:
  - **Terlaris berdasarkan jumlah:** `topProductsByQty` (`qtySold DESC, netRevenue DESC, name ASC`).
  - **Terlaris berdasarkan omzet (default *"produk paling laris"*):** `topProductsByRevenue` (`netRevenue DESC, qtySold DESC, name ASC`).
  - **Kontributor laba terbesar:** `topProductsByGrossProfit` (`grossProfit DESC, netRevenue DESC, name ASC`).
  - Seluruh item menyertakan `availableStock` dan dasar pengurutan disebutkan eksplisit di jawaban.

---

## 4. Bukti Temporal Accuracy (BUG-01)

- **Batas Timezone WIB (`Asia/Jakarta`, UTC+7):**
  - `toLocalIsoDate(new Date('2026-12-23T17:30:00Z'))` → **`2026-12-24`** (PASS).
  - `toLocalIsoDate(new Date('2026-12-23T16:59:59Z'))` → **`2026-12-23`** (PASS).
- **Pergantian Bulan & Tahun (non-kabisat `2026`):**
  - `ref='2026-03-01'` (7 hr) → `startDate='2026-02-23'` (PASS).
  - `ref='2027-01-01'` (7 hr) → `startDate='2026-12-26'`, `prevEndDate='2026-12-25'` (PASS).
- **Periode Relatif:** `hari ini` (`23 Des 2026`), `kemarin` (`22 Des 2026`), `minggu ini` (`7 hr`), `bulan ini` (`30 hr`, konsisten meski toggle drawer di `7`/`14`), `bulan lalu` (`25 Okt 2026 – 23 Nov 2026`), `30 hari terakhir` (`24 Nov 2026 – 23 Des 2026`) — **semua PASS (Test #19)**.
- **Date Grounding Guard:** `findUnverifiedDates()` menolak `26 Desember 2026`, `2026-12-26`, dan `26/12/2026`, lalu memicu fallback aman ke Local Analytics (`provider='local-analytics'`, tidak ada `26 Desember 2026` di respons akhir).
- **Live Verification (`S2-GL-5`, *"Berapa total transaksi?"*):** sebelumnya menyebut *"26 Desember 2026"*, kini menyebut tepat **`24 Nov 2026 – 23 Des 2026`** (`rawBadDates=0`, `1373 ms`).

---

## 5. Bukti Normalisasi Field Internal (BUG-02)

- Sampel `GL-4` (`(expiringSoon)`, `(atRiskValue)`) → bersih tanpa `()` & tetap memuat `Rp2.107.000`.
- Sampel `GL-8` (`(prevRevenue dan prevGrossProfit)`, `totalInventoryValue`, `hppRatioPct`, `grossProfitMarginPct`, `revenueDeltaPct`) → seluruh key dipetakan ke label Bahasa Indonesia alami & angka `Rp0`, `Rp15.864.600`, `75,9%`, `24,1%` tetap utuh.
- **Audit 115 kasus Local Analytics:** `AUDIT_115_DONE leaks=0 badDates=0 total=115`.
- **Proxy server-side (`geminiProxy.test.ts` #9):** membersihkan `expiringSoon`, `atRiskValue`, `prevRevenue`, `prevGrossProfit`, `lowStockTop` pada `headline`, `summary`, dan `recommendations` (`PASS`).
- **Live Verification (`S2-GL-6`, *"Bandingkan omzet bulan ini dengan bulan lalu."*):** `rawLeaks=0` (tidak ada lagi `prevRevenue` / `prevGrossProfit`).

---

## 6. Bukti Ranking Semantic Consistency (BUG-03)

- `detectRankingMetric()`:
  - Default *"Produk apa yang paling laris?"* → `'revenue'` (`Mentega Tawar (Unsalted Butter) 2 Kg`, `Rp1.610.000`, `7 Pcs`, stok `13 Pcs`).
  - *"berdasarkan jumlah unit terjual"* → `'qty'` (`Gelas Cup PET 14 oz + Lid (Pack 50)` — **22 Pack**, imbang dengan `Susu UHT Full Cream Barista 1 L` **22 L**, diputus deterministik secara alfabetis di Local Analytics & disebut keduanya secara akurat oleh Gemini Live `S2-GL-4`).
  - *"kontributor laba kotor terbesar"* → `'grossProfit'` (`Kopi Arabika Gayo House Blend 1 Kg`, `Rp456.000`, margin `29,23%`, `12 Pcs` — **100% identik antara Local Analytics dan Gemini Live `S2-GL-7`**).
- **Skenario Sintetis (Test #21):**
  - High-qty low-rev vs high-rev low-qty terpisah bersih.
  - Retur `SELLABLE` menurunkan `netRevenue` & `qtySold` sehingga menggeser posisi #1 secara tepat.
  - Produk tanpa penjualan (`qtySold=0`) tidak masuk ranking teratas.
  - Tie-breaker alfabetis deterministik saat dua produk memiliki nilai & kuantitas sama.
- **Catatan transaksi batal:** Tipe `Transaction` pada codebase tidak memiliki status `CANCELLED`/`VOID`; seluruh koreksi penjualan diproses melalui `ReturnRecord`.

---

## 7–8. Perbandingan Gemini Live vs Local Analytics vs Fallback (7 Query Terkendali)

Rincian lengkap tersedia pada [LAJUSTOK_STAGE_2_GEMINI_REGRESSION_MATRIX.md](file:///C:/Users/ADVAN/Projects/lajustok/LAJUSTOK_STAGE_2_GEMINI_REGRESSION_MATRIX.md). Hasil **dipisahkan secara ketat** (tidak digabung menjadi satu skor):

| Sumber Jawaban | Jumlah | Hasil |
|---|---:|---|
| **Local Analytics (Baseline 115 kasus)** | `115` | **`115/115 PASS`**, `0` numeric hallucination, `0` leaked fields, `0` bad dates, `0` RBAC leaks |
| **Gemini Live (`HTTP 200`, `gemini-3.5-flash-lite`)** | `5` *(dari 7 req)* | **`5/5` bersih**: `rawLeaks=0`, `rawBadDates=0`, `rawBadNums=0`, `finalLeaks=0`, `finalBadDates=0` (`S2-GL-1`, `S2-GL-4`, `S2-GL-5`, `S2-GL-6`, `S2-GL-7`) |
| **Fallback (Upstream `502`/`504`)** | `2` *(dari 7 req)* | **`2/2` fallback aman ke Local Analytics**: `S2-GL-2` (`504 UPSTREAM_TIMEOUT`, `9027 ms`), `S2-GL-3` (`502 UPSTREAM_ERROR / 503`, `3531 ms`, `attempts=2`) |

---

## 9. Hasil Regresi Akhir

| Pemeriksaan | Hasil |
|---|---|
| `comp-ai-115.mjs` | **`115/115 PASS`** (`0 PARTIAL`, `0 MISS`, `0 FAIL`, `0 hallucinations`, `0 rbacLeaks`) |
| Audit kebocoran field & tanggal pada 115 kasus | **`leaks=0`, `badDates=0`, `total=115`** |
| `npx tsc --noEmit -p tsconfig.json` | **`TSC_EXIT=0`** |
| `npx vitest run --pool=forks --poolOptions.forks.singleFork` | **`11/11` file, `151/151` PASS** (`4.20s`) |
| `npm run build` | **PASS (`6.13s`)** (`dist/assets/BiCopilotDrawer-Bn9LrGck.js` `68.20 kB`) |
| Secret scan `dist/` | **`SECRET_LEAKS=0`** |
| `git diff --check` | **`DIFF_CHECK_EXIT=0`** |

---

## 10. Risiko yang Masih Tersisa (Transparan)

1. **Stabilitas Upstream Gemini (`503`/`504`):** `2/7` request live (`S2-GL-2` & `S2-GL-3`) mengalami timeout/`503`. Fallback Local Analytics menjaga akurasi dan ketersediaan 100%, namun latensi jalur gagal tetap `3.5s–9.0s`.
2. **Proxy Server Belum Di-Deploy:** `functions/api/bi-copilot.ts` terbaru (prompt ketat + `sanitizeProxyText`) baru aktif lokal. Uji live pada produksi saat ini baru membuktikan peningkatan *structured context* + *client-side guard*.
3. **Cakupan Uji Live Default Ranking (`S2-GL-3`):** Karena `S2-GL-3` mendapat upstream `503`, jalur `HTTP 200` Gemini untuk default *"produk paling laris"* (`topProductsByRevenue`) **belum terverifikasi live pada sesi ini** (hanya jalur fallback Local Analytics, plus jalur live `qty` `S2-GL-4` & `grossProfit` `S2-GL-7` yang terverifikasi `HTTP 200`).
4. **Kata serapan umum non-teknis:** `S2-GL-6` sempat menulis `(revenue)` dalam Bahasa Indonesia — bukan key internal camelCase (`prevRevenue`), tidak mengganggu kejelasan bagi pemilik UKM, namun dapat dipoles bila diperlukan.
5. **Retur `DAMAGED` terhadap `qtySold`:** Pada `biAnalytics.ts`, retur `DAMAGED` menurunkan `netRevenue` tetapi tidak mengurangi `qtySold` (selaras dengan HPP barang rusak). Sudah konsisten secara akuntansi, perlu tetap disadari saat membaca ranking kuantitas jika kelak ada banyak retur rusak.

---

## 11. Disk Status & 12. Git Status

- **Disk `C:`:** `3.360 GB` bebas sebelum validasi → **`3.359 GB` bebas** setelah validasi (`NM_EXISTS=False`, junction dilepas aman).
- **Branch:** `fix/prod-reliability-responsive` (`base: 4a5a4e2`).
- **Commit/Push/Merge/Deploy:** **TIDAK DILAKUKAN** (menunggu persetujuan pengguna).

---

## 13. Release Gate Verdict

**GO FOR COMMIT, PR & STAGING/PROD DEPLOY (`GO WITH DOCUMENTED UPSTREAM RISKS`).**
Seluruh akar masalah **BUG-01**, **BUG-02**, dan **BUG-03** telah diperbaiki end-to-end (analytics, context, prompt, server sanitization, client normalization, numeric/date/leak guards, dan regression tests), dengan `151/151` Vitest PASS, `115/115` Local Analytics PASS, `0` leaks, `0` bad dates, `0` hallucinations, `tsc` `0` error, dan build PASS. Setelah deploy ke Cloudflare Pages, lakukan 1 smoke test ringan khusus `S2-GL-2` (risiko kedaluwarsa) dan `S2-GL-3` (default *"produk paling laris"*) untuk mengonfirmasi versi proxy terbaru di production.
