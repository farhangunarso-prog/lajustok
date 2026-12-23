# DESAIN.md — LAJUSTOK Design System & UX Architecture

> **Single Source of Truth** untuk seluruh keputusan visual, tipografi, komponen, responsivitas, aksesibilitas (WCAG 2.2 AA), dan motion design pada aplikasi **LAJUSTOK**.
> Seluruh implementasi antarmuka wajib mematuhi spesifikasi pada dokumen ini.

---

## 1. Identitas Proyek

- **Nama Aplikasi:** LAJUSTOK
- **Subjudul:** Manajemen Bisnis, Inventori FEFO & POS Enterprise
- **Kompetisi:** AXIS 2026 — Frontend Development Competition
- **Kategori:** Category A — Business & Enterprise Digitalization
- **Arah Visual:** Modern Enterprise — **Midnight Indigo & Tangerine**
- **Referensi Visual:** Referensi tata letak LAJUSTOK (sidebar vertikal Midnight Indigo `#211D49`, aksen aktif Tangerine `#F47B35`, workspace terang `#F7F7FB`, permukaan kartu `#FFFFFF`, KPI semantik, grafik tren & komposisi persediaan, aksi cepat, tabel transaksi, dan daftar stok kritis) serta karakter navigasi & transisi yang halus, responsif, dan terarah (JENJARA-inspired motion discipline).

---

## 2. Ringkasan Produk

LAJUSTOK adalah sistem operasional bisnis dan manajemen persediaan terintegrasi untuk UKM dan distributor (studi kasus: distributor bahan baku kafe, minuman, dan bakery). Aplikasi ini bukan sekadar dashboard analitik statis, melainkan sistem kerja nyata yang mencakup:

1. **Dashboard Operasional** — Pemantauan omzet, laba kotor berbasis HPP batch, nilai persediaan, kesehatan stok, tren harian, komposisi persediaan per kategori, aksi cepat, transaksi terbaru, serta prioritas tindakan FEFO dan restock.
2. **Katalog Produk & Multi-Satuan** — Manajemen SKU, konversi satuan dasar & sekunder (mis. `Pcs` ↔ `Dus`, `Pack` ↔ `Box`), harga eceran/grosir, batas reorder point (ROP), target stok, estimasi *Days of Inventory (DOI)*, status aktif/nonaktif, serta rincian batch FEFO.
3. **Transaksi Penjualan (Kasir / POS FEFO)** — Pencarian cepat + simulasi scan barcode, pintasan keyboard (`F2`, `Ctrl+K`, `Enter`, `Ctrl+Enter`), pratinjau alokasi **FEFO split-batch** secara real-time, proteksi **anti-overselling** akumulatif, perhitungan kembalian tunai, peringatan margin negatif, cetak nota interaktif (`58mm`, `80mm`, `A4`), kirim WhatsApp, serta alur **Riwayat & Retur** (layak jual / rusak).
4. **Transaksi Pembelian (Stok Masuk / PO & Pemasok)** — Pencatatan penerimaan barang per supplier, konversi satuan beli otomatis ke satuan dasar, input HPP batch dan tanggal kedaluwarsa, pengelolaan pemasok baru, serta **Draf PO Otomatis per Supplier** (siap cetak & salin WhatsApp).
5. **Persediaan & Audit (Kartu Stok, Batch & Stock Opname)** — *Immutable Stock Ledger* dengan jejak peran aktor (`Pemilik`, `Kasir`, `Gudang`), daftar batch aktif/karantina kedaluwarsa dengan alur *Write-Off*, serta rekonsiliasi **Stock Opname** fisik wajib alasan.
6. **Kontrol Akses Multi-Peran & Persistensi** — Simulasi RBAC (`Pemilik`, `Kasir`, `Gudang`), autentikasi produksi Supabase Auth + RLS (*Row Level Security*) dengan *fallback* otomatis ke Mode Sandbox Lokal (`localStorage`), ekspor CSV (UTF-8 BOM + sanitasi formula), backup/pulihkan JSON tervalidasi, diagnostik integritas ledger, dan **Panduan Uji Juri 60 Detik**.

> **Catatan Keterbatasan Aktual Repository:** Model data aktual tidak memiliki modul CRUD entitas *Pelanggan* tersendiri (nama pelanggan tercatat per transaksi penjualan), sehingga navigasi tidak menampilkan halaman kosong palsu "Pelanggan"; informasi pelanggan disajikan langsung pada tabel Transaksi Terbaru, Riwayat & Retur, dan Nota Transaksi.

---

## 3. Keselarasan Kategori A — AXIS 2026

