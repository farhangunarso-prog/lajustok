# Dokumen Ringkasan Karya — LAJUSTOK

**AXIS 2026 | Frontend Development Competition | GALAKSI 2026**
**Kategori:** Kategori A: Business & Enterprise Digitalization
**Tim:** Halo Claude,Tolong Buatkan.
**Anggota Tim:** Farhan Gunarso, M. Ilham Pratama Aziz, Gian Gabriel Bagitu
**Perguruan Tinggi:** Universitas Teknokrat Indonesia
**Live Demo:** https://lajustok.pages.dev/
**Repository:** https://github.com/farhangunarso-prog/lajustok
**Video Demo (≤ 3 menit):** *[Lampirkan tautan video demo final pada formulir pengumpulan panitia]*

---

## 1. Latar Belakang Masalah & Target Pengguna

**LAJUSTOK — Sistem Operasional dan Manajemen Inventori untuk Usaha Ritel dan Distributor UKM.**
Kelola persediaan, pembelian, penjualan, kedaluwarsa stok, dan laporan bisnis dalam satu sistem operasional yang praktis.

Target pengguna utama adalah pemilik usaha, staf kasir, dan staf gudang pada **usaha ritel dan distributor skala UKM** (seperti agen bahan baku kafe, toko kue, dan grosir makanan-minuman). Pada operasional harian berbasis catatan manual atau spreadsheet terpisah, empat risiko paling sering terjadi:
1. Kesalahan konversi satuan beli-jual (`Dus`, `Box`, `Karung`, `Pack` ↔ satuan dasar).
2. Kerugian akibat bahan kedaluwarsa (*expired waste*) karena urutan pengeluaran stok tidak terkelola.
3. *Overselling* saat satu SKU dijual dalam beberapa satuan secara bersamaan.
4. Riwayat mutasi stok sulit diaudit karena pencatatan tidak terpusat.

---

## 2. Solusi & Keunggulan LAJUSTOK

- **Single Source of Truth Berbasis Batch:** stok produk tidak disimpan sebagai angka terpisah yang rawan tidak sinkron, melainkan diturunkan langsung dari saldo batch aktif.
- **FEFO (*First Expired, First Out*):** mendahulukan pengeluaran barang yang tanggal kedaluwarsanya paling dekat secara otomatis (*split-batch*) lengkap dengan perhitungan HPP/COGS per batch.
- **Validasi Anti-Overselling Akumulatif:** mencegah penjualan melebihi stok layak jual lintas baris dan satuan di Kasir.
- **Immutable Stock Ledger (Kartu Stok Permanen):** mencatat setiap mutasi (`PO_MASUK`, `JUAL_KELUAR`, `RETUR_MASUK`, `RETUR_RUSAK`, `OPNAME_KOREKSI`, `WRITE_OFF`) untuk audit yang jelas.
- **BI Copilot Read-Only (Hybrid):** mendukung **9 intent** lintas modul (`business`, `inventory`, `supplier`, `expiry`, `sales`, `profit`, `recommendations`, `greeting`, `insufficient`) dengan Numeric Grounding Guard, fail-fast timeout `4.500ms`, dan label sumber jujur (**`Analisis AI`** / **`Analisis lokal`**) tanpa menampilkan kode HTTP teknis saat fallback.
- **Pure Demo Mode Tanpa Login + Role Switcher:** langsung membuka Dashboard dengan data simulasi (`14 SKU`, `4 supplier`, `8 transaksi`) dan tombol **Mode Demo** (`0/3` → `3/3`) serta **Reset Demo**.

---

## 3. Alur Pengguna Utama

1. **Katalog & Multi-Satuan:** tambah/ubah/nonaktifkan SKU dengan konversi sejajar (mis. `1 Dus = 12 Pcs`) serta *drawer* `Rincian batch` (`#1 Keluar dulu`, HPP dibatasi per peran).
2. **Stok Masuk (PO) & Draft PO A4:** terima barang baru dengan konversi otomatis ke satuan dasar, atau buat **Draft PO per Supplier** (salin WhatsApp PO & cetak PDF A4 multipage: 1 halaman bersih per supplier).
3. **Kasir / POS, Nota & Retur:** tambah produk melalui tombol `+` (`44×44px`), tinjau alokasi FEFO split-batch & margin `%`, checkout, cetak **Nota `58mm`/`80mm`/`A4` (1 halaman)** atau preview WhatsApp, serta proses retur sebagian.
4. **Kartu Stok, Batch & Stock Opname:** pantau batch kedaluwarsa/karantina, lakukan *write-off* beralasan, dan rekonsiliasi stok fisik melalui **Stock Opname**.
5. **Analisis BI Copilot:** ajukan pertanyaan bisnis, stok kritis, prioritas supplier, atau evaluasi operasional sesuai izin peran aktif (`Pemilik` / `Kasir` / `Gudang`).

