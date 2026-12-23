# Dokumen Ringkasan Karya — LajuStok (AXIS 2026 | Kategori A)

> Versi siap ekspor PDF A4 (4 halaman dengan `@media print`): buka [`docs/SUBMISSION-PDF.html`](./SUBMISSION-PDF.html) di browser lalu klik **Cetak / Simpan sebagai PDF (A4)**.

---

## 1. Profil Aplikasi & Identitas Peserta

| Komponen | Keterangan Aktual |
| --- | --- |
| **Nama Aplikasi** | **LajuStok** — Sistem Inventori & Kasir Multi-Satuan FEFO |
| **Kategori Kompetisi** | Kategori A — Business & Enterprise Digitalization (AXIS 2026 / GALAKSI 2026) |
| **Peserta / Developer** | **Farhan Gunarso** (Universitas Teknokrat Indonesia) |
| **Live Demo URL (Publik)** | https://lajustok.pages.dev |
| **Repository GitHub (Publik)** | https://github.com/farhangunarso-prog/lajustok |
| **GitHub Actions CI** | https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml |
| **Stack Produksi** | React 19, TypeScript Strict, Vite 6 (Brotli/Gzip), Tailwind CSS v4, Supabase PostgreSQL + Auth JWT + RLS, Cloudflare Pages, PWA Manifest |

---

## 2. Masalah UMKM yang Diselesaikan & Solusi FEFO LajuStok

Distributor dan agen bahan baku kafe serta toko kue skala UKM di Indonesia menghadapi empat kendala operasional harian: konversi satuan beli-jual yang beragam (`Dus`, `Box`, `Karung`, `Pack` ↔ satuan dasar), kerugian akibat bahan kedaluwarsa (*expired waste*), *overselling* lintas satuan saat transaksi kasir, dan kurangnya audit trail mutasi stok antar-staf.

**Solusi LajuStok:**
1. **Single Source of Truth Berbasis Batch:** Produk tidak menyimpan kolom `stock` terpisah; stok layak jual selalu dihitung dinamis dari batch berstatus `ACTIVE` yang belum kedaluwarsa (`expiryDate >= referenceDate`).
2. **Alokasi FEFO (*First Expired, First Out*) Split-Batch Atomik:** Pesanan yang melampaui sisa batch terdekat otomatis memecah alokasi ke batch berikutnya berdasarkan tanggal kedaluwarsa terdekat, menghitung HPP/COGS per batch, serta menjaga seluruh kuantitas dan Rupiah dalam aritmetika bilangan bulat.
3. **Perlindungan Anti-Overselling Akumulatif:** Validasi lintas baris & satuan menolak keranjang secara atomik bila gabungan pesanan SKU sama melebihi stok layak jual.
4. **Siklus Persediaan Lengkap & Audit Trail Permanen:** Mencakup Katalog multi-satuan (termasuk soft-delete aman), Penerimaan PO + Tambah Supplier, Kasir keyboard-first + Mode Barcode Scanner + Uang Diterima & Kembalian + Pratinjau Nota (`58mm`/`80mm`/`A4` + Salin Teks + WhatsApp), Retur layak jual vs rusak, Stock Opname, Write-Off karantina, serta **Kartu Stok (*append-only immutable ledger*)**.
5. **Fitur Pencegahan Kerugian:** Estimasi `daysOfInventory`, **Simulasi Penyelamatan Margin FEFO** (`atRiskValue` ≤ 30 hari), **Draf PO 1-Klik per Supplier**, serta **Ekspor CSV (BOM UTF-8 + anti formula injection)** & **Backup/Restore JSON `schemaVersion: 1`**.

---

## 3. Arsitektur Produksi Cloud & Keamanan Multi-Peran

LajuStok menerapkan **Dual-Mode Repository Architecture (`PRODUCTION_AUTH_IMPLEMENTED = true`)**:
- **Database PostgreSQL (11 Tabel + Constraint Anti-Stok-Negatif):** Didefinisikan di [`supabase/migrations/001_schema_and_rls.sql`](../supabase/migrations/001_schema_and_rls.sql) (`profiles`, `suppliers`, `products`, `batches` dengan `CHECK (remaining_base_qty >= 0)`, `purchase_orders`, `transactions`, `transaction_items`, `returns`, `opnames`, `write_offs`, dan `stock_ledger`).
- **Row Level Security (RLS) Ketat per Peran (`pemilik`, `kasir`, `gudang`):**
  - `pemilik`: akses penuh operasional, laporan margin/HPP, backup, dan reset demo.
  - `kasir`: hanya dapat membaca katalog/batch dan memproses penjualan/retur; diblokir di level DB untuk mengubah katalog, supplier, PO, opname, maupun eskalasi peran `profiles`.
  - `gudang`: mengelola katalog, supplier, PO masuk, opname, dan karantina/write-off; diblokir di level DB dari membaca/membuat transaksi penjualan kasir.
  - `stock_ledger`: **append-only immutable** (nol policy `UPDATE`/`DELETE` + trigger `prevent_ledger_mutation()`).