| Pilar Kategori A | Penerapan di LAJUSTOK |
|---|---|
| Digitalisasi proses bisnis | Seluruh alur pembelian, penjualan, retur, opname, dan write-off tercatat digital dalam satu alur atomik. |
| Operasional komersial | POS multi-satuan, dual-tier harga (eceran/grosir), diskon transaksi, simulasi clearance FEFO, nota 58mm/80mm/A4. |
| Pencatatan transaksi terintegrasi | Checkout & PO langsung memutasi saldo batch, memperbarui metrik dashboard, dan menulis ke *immutable ledger*. |
| Manajemen persediaan UKM | FEFO otomatis, karantina batch kedaluwarsa, ROP & saran order otomatis per supplier, anti-overselling. |

---

## 4. Filosofi Desain

- **Operational Clarity First:** Setiap layar mendukung penyelesaian tugas bisnis secepat mungkin tanpa dekorasi yang menghalangi pemindaian data.
- **Calm Authority:** Kontras kuat antara navigasi gelap **Midnight Indigo** (jangkar orientasi yang stabil) dan area kerja terang **Soft Ivory-Lilac** (`#F7F7FB`) dengan kartu putih bersih (`#FFFFFF`) mengurangi kelelahan mata pada pemakaian harian.
- **Semantic Precision:** Warna membawa makna status operasional (positif, informasi, peringatan, kritis), bukan sekadar pemanis.
- **Tactile & Purposeful Motion:** Animasi memperkuat orientasi spasial, perubahan angka metrik, dan umpan balik interaksi tanpa memperlambat alur kerja harian.

---

## 5. Arah Visual — Midnight Indigo & Tangerine

- **Sidebar:** Midnight Indigo (`#211D49`) dengan area terdalam `#171432`, ikon tipis presisi (`lucide-react`), dan penanda aktif **Tangerine** hangat. Di sudut bawah sidebar terdapat aksen gradien lembut Midnight Indigo → Tangerine sebagai identitas visual yang tenang.
- **Workspace:** Latar `#F7F7FB` dengan kartu `#FFFFFF`, batas halus `#E8E7F0`, dan bayangan berlapis super lembut (`0 1px 2px rgba(23, 20, 50, 0.04), 0 8px 24px -12px rgba(33, 29, 73, 0.08)`).
- **Tanpa Klise Template AI:** Tidak ada glassmorphism berlebihan, tidak ada gradient penuh pada semua kartu, tidak ada neon glow menyilaukan, tidak ada dekorasi tanpa fungsi.

---

## 6. Prinsip Desain

1. **Hierarki Informasi Jelas:** Satu elemen fokus utama per area; judul, angka utama, konteks, dan aksi dibedakan jelas oleh ukuran, bobot, dan kontras.
2. **Konsistensi Lintas Modul:** Tabel, filter, formulir, badge status, modal, dan tombol memakai primitif komponen tunggal di seluruh halaman.
3. **Tabular Numerals Wajib:** Semua nominal Rupiah, kuantitas stok, kode batch, dan tanggal menggunakan `font-variant-numeric: tabular-nums`.
4. **Status Tidak Hanya Warna:** Setiap status selalu memuat teks eksplisit (dan ikon bila membantu) agar aman bagi pengguna buta warna dan pembaca layar.
5. **Kontrol Nyata:** Tidak ada tombol palsu, tautan mati, atau halaman placeholder.

---

## 7. Sistem Token Warna (`@theme` Tailwind v4)

### 7.1 Token Inti

| Token CSS | Hex | Peran & Kontras WCAG 2.2 AA |
|---|---|---|
| `--color-sidebar` | `#211D49` | Latar sidebar utama (teks `#FFFFFF` = 16.0:1 AAA) |
| `--color-sidebar-deep` | `#171432` | Area sidebar terdalam, header drawer, tooltip gelap |
| `--color-accent` | `#F47B35` | Aksen aktif Tangerine, garis grafik penjualan, ikon sorotan |
| `--color-accent-accessible` | `#C85012` | Latar CTA utama & pil aktif teks putih (`#FFFFFF` = 4.65:1 AA) |
| `--color-accent-hover` | `#B3440D` | Hover CTA utama (`#FFFFFF` = 5.55:1 AA) |
| `--color-canvas` | `#F7F7FB` | Latar utama halaman workspace |
| `--color-surface` | `#FFFFFF` | Permukaan kartu, tabel, modal, formulir |
| `--color-surface-subtle` | `#F3F2F8` | Header tabel, latar input sekunder, chip netral |
| `--color-ink` | `#202033` | Teks utama (di `#FFFFFF` = 15.8:1 AAA; di `#F7F7FB` = 14.9:1 AAA) |
| `--color-ink-secondary` | `#73738A` | Teks sekunder pada kartu putih (`#FFFFFF` = 4.63:1 AA) |
| `--color-ink-muted` | `#5B5B73` | Teks sekunder pada latar `#F7F7FB` (`5.9:1` AA) |
| `--color-border` | `#E8E7F0` | Garis pembatas kartu, tabel, dan sekat |
| `--color-border-strong` | `#D1CFE0` | Garis batas kontrol input formulir (`>= 3:1` UI non-text) |
| `--color-lavender` | `#A78BFA` | Visualisasi data, kategori sekunder, aksen pembelian |
| `--color-lavender-ink` | `#5B21B6` | Teks badge lavender pada permukaan `#F3EEFF` (8.1:1 AAA) |
| `--color-sky` | `#60A5FA` | Informasi, nilai persediaan, alur pembelian |
| `--color-sky-ink` | `#1D4ED8` | Teks badge biru pada permukaan `#ECF4FF` (6.5:1 AA+) |
| `--color-mint` | `#65B99A` | Kondisi sehat, stok aman, margin positif |
| `--color-mint-ink` | `#136B4E` | Teks badge hijau pada permukaan `#E9F7F1` (6.1:1 AA+) |
| `--color-danger` | `#DC6262` | Stok kritis, karantina kedaluwarsa, error, aksi destruktif |
| `--color-danger-ink` | `#B91C1C` | Teks badge/error merah pada permukaan `#FEF0F0` (6.2:1 AA+) |

