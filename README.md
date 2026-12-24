# LAJUSTOK — Sistem Manajemen Inventori dan Operasional UKM

[![CI Verification](https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml/badge.svg)](https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml)

> AXIS 2026 | Frontend Development Competition | GALAKSI 2026

**Kategori:** A — Business & Enterprise Digitalization
**Tim:** HALO CLAUDE, TOLONG BUATKAN..
**Anggota Tim:** Farhan Gunarso, M. Ilham Pratama Aziz, Gian Gabriel Bagitu
**Perguruan Tinggi:** Universitas Teknokrat Indonesia
**Status proyek:** Siap dinilai (**Pure Demo Mode** — data simulasi lokal JSON + `localStorage`, di-hosting di Cloudflare Pages)

---

## 1. Ringkasan Proyek

**LAJUSTOK — Sistem Operasional dan Manajemen Inventori untuk Usaha Ritel dan Distributor UKM.**
Kelola persediaan, pembelian, penjualan, kedaluwarsa stok, dan laporan bisnis dalam satu sistem operasional yang praktis.

Pelaku usaha ritel dan distributor bahan baku skala UKM menghadapi empat tantangan harian:
1. Konversi satuan beli-jual yang beragam (`Dus`, `Box`, `Karung`, `Pack` ↔ satuan dasar).
2. Risiko kerugian akibat barang kedaluwarsa (*expired waste*).
3. *Overselling* ketika satu SKU dijual dalam beberapa satuan sekaligus.
4. Mutasi stok yang sulit ditelusuri karena pencatatan manual terpisah-pisah.

LAJUSTOK menyelesaikannya melalui:
- **Single Source of Truth berbasis batch** (tanpa field `stock` terpisah pada produk).
- **FEFO (*First Expired, First Out*)** — mendahulukan pengeluaran barang dengan tanggal kedaluwarsa paling dekat secara otomatis (*split-batch*) lengkap dengan perhitungan HPP/COGS per batch.
- **Validasi anti-overselling akumulatif** lintas baris dan satuan di Kasir.
- **Kartu Stok permanen (*append-only immutable ledger*)** untuk audit setiap mutasi.
- **BI Copilot** (analisis bisnis read-only lintas modul: `Analisis AI` melalui proxy Cloudflare Pages opsional + fallback cepat `Analisis lokal` berbasis aturan deterministik).
- **Mode Demo** tanpa login dengan **Role Switcher** (`Pemilik`, `Kasir`, `Gudang`) untuk simulasi hak akses (RBAC).

> **Disclaimer Data Demo:** Seluruh data awal (14 SKU bahan kafe & toko kue, 4 supplier, stok batch, dan 8 transaksi 30 hari) adalah **data simulasi/demo lokal** yang disimpan di `localStorage` browser (`lajustok_state_v1`). Tidak ada autentikasi, backend database, maupun sinkronisasi lintas perangkat pada Pure Demo Mode ini. Data dapat dikembalikan kapan saja melalui tombol **Reset Demo**.

---

## 2. Fitur Utama