- **Atomic Server-Side FEFO RPC (`002_fefo_checkout_rpc.sql`):** Fungsi `process_fefo_checkout(...)` menggunakan `FOR UPDATE` row-level locking agar aman dari *race condition* multi-kasir.
- **Zero-Friction Auto-Login Cloud Demo & Ganti Akun JWT:** Saat juri membuka https://lajustok.pages.dev, sistem otomatis melakukan `supabase.auth.signInWithPassword` ke akun demo **Pemilik** (JWT + RLS nyata). Di sidebar, kontrol **Ganti Akun Cloud (JWT)** (`Pemilik` | `Kasir` | `Gudang`) melakukan login ulang sungguhan dan membaca peran dari `public.profiles`. Bila offline atau tanpa variabel lingkungan Cloud, aplikasi otomatis fallback ke **Mode Sandbox Lokal**.

---

## 4. Panduan Evaluasi Juri 60 Detik

1. Buka **https://lajustok.pages.dev** (langsung masuk ke Dashboard tanpa mengetik login, termasuk di mode Incognito).
2. Klik tombol **Uji 60 Detik (0/3)** di header kanan atas.
3. **Uji Split-Batch FEFO & Nota (00–20 dtk):** Di **Kasir**, klik **Simulasi Scan** (atau pilih `KOP-ARB-1K`), ubah satuan ke **Dus** (`12 Pcs`) → lihat pratinjau `Split-batch` (`KOP-A01` 8 Pcs + `KOP-B02` 4 Pcs) → selesaikan checkout → uji Pratinjau Nota (`58mm`/`80mm`/`A4`) → klik **Lihat di Kartu Stok**.
4. **Uji Blokir Overselling & Retur/Opname (20–40 dtk):** Masukkan `3 Dus` (`36 Pcs > 32 Pcs`) untuk melihat blokir anti-overselling inline, lalu uji retur sebagian di tab **Riwayat & Retur** atau rekonsiliasi fisik di **Kartu Stok → Stock Opname**.
5. **Uji Multi-Peran Cloud JWT & Fitur Inovasi (40–60 dtk):** Ganti akun ke **Kasir** dan **Gudang** dari sidebar untuk melihat proteksi HPP & menu per peran, lalu cek **Simulasi Promo FEFO**, **Draf PO 1-Klik**, dan **Data & Backup**.

---

## 5. Ringkasan Kualitas & Verifikasi Pengujian Independen

- **Arsitektur Engine Modular:** `src/utils/inventoryEngine.ts` (facade 38 baris) mendelegasikan seluruh logika bisnis murni ke 8 modul domain terpisah di `src/utils/engine/` (`shared`, `fefoPreview`, `fefoCheckout`, `stockIn`, `returns`, `opnameAndWriteOff`, `analyticsAndPo`, `catalogAndSuppliers`) tanpa *circular dependency*.
- **TypeScript Strict (`npx tsc --noEmit`):** `0` error.
- **Vitest Unit & Integration (`npm test` → `vitest run`):** **6 berkas · 96/96 eksekusi kasus uji aktual lulus** (`56` blok `it(` statis + `5` blok `it.each(` terparameterisasi menjadi `40` kasus):
  - `productCatalog.test.ts`: **26** (`8` `it(` + `2` `it.each(`)
  - `exportUtils.test.ts`: **24** (`7` `it(` + `2` `it.each(`)
  - `inventoryEngine.test.ts`: **20** (`15` `it(` + `1` `it.each(`)
  - `authAndRepository.test.ts`: **11** (`11` `it(`)
  - `phase3Helpers.test.ts`: **9** (`9` `it(`)
  - `storage.test.ts`: **6** (`6` `it(`)
- **Playwright E2E Produksi (`npm run test:e2e`):** **18/18 kasus uji lulus** (6 skenario × 3 viewport: `1440×900`, `1280×720`, `390×844` + cek `320×568`, `0` console/page error).
- **PostgreSQL RLS & RPC (`supabase/verify_rls.sql`):** **10 skenario asersi SQL** positif & negatif lintas peran.
- **Verifikasi Independen oleh Juri:**
  - **Via GitHub Actions CI:** https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml *(lengkap dengan artifact `playwright-report`)*.
  - **Via Terminal Lokal (1 perintah):** `npm ci && npx playwright install chromium && npm run verify`.
