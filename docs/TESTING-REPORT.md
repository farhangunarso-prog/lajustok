# Laporan Pengujian & Panduan Verifikasi — LAJUSTOK (AXIS 2026 | Kategori A)

Dokumen ini merupakan sumber kebenaran rincian pengujian **LAJUSTOK** berdasarkan hasil **CI GitHub Actions terbaru (Node.js 20)**, mencakup **Unit & Integration Test (Vitest)**, **End-to-End Browser Test (Playwright Chromium)**, serta **Manual Responsive & Live QA**.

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

| Lapisan Pengujian | Alat / Runner | Berkas / Profil | Jumlah Tes | CI GitHub Actions (Node.js 20) |
| --- | --- | :---: | :---: | --- |
| **Typecheck Produksi & Test** | TypeScript (`strict`) | Seluruh proyek | `npm run typecheck` | **PASS** *(0 error)* |
| **Unit & Integration Test** | Vitest `3.2.7` + `jsdom` | **15 berkas** | **342 tes** | **PASS** *(15/15 berkas, 342/342 tes)* |
| **Production Build** | Vite `6.4.6` | Seluruh proyek | `npm run build` | **PASS** |
| **End-to-End Browser Test** | Playwright `1.66.1` (Chromium) | **1 berkas × 3 profil** | **18 tes** (`6` skenario × `3` profil) | **PASS** *(18/18 tes)* |
| **Manual Responsive QA** | Browser automation | **5 viewport** (`360×800`, `390×844`, `768×1024`, `1366×768`, `1440×900`) | Manual checklist | **PASS** *(terpisah dari E2E)* |
| **BI Copilot Live Accuracy Audit** | Script deterministik lokal (`2026-12-27`) | 10 skenario pembanding | Manual audit | **10/10 cocok** *(terpisah dari Vitest/E2E)* |
| **SQL RLS Reference Script** | PostgreSQL (`supabase/verify_rls.sql`) | **1 skrip referensi** | `10` asersi SQL | *Tidak dieksekusi (tidak aktif di Pure Demo Mode)* |