| No. | Fitur | Peran | Keterangan |
| --- | --- | --- | --- |
| 1 | **Dashboard Operasional** | Pemilik / Kasir / Gudang | 4 KPI adaptif sesuai RBAC (Omzet Bersih, Laba Kotor HPP batch yang disembunyikan dari Kasir, SKU Perlu Restock, Nilai Risiko ≤ 30 hari), grafik Omzet vs Laba (`7`/`14`/`30` hari), Prioritas FEFO dengan penjelasan ramah awam, dan Aktivitas Terbaru. |
| 2 | **Katalog & Multi-Satuan** | Pemilik / Gudang *(Kasir read-only)* | Tabel sortable (desktop) ↔ kartu ringkas (mobile), pencarian & filter status, tambah/ubah/nonaktifkan SKU dengan validasi ketat, section **Satuan & konversi** sejajar lengkap dengan contoh (`1 Dus = 12 Pcs`), *Slide-Over Detail Drawer* batch (`#1 Keluar dulu`, RBAC HPP), dan estimasi sisa hari stok. |
| 3 | **Stok Masuk (PO) & Draft PO A4** | Pemilik / Gudang | Penerimaan PO dengan konversi satuan otomatis ke satuan dasar; **Draft PO per Supplier** yang mengelompokkan SKU di bawah `reorderPoint`, salin pesan WhatsApp PO, teruskan 1-klik ke Terima PO, dan **cetak A4 multipage PDF** (1 halaman bersih per supplier dengan tabel formal, ringkasan, dan area persetujuan). |
| 4 | **Kasir / POS, Nota & Retur** | Pemilik / Kasir | Tombol `+` eksplisit `44×44px` pada kartu produk, badge `Di keranjang: X`, pratinjau alokasi **FEFO split-batch** bernomor (`#1`, `#2`) dengan persentase margin, blokir overselling, **Nota `58mm` / `80mm` / `A4` (1 halaman rapi)** + Salin/Preview WhatsApp, serta **Riwayat & Retur** sebagian. |
| 5 | **Kartu Stok, Batch & Stock Opname** | Pemilik / Gudang | Immutable ledger (`PO_MASUK`, `JUAL_KELUAR`, `RETUR_MASUK`, `RETUR_RUSAK`, `OPNAME_KOREKSI`, `WRITE_OFF`), filter SKU/jenis/peran/tanggal, karantina & *write-off* batch kedaluwarsa, serta rekonsiliasi fisik **Stock Opname**. |
| 6 | **BI Copilot** | Semua Peran *(mengikuti RBAC)* | Asisten analisis operasional read-only dengan **9 intent** (`business`, `inventory`, `supplier`, `expiry`, `sales`, `profit`, `recommendations`, `greeting`, `insufficient`), analisis lintas modul, Numeric Grounding Guard, **fail-fast timeout `4.500ms`**, dan badge sumber jujur (**`Analisis AI`** / **`Analisis lokal`**) tanpa menampilkan kode HTTP teknis saat fallback. |
| 7 | **Mode Demo & Backup Portabel** | Semua Pengguna | Drawer **Mode Demo** (`0/3` → `3/3`) yang memverifikasi transaksi split-batch FEFO, blokir overselling, dan retur/opname langsung dari ledger aktual, **Reset Demo**, Ekspor CSV (BOM UTF-8 + anti formula injection), serta Backup/Restore JSON (`schemaVersion: 1`). |

---

## 3. Teknologi & Arsitektur

