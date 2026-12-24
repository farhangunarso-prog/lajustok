# LAJUSTOK — Sistem Manajemen Inventori dan Operasional UKM

[![CI Verification](https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml/badge.svg)](https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml)

> AXIS 2026 | Frontend Development Competition | GALAKSI 2026

**Kategori:** A — Business & Enterprise Digitalization
**Tim:** HALO CLAUDE, TOLONG BUATKAN..
**Anggota Tim:** Farhan Gunarso, M. Ilham Pratama Aziz, Gian Gabriel Bagitu
**Perguruan Tinggi:** Universitas Teknokrat Indonesia
**Status proyek:** Siap dinilai (**Pure Demo Mode** — data simulasi lokal JSON + `localStorage`, di-hosting di Cloudflare Pages)

---

## 1. Ringkasan Proyek & Masalah yang Diselesaikan

**LAJUSTOK** adalah aplikasi manajemen inventori dan operasional untuk usaha ritel serta distributor UKM yang menyatukan pengelolaan persediaan, pembelian (PO), kasir (POS), pemantauan kedaluwarsa, dan laporan bisnis dalam satu antarmuka web.

Pelaku usaha ritel dan distributor bahan baku skala UKM umumnya menghadapi empat kendala:
1. Konversi satuan beli-jual yang beragam (`Dus`, `Box`, `Karung`, `Pack` ↔ satuan dasar).
2. Risiko kerugian akibat barang kedaluwarsa (*expired waste*).
3. *Overselling* ketika satu SKU dijual dalam beberapa satuan sekaligus.
4. Mutasi stok yang sulit diaudit karena pencatatan manual terpisah-pisah.

LAJUSTOK mengatasinya melalui:
- **Single Source of Truth berbasis batch** (tanpa field `stock` terpisah pada produk).
- **FEFO (*First Expired, First Out*)** otomatis (*split-batch*) dengan perhitungan HPP/COGS per batch.
- **Validasi anti-overselling akumulatif** lintas baris dan satuan di Kasir.
- **Kartu Stok permanen (*append-only immutable ledger*)** untuk melacak setiap mutasi.
- **BI Copilot** read-only lintas modul (`Analisis AI` opsional via Cloudflare Pages Function + fallback deterministik `Analisis lokal`).
- **Mode Demo tanpa login** dengan **Role Switcher** (`Pemilik`, `Kasir`, `Gudang`) untuk simulasi hak akses (RBAC).

---

## 2. Fitur Utama

