# LAJUSTOK — Sistem Manajemen Inventori dan Operasional UKM

[![CI Verification](https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml/badge.svg)](https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml)

> **AXIS 2026 | Frontend Development Competition | GALAKSI 2026**

- **Nama Aplikasi:** LAJUSTOK
- **Kategori:** Kategori A — Business & Enterprise Digitalization
- **Tim:** Halo Claude,Tolong Buatkan.
- **Anggota Tim:**
  - Farhan Gunarso
  - M. Ilham Pratama Aziz
  - Gian Gabriel Bagitu
- **Perguruan Tinggi:** Universitas Teknokrat Indonesia
- **Live Demo:** https://lajustok.pages.dev/
- **Repository:** https://github.com/farhangunarso-prog/lajustok
- **Video Demo:** https://youtu.be/eWAwrzyp_Oo
- **Mode Aplikasi:** **Pure Demo Mode** (tanpa login, menggunakan JSON seed deterministik dan `localStorage`)

---

## 1. Deskripsi Masalah dan Solusi

**LAJUSTOK** adalah aplikasi manajemen inventori dan operasional berbasis web untuk usaha ritel dan distributor skala UKM, seperti agen bahan kafe, toko kue, serta grosir makanan dan minuman.

Empat permasalahan utama yang ingin diselesaikan:

1. **Konversi multi-satuan rawan kesalahan:** Barang dibeli dalam satuan `Dus`, `Box`, atau `Karung`, tetapi dijual kembali dalam satuan eceran seperti `Pcs` dan `Botol`.
2. **Kerugian akibat kedaluwarsa (*expired waste*):** Tidak adanya pemantauan batch dan prioritas pengeluaran barang dapat menyebabkan kerugian modal.
3. **Overselling lintas satuan:** Satu SKU yang dijual dalam beberapa baris dengan satuan berbeda berisiko melebihi jumlah stok layak jual.
4. **Mutasi stok sulit diaudit:** Pencatatan pembelian, penjualan, retur, dan stock opname yang terpisah menyulitkan penelusuran perubahan persediaan.

Solusi yang ditawarkan LAJUSTOK:

- **Single Source of Truth berbasis batch**, tanpa menyimpan field `stock` terpisah pada produk.
- **FEFO (*First Expired, First Out*) otomatis** dengan alokasi *split-batch* dan perhitungan HPP/COGS per batch.
- **Validasi anti-overselling akumulatif** lintas baris transaksi dan satuan.
- **Kartu Stok permanen (*append-only ledger*)** untuk mencatat setiap mutasi persediaan.
- **BI Copilot read-only** untuk analisis data lintas modul. Analisis lokal selalu tersedia, sedangkan analisis AI bersifat opsional melalui Cloudflare Pages Function.
- **Pure Demo Mode tanpa login** dengan simulasi pergantian peran (`Pemilik`, `Kasir`, dan `Gudang`).

---

## 2. Alasan Pemilihan Kategori

**Kategori A — Business & Enterprise Digitalization**

LAJUSTOK masuk dalam kategori ini karena mendigitalisasi lima proses inti operasional bisnis ritel dan distributor UKM dalam satu sistem terpadu:

1. **Pengendalian persediaan:** Menggantikan pencatatan manual dengan saldo stok berbasis batch aktif dan konversi multi-satuan.
2. **Pembelian dan penerimaan barang:** Menghubungkan pemantauan *reorder point* (ROP) dengan Draft PO per Supplier, format WhatsApp dan cetak A4 multipage, serta penerimaan barang yang otomatis membentuk batch baru.
3. **Operasional kasir (POS):** Mendukung transaksi, pratinjau alokasi FEFO, pencegahan overselling, serta pencetakan nota `58mm`, `80mm`, dan `A4`.
4. **Pengendalian risiko kedaluwarsa:** Memisahkan batch layak jual dan kedaluwarsa, memberikan peringatan masa kedaluwarsa ≤ 30 hari, serta menyediakan fitur *write-off* dengan alasan.
5. **Pelaporan dan analisis bisnis:** Menyediakan Dashboard KPI adaptif RBAC, Kartu Stok permanen, Stock Opname, backup/restore JSON, ekspor CSV, dan BI Copilot.

