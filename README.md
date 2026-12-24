# LAJUSTOK — Sistem Manajemen Inventori dan Operasional UKM

[![CI Verification](https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml/badge.svg)](https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml)

> **AXIS 2026 | Frontend Development Competition | GALAKSI 2026**

- **Nama Aplikasi:** LAJUSTOK
- **Kategori:** Kategori A: Business & Enterprise Digitalization
- **Tim:** Halo Claude,Tolong Buatkan.
- **Anggota Tim:**
  - Farhan Gunarso
  - M. Ilham Pratama Aziz
  - Gian Gabriel Bagitu
- **Perguruan Tinggi:** Universitas Teknokrat Indonesia
- **Live Demo:** https://lajustok.pages.dev/
- **Repository:** https://github.com/farhangunarso-prog/lajustok
- **Mode Aplikasi:** **Pure Demo Mode** (tanpa login — seed JSON deterministik + `localStorage`)

---

## 1. Deskripsi Masalah & Solusi

**LAJUSTOK** adalah aplikasi manajemen inventori dan operasional berbasis web untuk usaha ritel dan distributor skala UKM (agen bahan kafe, toko kue, dan grosir makanan-minuman).

Empat masalah utama yang diselesaikan:
1. **Konversi multi-satuan rawan salah:** barang dibeli dalam `Dus`/`Box`/`Karung` tetapi dijual eceran dalam `Pcs`/`Botol`.
2. **Kerugian kedaluwarsa (*expired waste*):** tanpa pemantauan batch dan prioritas pengeluaran, modal kerja mudah terbuang.
3. ***Overselling* lintas satuan:** satu SKU yang dijual dalam dua baris satuan berbeda berisiko melebihi stok layak jual.
4. **Mutasi sulit diaudit:** pencatatan pembelian, penjualan, retur, dan opname terpisah-pisah.

Solusi LAJUSTOK:
- **Single Source of Truth berbasis batch** (tanpa field `stock` terpisah pada produk).
- **FEFO (*First Expired, First Out*)** otomatis (*split-batch*) lengkap dengan HPP/COGS per batch.
- **Validasi anti-overselling akumulatif** lintas baris dan satuan di Kasir.
- **Kartu Stok permanen (*append-only ledger*)** untuk melacak setiap mutasi.
- **BI Copilot read-only** lintas modul (`Analisis lokal` selalu aktif; `Analisis AI` opsional via Cloudflare Pages Function).
- **Mode Demo tanpa login** dengan **Role Switcher** simulasi (`Pemilik`, `Kasir`, `Gudang`).

---

## 2. Alasan Pemilihan Kategori

**Kategori A: Business & Enterprise Digitalization**

LAJUSTOK dipilih pada Kategori A karena mendigitalkan lima proses inti operasional bisnis ritel dan distributor UKM dalam satu sistem terpadu:
1. **Pengendalian persediaan UKM:** menggantikan pencatatan manual dengan saldo stok dinamis berbasis batch aktif dan konversi multi-satuan bulat.
2. **Pembelian dan penerimaan barang:** menghubungkan pemantauan *reorder point* (ROP) ke **Draft PO per Supplier** (format WhatsApp & cetak A4 multipage) serta pencatatan **Stok Masuk (PO)** yang otomatis membentuk batch baru.
3. **Operasional kasir (POS):** mempercepat transaksi melalui tombol `+` (`44×44px`), pratinjau alokasi FEFO, blokir overselling, serta nota `58mm`/`80mm`/`A4` dan pesan WhatsApp.
4. **Pengendalian risiko kedaluwarsa:** memisahkan batch layak jual dari batch kedaluwarsa, memberi peringatan ≤ 30 hari, serta menyediakan *write-off* beralasan.
5. **Pelaporan dan analisis bisnis:** menyediakan Dashboard KPI adaptif RBAC, Kartu Stok permanen, Stock Opname, backup/restore JSON, ekspor CSV aman, dan BI Copilot berbasis data aktual.

---

## 3. Alur Pengguna