| No. | Fitur | Peran | Keterangan |
| --- | --- | --- | --- |
| 1 | **Dashboard Operasional** | Pemilik / Kasir / Gudang | 4 KPI adaptif sesuai RBAC (Omzet Bersih, Laba Kotor HPP batch yang disembunyikan dari Kasir, SKU Perlu Restock, Nilai Risiko ≤ 30 hari), grafik Omzet vs Laba (`7`/`14`/`30` hari), Prioritas FEFO dengan penjelasan ramah awam, dan Aktivitas Terbaru. |
| 2 | **Katalog & Multi-Satuan** | Pemilik / Gudang *(Kasir read-only)* | Tabel sortable (desktop) ↔ kartu ringkas (mobile), pencarian & filter status, tambah/ubah/nonaktifkan SKU dengan validasi ketat, section **Satuan & konversi** sejajar lengkap dengan contoh (`1 Dus = 12 Pcs`), detail batch (`#1 Keluar dulu`, RBAC HPP), dan estimasi sisa hari stok. |
| 3 | **Stok Masuk (PO) & Draft PO A4** | Pemilik / Gudang | Penerimaan PO dengan konversi satuan otomatis, normalisasi tanggal `DD/MM/YYYY` ↔ `YYYY-MM-DD`, pembersihan error per field, validasi inline `Jumlah`, tabel riwayat responsif penuh (termasuk `1024×768`), serta **Draft PO per Supplier** (salin WA PO & cetak A4 multipage). |
| 4 | **Kasir / POS, Nota & Retur** | Pemilik / Kasir | Tombol `+` eksplisit `44×44px`, badge `Di keranjang: X`, pratinjau alokasi **FEFO split-batch** bernomor (`#1`, `#2`) dengan margin `%`, blokir overselling, **Nota `58mm` / `80mm` / `A4` (1 halaman)** + WhatsApp preview, serta **Riwayat & Retur** sebagian. |
| 5 | **Kartu Stok, Batch & Stock Opname** | Pemilik / Gudang | Immutable ledger (`PO_MASUK`, `JUAL_KELUAR`, `RETUR_MASUK`, `RETUR_RUSAK`, `OPNAME_KOREKSI`, `WRITE_OFF`), filter SKU/jenis/peran/tanggal, karantina & *write-off* batch kedaluwarsa, serta rekonsiliasi fisik **Stock Opname**. |
| 6 | **BI Copilot** | Semua Peran *(mengikuti RBAC)* | Asisten analisis read-only dengan **9 intent** (`business`, `inventory`, `supplier`, `expiry`, `sales`, `profit`, `recommendations`, `greeting`, `insufficient`), Numeric Grounding Guard, timeout fail-fast, serta badge sumber jujur (`Analisis AI` / `Analisis lokal`). |
| 7 | **Mode Demo & Backup Portabel** | Semua Pengguna | Panduan **Mode Demo** (`0/3` → `3/3`) yang memverifikasi transaksi split-batch FEFO, blokir overselling, dan retur/opname dari ledger aktual, **Reset Demo**, Ekspor CSV (BOM UTF-8 + anti formula injection), serta Backup/Restore JSON (`schemaVersion: 1`). |

---

## 3. Teknologi & Arsitektur

| Lapisan | Teknologi / Mekanisme | Status di Produksi |
| --- | --- | --- |
| Frontend UI | React 19, TypeScript (`strict`), Vite 6, Tailwind CSS v4, Lucide React, Manrope + Geist Mono | **Aktif** |
| Penyimpanan & Seed | Pure Demo Mode: JSON seed deterministik (`src/data/seedData.ts`) + `localStorage` (`lajustok_state_v1`) | **Aktif** |
| Autentikasi & RBAC | `AuthProvider` statis (`status: 'sandbox'`, tanpa login/registrasi) + `RoleContext` (simulasi `Pemilik` / `Kasir` / `Gudang`) | **Aktif (Simulasi Lokal)** |
| BI Copilot Hybrid | Cloudflare Pages Function (`functions/api/bi-copilot.ts`) dengan `GEMINI_API_KEY` server-side + fallback `Analisis lokal` (`src/services/biCopilotService.ts`) | **Opsional** *(AI eksternal bila key aktif; lokal selalu tersedia)* |
| Referensi Cloud/Database | `@supabase/supabase-js`, `src/services/supabaseClient.ts`, `supabase/verify_rls.sql` | **Tidak Aktif** *(hanya referensi arsitektur repositori)* |
| Hosting | Cloudflare Pages (`https://lajustok.pages.dev/`) | **Aktif** |

---

## 4. Cara Menjalankan Aplikasi Secara Lokal

Prasyarat: **Node.js ≥ 20** (workflow CI menggunakan **Node.js 20**).

```bash
# 1. Clone repository dan masuk ke direktori proyek
git clone https://github.com/farhangunarso-prog/lajustok.git
cd lajustok

# 2. Instal dependensi
npm ci

# 3. Jalankan server pengembangan lokal
npm run dev
```

Setelah server aktif, buka URL lokal yang ditampilkan Vite (biasanya `http://localhost:5173/`). Aplikasi langsung membuka Dashboard **tanpa login**. Klik tombol **Mode Demo** di header untuk mencoba alur utama (split-batch FEFO, blokir overselling, retur/opname, Draft PO A4, dan BI Copilot).

---