- **Frontend:** React 19, TypeScript (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Vite 6 (code splitting), Tailwind CSS v4, Lucide React, Web App Manifest (PWA).
- **Tipografi:** **Manrope** (utama) dan **Geist Mono** (angka/SKU tabular).
- **Penyimpanan Data:** Pure Demo Mode — JSON seed deterministik (`src/data/seedData.ts`) + `localStorage` berversi (`lajustok_state_v1`) dengan pemulihan otomatis saat cache korup/lama.
- **BI Copilot Hybrid:** Cloudflare Pages Function (`functions/api/bi-copilot.ts`) opsional dengan `GEMINI_API_KEY` server-side (`temperature: 0`, `maxOutputTokens: 700`, `maxAttempts: 1`) + fallback deterministik `Analisis lokal` (`src/services/biCopilotService.ts` & `src/utils/biAnalytics.ts`).
- **Hosting:** Cloudflare Pages (`https://lajustok.pages.dev/`).

---

## 4. Batasan Sistem

- **Pure Demo Mode Lokal:** Perubahan tersimpan di browser perangkat saat ini (`localStorage`); tidak ada sinkronisasi antar-perangkat, akun cloud aktif, maupun database multi-tenant.
- **Cakupan Data BI Copilot:** Hanya menganalisis data operasional yang tercatat di LAJUSTOK. Biaya operasional (listrik, sewa, gaji), nama pelanggan terbesar, dan prediksi pasti di luar histori ditolak secara jujur tanpa mengarang angka.
- **Ketersediaan AI Eksternal:** Jika layanan Gemini upstream mengalami gangguan, BI Copilot otomatis beralih ke `Analisis lokal` (deterministik).
- **Catatan Arsitektur Repositori:** Dependensi `@supabase/supabase-js` dan berkas SQL lama masih tersedia di repository untuk referensi arsitektur opsional, namun **tidak aktif** dalam alur Pure Demo Mode produksi.

---

## 5. Cara Menjalankan & Menguji

Persyaratan: **Node.js ≥ 20**.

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

# 6. Jalankan pengujian E2E Playwright terhadap build produksi
npx playwright install chromium
npm run test:e2e

# 7. Verifikasi menyeluruh (typecheck + unit test + build + E2E)
npm run verify
```

### Status Pengujian Terakhir (Lokal & CI)
- **TypeScript (`tsc --noEmit`):** **0 error**
- **Vitest (baseline CI PR #10):** **11/11 file, 156/156 PASS**
- **Vitest BI Copilot Matrix (lokal baru):** **`biCopilot150.test.ts` 156/156 PASS** (152 kasus unik lintas modul + 4 tes akurasi/RBAC/empty state)
- **Playwright E2E:** **18/18 PASS** (`desktop-1440`, `laptop-1280`, `mobile-390` + cek `320px`)
- **Responsive QA:** **6/6 viewport** (`1440×900`, `1280×800`, `1024×768`, `768×1024`, `390×844`, `360×800`) bebas horizontal overflow

---

## 6. Cara Mencoba Fitur Utama (Mode Demo)

Aplikasi langsung terbuka ke Dashboard **tanpa login**. Klik tombol **Mode Demo** di header atas untuk panduan cepat:
1. **Split-Batch FEFO:** Buka **Kasir**, tambahkan **`KOP-ARB-1K`** (tombol `+`) sebanyak `1 Dus` (`12 Pcs`) → lihat pratinjau alokasi 2 batch (`KOP-A01` 8 Pcs + `KOP-B02` 4 Pcs) & HPP → **Bayar & buat nota** → periksa nota `58mm`/`80mm`/`A4` dan **Kartu Stok**.
2. **Blokir Overselling:** Masukkan kuantitas melebihi stok layak jual di **Kasir** → validasi inline menolak transaksi secara otomatis.
3. **Retur / Stock Opname & Reset:** Uji retur sebagian di **Riwayat & Retur** atau koreksi fisik di **Stock Opname**, lalu gunakan **Reset Demo** untuk kembali ke data awal.
4. **Draft PO A4:** Klik **Buat Draf PO** pada Dashboard → ubah kuantitas, **Salin WA PO**, atau **Cetak Draft PO** (PDF A4 multipage).
5. **BI Copilot:** Klik tombol bulat **BI Copilot** di pojok bawah → coba pertanyaan omzet, stok kritis, prioritas supplier, atau pertanyaan di luar data.

---

## 7. Tautan Karya

- **Live Production:** https://lajustok.pages.dev/
- **Repository GitHub:** https://github.com/farhangunarso-prog/lajustok
- **CI Verification:** https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml
- **Dokumen Ringkasan (A4 HTML / Markdown):** [docs/SUBMISSION-PDF.html](./docs/SUBMISSION-PDF.html) & [docs/SUBMISSION-SUMMARY.md](./docs/SUBMISSION-SUMMARY.md)
- **Video Demo (≤ 3 menit):** Dilampirkan pada formulir pengumpulan panitia *(tautan tidak tercantum di repository)*

---

## 8. Tim Pengembang

**Nama Tim:** `HALO CLAUDE, TOLONG BUATKAN..` *(Universitas Teknokrat Indonesia)*

- **Farhan Gunarso**
- **M. Ilham Pratama Aziz**
- **Gian Gabriel Bagitu**

---

## 9. Lisensi & Atribusi

Kode sumber LAJUSTOK dikembangkan untuk kompetisi AXIS 2026 (GALAKSI 2026). File `LICENSE` belum ditambahkan (menunggu keputusan lisensi tim). Pustaka open-source utama yang digunakan: `react`, `react-dom`, `tailwindcss`, `@tailwindcss/vite`, `vite` (**MIT**), `lucide-react` (**ISC**), `typescript` & `@playwright/test` (**Apache-2.0**), `vitest` & `jsdom` (**MIT**), `@supabase/supabase-js` (**MIT**, tidak aktif pada Pure Demo Mode). Tipografi lokal: **Manrope** & **Geist Mono**.
