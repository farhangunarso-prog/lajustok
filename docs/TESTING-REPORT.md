# Laporan Pengujian Terpadu — LajuStok (AXIS 2026 | Kategori A)

Dokumen ini mencatat rincian pengujian otomatis aktual pada kode sumber **LajuStok**, mencakup **Unit Testing (Vitest)**, **End-to-End Browser Testing (Playwright terhadap build produksi `vite preview`)**, serta **Verifikasi Keamanan Row Level Security & Atomic RPC PostgreSQL (`supabase/verify_rls.sql`)**.

---

## 1. Ringkasan Eksekutif Pengujian Aktual

| Lapisan Pengujian | Alat / Runner | Jumlah Berkas | Jumlah Kasus Uji Aktual | Status Aktual |
| --- | --- | :---: | :---: | :---: |
| Unit & Integration Test | Vitest `3.2.7` + `jsdom` | **6 berkas** | **96 kasus uji** | **96 / 96 LULUS** |
| End-to-End Browser Test | Playwright `1.66.1` (Chromium) | **1 berkas (`3` proyek viewport)** | **18 kasus uji** (`6` skenario × `3` viewport) | **18 / 18 LULUS** |
| Database RLS & Atomic RPC | PostgreSQL / Supabase SQL | **1 skrip (`supabase/verify_rls.sql`)** | **10 skenario asersi SQL** | **Siap Eksekusi (`ROLLBACK` aman)** |
| Typecheck Produksi & Test | TypeScript `5.9.3` (`strict`) | Seluruh proyek | `tsc --noEmit` & `tsconfig.build.json` | **0 Error** |

---

## 2. Rincian Eksak Unit Test (`npx vitest run` — 6 File, 96 Kasus Uji)

| No. | Berkas Unit Test | Jumlah Kasus Uji | Cakupan Pengujian Spesifik |
| :---: | --- | :---: | --- |
| 1 | `src/utils/__tests__/productCatalog.test.ts` | **26** | `addProduct` & `updateProduct`: penolakan SKU duplikat (*case-insensitive*), harga/ROP tidak valid, faktor konversi satuan sekunder (`<= 1`, desimal, `NaN`), serta penguncian `baseUnit` & satuan terpakai pada SKU berriwayat. |
| 2 | `src/utils/__tests__/exportUtils.test.ts` | **24** | UTF-8 BOM (`\uFEFF`), sanitasi ketat *CSV formula injection* (`=`, `+`, `-`, `@`, `\t`, string negatif berbahaya vs angka negatif murni), escaping RFC 4180, dan validasi struktur impor Backup JSON `schemaVersion: 1`. |
| 3 | `src/utils/__tests__/inventoryEngine.test.ts` | **20** | Konversi multi-satuan, *split-batch* FEFO + HPP per batch, eksklusi batch kedaluwarsa, anti-overselling akumulatif lintas baris/satuan, retur layak jual & rusak, blokir *over-return*, Stock Opname (`+`/`-`/`0`), *write-off*, `daysOfInventory === null`, konsistensi ledger seed, audit trail `actorRole`/`actorName`, validasi `cashReceived` (kembalian), `toggleProductActive`, dan `addSupplier`. |
| 4 | `src/services/__tests__/authAndRepository.test.ts` | **11** | Verifikasi `PRODUCTION_AUTH_IMPLEMENTED === true`, deteksi `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY`, kontrol **Zero-Friction Auto-Login Cloud Demo** & flag `manualLogout`, pemetaan 2 arah `DbRole` ↔ `UserRole`, pemilihan `SupabaseRepository` vs `LocalRepository`, matriks guard RBAC/RLS 9 jenis mutasi untuk `pemilik`/`kasir`/`gudang`, deteksi delta state, dan penolakan mutasi ilegal di repository. |
| 5 | `src/utils/__tests__/phase3Helpers.test.ts` | **9** | Pengelompokan Draf PO 1-klik per supplier + pembulatan satuan beli, heuristik Saran Promo FEFO (`0–7`, `8–14`, `15–30` hari; eksklusi batch expired `< 0`), detektor otomatis *Panduan Uji 60 Detik* (`0/3` → `3/3`), dan `verifyLedgerIntegrity`. |
| 6 | `src/utils/__tests__/storage.test.ts` | **6** | Persistensi `localStorage` berversi (`lajustok_state_v1`), pemulihan otomatis saat JSON/skema korup, determinisme `resetDemoState()`, dan isolasi metrik sesi `lajustok_session_v1`. |
| — | **TOTAL VITEST** | **96** | **Seluruh 96 pengujian lulus (`0` gagal)** |

---

## 3. Rincian Eksak E2E Browser Test (`npm run test:e2e` — 18 Kasus Uji)

Seluruh skenario dijalankan pada hasil `npm run build` melalui `vite preview` ber-Brotli/Gzip pada 3 profil perangkat:
- **`desktop-1440`** (`1440×900`)
- **`laptop-1280`** (`1280×720`)
- **`mobile-390`** (`390×844`, *touch & mobile emulation*, ditambah pengecekan *Small Mobile* **`320×568`**)