1. Pemilik membuka **Dashboard Operasional** untuk melihat KPI penjualan, stok perhatian, dan risiko kedaluwarsa.
2. Pemilik atau Gudang memeriksa **Katalog & Multi-Satuan** beserta kondisi stok dan urutan batch (`#1 Keluar dulu`).
3. Gudang melakukan penerimaan barang melalui **Stok Masuk (Pembelian / PO)** dengan konversi satuan otomatis.
4. Sistem membuat batch baru berdasarkan tanggal kedaluwarsa dan HPP penerimaan, lalu mencatat mutasi `PO_MASUK`.
5. Kasir memilih produk, satuan, dan jumlah pembelian pada **Kasir & Penjualan**.
6. Sistem menghitung alokasi **FEFO** (*split-batch*) secara otomatis dan memblokir *overselling*.
7. Kasir menyelesaikan pembayaran dan dapat mencetak **Nota** (`58mm`/`80mm`/`A4`) atau pratinjau **WhatsApp**.
8. Mutasi penjualan otomatis tercatat permanen pada **Kartu Stok & Batch** (`JUAL_KELUAR`).
9. Pemilik menggunakan **BI Copilot** untuk menganalisis omzet, margin, stok kritis, risiko kedaluwarsa, dan prioritas supplier.

---

## 4. Langkah Mencoba Alur Utama (Untuk Juri)

### Skenario A — Alur Penjualan Lengkap & Verifikasi FEFO
1. Buka website live: **https://lajustok.pages.dev/**.
2. Pastikan **Dashboard Operasional** langsung terbuka tanpa login.
3. Pilih menu **Kasir & Penjualan**.
4. Cari produk yang tersedia (mis. `Kopi Arabika`).
5. Tambahkan produk ke keranjang menggunakan tombol **`+`** (`44×44px`).
6. Isi jumlah dan satuan pembelian (mis. `Pcs` atau `Dus`).
7. Periksa pratinjau alokasi **FEFO** apabila produk membutuhkan *split-batch* (`#1`, `#2`).
8. Klik checkout dan selesaikan pembayaran (opsional: buka **Nota** untuk preview `58mm`/`80mm`/`A4` atau WhatsApp).
9. Buka menu **Kartu Stok & Batch**.
10. Periksa tab **Riwayat Mutasi** — mutasi penjualan (`JUAL_KELUAR`) tercatat otomatis sesuai batch yang terpotong.

### Skenario B — Mode Demo Interaktif (`0/3` → `3/3`)
1. Klik tombol **Mode Demo** pada header aplikasi.
2. Ikuti tiga skenario panduan terukur (transaksi *split-batch* FEFO, blokir *overselling*, dan retur/Stock Opname).
3. Progres berpindah otomatis dari `0/3` hingga `3/3` berdasarkan mutasi aktual pada *ledger*.

---

## 5. Teknologi & Arsitektur

| Lapisan | Teknologi / Mekanisme | Status di Deployment Demo |
| :--- | :--- | :--- |
| Frontend UI | React 19, TypeScript (`strict`), Vite 6, Tailwind CSS v4, Lucide React, Manrope + Geist Mono | **Aktif** |
| Penyimpanan & Seed | Pure Demo Mode: JSON seed deterministik (`src/data/seedData.ts`) + `localStorage` (`lajustok_state_v1`) | **Aktif** |
| Autentikasi & RBAC | `AuthProvider` statis (`status: 'sandbox'`, tanpa login) + `RoleContext` (simulasi `Pemilik`/`Kasir`/`Gudang`) | **Simulasi Frontend** |
| BI Copilot | `Analisis lokal` (`src/services/biCopilotService.ts`) + Cloudflare Pages Function (`functions/api/bi-copilot.ts`, opsional) | **Lokal Aktif / AI Opsional** |
| Referensi Cloud/DB | `@supabase/supabase-js`, `src/services/supabaseClient.ts`, `supabase/verify_rls.sql` | **Tidak Aktif** *(tech debt / referensi masa depan)* |
| Hosting | Cloudflare Pages (`https://lajustok.pages.dev/`) | **Aktif** |

