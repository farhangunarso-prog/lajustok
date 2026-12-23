# LajuStok — Sistem Inventori & Kasir Multi-Satuan FEFO

[![CI Verification](https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml/badge.svg)](https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml)

> AXIS 2026 | Frontend Development Competition | GALAKSI 2026

**Kategori:** A — Business & Enterprise Digitalization

**Peserta / Developer:** Farhan Gunarso

**Perguruan Tinggi:** Universitas Teknokrat Indonesia

**Status proyek:** Siap dinilai (Pure Demo Mode — JSON lokal + `localStorage`, hosting Cloudflare Pages)

---

## 1. Ringkasan Proyek

**LAJUSTOK — Sistem Operasional dan Manajemen Inventori untuk Usaha Ritel dan Distributor UKM.** Kelola persediaan, pembelian, penjualan, kedaluwarsa stok, dan laporan bisnis dalam satu sistem operasional yang praktis. Pelaku usaha pada segmen ini menghadapi empat tantangan harian: konversi satuan beli-jual yang beragam (`Dus`, `Box`, `Karung`, `Pack` ↔ satuan dasar), risiko kerugian akibat bahan kedaluwarsa (*expired waste*), *overselling* ketika satu SKU dijual dalam beberapa satuan sekaligus, serta pencatatan mutasi stok yang tidak terlacak antar-staf.

LajuStok menyelesaikan masalah tersebut dengan arsitektur **Single Source of Truth berbasis batch** (tanpa menyimpan field `stock` terpisah pada produk), alokasi **FEFO (*First Expired, First Out*) *split-batch* otomatis** lengkap dengan perhitungan HPP/COGS per batch dan RPC server `FOR UPDATE`, validasi **anti-overselling akumulatif lintas baris & satuan**, **Autentikasi Multi-User Supabase + Row Level Security (`Pemilik`, `Kasir`, `Staf Gudang`)**, **Kartu Stok (*append-only immutable ledger*)**, serta fitur pencegahan kerugian seperti **Draf PO 1-klik per supplier**, **Estimasi Sisa Hari Stok (`daysOfInventory`)**, **Simulasi Penyelamatan Margin FEFO**, **Stock Opname**, **Mode Barcode Scanner**, **Pratinjau Nota (`58mm`/`80mm`/`A4` + WhatsApp)**, dan **Ekspor CSV / Backup JSON portabel**.

> **Disclaimer Data Demo:** Seluruh data awal (14 SKU bahan kafe & toko kue, 4 supplier beserta kontak/alamat, stok batch, dan riwayat transaksi 30 hari) adalah **data simulasi/demo operasional** yang tersinkron ke **Supabase PostgreSQL (11 tabel + Row Level Security)** pada mode produksi Cloud, serta memiliki fallback otomatis ke **Mode Sandbox Lokal (`localStorage` berversi)** dan dapat dikembalikan ke kondisi awal kapan saja melalui tombol **Reset Demo**.

---

## 2. Kategori Studi Kasus

- **A. Business & Enterprise Digitalization:** digitalisasi proses bisnis, produk, transaksi, dan persediaan.

**Kategori terpilih:** **Kategori A — Business & Enterprise Digitalization**, karena LajuStok mendigitalisasi alur bisnis inti distributor bahan baku (katalog multi-satuan, penerimaan PO, kasir penjualan FEFO, retur, stock opname, kartu stok permanen, dan analitik pencegahan kerugian) secara terintegrasi.

---

## 3. Fitur Utama