| Skenario (`e2e/lajustok.spec.ts`) | Yang Diverifikasi Secara Otomatis | Viewport | Jumlah Tes |
| --- | --- | :---: | :---: |
| **1. Load, Navigasi Modul & Responsivitas Mobile** | Navigasi penuh Dashboard, Katalog, Stok Masuk, Kasir, Kartu Stok, Opname, Data & Backup, dan Uji 60 Detik dengan `0 console.error`, `0 pageerror`, tinggi target sentuh `>= 44px`, dan `scrollWidth <= innerWidth`. | `1440`, `1280`, `390` | **3** |
| **2. Split-Batch FEFO, Cetak Nota & Persistensi Reload** | Transaksi `KOP-ARB-1K` `1 Dus` (`12 Pcs`) memotong `KOP-A01 (8)` + `KOP-B02 (4)`, verifikasi `@media print` menyembunyikan chrome UI, dan progres bertahan setelah `page.reload()`. | `1440`, `1280`, `390` | **3** |
| **3. Blokir Overselling, Retur Sebagian & Stock Opname** | Penolakan `3 Dus` (`36 Pcs > 32 Pcs` layak jual) dengan `aria-invalid="true"`, validasi alasan wajib pada Retur & Stock Opname, serta pencatatan kompensasi di *immutable ledger*. | `1440`, `1280`, `390` | **3** |
| **4. Keyboard-Only, Modal Guard, Print PO, JSON Korup & Reset** | Alur keyboard Kasir (`Ctrl+K` → ketik → `Enter` → `Ctrl+Enter` → `Esc`), guard mencegah shortcut menembus modal terbuka, cetak Draf PO, penolakan unggah JSON rusak tanpa merusak state aktif, dan `Reset Demo` kembali ke `0/3`. | `1440`, `1280`, `390` | **3** |
| **5. RBAC Multi-Peran, `ReceiptModal` (`58mm`/`80mm`/`A4`) & Audit A11y/`320px`** | Pergantian hak akses `Pemilik` → `Kasir` (HPP terkunci) → `Gudang` (POS terkunci), toggle ukuran kertas nota & lompat ke Kartu Stok, audit DOM (`0` tombol tanpa nama, `0` ID duplikat, `0` broken `aria-controls`), serta `0` overflow di `320×568`. | `1440`, `1280`, `390` | **3** |
| **6. Layar Login Produksi Supabase & Dual-Mode Sandbox** | Pembukaan `LoginScreen`, tombol *Quick-Fill* akun demo (`pemilik.demo@lajustok.id`), validasi form real-time, tab Daftar Akun, responsivitas `320px`, dan transisi mulus kembali ke Mode Sandbox Lokal. | `1440`, `1280`, `390` | **3** |
| **TOTAL PLAYWRIGHT E2E** | **Seluruh skenario lulus dengan `0` error konsol** | **3 proyek** | **18** |

---

## 4. Rincian Verifikasi Keamanan PostgreSQL RLS & RPC (`supabase/verify_rls.sql` — 10 Skenario)

1. **`RLS-01` (Anonim):** Request tanpa JWT (`role anon`) membaca `0` baris pada `public.products`.
2. **`RLS-02` (Kasir — Baca):** Kasir terautentikasi dapat membaca katalog produk aktif.
3. **`RLS-03` (Kasir — Blokir Katalog):** Kasir ditolak saat mencoba `UPDATE public.products`.
4. **`RLS-04` (Kasir — Anti Eskalasi Hak Akses):** Kasir ditolak saat mencoba mengubah `public.profiles.role` miliknya menjadi `'pemilik'`.
5. **`RLS-05` (Kasir — Atomic Split-Batch FEFO RPC):** `process_fefo_checkout` memotong 2 batch berurutan FEFO dengan `FOR UPDATE` dan menghitung COGS eksak (`Rp1.128.000`).
6. **`RLS-06` (Gudang — Kelola ROP):** Staf Gudang berhasil memperbarui `reorder_point` katalog.
7. **`RLS-07` (Gudang — Blokir Finansial):** Staf Gudang membaca `0` baris dari tabel `public.transactions`.
8. **`RLS-08` (Gudang — Blokir POS RPC):** Panggilan `process_fefo_checkout` oleh Staf Gudang ditolak dengan `FORBIDDEN_ROLE`.
9. **`RLS-09` (Pemilik — Akses Penuh):** Pemilik dapat membaca seluruh transaksi dan metrik laba kotor.
10. **`RLS-10a & RLS-10b` (Immutable Ledger & Eksklusi Batch Expired):** Penghapusan baris `public.stock_ledger` ditolak bahkan untuk Pemilik (`IMMUTABLE_LEDGER`), dan batch kedaluwarsa (`CRM-EXP01`) otomatis dikecualikan dari stok layak jual pada RPC server.