> Rincian diagram runtime dan batasan arsitektur tersedia di [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

---

## 6. Hasil Pengujian CI Terbaru & Tabel Pengujian Fungsional

### Ringkasan CI GitHub Actions (Node.js 20)

- **CI Verification terbaru:** https://github.com/farhangunarso-prog/lajustok/actions/runs/51560592843
  - TypeScript strict check (`tsc --noEmit`): **PASS**
  - **Vitest (unit & integration):** **15/15 test files, 342/342 PASS**
  - Production build (`vite build`): **PASS**
  - **Playwright E2E (Chromium):** **18/18 PASS** pada **3 browser project/viewport profile** (`desktop-1440`, `laptop-1280`, `mobile-390`)
- **Manual Responsive QA (terpisah dari Playwright E2E):** **5 viewport** (`360×800`, `390×844`, `768×1024`, `1366×768`, `1440×900`) — **PASS**

### Tabel Pengujian Fungsional

| No. | Fitur | Skenario Pengujian | Hasil yang Diharapkan | Hasil Aktual | Status |
| :---: | :--- | :--- | :--- | :--- | :---: |
| 1 | **Dashboard** | Muat KPI, grafik tren `7`/`14`/`30` hr, Prioritas FEFO | Angka sinkron dengan ledger & batch aktif | Otomatis (Playwright E2E) & manual browser | **PASS** |
| 2 | **Katalog** | Tambah, ubah, nonaktifkan, cari & filter SKU | Data tersimpan & SKU duplikat/invalid ditolak | Otomatis (Vitest `productCatalog.test.ts` + E2E) | **PASS** |
| 3 | **Multi-satuan** | Konversi `Dus`/`Box` ↔ satuan dasar bulat | `1 Dus (12) + 5 Pcs = 17 Pcs`; faktor invalid ditolak | Otomatis (Vitest `inventoryEngine.test.ts`) | **PASS** |
| 4 | **Stok masuk & PO** | Terima PO, normalisasi tanggal, & Draft PO per supplier | Batch baru & mutasi `PO_MASUK`; Draft PO tidak ubah stok | Otomatis (Vitest) & manual browser | **PASS** |
| 5 | **Kasir** | Tambah item (`+`), ubah qty, checkout, cetak nota | Transaksi berhasil, nota `58mm`/`80mm`/`A4` rapi | Otomatis (Playwright E2E) & manual browser | **PASS** |
| 6 | **Split-batch FEFO** | Jual qty melintasi 2 batch berbeda tanggal & HPP | Batch terdekat terpotong dulu, HPP per batch akurat | Otomatis (Vitest + Playwright E2E) | **PASS** |
| 7 | **Anti-overselling** | Jual 2 baris SKU sama melebihi stok layak jual | Checkout ditolak atomik tanpa mutasi parsial | Otomatis (Vitest + Playwright E2E) | **PASS** |
| 8 | **Retur** | Retur layak jual vs rusak, cegah over-return | `RETUR_MASUK` naikkan stok; `RETUR_RUSAK` tidak naik | Otomatis (Vitest + Playwright E2E) | **PASS** |
| 9 | **Stock Opname** | Rekonsiliasi selisih `+`, `-`, `0` dengan alasan wajib | Mutasi `OPNAME_KOREKSI` tercatat; selisih tanpa alasan ditolak | Otomatis (Vitest + Playwright E2E) | **PASS** |
| 10 | **Backup & restore** | Ekspor CSV aman, backup/restore JSON, & pulihkan JSON korup | Validasi skema ketat, `referenceDate` dinormalkan ke hari ini | Otomatis (Vitest `storage.test.ts` & `exportUtils.test.ts`) | **PASS** |
| 11 | **Mode Demo** | Buka panduan `Mode Demo`, verifikasi `0/3` → `3/3`, Reset Demo | Progres terdeteksi dari ledger; reset mengembalikan seed | Otomatis (Vitest + Playwright E2E) | **PASS** |
| 12 | **RBAC** | Ganti peran `Pemilik`, `Kasir`, `Gudang` | Modul & nominal HPP disembunyikan sesuai peran | Otomatis (Vitest + Playwright E2E) & manual browser | **PASS** |
| 13 | **BI Copilot** | Query omzet, stok, expiry, supplier, RBAC, & premis salah | Jawaban grounded, tanpa halusinasi atau bocor HPP | Otomatis (Vitest: `biCopilot*`, `geminiProxy`) & audit manual 10 skenario live | **PASS** |
| 14 | **Keyboard navigation** | Navigasi tablist (`ArrowLeft`/`ArrowRight`), `Escape` modal | Fokus, `aria-selected`, & penutupan modal bekerja | Otomatis (Playwright E2E Skenario 4) & manual tablist | **PASS** |
| 15 | **Responsive desktop & mobile** | Audit layout tanpa overflow & FAB tidak tutup tombol `+` | 0 overflow; tab Kartu Stok wrap rapi di `360×800` | Otomatis (3 profil Playwright) & manual (5 viewport) | **PASS** |
| 16 | **Validasi formulir** | Input harga/qty/tanggal/SKU invalid | Pesan error inline jelas & data korup ditolak | Otomatis (Vitest) & manual browser | **PASS** |

---

## 7. Cara Menjalankan & Menguji Secara Lokal

Prasyarat: **Node.js ≥ 20** (workflow CI menggunakan **Node.js 20**).

```bash
# 1. Clone dan instal dependensi
git clone https://github.com/farhangunarso-prog/lajustok.git
cd lajustok
npm ci

# 2. Jalankan server pengembangan lokal
npm run dev

# 3. Jalankan verifikasi lengkap
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

---

## 8. Struktur Repository & Tautan

```text
lajustok/
├── src/                    # Source code React, domain engine, BI Copilot, state & unit tests
├── functions/api/          # Cloudflare Pages Function opsional (proxy Gemini)
├── e2e/                    # Playwright E2E specs (18 tes across 3 viewport profiles)
├── supabase/               # Skrip SQL referensi (tidak aktif pada Pure Demo Mode)
├── docs/
│   ├── PANDUAN-PENGGUNAAN.md       # Panduan penggunaan aplikasi LAJUSTOK
│   ├── PANDUAN-REPOSITORY-AXIS.md  # Panduan template repository panitia AXIS 2026
│   ├── ARCHITECTURE.md             # Arsitektur runtime Pure Demo Mode
│   ├── TESTING-REPORT.md           # Laporan pengujian rinci (Vitest, Playwright, manual QA)
│   ├── SUBMISSION-SUMMARY.md       # Ringkasan karya submission
│   ├── SUBMISSION-PDF.html         # Sumber HTML PDF submission
│   └── LAJUSTOK-AXIS-2026.pdf      # Dokumen PDF 5 halaman
├── .github/workflows/ci.yml
└── README.md
```

- **Live Production:** https://lajustok.pages.dev/
- **Repository GitHub:** https://github.com/farhangunarso-prog/lajustok
- **CI GitHub Actions (run terbaru):** https://github.com/farhangunarso-prog/lajustok/actions/runs/51560592843
- **Laporan Pengujian:** [docs/TESTING-REPORT.md](./docs/TESTING-REPORT.md)
- **Arsitektur Sistem:** [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- **Panduan Penggunaan Aplikasi:** [docs/PANDUAN-PENGGUNAAN.md](./docs/PANDUAN-PENGGUNAAN.md)
- **Panduan Template Repository AXIS:** [docs/PANDUAN-REPOSITORY-AXIS.md](./docs/PANDUAN-REPOSITORY-AXIS.md)
- **PDF Submission (5 halaman):** [docs/LAJUSTOK-AXIS-2026.pdf](./docs/LAJUSTOK-AXIS-2026.pdf)
- **Ringkasan Karya (Markdown / HTML):** [docs/SUBMISSION-SUMMARY.md](./docs/SUBMISSION-SUMMARY.md) & [docs/SUBMISSION-PDF.html](./docs/SUBMISSION-PDF.html)
- **Video Demo (≤ 3 menit):** *Belum dicantumkan pada repository — tautan final dilampirkan pada formulir pengumpulan panitia.*

---

## 9. Batasan & Lisensi

- **Pure Demo Mode:** data disimpan di `localStorage` browser perangkat saat ini (tidak ada autentikasi cloud atau sinkronisasi lintas perangkat).
- **Simulasi Peran:** `Role Switcher` (`Pemilik`/`Kasir`/`Gudang`) adalah simulasi frontend, bukan keamanan backend produksi.
- **BI Copilot:** menolak mengarang biaya operasional, nama pelanggan terbesar, maupun prediksi pasti di luar histori.
- **Lisensi:** file `LICENSE` belum ditambahkan (menunggu keputusan pemilik proyek/tim).
