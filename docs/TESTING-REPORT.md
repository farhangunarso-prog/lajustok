# Laporan Pengujian & Panduan Verifikasi — LAJUSTOK (AXIS 2026 | Kategori A)

Dokumen ini merupakan sumber kebenaran rincian pengujian **LAJUSTOK** berdasarkan berkas uji aktual pada branch `main` (commit `5f61f18`, pasca-merge **PR #17**), mencakup **Unit & Integration Test (Vitest)**, **End-to-End Browser Test (Playwright Chromium)**, serta status aktual arsitektur **Pure Demo Mode**.

---

## 1. Status Arsitektur & Ruang Lingkup Pengujian

| Komponen / Lapisan | Status Aktual di Produksi | Keterangan Transparansi |
| --- | --- | --- |
| **Frontend & Domain Engine** | **Aktif** | React 19, TypeScript (`strict`), Vite 6, fungsi murni FEFO di `src/utils/inventoryEngine.ts`. |
| **Penyimpanan Data (Pure Demo Mode)** | **Aktif** | Seed JSON deterministik (`src/data/seedData.ts`) + `localStorage` berversi (`lajustok_state_v1`). Tidak ada sinkronisasi lintas perangkat. |
| **Autentikasi & RBAC** | **Simulasi Lokal** | `AuthProvider` (`src/state/AuthContext.tsx`) mengembalikan `status: 'sandbox'`, `supabaseConfigured: false`. Tidak ada layar login/registrasi; pergantian peran dilakukan lewat **Role Switcher** (`Pemilik`, `Kasir`, `Gudang`). |
| **BI Copilot Hybrid** | **Aktif (Lokal) / Opsional (AI)** | `Analisis lokal` deterministik selalu aktif. Proxy Gemini (`functions/api/bi-copilot.ts`) bersifat opsional bila `GEMINI_API_KEY` dikonfigurasi server-side. |
| **Supabase Auth, RBAC DB & RLS SQL** | **Tidak Aktif (Referensi)** | Dependensi `@supabase/supabase-js` dan berkas `supabase/verify_rls.sql` masih tersimpan sebagai referensi arsitektur opsional dan **belum dieksekusi** pada lingkungan Pure Demo Mode produksi. |

---

## 2. Ringkasan Eksekutif Pengujian Aktual

| Lapisan Pengujian | Alat / Runner | Berkas | Kasus Uji Aktual | CI GitHub Actions (Node.js 20) | Lokal (Node.js `v26.12.1`) |
| --- | --- | :---: | :---: | --- | --- |
| **Typecheck Produksi & Test** | TypeScript (`strict`) | Seluruh proyek | `npm run typecheck` | **PASS** *(PR #17 & `5f61f18`)* | **0 error** |
| **Unit & Integration Test** | Vitest `3.2.7` + `jsdom` | **15 berkas** | **340 tes** | **PASS** *(15 file, 340 tes)* | **331 lulus / 9 gagal**\* |
| **Production Build** | Vite `6.4.6` | Seluruh proyek | `npm run build` | **PASS** *(PR #17 & `5f61f18`)* | **PASS** |
| **End-to-End Browser Test** | Playwright `1.66.1` (Chromium) | **1 berkas** (`3` viewport) | **18 tes** (`6` skenario × `3` viewport) | **PASS** *(18/18 pada 3 viewport)* | *Tidak dijalankan ulang pada audit docs* |
| **SQL RLS Reference Script** | PostgreSQL (`supabase/verify_rls.sql`) | **1 skrip referensi** | `10` skenario asersi SQL | *Tidak dijalankan* | *Tidak dieksekusi (tidak aktif di Pure Demo Mode)* |

> **Verifikasi GitHub Actions CI Terbaru (Node.js 20):**
> - **PR #17 (`fix/bi-copilot-rbac-supplier-ux`):** [`51547964278`](https://github.com/farhangunarso-prog/lajustok/actions/runs/51547964278) — TypeScript strict check: **PASS**, Vitest: **15 test files / 340 tests PASS**, Production build: **PASS**, Playwright E2E: **18/18 PASS** pada 3 viewport.
> - **`main` pasca-merge PR #17 (`5f61f18`):** [`51548327804`](https://github.com/farhangunarso-prog/lajustok/actions/runs/51548327804) — TypeScript strict check: **PASS**, Vitest: **15 test files / 340 tests PASS**, Production build: **PASS**, Playwright E2E: **18/18 PASS** pada 3 viewport.
>
> \* **Catatan Lingkungan Lokal Node.js `v26.12.1`:** Node.js 20 tidak terpasang secara lokal (`v26.12.1` di `C:\Program Files\nodejs\node.exe`, tanpa `nvm`/`fnm`/`volta`). Sebanyak **14 dari 15 berkas (`331/331`)** lulus lokal. Satu berkas, `src/utils/__tests__/storage.test.ts` (9 kasus), gagal di Node.js `v26.12.1` dengan `TypeError: Cannot read properties of undefined (reading 'clear')` akibat peringatan eksperimental Node.js 26 (`localStorage is not available because --localstorage-file was not provided`). Pada **CI GitHub Actions (Node.js 20)**, seluruh **15 berkas / 340 tes** lulus.

---

## 3. Rincian Unit & Integration Test (`npm test` → `vitest run`)

Total keseluruhan: **15 berkas**, **340 tes** (`PASS` di CI GitHub Actions Node.js 20 pada run [`51547964278`](https://github.com/farhangunarso-prog/lajustok/actions/runs/51547964278) dan [`51548327804`](https://github.com/farhangunarso-prog/lajustok/actions/runs/51548327804)). Rincian jumlah tes per berkas di bawah berasal dari output runner Vitest lokal (`npx vitest run` pada Node.js `v26.12.1`).

| No. | Berkas Test | Jumlah Tes | Hasil Lokal (Node 26) | Cakupan Pengujian |
| :---: | --- | :---: | :---: | --- |
| 1 | `src/services/__tests__/biCopilot150.test.ts` | **156** | **156 / 156 lulus** | Matriks pertanyaan bisnis lintas modul (omzet, laba, stok kritis, supplier, FEFO, rekomendasi, prediksi/out-of-scope), RBAC, dan *empty state*. |
| 2 | `src/utils/__tests__/inventoryEngine.test.ts` | **33** | **33 / 33 lulus** | Konversi multi-satuan, split-batch FEFO & HPP, anti-overselling, retur & Stock Opname, *write-off*, konsistensi ledger, validasi `receivePO`, dan `INVALID_QTY`. |
| 3 | `src/utils/__tests__/productCatalog.test.ts` | **26** | **26 / 26 lulus** | `addProduct` & `updateProduct`: penolakan SKU duplikat, harga/ROP invalid, faktor konversi invalid, dan penguncian `baseUnit`. |
| 4 | `src/services/__tests__/biCopilotService.test.ts` | **24** | **24 / 24 lulus** | Klasifikasi intent, grounding angka/tanggal, RBAC biaya HPP pada Gemini & local fallback, prioritas supplier aktual, ranking rasio ROP, dan pemisahan low-stock vs overstock. |
| 5 | `src/utils/__tests__/exportUtils.test.ts` | **24** | **24 / 24 lulus** | UTF-8 BOM, sanitasi *CSV formula injection*, escaping RFC 4180, dan validasi Backup JSON `schemaVersion: 1`. |
| 6 | `src/services/__tests__/authAndRepository.test.ts` | **12** | **12 / 12 lulus** | Kontrak repository lokal/opsional, guard RBAC mutasi untuk `pemilik`/`kasir`/`gudang`, serta pemetaan peran. |
| 7 | `src/utils/__tests__/stage2Remediation.test.ts` | **11** | **11 / 11 lulus** | Uji regresi remediasi domain, konsistensi batch, dan validasi operasional. |
| 8 | `src/services/__tests__/geminiProxy.test.ts` | **10** | **10 / 10 lulus** | Penanganan proxy Cloudflare Pages Function (`MAX_TOKENS`, respons kosong/malformed, error upstream, dan timeout fail-fast). |
| 9 | `src/utils/__tests__/phase3Helpers.test.ts` | **9** | **9 / 9 lulus** | Pengelompokan Draft PO per supplier, saran promo FEFO, progres **Mode Demo** (`0/3` → `3/3`), dan `verifyLedgerIntegrity`. |
| 10 | `src/utils/__tests__/storage.test.ts` | **9** | **0 / 9 (env Node 26)**\* | Persistensi `localStorage` berversi, pemulihan JSON korup, determinisme `resetDemoState()`, dan migrasi cache legacy *(lulus pada CI Node.js 20)*. |
| 11 | `src/utils/__tests__/stage2Polish.test.ts` | **8** | **8 / 8 lulus** | Uji regresi tampilan data, format, dan perilaku interaksi pendukung. |
| 12 | `src/utils/__tests__/stage2SecurityFixes.test.ts` | **7** | **7 / 7 lulus** | Uji regresi keamanan sanitasi input dan batasan mutasi lokal. |
| 13 | `src/utils/__tests__/biRecommendations.test.ts` | **5** | **5 / 5 lulus** | Rekomendasi FEFO multi-batch (`0–7`, `8–14`, `15–30 hari`) dan proteksi HPP sesuai RBAC. |
| 14 | `src/services/__tests__/biCopilot1000.test.ts` | **4** | **4 / 4 lulus** | Pengujian skala NLU guard dan penolakan input *out-of-scope* / ambigu. |
| 15 | `src/services/__tests__/biCopilotBlindV2.test.ts` | **2** | **2 / 2 lulus** | Uji akurasi klasifikasi domain *blind test* V2 pada fungsi classifier aktual. |
| — | **TOTAL VITEST** | **340** | **331 lulus / 9 gagal (env Node 26)** | **CI GitHub Actions (Node.js 20): 15/15 berkas, 340/340 tes PASS** |

---

## 4. Rincian Eksak End-to-End Test (`npm run test:e2e` — 18 Kasus Uji)

Seluruh skenario berada pada `e2e/lajustok.spec.ts` dan dijalankan terhadap build produksi (`vite preview --host 127.0.0.1 --port 4173 --strictPort`) pada **3 proyek viewport** (konfigurasi di `playwright.config.ts`):
- `desktop-1440` (`1440×900`)
- `laptop-1280` (`1280×720`)
- `mobile-390` (`390×844`, *touch & mobile*, disertai cek `320×568`)

| No. | Skenario (`e2e/lajustok.spec.ts`) | Viewport | Jumlah Tes |
| :---: | --- | :---: | :---: |
| 1 | `1. Load, navigasi semua modul bersih (0 console/page error) & responsivitas mobile` | `1440`, `1280`, `390` | **3** |
| 2 | `2. Split-batch FEFO, cetak nota (@media print) & persistensi setelah reload` | `1440`, `1280`, `390` | **3** |
| 3 | `3. Blokir overselling akumulatif, retur sebagian & Stock Opname` | `1440`, `1280`, `390` | **3** |
| 4 | `4. Keyboard-only, guard modal shortcut, safe light-dismiss, print Draf PO, JSON korup & Reset Demo` | `1440`, `1280`, `390` | **3** |
| 5 | `5. RBAC multi-peran, ReceiptModal (58mm/80mm/A4 & Kartu Stok) & responsivitas Small Mobile 320px` | `1440`, `1280`, `390` | **3** |
| 6 | `6. Pure Demo Mode tanpa Login/Register (Dashboard langsung terbuka & Role Switcher aktif)` | `1440`, `1280`, `390` | **3** |
| — | **TOTAL PLAYWRIGHT E2E** | **3 proyek** | **18** |

> **Status Verifikasi E2E & Keterbatasan Cakupan:** Seluruh **18/18 tes Playwright E2E** lulus pada 3 viewport di CI GitHub Actions Node.js 20 (PR #17 run [`51547964278`](https://github.com/farhangunarso-prog/lajustok/actions/runs/51547964278) dan `main` `5f61f18` run [`51548327804`](https://github.com/farhangunarso-prog/lajustok/actions/runs/51548327804)). Suite E2E ini menguji 6 alur inti di atas dan **belum mencakup** seluruh interaksi terbaru BI Copilot secara otomatis — termasuk indikator *loading* asinkron dan tombol `Coba lagi` saat request proxy gagal.

---

## 5. Panduan Pengujian Lengkap & Verifikasi CI

### A. Menjalankan Secara Lokal

Prasyarat: **Node.js ≥ 20** (disarankan **Node.js 20** sesuai CI agar `storage.test.ts` berjalan identik tanpa isu `localStorage` Node.js 26).

```bash
# 1. Instal dependensi
npm ci

# 2. Jalankan aplikasi secara lokal
npm run dev

# 3. Typecheck TypeScript strict
npm run typecheck

# 4. Jalankan seluruh unit & integration test (15 berkas, 340 tes)
npm test

# 5. Bangun bundle produksi
npm run build

# 6. Pasang Chromium Playwright (cukup sekali) lalu jalankan E2E (18 tes)
npx playwright install chromium
npm run test:e2e

# 7. Verifikasi lengkap (urutan otomatis: typecheck → vitest → build → test:e2e)
npm run verify
```

### B. Memeriksa Hasil CI di GitHub Actions (Tanpa Instalasi Lokal)

1. Buka: https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml
2. Lihat run terbaru:
   - PR #17: https://github.com/farhangunarso-prog/lajustok/actions/runs/51547964278
   - `main` (`5f61f18`, pasca-merge PR #17): https://github.com/farhangunarso-prog/lajustok/actions/runs/51548327804
3. Periksa hasil tiap langkah: `npx tsc --noEmit`, `npx vitest run`, `npm run build`, dan `npm run test:e2e`.
4. Unduh artifact **`playwright-report`** untuk meninjau laporan HTML Playwright.

> **Catatan Pemeliharaan CI:** Nama label step pada `.github/workflows/ci.yml` masih bertuliskan `Run Vitest unit & integration tests (96 tests)` (warisan versi awal). Langkah tersebut tetap mengeksekusi `npx vitest run` penuh (15 berkas, 340 tes aktual).