### 7.2 Aturan Pemakaian Warna

- Merah (`#DC6262` / `#B91C1C`) hanya untuk stok habis/kritis, batch kedaluwarsa, validasi error, dan konfirmasi destruktif.
- Tangerine (`#F47B35` / `#C85012`) dipakai sebagai aksen penuntun utama: menu aktif sidebar, tombol aksi primer, dan garis tren penjualan.
- Permukaan kartu tetap putih `#FFFFFF`; tint lembut (`<= 8%` opasitas) hanya dipakai pada ikon badge, aksi cepat, atau aksen sudut lembut kartu KPI.

---

## 8. Sistem Tipografi

- **Font Stack:** `"Plus Jakarta Sans", "Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` (tetap *zero external render-blocking font dependency*; memanfaatkan font sistem berkualitas dengan `font-feature-settings: "cv02", "cv03", "cv04", "cv11"` bila tersedia dan `font-variant-numeric: tabular-nums` global).
- **Skala Tipografi:**
  - **Display Greeting:** `1.375rem`–`1.625rem` (`22–26px`), `font-bold`, `tracking-[-0.025em]`, `leading-tight`.
  - **Page Title (`<h1>`):** `1.0625rem`–`1.1875rem` (`17–19px`), `font-bold`, `tracking-[-0.02em]`.
  - **Section Heading (`<h2>`):** `0.9375rem`–`1rem` (`15–16px`), `font-semibold`, `tracking-[-0.015em]`.
  - **KPI Primary Value:** `1.375rem`–`1.625rem` (`22–26px`), `font-bold`, `tabular-nums`, `leading-none`.
  - **Body / Table Cell:** `0.875rem` (`14px`), `leading-snug` (`1.45`).
  - **Caption / Meta:** `0.75rem` (`12px`), `leading-normal`, kontras minimal `4.5:1`.
  - **Input Mobile (`< 640px`):** `1rem` (`16px`) untuk mencegah *auto-zoom* iOS Safari.

---

## 9. Sistem Spasi

Berbasis skala kelipatan `4px`:

- `4px` (`gap-1`) — jarak ikon dan label mikro.
- `8px` (`gap-2`) — jarak antar chip, badge, dan tombol ringkas.
- `12px` (`gap-3`) — jarak antar elemen dalam formulir atau baris kartu.
- `16px` (`p-4`, `gap-4`) — padding standar kartu mobile/tablet & jarak grid utama.
- `20px` (`p-5`, `gap-5`) — padding standar kartu desktop & jarak antar seksi.
- `24px` (`px-6`) — padding horizontal kontainer utama desktop.

---

## 10. Layout Grid

- **App Shell Desktop (`>= 768px`):** CSS Grid 2 kolom: `16rem` (`256px`) sidebar terbuka atau `4.75rem` (`76px`) sidebar ciut, ditambah `minmax(0, 1fr)` workspace utama. `minmax(0, 1fr)` wajib diterapkan untuk mencegah overflow tabel/grafik.
- **Dashboard KPI Row:** `grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4`.
- **Dashboard Analytics Row:** `grid-cols-1 lg:grid-cols-12 gap-5` — Tren Penjualan & Laba (`lg:col-span-6`), Komposisi Persediaan (`lg:col-span-3` / `xl:col-span-3`), Aksi Cepat (`lg:col-span-3` / `xl:col-span-3`), dengan responsif menumpuk rapi pada tablet/mobile.
- **Dashboard Operational Row:** `grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-5`.
- **Kasir (POS):** `flex flex-col lg:flex-row lg:items-start gap-5` — katalog fleksibel `min-w-0 flex-1` + panel keranjang sticky `w-[350px] xl:w-[390px]`.
- **Stok Masuk (PO):** `grid grid-cols-1 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] gap-6`.

