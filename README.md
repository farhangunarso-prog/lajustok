# LajuStok — Sistem Inventori & Kasir Multi-Satuan FEFO

> AXIS 2026 | Frontend Development Competition | GALAKSI 2026

**Kategori:** A — Business & Enterprise Digitalization

**Tim:** [Isi Nama Tim]

**Perguruan Tinggi:** [Isi Nama Perguruan Tinggi]

**Status proyek:** Siap dinilai

---

## 1. Ringkasan Proyek

**LajuStok** adalah aplikasi web operasional *frontend-only* untuk distributor dan agen bahan baku kafe serta toko kue skala UKM di Indonesia. Pelaku usaha pada segmen ini menghadapi empat tantangan harian: konversi satuan beli-jual yang beragam (`Dus`, `Box`, `Karung`, `Pack` ↔ satuan dasar), risiko kerugian akibat bahan kedaluwarsa (*expired waste*), *overselling* ketika satu SKU dijual dalam beberapa satuan sekaligus, serta pencatatan mutasi stok yang tidak terlacak.

LajuStok menyelesaikan masalah tersebut dengan arsitektur **Single Source of Truth berbasis batch** (tanpa menyimpan field `stock` terpisah pada produk), alokasi **FEFO (*First Expired, First Out*) *split-batch* otomatis** lengkap dengan perhitungan HPP/COGS per batch, validasi **anti-overselling akumulatif lintas baris & satuan**, **Kartu Stok (*immutable ledger*)**, serta fitur pencegahan kerugian seperti **Draf PO 1-klik per supplier**, **Estimasi Sisa Hari Stok (`daysOfInventory`)**, **Saran Promo FEFO**, **Stock Opname**, **Cetak Nota & Draf PO**, dan **Ekspor CSV / Backup JSON portabel** tanpa ketergantungan server eksternal.

> **Disclaimer Data Demo:** Seluruh data awal (14 SKU bahan kafe & toko kue, 4 supplier beserta kontak/alamat, stok batch, dan riwayat transaksi 30 hari) adalah **data simulasi/demo** yang tersimpan lokal di `localStorage` browser dan dapat dikembalikan ke kondisi awal kapan saja melalui tombol **Reset Demo**.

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
| 6 | Simulasi Peran RBAC & Uji 60 Detik | Juri / Semua Peran | Switcher peran nyata (`Pemilik`, `Kasir`, `Gudang`) di desktop & mobile dengan Route Guard, Drawer **Uji 60 Detik** (`0/3` → `3/3` terdeteksi otomatis), ekspor CSV ber-BOM UTF-8 + sanitasi *CSV formula injection*, serta Backup/Restore JSON tervalidasi `schemaVersion: 1`. |

---

## 4. Teknologi yang Digunakan

- **Frontend:** React 19, TypeScript (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Vite 6, Tailwind CSS v4 (`@import "tailwindcss";` + `@theme`), Lucide React, grafik SVG native ringan.
- **Sumber data & penyimpanan:** JSON seed deterministik (`src/data/seedData.ts`, relatif terhadap tanggal referensi saat inisialisasi) + `localStorage` berversi (`lajustok_state_v1`, sesi uji juri di `lajustok_session_v1`) dengan pemulihan otomatis bila data korup.
- **Pengujian:** Vitest + jsdom (unit test logika bisnis, storage, dan ekspor) serta Playwright (E2E browser nyata pada viewport `1440x900`, `1280x720`, dan `390x844`).
- **Arsitektur teknis:** Lihat dokumen arsitektur, diagram Mermaid, *state machine*, ERD, dan matriks keterlacakan di [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).
- **Hosting:** [Isi nama layanan hosting, mis. Vercel / Netlify / Cloudflare Pages]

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
```

---

## 7. Pengujian Fungsional

| Skenario | Hasil yang diharapkan | Hasil aktual | Status |
| --- | --- | --- | --- |
| Buka menu utama & navigasi 5 modul | Seluruh halaman tampil tanpa error Console | 0 `console.error`, 0 `pageerror` di 3 viewport (Playwright E2E) | Lulus |
| Split-batch FEFO, overselling, retur & opname | Alokasi 2 batch akurat, overselling ditolak, ledger permanen | 84/84 unit test Vitest + E2E Playwright lulus & bertahan setelah reload | Lulus |
| RBAC multi-peran & Pratinjau Nota (`58mm`/`80mm`/`A4`) | Akses menu & data HPP terfilter peran, nota interaktif & lompat ke Kartu Stok | Terverifikasi otomatis di E2E Playwright lintas viewport (`1440px`, `1280px`, `390px`) | Lulus |
| Navigasi papan ketik & modal guard | Fokus terlihat, `Ctrl+K`/`Enter`/`Ctrl+Enter`/`Esc` berjalan aman | Terverifikasi otomatis di E2E desktop `1440x900` & `1280x720` | Lulus |
| Tampilan mobile (`390x844` & `320x568`) & cetak | Tidak ada horizontal overflow, bottom sheet aktif, target ≥ 44px, print bersih | Terverifikasi di E2E `mobile-390` + cek `320px` + `@media print` Nota & Draf PO | Lulus |

---

## 8. Tautan Karya

- **Website yang sudah di-deploy:** [https://isi-url-deployment-publik.example.com]
- **Repository source code:** [https://github.com/isi-username/isi-nama-repo]
- **Video demo (maksimal 3 menit):** [https://isi-url-video-unlisted-atau-publik.example.com]
- **Dokumen ringkasan PDF (3 sampai 5 halaman):** [Isi nama file / tautan dokumen PDF]

Pastikan seluruh tautan dapat diakses oleh dewan juri dalam mode Incognito/Private tanpa login selama periode penjurian.

---

## 9. Akun Demonstrasi untuk Juri

LajuStok **tidak memerlukan login** — seluruh fitur, data contoh realistis, dan Panduan Uji 60 Detik langsung siap digunakan saat aplikasi dibuka di browser (termasuk mode Incognito).

---

## 10. Tim Pengembang

- [Isi Nama Anggota 1 — Peran]
- [Isi Nama Anggota 2 — Peran]
- [Isi Nama Anggota 3 — Peran (opsional)]
- [Isi Nama Anggota 4 — Peran (opsional)]

*(Jangan mencantumkan NIM, nomor telepon, atau data identitas pribadi sensitif pada repository publik.)*

---

## 11. Lisensi dan Atribusi

Kode sumber aplikasi LajuStok dikembangkan untuk kompetisi AXIS 2026 (GALAKSI 2026). Seluruh pustaka open-source yang digunakan:

| Paket | Kategori | Versi | Lisensi |
| --- | --- | --- | --- |
| `react` | Runtime | `19.3.1` | MIT |
| `react-dom` | Runtime | `19.3.1` | MIT |
| `lucide-react` | Runtime (Ikon) | `0.511.0` | ISC |
| `framer-motion` | Runtime (Animasi 60fps) | `15.0.3` | MIT |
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