---

## 3. Alur Pengguna

1. Pemilik membuka **Dashboard Operasional** untuk melihat KPI penjualan, kondisi stok, dan risiko kedaluwarsa.
2. Pemilik atau Gudang memeriksa **Katalog & Multi-Satuan**, termasuk kondisi stok dan urutan prioritas batch.
3. Gudang melakukan penerimaan barang melalui **Stok Masuk (Pembelian / PO)** dengan konversi satuan otomatis.
4. Sistem membentuk batch baru berdasarkan tanggal kedaluwarsa dan HPP penerimaan, kemudian mencatat mutasi `PO_MASUK`.
5. Kasir memilih produk, satuan, dan kuantitas melalui **Kasir & Penjualan**.
6. Sistem menghitung alokasi FEFO secara otomatis, termasuk *split-batch*, serta memblokir transaksi yang melebihi stok layak jual.
7. Kasir menyelesaikan pembayaran dan dapat mencetak nota `58mm`, `80mm`, atau `A4`, maupun menggunakan pratinjau WhatsApp.
8. Mutasi penjualan otomatis tercatat pada **Kartu Stok & Batch** melalui ledger `JUAL_KELUAR`.
9. Pemilik menggunakan **BI Copilot** untuk menganalisis omzet, margin, stok kritis, risiko kedaluwarsa, dan prioritas supplier.

---

## 4. Panduan Mencoba Aplikasi (Untuk Juri)

### Skenario A — Alur Penjualan dan Verifikasi FEFO

1. Buka website: https://lajustok.pages.dev/
2. Dashboard Operasional akan terbuka tanpa memerlukan login.
3. Pilih menu **Kasir & Penjualan**.
4. Cari produk yang tersedia, misalnya `Kopi Arabika`.
5. Tambahkan produk ke keranjang menggunakan tombol `+`.
6. Atur jumlah dan satuan pembelian, misalnya `Pcs` atau `Dus`.
7. Periksa pratinjau alokasi FEFO apabila transaksi membutuhkan *split-batch*.
8. Lanjutkan ke checkout dan selesaikan pembayaran.
9. Buka menu **Kartu Stok & Batch**.
10. Periksa tab **Riwayat Mutasi** untuk memastikan mutasi `JUAL_KELUAR` tercatat sesuai batch yang digunakan.

### Skenario B — Eksplorasi Fitur dan Simulasi Peran

1. Buka website LAJUSTOK.
2. Gunakan **Role Switcher** untuk memilih peran `Pemilik`, `Kasir`, atau `Gudang`.
3. Buka menu **Jelajahi Fitur** pada navigasi aplikasi.
4. Pilih kartu navigasi yang relevan dengan peran yang sedang digunakan.
5. Ikuti ringkasan alur proses untuk memahami fungsi dan hubungan antarfitur.
6. Ulangi dengan peran berbeda untuk melihat perbedaan akses dan tampilan berdasarkan RBAC.

**Catatan:** Role Switcher merupakan simulasi peran pada frontend, bukan autentikasi pengguna atau sistem keamanan backend. Indikator **Mode Sandbox Lokal** menunjukkan bahwa aplikasi berjalan menggunakan data demo lokal.

---

## 5. Teknologi dan Arsitektur

| Lapisan | Teknologi / Mekanisme | Status |
|---|---|---|
| Frontend UI | React 19, TypeScript (`strict`), Vite 6, Tailwind CSS v4, Lucide React | Aktif |
| Typography | Manrope dan Geist Mono | Aktif |
| Penyimpanan dan Seed | JSON seed deterministik dan `localStorage` | Aktif |
| Autentikasi dan RBAC | AuthProvider statis dan RoleContext | Simulasi Frontend |
| BI Copilot | Analisis lokal dan Cloudflare Pages Function opsional | Lokal Aktif / AI Opsional |
| Referensi Cloud/DB | Supabase client dan skrip SQL referensi | Tidak Aktif pada Demo |
| Hosting | Cloudflare Pages | Aktif |

Penyimpanan demo menggunakan `localStorage` dengan key `lajustok_state_v1`. Data tidak tersinkronisasi secara otomatis antarperangkat.