---

## 11. Breakpoints Responsif

| Kelas | Rentang Lebar | Perilaku Shell |
|---|---|---|
| Mobile Compact / Small / Standard / Large | `320px – 767px` | Sidebar desktop disembunyikan; topbar ringkas + tombol buka **Mobile Drawer** + bottom bar navigasi 5 modul (`height >= 44px`). |
| Tablet Portrait & Landscape | `768px – 1279px` | Sidebar tampil dalam mode **collapsed icon-rail** (`76px`) secara default, dapat dilebarkan manual ke `256px` atau dibuka penuh. |
| Laptop & Desktop | `1280px – 1920px+` | Sidebar penuh `256px` tetap terbuka stabil, dapat diciutkan manual oleh pengguna. |

---

## 12. Spesifikasi Sidebar

- **Warna:** Latar `#211D49`, pemisah internal `rgba(255,255,255,0.08)`, area header/footer bawah `#171432`.
- **Brand Header:** Ikon kubus bertumpuk LAJUSTOK bergradien amber-tangerine, judul **LAJUSTOK**, subjudul *Manajemen Bisnis & Persediaan*, serta tombol toggle collapse (`PanelLeftClose` / `PanelLeftOpen`).
- **Struktur Navigasi (`aria-label="Navigasi utama"`):**
  - `Dashboard` — halaman ringkasan operasional.
  - `Katalog Produk` — katalog SKU & multi-satuan.
  - **Transaksi** (submenu *expand/collapse* dengan transisi `grid-template-rows` halus):
    - `Kasir` (tab Penjualan)
    - `Riwayat & Retur` (tab Riwayat Kasir)
    - `Stok Masuk` (Pembelian / PO & Pemasok)
  - **Persediaan** (submenu *expand/collapse*):
    - `Kartu Stok` (Ledger mutasi permanen)
    - `Batch & Kedaluwarsa` (tab Batch & Write-Off)
    - `Stock Opname` (tab Rekonsiliasi Opname)
    - `Stok Kritis` (Katalog terfilter di bawah ROP)
  - `Laporan Eksekutif` (khusus Pemilik — membuka Executive Summary siap cetak PDF).
- **Footer Sidebar:** Tombol `Pengaturan` dan indikator status sinkronisasi (`Online · Supabase RLS` atau `Mode Sandbox Lokal`).
- **Active State:** Pil membulat (`rounded-xl`) berlatar aksen Tangerine terakses (`#C85012` → `#E06520`), indikator tepi kiri cerah `#FFB07C`, teks putih tebal, dan transisi warna + posisi halus (`180ms`).
- **RBAC:** Menu yang tidak diizinkan oleh peran aktif (`Kasir` / `Gudang`) tidak dirender pada DOM.

---

## 13. Spesifikasi Navbar / Top Header

- **Sticky Bar (`header.no-print`):** Tinggi stabil (`min-h-[64px]`), latar `rgba(247, 247, 251, 0.92)` dengan `backdrop-blur-md`, garis bawah `1px solid #E8E7F0`, `z-30`.
- **Kiri:** Tombol buka Drawer Mobile (`< md`), penanda breadcrumb ringkas + judul halaman `<h1>` aktif.
- **Tengah (Desktop `>= lg`):** Tombol/bilah pencarian cepat (`Cari produk, SKU, atau menu…` + `Ctrl K`) yang membuka **Command Quick-Jump** (non-interfering saat di halaman Kasir agar pintasan POS tetap milik Kasir).
- **Kanan:**
  - Tombol notifikasi lonceng dengan titik/angka indikator stok kritis & batch hampir kedaluwarsa (membuka **Notification Panel** interaktif).
  - Tombol `Panduan Uji 60 Detik` dengan indikator progres nyata (`X/3`).
  - Tombol CTA primer `Buka Kasir` (ketika tidak di Kasir dan peran mengizinkan).
  - Menu **Profil & Peran** (avatar inisial + nama peran + status koneksi + popover ganti peran demo & Login Cloud).

---

## 14. Spesifikasi Dashboard