## 5. Cara Menguji Aplikasi

Jalankan perintah berikut secara berurutan dari root proyek:

```bash
# 1. Typecheck TypeScript (strict)
npm run typecheck

# 2. Unit & integration test (Vitest)
npm test

# 3. Production build (tsc build config + Vite)
npm run build

# 4. Instal browser Chromium untuk Playwright (cukup sekali)
npx playwright install chromium

# 5. End-to-End browser test terhadap build produksi
npm run test:e2e
```

Atau jalankan seluruh rangkaian verifikasi dalam satu perintah:

```bash
npm run verify
```

`npm run verify` menjalankan `tsc --noEmit && vitest run && npm run build && npm run test:e2e`.

### Cara Membaca Hasil Pengujian
- **Vitest (`npm test`):** periksa baris ringkasan `Test Files` dan `Tests` — seluruh berkas berstatus `✓` dan kode keluar `0` menandakan lulus.
- **Playwright (`npm run test:e2e`):** menguji 6 skenario pada 3 profil viewport (`desktop-1440`, `laptop-1280`, `mobile-390`). Laporan visual HTML otomatis tersedia dengan membuka `playwright-report/index.html` bila diperlukan.
- **GitHub Actions CI:** buka https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml → pilih run terbaru pada branch `main` → periksa status hijau pada langkah `Typecheck`, `Vitest`, `Build`, dan `Playwright E2E`, serta unduh artifact `playwright-report`.

---

## 6. Ringkasan Hasil Pengujian Aktual

Rincian lengkap setiap berkas dan skenario tersedia di [docs/TESTING-REPORT.md](./docs/TESTING-REPORT.md).