Rincian diagram runtime dan batasan arsitektur tersedia pada [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

---

## 6. Hasil Pengujian dan Verifikasi

### Ringkasan GitHub Actions CI

**Verifikasi terbaru:** [GitHub Actions — Run #50](https://github.com/farhangunarso-prog/lajustok/actions/runs/51583071794)

Hasil pengujian pada commit `c029168`:

| Pemeriksaan | Hasil | Status |
|---|---|---|
| TypeScript Strict Check | PASS | LULUS |
| Vitest Unit & Integration | 17 test files, 350/350 tests | LULUS |
| Production Build | PASS | LULUS |
| Playwright E2E | 18/18 tests | LULUS |
| Playwright Viewport Profiles | Desktop 1440, Laptop 1280, Mobile 390 | LULUS |
| GitHub Actions CI | Run #50 — Success | LULUS |

### Pengujian Fungsional

| No. | Fitur | Skenario Pengujian | Hasil yang Diharapkan | Status |
|---:|---|---|---|---|
| 1 | Dashboard | Memuat KPI, grafik tren, dan prioritas FEFO | Angka sesuai ledger dan batch aktif | PASS |
| 2 | Katalog | Tambah, ubah, nonaktifkan, cari, dan filter SKU | Data tersimpan dan SKU invalid ditolak | PASS |
| 3 | Multi-Satuan | Konversi Dus/Box ke satuan dasar | Konversi bulat dan faktor invalid ditolak | PASS |
| 4 | Stok Masuk & PO | Terima PO dan buat Draft PO | Batch baru terbentuk dan Draft PO tidak mengubah stok | PASS |
| 5 | Kasir | Tambah item, ubah kuantitas, checkout, dan cetak nota | Transaksi berhasil dan nota dapat dicetak | PASS |
| 6 | Split-Batch FEFO | Penjualan melintasi dua batch berbeda | Batch terdekat kedaluwarsa digunakan lebih dahulu | PASS |
| 7 | Anti-Overselling | Dua baris SKU yang sama melebihi stok | Checkout ditolak tanpa mutasi parsial | PASS |
| 8 | Retur | Retur barang layak jual dan rusak | Stok bertambah hanya untuk retur layak jual | PASS |
| 9 | Stock Opname | Rekonsiliasi selisih stok `+`, `-`, dan `0` | Mutasi koreksi tercatat dan alasan wajib divalidasi | PASS |
| 10 | Backup & Restore | Ekspor CSV, backup/restore JSON, dan validasi data korup | Skema divalidasi dan data korup ditolak | PASS |
| 11 | Jelajahi Fitur & Reset Demo | Navigasi kartu fitur dan pemulihan data demo | Navigasi berfungsi dan Reset Demo memulihkan seed | PASS |
| 12 | RBAC | Pergantian peran Pemilik, Kasir, dan Gudang | Akses modul dan nominal sensitif menyesuaikan peran | PASS |
| 13 | BI Copilot | Analisis omzet, stok, expiry, supplier, dan RBAC | Jawaban berdasarkan data tersedia dan tidak membocorkan HPP | PASS |
| 14 | Keyboard Navigation | Navigasi tab dan interaksi modal menggunakan keyboard | Fokus dan kontrol keyboard berfungsi | PASS |
| 15 | Responsive Desktop & Mobile | Pemeriksaan layout dan navigasi pada berbagai viewport | Tidak ada horizontal overflow yang terdeteksi | PASS |
| 16 | Validasi Formulir | Input harga, kuantitas, tanggal, dan SKU invalid | Pesan kesalahan tampil dan data invalid ditolak | PASS |

### Manual Responsive QA

Pengujian manual responsivitas dilakukan pada lima ukuran viewport:

- `360 × 800`
- `390 × 844`
- `768 × 1024`
- `1366 × 768`
- `1440 × 900`

Hasil pengujian manual: **PASS**.

---

## 7. Cara Menjalankan dan Menguji Secara Lokal

### Prasyarat

- Node.js ≥ 20
- npm
- Browser berbasis Chromium untuk pengujian Playwright

### Instalasi

```bash
# 1. Clone repository
git clone https://github.com/farhangunarso-prog/lajustok.git

# 2. Masuk ke direktori proyek
cd lajustok

# 3. Instal dependensi
npm ci

# 4. Jalankan server development
npm run dev
```

### Verifikasi

```bash
# TypeScript strict check
npm run typecheck

# Unit dan integration tests
npm test

# Production build
npm run build

# Instal browser Chromium untuk Playwright
npx playwright install chromium

# End-to-end testing
npm run test:e2e
```

---

## 8. Struktur Repository dan Tautan

```text
lajustok/
├── src/                    # React, domain engine, BI Copilot, state, dan unit tests
├── functions/api/          # Cloudflare Pages Function opsional
├── e2e/                    # Playwright E2E tests
├── supabase/               # Skrip SQL referensi, tidak aktif pada Demo
├── docs/
│   ├── PANDUAN-PENGGUNAAN.md
│   ├── PANDUAN-REPOSITORY-AXIS.md
│   ├── ARCHITECTURE.md
│   ├── TESTING-REPORT.md
│   ├── SUBMISSION-SUMMARY.md
│   ├── SUBMISSION-PDF.html
│   └── LAJUSTOK-AXIS-2026.pdf
├── .github/workflows/
│   └── ci.yml
├── COPYRIGHT.md
└── README.md
```

### Referensi Proyek

- **Live Production:** https://lajustok.pages.dev/
- **GitHub Repository:** https://github.com/farhangunarso-prog/lajustok
- **GitHub Actions CI:** https://github.com/farhangunarso-prog/lajustok/actions/runs/51583071794
- **Laporan Pengujian:** [docs/TESTING-REPORT.md](./docs/TESTING-REPORT.md)
- **Arsitektur Sistem:** [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- **Panduan Penggunaan:** [docs/PANDUAN-PENGGUNAAN.md](./docs/PANDUAN-PENGGUNAAN.md)
- **Panduan Repository AXIS:** [docs/PANDUAN-REPOSITORY-AXIS.md](./docs/PANDUAN-REPOSITORY-AXIS.md)
- **PDF Submission:** [docs/LAJUSTOK-AXIS-2026.pdf](./docs/LAJUSTOK-AXIS-2026.pdf)
- **Ringkasan Karya:** [docs/SUBMISSION-SUMMARY.md](./docs/SUBMISSION-SUMMARY.md)
- **Sumber HTML PDF:** [docs/SUBMISSION-PDF.html](./docs/SUBMISSION-PDF.html)
- **Copyright Notice:** [COPYRIGHT.md](./COPYRIGHT.md)
- **Video Demo (≤ 3 menit):** https://youtu.be/eWAwrzyp_Oo

---

## 9. Batasan Sistem

1. **Pure Demo Mode:** Data disimpan di `localStorage` browser pada perangkat yang digunakan. Tidak terdapat autentikasi cloud atau sinkronisasi data lintas perangkat.
2. **Simulasi Peran:** Role Switcher (`Pemilik`, `Kasir`, dan `Gudang`) merupakan simulasi frontend, bukan sistem keamanan backend produksi.
3. **BI Copilot:** Analisis hanya menggunakan data yang tersedia. Sistem tidak mengarang biaya operasional, nama pelanggan terbesar, atau prediksi pasti yang tidak didukung histori.
4. **Integrasi AI:** Analisis lokal tetap tersedia, sedangkan analisis AI eksternal merupakan fitur opsional.
5. **Referensi Cloud/Database:** Konfigurasi Supabase yang masih terdapat dalam repository tidak digunakan oleh deployment Pure Demo Mode.

---

## 10. License & Copyright

LAJUSTOK is protected under an **All Rights Reserved** copyright policy.

Copyright © 2026 Farhan Gunarso, M. Ilham Pratama Aziz, and Gian Gabriel Bagitu.

All rights to the project's original source code, designs, documentation, and materials are reserved by their respective copyright holders. Reproduction, modification, redistribution, or commercial use requires prior written permission, except where permitted by applicable law.

Third-party libraries, fonts, icons, and other external assets remain subject to their respective licenses.

See [COPYRIGHT.md](./COPYRIGHT.md) for the full copyright notice.