| No. | Fitur | Peran pengguna | Keterangan |
| --- | --- | --- | --- |
| 1 | Dashboard Operasional & Analitik | Pemilik / Kasir / Gudang | 4 KPI adaptif sesuai peran RBAC (Omzet Bersih, Laba Kotor HPP batch yang terkunci di Mode Kasir, SKU Perlu Restock, Nilai Risiko ≤ 30 hari), grafik interaktif Omzet vs Laba (7/14/30 hari), **Aktivitas Inventori Terbaru**, **Simulasi Penyelamatan Margin FEFO**, serta **Prioritas Tindakan Hari Ini**. |
| 2 | Katalog & Multi-Satuan | Pemilik / Gudang *(Kasir read-only)* | Tabel sortable (desktop) ↔ kartu ringkas (mobile `< 768px`), pencarian & filter status, tambah/ubah SKU dengan validasi ketat, penguncian satuan dasar & konversi terpakai pada SKU berriwayat, *Slide-Over Detail Drawer* batch, dan estimasi sisa hari stok (`"Belum ada pergerakan"` bila laju keluar 0). |
| 3 | Stok Masuk (Pembelian / PO) & Draf PO 1-Klik | Pemilik / Gudang | Penerimaan PO dengan pratinjau konversi otomatis ke satuan dasar; **Draf PO Otomatis 1-klik** yang mengelompokkan SKU di bawah `reorderPoint` per supplier dalam satuan beli utama (dapat diedit, disalin untuk WhatsApp, dicetak `@media print`, dan diteruskan langsung ke form Terima PO). |
| 4 | Kasir Keyboard-First, Pratinjau Nota & Retur | Pemilik / Kasir | Split-view desktop anti-terpotong (sidebar auto-collapse) / *bottom sheet* mobile, ikon kategori SKU & pill filter cepat, harga Eceran/Grosir, **pratinjau alokasi FEFO *split-batch* real-time**, validasi **anti-overselling akumulatif**, **Pratinjau Nota Interaktif (`58mm`/`80mm`/`A4`, Salin Teks, WhatsApp, Cetak PDF, tautan Kartu Stok)**, serta **Riwayat & Retur**. |
| 5 | Kartu Stok (*Immutable Ledger*), Batch & Stock Opname | Pemilik / Gudang | Riwayat mutasi permanen (`PO_MASUK`, `JUAL_KELUAR`, `RETUR_MASUK`, `RETUR_RUSAK`, `OPNAME_KOREKSI`, `WRITE_OFF`) lengkap dengan **Audit Trail Peran (`Pemilik`/`Kasir`/`Gudang`)**, filter SKU/jenis/peran/referensi/tanggal, karantina & *write-off* batch kedaluwarsa, serta tab **Stock Opname**. |
| 6 | Autentikasi Multi-User Supabase RLS, Sandbox Dual-Mode & Uji 60 Detik | Juri / Semua Peran | `PRODUCTION_AUTH_IMPLEMENTED = true`: Login JWT Supabase dengan peran terkunci dari `public.profiles` (`pemilik`, `kasir`, `gudang`) + Quick-Fill akun demo & fallback **Sandbox Lokal** 1-klik, Drawer **Uji 60 Detik** (`0/3` → `3/3`), Ekspor CSV ber-BOM UTF-8 + sanitasi formula, serta Backup/Restore JSON `schemaVersion: 1`. |

---

## 4. Teknologi yang Digunakan