| Lapisan | Berkas | Jumlah Kasus Uji Aktual | CI GitHub Actions (Node.js 20) | Lokal (Node.js `v26.12.1`) |
| --- | --- | :---: | --- | --- |
| **TypeScript (`tsc --noEmit`)** | Seluruh proyek | Strict typecheck | **PASS** *(PR #17 & `5f61f18`)* | **0 error** |
| **Vitest (Unit & Integration)** | **15 berkas** | **340 tes** | **PASS** *(15 file, 340 tes)* | **331 lulus / 9 gagal**\* |
| **Production Build (`vite build`)** | Seluruh proyek | Bundle produksi | **PASS** *(PR #17 & `5f61f18`)* | **PASS** |
| **Playwright E2E (Chromium)** | **1 berkas** (`e2e/lajustok.spec.ts`) | **18 tes** (`6` skenario × `3` viewport) | **PASS** *(18/18 pada 3 viewport)* | *Tidak dijalankan ulang pada audit docs* |

- **GitHub Actions CI PR #17 (`fix/bi-copilot-rbac-supplier-ux`):** https://github.com/farhangunarso-prog/lajustok/actions/runs/51547964278 (Node.js 20 — TypeScript PASS, Vitest **15 test files / 340 tests PASS**, Production build PASS, Playwright **18/18 PASS** pada 3 viewport).
- **GitHub Actions CI `main` (pasca-merge PR #17, `5f61f18`):** https://github.com/farhangunarso-prog/lajustok/actions/runs/51548327804 (Node.js 20 — TypeScript PASS, Vitest **15 test files / 340 tests PASS**, Production build PASS, Playwright **18/18 PASS** pada 3 viewport).
- **Keterbatasan cakupan E2E:** Unit/integration test (Vitest) terpisah dari Playwright E2E. Belum seluruh interaksi BI Copilot terbaru — termasuk indikator *loading* asinkron dan tombol `Coba lagi` saat request proxy gagal — tercakup oleh pengujian E2E otomatis.
- \* **Catatan Lingkungan Lokal:** Node.js 20 tidak terpasang di mesin audit lokal (hanya Node.js `v26.12.1`). Sebanyak **14/15 berkas (331/331)** lulus secara lokal; hanya `src/utils/__tests__/storage.test.ts` (9 kasus) gagal akibat peringatan eksperimental Node.js 26 (`localStorage is not available because --localstorage-file was not provided`). Pada **CI GitHub Actions (Node.js 20)**, seluruh **15 berkas / 340 tes** berstatus **PASS**. Lihat detail di [docs/TESTING-REPORT.md](./docs/TESTING-REPORT.md).

---

## 7. Batasan Sistem & Transparansi Demo Mode

- **Data Simulasi Lokal:** 14 SKU bahan kafe & toko kue, 4 supplier, stok batch, dan 8 transaksi awal adalah **data simulasi/demo** yang tersimpan di `localStorage` browser (`lajustok_state_v1`). Gunakan **Reset Demo** kapan saja untuk mengembalikan kondisi awal.
- **Tanpa Backend & Autentikasi Aktif:** Tidak ada login produksi, sinkronisasi lintas perangkat, maupun database cloud aktif pada Pure Demo Mode ini.
- **Cakupan BI Copilot:** Hanya menganalisis data yang tercatat di LAJUSTOK. Biaya operasional (listrik, sewa, gaji), nama pelanggan terbesar, serta prediksi pasti di luar histori ditolak tanpa mengarang angka.
- **Ketergantungan AI Eksternal (Opsional):** Jika `GEMINI_API_KEY` tidak dikonfigurasi atau layanan upstream terganggu, BI Copilot otomatis menggunakan `Analisis lokal` (deterministik).
- **Skrip SQL Referensi:** Berkas `supabase/verify_rls.sql` dan dependensi `@supabase/supabase-js` disimpan sebagai referensi arsitektur opsional dan **belum dieksekusi** terhadap database produksi dalam Pure Demo Mode.

---

## 8. Tautan Karya & Dokumentasi

- **Live Production:** https://lajustok.pages.dev/
- **Repository GitHub:** https://github.com/farhangunarso-prog/lajustok
- **GitHub Actions CI:** https://github.com/farhangunarso-prog/lajustok/actions/workflows/ci.yml
- **Laporan & Panduan Pengujian:** [docs/TESTING-REPORT.md](./docs/TESTING-REPORT.md)
- **Arsitektur Sistem (Pure Demo Mode):** [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- **Panduan Penggunaan:** [docs/PANDUAN-PENGGUNAAN.md](./docs/PANDUAN-PENGGUNAAN.md)
- **Dokumen Submission (PDF 5 halaman):** [docs/LAJUSTOK-AXIS-2026.pdf](./docs/LAJUSTOK-AXIS-2026.pdf)
- **Dokumen Ringkasan (HTML / Markdown):** [docs/SUBMISSION-PDF.html](./docs/SUBMISSION-PDF.html) & [docs/SUBMISSION-SUMMARY.md](./docs/SUBMISSION-SUMMARY.md)
- **Video Demo (≤ 3 menit):** Dilampirkan pada formulir pengumpulan panitia *(tautan tidak tercantum di repository)*

---

## 9. Tim Pengembang & Atribusi

**Nama Tim:** `HALO CLAUDE, TOLONG BUATKAN..` *(Universitas Teknokrat Indonesia)*

- **Farhan Gunarso**
- **M. Ilham Pratama Aziz**
- **Gian Gabriel Bagitu**

**Lisensi & Atribusi:** Kode sumber LAJUSTOK dikembangkan untuk kompetisi AXIS 2026 (GALAKSI 2026). File `LICENSE` belum ditambahkan (menunggu keputusan lisensi tim). Pustaka open-source utama: `react`, `react-dom`, `tailwindcss`, `@tailwindcss/vite`, `vite` (**MIT**), `lucide-react` (**ISC**), `typescript` & `@playwright/test` (**Apache-2.0**), `vitest` & `jsdom` (**MIT**), `@supabase/supabase-js` (**MIT**, tidak aktif pada Pure Demo Mode). Tipografi lokal: **Manrope** & **Geist Mono**.