1. **Greeting & Health Banner:** Tanggal referensi, sapaan peran aktif, status `FEFO Aktif`, dua ring progres (`Stok Aman`, `Masa Simpan > 30 hr`), dan tombol `Ringkasan Eksekutif`.
2. **KPI Grid (4 Kartu):** Total Penjualan / Omzet (Tangerine), Laba Kotor / Status Kunci RBAC (Lavender), Nilai Persediaan (Sky Blue), Total Produk & Stok Kritis (Mint). Semua angka utama memakai animasi `CountUpNumber`.
3. **Baris Analitik & Aksi Cepat:**
   - **Tren Penjualan & Laba Kotor:** Grafik area/garis interaktif SVG dengan pemilih rentang `7 / 14 / 30 Hari`, animasi draw-in halus, tooltip detail harian, plus 3 mini-metrik (Margin Kotor, Rata-rata Transaksi, Transaksi & Metode Dominan) dan Top 3 SKU kontributor.
   - **Komposisi Persediaan:** Donut chart SVG interaktif dihitung langsung dari nilai stok batch per kategori produk, menampilkan total nilai di tengah dan persentase per kategori.
   - **Aksi Cepat:** Grid 2×2 ubin ber-tint lembut (`Tambah Produk`, `Buat Penjualan`, `Buat Pembelian`, `Buat Draf PO`).
4. **Baris Operasional Bawah:**
   - **Transaksi & Aktivitas Terbaru:** Tab terpadu antara daftar transaksi penjualan & pembelian terbaru serta 6 entri terakhir *Immutable Ledger*.
   - **Stok Perlu Perhatian:** Tab `Hampir Kedaluwarsa` (lengkap dengan `Jual di Kasir`, `Simulasi Promo`, dan kotak karantina batch kedaluwarsa) dan `Stok Menipis` (estimasi *DOI* + saran order).

---

## 15. Spesifikasi Layout Halaman Modul

Setiap modul di luar Dashboard mengikuti kerangka seragam:

- **Top Action & Flow Strip:** Ringkasan konteks/langkah alur (bila relevan), pencarian, filter, dan 1 aksi primer Tangerine.
- **Filter Chips:** Pill filter membulat (`rounded-full`) dengan status `aria-pressed`, warna aktif Midnight Indigo `#211D49` berteks putih agar kontras tinggi dan tidak bersaing dengan CTA primer Tangerine.
- **Content Workspace:** Kartu putih `#FFFFFF` berbatas `#E8E7F0` dengan padding terukur dan jarak vertikal `gap-4` / `gap-5`.

---

## 16. Spesifikasi Tabel (`ResponsiveTable`)

- **Desktop (`>= 768px`):** Pembungkus `rounded-2xl border border-[#E8E7F0] bg-white`, header sticky `bg-[#F4F3F9]` dengan teks `#5B5B73` (`font-semibold text-xs`), baris hover `bg-[#F8F7FC]`, pembatas `divide-[#EFEFF6]`, angka rata kanan `tabular-nums`.
- **Sorting:** Header kolom sortable menampilkan ikon arah urut dan `aria-sort`.
- **Mobile (`< 768px`):** Otomatis bertransformasi menjadi daftar kartu terstruktur (`<dl>` label kiri, nilai kanan) dengan grup tombol aksi di bawah agar bebas scroll horizontal terpaksa.

---

## 17. Spesifikasi Formulir

- **Input (`.field-input`):** Tinggi minimal `44px` (`min-h-11`), latar `#FFFFFF`, border `1px solid #D1CFE0`, teks `#202033`, placeholder `#73738A`, radius `12px` (`rounded-xl`).
- **Focus State:** Border `#211D49` + ring lembut `0 0 0 3px rgba(244, 123, 53, 0.22)` (atau `#F47B35` border + ring konsisten).
- **Error State:** `aria-invalid="true"`, border `#DC6262`, ring merah lembut, pesan error inline di bawah field dengan ikon `TriangleAlert` di dalam `aria-live="polite"`.
- **Label & Required:** Label eksplisit terikat `htmlFor`, penanda `(wajib)` jelas, tanpa mengandalkan placeholder sebagai pengganti label.

---

## 18. Spesifikasi Modal & Drawer

- Menggunakan elemen HTML5 native `<dialog>` dengan `showModal()` (memberikan focus trap, tombol `Escape`, dan backdrop inert bawaan browser).
- **Safe Light-Dismiss:** Klik backdrop hanya menutup dialog jika `pointerdown` juga dimulai pada backdrop (tidak tertutup saat pengguna menyeret seleksi teks keluar modal).
- **Visual:** Permukaan `#FFFFFF`, border `#E8E7F0`, backdrop `rgba(23, 20, 50, 0.48)` dengan blur ringan `4px`, header bersih dengan tombol tutup `44×44px`, footer berlatar `#F7F7FB`.
- **Varian:** `center` (modal standar), `drawer` (panel kanan penuh untuk Rincian Batch & Panduan Uji 60 Detik), `sheet` (bottom sheet mobile untuk Keranjang Kasir), serta `MobileNavDrawer` (panel kiri Midnight Indigo).