---

## 4. Desain Antarmuka & Screenshot Aktual

Seluruh antarmuka dibangun dengan identitas visual **Modern Enterprise — Midnight Indigo (`#211D49`) & Tangerine (`#F47B35`)**, tipografi **Manrope** dan **Geist Mono**, serta responsif pada desktop, tablet, dan mobile (`360px`–`1440px`).

Screenshot aktual yang disematkan pada `docs/LAJUSTOK-AXIS-2026-SUMMARY.pdf`:
1. **Dashboard Operasional (`1440×900`)** — KPI adaptif, grafik tren, Prioritas FEFO.
2. **Tambah SKU — Satuan & Konversi** — grid input sejajar `0px delta` & contoh `1 Dus = 12 Pcs`.
3. **Kasir / POS — Split-Batch FEFO** — tombol `+`, alokasi batch bernomor, & margin `%`.
4. **Draft Purchase Order per Supplier** — pengelompokan supplier, `Salin WA PO`, & cetak A4 multipage.
5. **BI Copilot** — respons **`Analisis lokal`** lintas modul (`supplier`) tanpa kode HTTP teknis.
6. **Tampilan Mobile (`390×844`)** — bebas horizontal overflow, FAB tidak menutupi tombol `+`.

---

## 5. Teknologi, Arsitektur & Hasil Pengujian

- **Stack:** React 19, TypeScript (`strict`), Vite 6, Tailwind CSS v4, Lucide React, Web App Manifest (PWA), Manrope & Geist Mono.
- **Penyimpanan (Pure Demo Mode):** JSON seed deterministik (`src/data/seedData.ts`) + `localStorage` berversi (`lajustok_state_v1`) dengan pemulihan otomatis saat cache korup/lama.
- **AI Copilot Opsional:** Cloudflare Pages Function (`functions/api/bi-copilot.ts`, `temperature: 0`, `maxOutputTokens: 700`, `maxAttempts: 1`) + fallback deterministik `Analisis lokal`.
- **Hosting:** Cloudflare Pages (`https://lajustok.pages.dev/`).

| Pemeriksaan | Hasil Aktual |
| --- | --- |
| TypeScript (`tsc --noEmit`) | **PASS** (0 error) |
| Vitest (Unit & Integration, CI Node.js 20) | **PASS (`15/15` test files, `342/342` tests)** |
| Production Build (`vite build`) | **PASS** |
| Playwright E2E (Chromium, CI Node.js 20) | **PASS (`18/18` pada `3` profil viewport)** |
| Manual Responsive QA (terpisah dari E2E) | **PASS (`5` viewport: `360×800`, `390×844`, `768×1024`, `1366×768`, `1440×900`)** |

- **CI GitHub Actions terbaru (Node.js 20):** https://github.com/farhangunarso-prog/lajustok/actions/runs/51560592843
- **Catatan Cakupan:** Unit/integration test (Vitest), Playwright E2E (3 profil), dan manual responsive QA (5 viewport) dicatat terpisah. Interaksi *loading* asinkron dan tombol `Coba lagi` BI Copilot saat proxy gagal belum tercakup otomatis oleh E2E.
- **Blocker Video Demo:** tautan video demo (≤ 3 menit) belum tersedia di repository dan wajib ditambahkan sebelum pengumpulan final.

---

## 6. Manfaat & Batasan Implementasi

**Manfaat Operasional:** mengurangi risiko salah konversi satuan, memprioritaskan barang mendekati kedaluwarsa secara otomatis, mencegah *overselling*, mempercepat pembuatan Draft PO per supplier, dan menjaga jejak audit stok.

**Batasan Implementasi (Jujur):**
- Pure Demo Mode menyimpan data di `localStorage` browser perangkat saat ini; **belum menyediakan sinkronisasi lintas perangkat** atau database cloud aktif pada versi demo.
- BI Copilot hanya membaca data yang tercatat di aplikasi (biaya operasional, nama pelanggan terbesar, dan prediksi pasti di luar histori tidak dikarang).
- Ketersediaan `Analisis AI` bergantung pada layanan Gemini eksternal; saat gangguan terjadi, aplikasi beralih cepat ke `Analisis lokal`.
- File `LICENSE` belum ditambahkan (menunggu keputusan lisensi tim).
