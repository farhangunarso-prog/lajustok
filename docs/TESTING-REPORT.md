# Laporan Pengujian & Panduan Verifikasi — LAJUSTOK (AXIS 2026 | Kategori A)

Dokumen ini merupakan sumber kebenaran rincian pengujian **LAJUSTOK** berdasarkan berkas uji aktual pada branch `main` (pasca-merge **PR #11**), mencakup **Unit & Integration Test (Vitest)**, **End-to-End Browser Test (Playwright Chromium)**, serta status aktual arsitektur **Pure Demo Mode**.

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

| Lapisan Pengujian | Alat / Runner | Berkas | Kasus Uji Aktual | CI GitHub Actions (Node.js 20, `eea972e`) | Lokal (Node.js `v26.12.1`) |
| --- | --- | :---: | :---: | --- | --- |
| **Typecheck Produksi & Test** | TypeScript (`strict`) | Seluruh proyek | `npm run typecheck` | **`success`** *(run `51517925083`)* | **0 error** *(PR #11)* |
| **Unit & Integration Test** | Vitest `3.2.7` + `jsdom` | **12 berkas** | **325 kasus uji** | **`success`** *(run `51517925083`)* | **316 lulus / 9 gagal**\* |
| **Production Build** | Vite `6.4.6` | Seluruh proyek | `npm run build` | **`success`** *(run `51517925083`)* | **PASS** *(PR #11)* |
| **End-to-End Browser Test** | Playwright `1.66.1` (Chromium) | **1 berkas** (`3` viewport) | **18 kasus uji** (`6` skenario × `3` viewport) | **`success`** *(run `51517925083`)* | *Tidak dijalankan ulang pada audit docs* |
| **SQL RLS Reference Script** | PostgreSQL (`supabase/verify_rls.sql`) | **1 skrip referensi** | `10` skenario asersi SQL | *Tidak dijalankan* | *Tidak dieksekusi (tidak aktif di Pure Demo Mode)* |

> **Verifikasi GitHub Actions CI Terbaru:** Run [`51517925083`](https://github.com/farhangunarso-prog/lajustok/actions/runs/51517925083) pada branch `main` (commit `eea972e2f32ecb1fa3ba938a153f783344707f17`, pasca-merge PR #11, `2026-12-24T05:28:14Z`) selesai dengan kesimpulan **`success`** pada seluruh langkah: `Setup Node.js 20`, `Install dependencies`, `TypeScript strict check`, `Run Vitest unit & integration tests (96 tests)` *(menjalankan `npx vitest run`)*, `Build production bundle`, `Install Playwright Chromium browser`, `Run Playwright E2E tests (18 tests across 3 viewports)`, dan `Upload Playwright HTML Report artifact`. Log mentah CI memerlukan autentikasi GitHub untuk diunduh, sehingga angka rinci per berkas di bawah ini diverifikasi langsung dari eksekusi Vitest lokal.
>
> \* **Catatan Lingkungan Lokal Node.js `v26.12.1`:** Node.js 20 tidak terpasang secara lokal (`v26.12.1` di `C:\Program Files\nodejs\node.exe`, tanpa `nvm`/`fnm`/`volta`). Seluruh **11 dari 12 berkas (`316/316`)** lulus. Satu berkas, `src/utils/__tests__/storage.test.ts` (9 kasus), gagal di Node.js `v26.12.1` dengan pesan `TypeError: Cannot read properties of undefined (reading 'clear')` akibat peringatan eksperimental Node.js 26: `localStorage is not available because --localstorage-file was not provided`.

---

## 3. Rincian Eksak Unit & Integration Test (`npm test` → `vitest run`)

Total keseluruhan: **12 berkas**, **121 blok `it(` statis** + **9 blok `it.each(` terparameterisasi**, diekspansi Vitest menjadi **325 kasus uji aktual**.

| No. | Berkas Test | Kasus Uji Aktual | Blok `it(` / `it.each(` | Hasil Lokal (Node 26) | Cakupan Pengujian |
| :---: | --- | :---: | :---: | :---: | --- |
| 1 | `src/services/__tests__/biCopilot150.test.ts` | **156** | `4` `it(` + `1` `it.each(` (152) | **156 / 156 lulus** | Matriks 152 pertanyaan bisnis lintas modul (omzet, laba, stok kritis, supplier, FEFO, rekomendasi, prediksi/out-of-scope) + 4 uji akurasi, RBAC, dan *empty state*. |
| 2 | `src/utils/__tests__/inventoryEngine.test.ts` | **33** | `18` `it(` + `4` `it.each(` (15) | **33 / 33 lulus** | Konversi multi-satuan, split-batch FEFO & HPP, anti-overselling, retur & Stock Opname, *write-off*, konsistensi ledger, validasi `receivePO` (`productId`, harga `108000`/invalid, `batchCode`, normalisasi `DD/MM/YYYY` ↔ `YYYY-MM-DD`, penolakan `31/02/2026`, serta `INVALID_QTY` wajib). |
| 3 | `src/utils/__tests__/productCatalog.test.ts` | **26** | `8` `it(` + `2` `it.each(` (18) | **26 / 26 lulus** | `addProduct` & `updateProduct`: penolakan SKU duplikat, harga/ROP invalid, faktor konversi satuan sekunder invalid, serta penguncian `baseUnit` pada SKU berriwayat. |
| 4 | `src/utils/__tests__/exportUtils.test.ts` | **24** | `7` `it(` + `2` `it.each(` (17) | **24 / 24 lulus** | UTF-8 BOM, sanitasi *CSV formula injection*, escaping RFC 4180, dan validasi struktur impor Backup JSON `schemaVersion: 1`. |
| 5 | `src/services/__tests__/biCopilotService.test.ts` | **20** | `20` `it(` | **20 / 20 lulus** | Klasifikasi intent BI Copilot, routing hybrid, fallback deterministik, Numeric Grounding Guard, dan RBAC. |
| 6 | `src/services/__tests__/authAndRepository.test.ts` | **12** | `12` `it(` | **12 / 12 lulus** | Kontrak repository lokal/opsional, guard RBAC 9 jenis mutasi untuk `pemilik`/`kasir`/`gudang`, serta pemetaan peran. |
| 7 | `src/utils/__tests__/stage2Remediation.test.ts` | **11** | `11` `it(` | **11 / 11 lulus** | Uji regresi remediasi domain, konsistensi batch, dan validasi operasional. |
| 8 | `src/services/__tests__/geminiProxy.test.ts` | **10** | `10` `it(` | **10 / 10 lulus** | Penanganan proxy Cloudflare Pages Function (`MAX_TOKENS`, respons kosong/malformed, error upstream, dan timeout fail-fast). |
| 9 | `src/utils/__tests__/phase3Helpers.test.ts` | **9** | `9` `it(` | **9 / 9 lulus** | Pengelompokan Draft PO per supplier, saran promo FEFO, progres **Mode Demo** (`0/3` → `3/3`), dan `verifyLedgerIntegrity`. |
| 10 | `src/utils/__tests__/storage.test.ts` | **9** | `9` `it(` | **0 / 9 (Node 26 `localStorage` env)** | Persistensi `localStorage` berversi, pemulihan JSON korup, determinisme `resetDemoState()`, dan migrasi cache legacy. |
| 11 | `src/utils/__tests__/stage2Polish.test.ts` | **8** | `8` `it(` | **8 / 8 lulus** | Uji regresi tampilan data, format, dan perilaku interaksi pendukung. |
| 12 | `src/utils/__tests__/stage2SecurityFixes.test.ts` | **7** | `7` `it(` | **7 / 7 lulus** | Uji regresi keamanan sanitasi input dan batasan mutasi lokal. |
| — | **TOTAL VITEST** | **325** | **`121` `it(` + `9` `it.each(` (204)** | **316 lulus / 9 gagal (env Node 26)** | **Seluruh 11 berkas non-`localStorage` lulus 100%** |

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

> **Catatan:** Pada audit dokumentasi ini, suite penuh Playwright E2E tidak dijalankan ulang untuk menghemat operasi disk; angka `18/18` merujuk pada eksekusi sebelumnya sebelum PR #11 dan konfigurasi aktual `e2e/lajustok.spec.ts` × `playwright.config.ts`. Untuk verifikasi terbaru commit `main`, periksa tab **GitHub Actions** atau jalankan `npm run test:e2e`.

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

# 4. Jalankan seluruh unit & integration test (12 berkas, 325 kasus uji)
npm test

# 5. Bangun bundle produksi
npm run build

# 6. Pasang Chromium Playwright (cukup sekali) lalu jalankan E2E (18 kasus uji)
npx playwright install chromium
npm run test:e2e

# 7. Verifikasi lengkap (urutan otomatis: typecheck → vitest → build → test:e2e)
npm run verify
```

### B. Memeriksa Hasil CI di GitHub Actions (Tanpa Instalasi Lokal)

1. Buka: https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml
2. Pilih eksekusi terbaru workflow **`CI Verification`** pada branch `main`.
3. Periksa hasil tiap langkah: `npx tsc --noEmit`, `npx vitest run`, `npm run build`, dan `npm run test:e2e`.
4. Unduh artifact **`playwright-report`** untuk meninjau laporan HTML Playwright.

> **Catatan Pemeliharaan CI:** Nama label step pada `.github/workflows/ci.yml` masih bertuliskan `Run Vitest unit & integration tests (96 tests)` (warisan versi awal). Langkah tersebut tetap mengeksekusi `npx vitest run` penuh (325 kasus uji aktual), dan label tersebut belum diubah pada audit dokumentasi ini karena pembatasan perubahan non-dokumentasi.