---

## 19. Spesifikasi Tombol (`Button`)

| Varian | Tampilan | Penggunaan |
|---|---|---|
| `primary` | Latar `#C85012` → `#DE611E` (Tangerine AA), teks putih, shadow hangat tipis | CTA utama (maks. 1–2 per layar): Bayar, Simpan, Tambah SKU, Buka Kasir |
| `secondary` | Latar `#FFFFFF`, border `#D8D6E6`, teks `#202033`, hover `#F4F3F9` | Aksi sekunder: Draf PO, Ekspor, Rincian, Batal |
| `danger` | Latar `#C83232`, teks putih, hover `#B02525` | Aksi destruktif: Write-Off, Reset Demo, Nonaktifkan |
| `ghost` | Transparan, teks `#5B5B73`, hover `#F3F2F8` teks `#202033` | Aksi ringan inline: Hapus baris, Simulasi Promo |

- Semua tombol interaktif menerapkan `active:scale-[0.97]` (`transition: transform, background-color, border-color, box-shadow 150ms`) dan `touch-action: manipulation`.
- Target sentuh minimum pada mobile: `44×44px` (`min-h-11`).

---

## 20. Spesifikasi Ikon

- Menggunakan paket `lucide-react` yang sudah terpasang (`strokeWidth` default `2`, ukuran konsisten `size-4` di tombol/inline, `size-5` di navigasi/header).
- Semua ikon dekoratif diberi `aria-hidden="true"`. Tombol ikon tanpa teks wajib memiliki `aria-label`.

---

## 21. Spesifikasi Grafik

- **Zero External Chart Bloat:** Dibangun menggunakan SVG semantik murni + React memoized calculation untuk performa tinggi, ukuran bundle minimal, dan kontrol penuh aksesibilitas.
- **Tren Penjualan & Laba Kotor:** Dual smooth cubic curve + area fill lembut (Tangerine `#F47B35` untuk Omzet, Lavender/Indigo `#7C5DFA` untuk Laba Kotor), sumbu Y bulat terukur, hover crosshair + tooltip detail harian, serta `<figcaption>` & `aria-label` sebagai alternatif tekstual lengkap.
- **Komposisi Persediaan:** Donut SVG dengan *stroke-dasharray/offset* teranimasi, ringkasan tengah, legenda kategori dengan persentase eksak, dan dukungan interaksi hover/fokus.

---

## 22. Semantik Warna Status (`Badge`)

| Tone | Permukaan | Teks | Border | Makna |
|---|---|---|---|---|
| `success` | `#E9F7F1` | `#136B4E` | `#B8E5D3` | Aman, aktif, PO masuk, terverifikasi, stok sehat |
| `brand` | `#F3EEFF` | `#5B21B6` | `#DDD6FE` | Penjualan, split-batch FEFO, peran Pemilik, highlight fitur |
| `info` | `#ECF4FF` | `#1D4ED8` | `#BFDBFE` | Pembelian, informasi sistem, mode sinkron |
| `warning` | `#FFF3EB` | `#B54708` | `#FED7AA` | Stok menipis, hampir kedaluwarsa `<= 30` hari, koreksi opname |
| `danger` | `#FEF0F0` | `#B91C1C` | `#FBCACA` | Stok habis, kedaluwarsa/karantina, write-off, error validasi |
| `neutral` | `#F2F1F7` | `#4E4E65` | `#DFDDE9` | Nonaktif, habis terpakai, selisih 0 |

---

## 23. Persyaratan Aksesibilitas (WCAG 2.2 AA)

- **Kontras:** Minimal `4.5:1` untuk teks normal, `3:1` untuk teks besar & komponen UI.
- **Keyboard:** Seluruh navigasi, tab (APG arrow keys), modal, drawer, popover, dan pencarian Kasir dapat dioperasikan penuh dengan keyboard.
- **Focus Management:** `:focus-visible` ring kontras jelas (`2px solid #C85012`, `offset 2px`), skip-link *"Lewati ke konten utama"*, pengembalian fokus otomatis saat modal/drawer ditutup, tanpa *keyboard trap*.
- **Screen Reader:** Landmark semantik (`<aside>`, `<header>`, `<main>`, `<nav>`), hierarki heading logis (`h1` → `h2` → `h3`), live region terpisah (`polite` & `assertive`) pada Toast, `aria-controls` hanya pada tab aktif, `caption` pada seluruh tabel, dan ringkasan tekstual pada seluruh grafik.
- **Touch & Reduced Motion:** Target sentuh `>= 44×44px` pada mobile, serta penghormatan penuh pada `prefers-reduced-motion: reduce`.