> **Verifikasi GitHub Actions CI Terbaru (Node.js 20):**
> - **Run terbaru (`fix/final-referencedate-mobile-tabs-cleanup` / PR #19):** [`51560592843`](https://github.com/farhangunarso-prog/lajustok/actions/runs/51560592843) — TypeScript strict check: **PASS**, Vitest: **15/15 test files, 342/342 tests PASS**, Production build: **PASS**, Playwright E2E: **18/18 PASS** pada **3 browser project/viewport profile**.
> - **Catatan transparansi:** Pengujian manual 5 viewport, validasi navigasi keyboard tablist, dan audit 10 skenario live BI Copilot **terpisah** dari `342` Vitest dan `18` Playwright E2E.

---

## 3. Rincian Unit & Integration Test (`npm test` → `vitest run`)

Total keseluruhan: **15 berkas**, **342 tes** (**15/15 berkas, 342/342 tes PASS** pada CI GitHub Actions Node.js 20 run [`51560592843`](https://github.com/farhangunarso-prog/lajustok/actions/runs/51560592843)).

| No. | Berkas Test | Jumlah Tes | Status CI (Node.js 20) | Cakupan Pengujian |
| :---: | --- | :---: | :---: | --- |
| 1 | `src/services/__tests__/biCopilot150.test.ts` | **156** | **PASS** | Matriks pertanyaan bisnis lintas modul (omzet, laba, stok kritis, supplier, FEFO, rekomendasi, prediksi/out-of-scope), RBAC, dan *empty state*. |
| 2 | `src/utils/__tests__/inventoryEngine.test.ts` | **33** | **PASS** | Konversi multi-satuan, split-batch FEFO & HPP, anti-overselling, retur & Stock Opname, *write-off*, konsistensi ledger, validasi `receivePO`, dan `INVALID_QTY`. |
| 3 | `src/utils/__tests__/productCatalog.test.ts` | **26** | **PASS** | `addProduct` & `updateProduct`: penolakan SKU duplikat, harga/ROP invalid, faktor konversi invalid, dan penguncian `baseUnit`. |
| 4 | `src/services/__tests__/biCopilotService.test.ts` | **24** | **PASS** | Klasifikasi intent, grounding angka/tanggal, RBAC biaya HPP pada Gemini & local fallback, prioritas supplier aktual, ranking rasio ROP, dan pemisahan low-stock vs overstock. |
| 5 | `src/utils/__tests__/exportUtils.test.ts` | **24** | **PASS** | UTF-8 BOM, sanitasi *CSV formula injection*, escaping RFC 4180, dan validasi Backup JSON `schemaVersion: 1`. |
| 6 | `src/services/__tests__/authAndRepository.test.ts` | **12** | **PASS** | Kontrak repository lokal/opsional, guard RBAC mutasi untuk `pemilik`/`kasir`/`gudang`, serta pemetaan peran. |
| 7 | `src/utils/__tests__/stage2Remediation.test.ts` | **11** | **PASS** | Uji regresi remediasi domain, konsistensi batch, dan validasi operasional. |
| 8 | `src/utils/__tests__/storage.test.ts` | **11** | **PASS** | Persistensi `localStorage` berversi, pemulihan JSON korup, determinisme `resetDemoState()`, migrasi cache legacy, sinkronisasi `referenceDate` 24→27 Des, batas expiry `26`/`27 Des`, dan `replaceState` sesungguhnya di `InventoryProvider`. |
| 9 | `src/services/__tests__/geminiProxy.test.ts` | **10** | **PASS** | Penanganan proxy Cloudflare Pages Function (`MAX_TOKENS`, respons kosong/malformed, error upstream, dan timeout fail-fast). |
| 10 | `src/utils/__tests__/phase3Helpers.test.ts` | **9** | **PASS** | Pengelompokan Draft PO per supplier, saran promo FEFO, progres **Mode Demo** (`0/3` → `3/3`), dan `verifyLedgerIntegrity`. |
| 11 | `src/utils/__tests__/stage2Polish.test.ts` | **8** | **PASS** | Uji regresi tampilan data, format, dan perilaku interaksi pendukung. |
| 12 | `src/utils/__tests__/stage2SecurityFixes.test.ts` | **7** | **PASS** | Uji regresi keamanan sanitasi input dan batasan mutasi lokal. |
| 13 | `src/utils/__tests__/biRecommendations.test.ts` | **5** | **PASS** | Rekomendasi FEFO multi-batch (`0–7`, `8–14`, `15–30 hari`) dan proteksi HPP sesuai RBAC. |
| 14 | `src/services/__tests__/biCopilot1000.test.ts` | **4** | **PASS** | Pengujian skala NLU guard dan penolakan input *out-of-scope* / ambigu. |
| 15 | `src/services/__tests__/biCopilotBlindV2.test.ts` | **2** | **PASS** | Uji akurasi klasifikasi domain *blind test* V2 pada fungsi classifier aktual. |
| — | **TOTAL VITEST** | **342** | **15/15 PASS** | **342/342 tes PASS pada CI GitHub Actions (Node.js 20)** |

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

> **Status Verifikasi E2E & Keterbatasan Cakupan:** Seluruh **18/18 tes Playwright E2E** lulus pada **3 profil Playwright** (`desktop-1440`, `laptop-1280`, `mobile-390`) di CI GitHub Actions Node.js 20 (run [`51560592843`](https://github.com/farhangunarso-prog/lajustok/actions/runs/51560592843)). Suite E2E ini menguji 6 alur inti dan **belum mencakup** seluruh interaksi terbaru BI Copilot secara otomatis — termasuk indikator *loading* asinkron dan tombol `Coba lagi` saat request proxy gagal.
>
> **Pemeriksaan Manual Tambahan (di luar `342` Vitest & `18` Playwright):**
> - **Responsive QA 5 viewport** (`360×800`, `390×844`, `768×1024`, `1366×768`, `1440×900`): bebas horizontal overflow, tab Kartu Stok wrap 2 baris utuh pada `360×800` & 1 baris pada tablet/desktop, FAB BI Copilot tidak menutupi tombol `+` di Kasir `390×844`.
> - **Keyboard navigation & accessibility:** `ArrowRight`/`ArrowLeft` memindahkan fokus & `aria-selected="true"` pada tablist Kartu Stok; `Escape` menutup modal/drawer.
> - **Validasi formulir:** diuji otomatis melalui Vitest (`productCatalog.test.ts`, `inventoryEngine.test.ts`) dan manual browser (0 console error/warning).
> - **BI Copilot 10 skenario live deterministik (`2026-12-27`):** seluruh angka penjualan, stok, expiry, koreksi premis palsu, penolakan opex, dan RBAC Kasir cocok 100% — dicatat terpisah dari `342` Vitest dan `18` Playwright.

---

## 5. Panduan Pengujian Lengkap & Verifikasi CI

### A. Menjalankan Secara Lokal

Prasyarat: **Node.js ≥ 20** (disarankan **Node.js 20** sesuai CI).

```bash
# 1. Instal dependensi
npm ci

# 2. Jalankan aplikasi secara lokal
npm run dev

# 3. Typecheck TypeScript strict
npm run typecheck

# 4. Jalankan seluruh unit & integration test (15 berkas, 342 tes)
npm test

# 5. Bangun bundle produksi
npm run build

# 6. Pasang Chromium Playwright (cukup sekali) lalu jalankan E2E (18 tes, 3 profil)
npx playwright install chromium
npm run test:e2e

# 7. Verifikasi lengkap (urutan otomatis: typecheck → vitest → build → test:e2e)
npm run verify
```

### B. Memeriksa Hasil CI di GitHub Actions (Tanpa Instalasi Lokal)

1. Buka: https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml
2. Lihat run terbaru (Node.js 20): https://github.com/farhangunarso-prog/lajustok/actions/runs/51560592843
3. Periksa hasil tiap langkah: `npx tsc --noEmit`, `npx vitest run` (label netral `Run Vitest unit & integration tests`), `npm run build`, dan `npm run test:e2e`.
4. Unduh artifact **`playwright-report`** untuk meninjau laporan HTML Playwright.