- **Frontend:** React 19, TypeScript (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Vite 6 (kompresi Brotli/Gzip + code splitting), Tailwind CSS v4 (`@import "tailwindcss";` + `@theme`), Lucide React, PWA Web App Manifest.
- **Autentikasi & Penyimpanan Dual-Mode:**
  - **Mode Produksi Cloud:** `@supabase/supabase-js` (dimuat dinamis), Supabase Auth JWT, PostgreSQL Row Level Security (`supabase/migrations/001_schema_and_rls.sql`), dan Atomic FEFO Checkout RPC (`supabase/migrations/002_fefo_checkout_rpc.sql`).
  - **Mode Sandbox Lokal:** JSON seed deterministik (`src/data/seedData.ts`) + `localStorage` berversi (`lajustok_state_v1`) dengan pemulihan otomatis bila data korup.
- **Arsitektur Mesin Inventori Modular:** Facade [`src/utils/inventoryEngine.ts`](./src/utils/inventoryEngine.ts) (38 baris) mengekspor ulang 8 modul domain terpisah di [`src/utils/engine/`](./src/utils/engine/) (`shared`, `fefoPreview`, `fefoCheckout`, `stockIn`, `returns`, `opnameAndWriteOff`, `analyticsAndPo`, `catalogAndSuppliers`) tanpa *circular dependency*.
- **Pengujian Terverifikasi (`npm test` → `vitest run`):**
  - **Vitest + jsdom:** **6 berkas unit test, 96/96 kasus uji aktual lulus** (`56` blok `it(` statis + `5` blok `it.each(` terparameterisasi yang berekspansi menjadi `40` kasus = `96` eksekusi Vitest).
  - **Playwright E2E:** **18/18 kasus uji lulus** (`6` skenario × `3` proyek viewport `1440x900`, `1280x720`, `390x844` + cek `320x568`).
  - **SQL RLS & RPC Verification:** **10 skenario asersi keamanan** di [`supabase/verify_rls.sql`](./supabase/verify_rls.sql).
- **Dokumentasi Teknis & Submission:**
  - Dokumen Ringkasan Submission (Siap Cetak PDF A4): [docs/SUBMISSION-PDF.html](./docs/SUBMISSION-PDF.html) & [docs/SUBMISSION-SUMMARY.md](./docs/SUBMISSION-SUMMARY.md)
  - Arsitektur, ERD & State Machine: [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
  - Laporan Pengujian Eksak (96 Vitest + 18 E2E + 10 RLS): [docs/TESTING-REPORT.md](./docs/TESTING-REPORT.md)
  - Keamanan Supabase RLS & Deploy Cloudflare Pages: [docs/SECURITY-SUPABASE-RLS.md](./docs/SECURITY-SUPABASE-RLS.md)
- **Hosting Produksi:** Cloudflare Pages (`https://lajustok.pages.dev`) + Supabase PostgreSQL & Auth JWT

---

## 5. Alur Pengguna & Panduan Uji Cepat 1-2-3 untuk Juri

Aplikasi dapat langsung diuji **tanpa login** (data demo otomatis siap pada kunjungan pertama, termasuk di mode Incognito). Buka tombol **Uji 60 Detik** di header kanan atas untuk memantau progres otomatis:

1. **Uji Split-Batch FEFO (Kasir → Kartu Stok):**
   - Buka modul **Kasir**, pilih SKU unggulan **`KOP-ARB-1K` — Kopi Arabika Gayo House Blend 1 Kg** (Batch `KOP-A01` sisa 8 Pcs @ Rp92.000 exp +18 hari; Batch `KOP-B02` sisa 24 Pcs @ Rp98.000 exp +90 hari).
   - Ubah satuan ke **`Dus`** (qty `1` = `12 Pcs`). Pratinjau FEFO real-time menampilkan badge **`Split-batch`** (`KOP-A01` 8 Pcs + `KOP-B02` 4 Pcs).
   - Klik **Bayar & buat nota** (atau tekan `Ctrl+Enter`) → konfirmasi → nota siap cetak tampil, lalu cek **Kartu Stok** dan coba *reload* halaman untuk memverifikasi persistensi.
2. **Uji Blokir Overselling Akumulatif:**
   - Di **Kasir**, ubah jumlah **`KOP-ARB-1K`** ke `3 Dus` (`36 Pcs`, melebihi stok layak jual `32 Pcs`) atau kombinasikan baris `Dus` + `Pcs` untuk SKU sama.
   - Pesan error inline langsung muncul dan checkout ditolak secara atomik.
3. **Uji Retur / Stock Opname & Reset Demo:**
   - Buka **Kasir → tab Riwayat & Retur** untuk menguji retur sebagian (layak jual vs rusak) atau **Kartu Stok → tab Stock Opname** untuk rekonsiliasi fisik (selisih ≠ 0 wajib alasan).
   - Klik **Reset Demo** di header kapan saja untuk mengembalikan seluruh data & progres uji ke kondisi awal.

### Pintasan Keyboard Kasir
- `Ctrl+K` atau `/` (saat fokus di luar input): fokus kolom pencarian SKU.
- `ArrowUp` / `ArrowDown` + `Enter` (IME-safe): pilih dan tambah SKU ke keranjang.
- `Tab` / `Shift+Tab`: berpindah antar kuantitas, satuan, harga, dan tombol aksi.
- `Ctrl+Enter`: buka dialog konfirmasi checkout bila keranjang valid (diblokir otomatis saat modal sedang terbuka).
- `Escape`: bersihkan pencarian atau tutup modal/drawer dengan fokus kembali ke tombol pemicu.

---

## 6. Menjalankan Karya

Persyaratan sistem: **Node.js ≥ 20** (diuji pada Node.js `v24.22.1` & npm `11.19.1`).

```bash
# 1. Instal dependensi
npm install

# 2. Jalankan server pengembangan lokal
npm run dev

# 3. Verifikasi tipe TypeScript
npm run typecheck

# 4. Jalankan seluruh unit test Vitest
npm test

# 5. Bangun build produksi
npm run build

# 6. Jalankan pengujian E2E Playwright terhadap build produksi (vite preview)
npx playwright install chromium
npm run test:e2e

# 7. Atau jalankan seluruh rangkaian verifikasi independen dalam 1 perintah:
npm run verify
```

---

## 7. Pengujian Fungsional

| Skenario | Hasil yang diharapkan | Hasil aktual | Status |
| --- | --- | --- | --- |
| Buka menu utama & navigasi 5 modul | Seluruh halaman tampil tanpa error Console | 0 `console.error`, 0 `pageerror` di 3 viewport (Playwright E2E) | Lulus |
| Split-batch FEFO, overselling, retur, opname & repository | Alokasi 2 batch akurat, overselling ditolak, guard RLS/RBAC ketat | **96/96 unit test Vitest (6 berkas)** + **18/18 E2E Playwright** lulus | Lulus |
| Autentikasi Produksi Supabase + RBAC Multi-Peran & Nota | LoginScreen Quick-Fill, peran DB terkunci / Sandbox, nota `58mm`/`80mm`/`A4` | Terverifikasi otomatis di Vitest (`authAndRepository.test.ts`), E2E Skenario 5–6, & `verify_rls.sql` (10 skenario) | Lulus |
| Navigasi papan ketik & modal guard | Fokus terlihat, `Ctrl+K`/`Enter`/`Ctrl+Enter`/`Esc` berjalan aman | Terverifikasi otomatis di E2E desktop `1440x900` & `1280x720` | Lulus |
| Tampilan mobile (`390x844` & `320x568`) & cetak | Tidak ada horizontal overflow, bottom sheet aktif, target ≥ 44px, print bersih | Terverifikasi di E2E `mobile-390` + cek `320px` + `@media print` Nota & Draf PO | Lulus |

### Rincian Pengujian Unit (`npm test` — 6 Berkas, 96 Eksekusi Aktual)

| Berkas Tes | Cakupan Domain | Kasus Aktual (`npm test`) | Catatan Ekspansi `it.each` |
| --- | --- | :---: | --- |
| `src/utils/__tests__/productCatalog.test.ts` | Validasi SKU duplikat, harga/ROP, faktor konversi, penguncian satuan berriwayat | **26** | `8` `it(` + `2` `it.each(` (18 kasus) |
| `src/utils/__tests__/exportUtils.test.ts` | UTF-8 BOM, sanitasi CSV formula injection, validasi impor JSON v1 | **24** | `7` `it(` + `2` `it.each(` (17 kasus) |
| `src/utils/__tests__/inventoryEngine.test.ts` | Split-batch FEFO, anti-overselling, retur, opname, write-off, audit peran, supplier | **20** | `15` `it(` + `1` `it.each(` (5 kasus) |
| `src/services/__tests__/authAndRepository.test.ts` | Production auth flag, auto-login/logout, Dual-Mode repository, guard RBAC/RLS | **11** | `11` `it(` (tanpa `it.each`) |
| `src/utils/__tests__/phase3Helpers.test.ts` | Draf PO 1-klik, saran promo FEFO, detektor Uji 60 Detik, integritas ledger | **9** | `9` `it(` (tanpa `it.each`) |
| `src/utils/__tests__/storage.test.ts` | Persistensi `localStorage` berversi, pemulihan JSON korup, reset demo | **6** | `6` `it(` (tanpa `it.each`) |
| **Total (`npm test` → `vitest run`)** | **6 berkas pengujian unit & integrasi** | **96** | **`56` `it(` + `5` `it.each(` (40 kasus)** |

---

## 8. Tautan Karya

- **Website yang sudah di-deploy (Live Demo):** https://lajustok.pages.dev
- **Repository source code (GitHub):** https://github.com/farhangunarso-prog/lajustok
- **Bukti CI Verification (GitHub Actions):** https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml
- **Dokumen ringkasan siap cetak PDF (A4):** [docs/SUBMISSION-PDF.html](./docs/SUBMISSION-PDF.html) & [docs/SUBMISSION-SUMMARY.md](./docs/SUBMISSION-SUMMARY.md)
- **Video demo (maksimal 3 menit):** Dilampirkan pada formulir pengumpulan resmi panitia AXIS 2026 (seluruh fitur dapat langsung dicoba secara live di https://lajustok.pages.dev tanpa perlu mengetik kredensial).

Seluruh tautan di atas bersifat publik dan dapat dibuka langsung melalui mode Incognito/Private browser tanpa hambatan.

---

## 9. Akun Demonstrasi untuk Juri (Zero-Friction Auto-Login Cloud Demo)

LajuStok menerapkan alur **Zero-Friction Auto-Login Cloud Demo** agar juri dapat langsung masuk ke Dashboard tanpa terhalang dinding login, sembari tetap menggunakan **sesi JWT Supabase Auth + PostgreSQL Row Level Security (RLS) sungguhan**:

1. **Akses Langsung Berbasis JWT + RLS (Mode Produksi Cloud):** Saat dibuka di URL live dengan `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, dan `VITE_DEMO_PASSWORD` aktif, aplikasi otomatis menjalankan `supabase.auth.signInWithPassword` ke akun demo **Pemilik** (`pemilik.demo@lajustok.id`) dan mengunci peran langsung dari `public.profiles`. Di sidebar kiri, tersedia tombol **Ganti Akun Cloud (JWT)** (`Pemilik` | `Kasir` | `Gudang`) untuk berpindah akun Supabase sungguhan dalam 1 klik.
2. **Login / Daftar Manual:** Tekan tombol **"Keluar / Login Manual"** atau **"Login / Daftar Akun Lain"** kapan saja untuk membuka `LoginScreen` penuh.
3. **Fallback Otomatis Mode Sandbox Lokal:** Jika sedang offline atau variabel lingkungan Cloud belum disetel, aplikasi otomatis berjalan di **Mode Sandbox Lokal** sehingga pengujian (termasuk di jendela Incognito) selalu bebas hambatan.

---

## 10. Pengembang

- **Farhan Gunarso** — Full-Stack Frontend Engineer, System Architect & UI/UX Designer *(Universitas Teknokrat Indonesia)*

*(Sesuai pedoman keamanan kompetisi, data identitas pribadi sensitif seperti NIM dan nomor telepon tidak dicantumkan pada repository publik.)*

---

## 11. Lisensi dan Atribusi

Kode sumber aplikasi LajuStok dikembangkan untuk kompetisi AXIS 2026 (GALAKSI 2026). Seluruh pustaka open-source yang digunakan:

| Paket | Kategori | Versi | Lisensi |
| --- | --- | --- | --- |
| `react` | Runtime | `19.1.0+` | MIT |
| `react-dom` | Runtime | `19.1.0+` | MIT |
| `@supabase/supabase-js` | Runtime (Auth JWT & PostgreSQL RLS) | `2.x` | MIT |
| `lucide-react` | Runtime (Ikon) | `0.511.0` | ISC |
| `tailwindcss` | Styling (Build) | `4.3.5` | MIT |
| `@tailwindcss/vite` | Styling (Build) | `4.3.5` | MIT |
| `vite` | Build Tool | `6.4.6` | MIT |
| `@vitejs/plugin-react` | Build Tool | `4.7.0` | MIT |
| `typescript` | Bahasa / Typechecker | `5.9.3` | Apache-2.0 |
| `@types/react` | Type Definitions | `19.3.4` | MIT |
| `@types/react-dom` | Type Definitions | `19.3.0` | MIT |
| `vitest` | Unit Testing | `3.2.7` | MIT |
| `jsdom` | Test Environment | `26.1.0` | MIT |
| `@playwright/test` | E2E Testing | `1.66.1` | Apache-2.0 |

Tipografi menggunakan *system UI font stack* bawaan OS (tanpa aset font pihak ketiga berbayar).

---

**AXIS 2026**  
*Where Innovation Meets Web Technology.*