---

## 24. Sistem Motion & Animasi (JENJARA-Inspired)

- **Arsitektur:** CSS-first transitions & keyframes + WAAPI/rAF selektif (`CountUpNumber`), **tanpa menambah library animasi eksternal** (0 KB overhead, hardware-accelerated pada `transform` dan `opacity`).
- **Kurva Easing Standar:**
  - `--ease-enter`: `cubic-bezier(0.22, 1, 0.36, 1)` (masuk halus & responsif)
  - `--ease-move`: `cubic-bezier(0.25, 1, 0.5, 1)` (perpindahan panel/drawer/sidebar)
  - `--ease-drawer`: `cubic-bezier(0.32, 0.72, 0, 1)` (slide drawer natural)
  - `--ease-press`: `cubic-bezier(0.25, 0.46, 0.45, 0.94)` (feedback tekan tombol)
- **Katalog Durasi & Primitif (`src/components/ui/MotionPrimitives.tsx`):**
  1. `PageTransition` — transisi masuk halaman (`opacity` 0→1 + `translateY(6px→0)`, `220ms`, `--ease-enter`) tanpa blank screen & tanpa menggeser layout global.
  2. `StaggerContainer` & `StaggerItem` — kemunculan bertahap komponen dashboard (`45ms` stagger, maksimal total `< 240ms`, tidak memblokir klik/interaksi).
  3. **Navigation Indicator & Accordion:** transisi indikator menu aktif sidebar (`180ms`), rotasi chevron submenu (`200ms`), dan expand/collapse submenu mulus berbasis `grid-template-rows` (`220ms`).
  4. `CountUpNumber` — animasi angka KPI dari 0/nilai awal ke nilai aktual (`650ms` cubic ease-out, berjalan 1 kali saat mount & beranimasi halus saat data berubah, langsung nilai final saat *reduced motion*).
  5. **Chart Animations:** Animasi *line draw* (`stroke-dashoffset`, `650ms`), *area fade* (`450ms`), dan *donut sweep* (`650ms`).
  6. **Modal, Drawer, Popover, Toast:** `dialog-in` (`scale(0.96) translateY(8px)` → `1`, `210ms`), `drawer-in-right` / `drawer-in-left` (`240ms`), `sheet-in` (`250ms`), `popover-in` (`160ms`), `toast-in` (`200ms`).
  7. **Hover & Press:** Hover elevation lembut hanya pada perangkat `@media (hover: hover) and (pointer: fine)` agar tidak menempel pada layar sentuh.
- **Reduced Motion:** Pada `@media (prefers-reduced-motion: reduce)`, seluruh translasi spasial dan animasi dekoratif dinonaktifkan sementara feedback warna/opasitas dan seluruh fungsi tetap berjalan utuh.

---

## 25. Perilaku Desktop (`1280px – 1920px`)

- Sidebar kiri tetap terbuka (`256px`), dapat diciutkan ke `76px` tanpa merusak grid.
- Header memuat breadcrumb/judul, quick search (`Ctrl K`), notifikasi, panduan uji, CTA Kasir, dan profil akun.
- Dashboard menampilkan 4 KPI sejajar, 3 blok analitik + aksi cepat dalam satu baris, dan 2 panel operasional sejajar di bawahnya.
- Tabel desktop menampilkan sticky header, kolom angka rata kanan, dan aksi cepat tanpa overflow horizontal.

---

## 26. Perilaku Tablet (`768px – 1024px`)

- Sidebar otomatis memulai pada mode *collapsed rail* (`76px`) sehingga area workspace tetap lega (`>= 690px`), dan bisa dilebarkan kapan saja.
- KPI tampil 2 kolom; grafik tren dan komposisi persediaan menyesuaikan lebar secara proporsional tanpa saling tumpang tindih.
- Panel keranjang Kasir berubah menjadi *Bottom Sheet* pada `< 1024px` agar katalog produk tetap luas.

---

## 27. Perilaku Mobile (`320px – 430px`)

- Sidebar desktop disembunyikan; digantikan oleh tombol hamburger yang membuka **Mobile Navigation Drawer** (Midnight Indigo, slide-in kiri, backdrop fade, `Escape` untuk menutup) serta **Bottom Navigation Bar** 5 tombol utama (`height >= 44px`).
- Header mobile ringkas tanpa elemen bertabrakan pada lebar `320px`.
- KPI tampil 1 kolom penuh; tabel beralih ke tampilan kartu mobile (`<dl>`); formulir dan modal tetap berada di dalam viewport dengan padding aman; tidak ada elemen fixed-width yang menyebabkan horizontal overflow.

---

## 28. Empty, Loading, dan Error States

- **EmptyState:** Ikon dalam wadah lembut berlatar `#F3EEFF`, judul jelas `#202033`, deskripsi aksi terarah `#5B5B73`, dan tombol pemulihan (mis. *Reset pencarian & filter*).
- **LoadingState (`PageSkeleton`):** Shimmer terang lembut (`#ECEBF4` → `#F7F7FB`) berdimensi sama dengan konten asli (CLS = 0) dengan `aria-busy="true"` dan status sr-only.
- **ErrorState (`ErrorBoundary` & Validasi Inline):** Pesan spesifik mengenai apa yang salah dan langkah pemulihan (Muat Ulang / Reset Demo / perbaiki field), tidak menyalahkan pengguna dan tidak ambigu.

---

## 29. Konsistensi Komponen

Seluruh halaman wajib menggunakan primitif terpusat di `src/components/ui/`:
`Button`, `Badge`, `Card`, `Modal`, `Drawer`, `BottomSheet`, `ConfirmDialog`, `Tabs`, `TabPanel`, `ResponsiveTable`, `TextField`, `IntegerField`, `SelectField`, `TextAreaField`, `CheckboxField`, `EmptyState`, `PageSkeleton`, `ToastProvider`, `Kbd`, dan `MotionPrimitives` (`PageTransition`, `StaggerContainer`, `StaggerItem`, `SurfaceCard`, `CountUpNumber`, `ProgressRing`, `LivePulseBadge`, `AnimatedCheck`).

---

## 30. Aturan Do & Don't

| Do | Don't |
|---|---|
| Gunakan token CSS dari `src/index.css` secara konsisten. | Jangan mencampur warna dark-slate lama (`#0B0E17`, `#131726`) di halaman workspace. |
| Pertahankan seluruh business logic FEFO, HPP, RBAC, dan ledger. | Jangan memindahkan kalkulasi stok/HPP ke UI atau mengganti data nyata dengan dummy. |
| Pastikan kontras teks >= 4.5:1 termasuk di tombol Tangerine & badge. | Jangan menaruh teks putih kecil di atas oranye terlalu muda tanpa verifikasi kontras. |
| Terapkan `min-w-0` pada child flex/grid yang memuat tabel atau teks panjang. | Jangan menutupi overflow rusak dengan `overflow: hidden` sembarangan. |
| Hormati `prefers-reduced-motion` dan pakai `transform`/`opacity`. | Jangan memakai `transition: all` atau menganimasikan `width`/`height` secara kasar. |

---

## 31. Visual QA Checklist

- [ ] Seluruh halaman mengikuti palet Midnight Indigo (`#211D49`) + Tangerine (`#F47B35`/`#C85012`) + Workspace `#F7F7FB` + Surface `#FFFFFF`.
- [ ] Tidak ada sisa permukaan/teks dark-theme lama (`text-white` di atas latar putih atau kartu `#131726` tertinggal).
- [ ] Nota cetak (`ReceiptModal`, `DraftPOModal`, `ExecutiveSummaryModal`) tetap berlatar putih dengan kontras hitam tajam pada `@media print`.
- [ ] Grafik tren dan donut proporsional, label tidak bertabrakan, angka memakai `tabular-nums`.
- [ ] Seluruh modal, drawer, dan popover memiliki kontras teks, jarak, dan batas yang rapi.

---

## 32. Responsive QA Checklist

- [ ] Diuji tanpa horizontal overflow (`scrollWidth <= innerWidth`) pada `1920×1080`, `1440×900`, `1366×768`, `1280×720`, `1024×768`, `768×1024`, `430×932`, `390×844`, `360×800`, dan `320×740`.
- [ ] Target sentuh tombol navigasi mobile & aksi utama `>= 44px`.
- [ ] Mobile Navigation Drawer dan Bottom Sheet Keranjang tidak menutupi atau memotong kontrol penting.
- [ ] Tabel berubah rapi menjadi kartu mobile pada `< 768px`.

---

## 33. Motion QA Checklist

- [ ] Transisi masuk halaman (`PageTransition`) halus tanpa flicker atau double animation.
- [ ] Submenu sidebar (`Transaksi`, `Persediaan`) expand/collapse halus dengan rotasi chevron sinkron.
- [ ] Active indicator sidebar dan tab berpindah jelas tanpa layout jump.
- [ ] `CountUpNumber` bergerak mulus ke angka final akurat tanpa re-trigger saat scroll.
- [ ] Grafik tren & donut memiliki animasi masuk halus dan tooltip tetap responsif.
- [ ] Modal, Drawer, Dropdown, dan Toast masuk/keluar sinkron dengan backdrop.
- [ ] Saat `prefers-reduced-motion: reduce` aktif, seluruh fungsi bekerja instan tanpa gerakan berlebih.
