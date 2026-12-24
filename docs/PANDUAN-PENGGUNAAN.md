# Panduan Penggunaan Aplikasi — LAJUSTOK

Panduan ini menjelaskan cara menggunakan aplikasi **LAJUSTOK** (`https://lajustok.pages.dev/`) untuk operasional harian usaha ritel dan distributor UKM. Untuk panduan penggunaan template repository panitia AXIS 2026, lihat [docs/PANDUAN-REPOSITORY-AXIS.md](./PANDUAN-REPOSITORY-AXIS.md).

---

## 1. Membuka Aplikasi & Pure Demo Mode

1. Buka **https://lajustok.pages.dev/** (atau `http://localhost:5173/` saat dijalankan lokal dengan `npm run dev`).
2. Aplikasi langsung membuka **Dashboard Operasional** tanpa halaman login atau registrasi.
3. Seluruh data demo (`14 SKU`, `4 supplier`, batch aktif, dan riwayat transaksi awal) tersimpan secara lokal di browser (`localStorage`, key `lajustok_state_v1`).

---

## 2. Mengganti Peran (Role Switcher)

Di area navigasi/header, gunakan **Role Switcher** untuk mencoba tiga simulasi peran:
- **Pemilik:** akses penuh seluruh modul, nilai persediaan, HPP/margin, Backup/Restore, Reset Demo, dan BI Copilot finansial.
- **Kasir:** fokus pada **Kasir & Penjualan** dan **Riwayat & Retur**; akses `Stok Masuk (PO)`, `Kartu Stok`, `Batch & Kedaluwarsa`, `Stock Opname`, serta nominal HPP/laba kotor dikunci.
- **Gudang:** fokus pada **Katalog & Multi-Satuan**, **Stok Masuk (PO)**, **Kartu Stok**, **Batch & Kedaluwarsa**, dan **Stock Opname**; akses Kasir dan grafik finansial dikunci.

> Catatan: Role Switcher adalah simulasi frontend untuk keperluan demo, **bukan** autentikasi produksi atau keamanan backend.

---

## 3. Menggunakan Mode Demo

1. Klik tombol **Mode Demo** pada header aplikasi.
2. Drawer akan menampilkan 3 skenario inti dengan progres **`0/3` → `3/3`** yang terdeteksi otomatis dari buku besar (*ledger*) aktual:
   - Transaksi **split-batch FEFO**.
   - Validasi **blokir overselling**.
   - Pencatatan **retur atau Stock Opname**.
3. Tekan `Escape` atau tombol **Tutup** untuk menutup drawer.

---

## 4. Memahami Dashboard Operasional

- **4 KPI Adaptif:** Omzet Bersih, Laba Kotor (khusus Pemilik), SKU Perlu Restock, dan Nilai Risiko ≤ 30 hari.
- **Grafik Omzet vs Laba:** pilih rentang `7`, `14`, atau `30` hari.
- **Prioritas FEFO:** menampilkan batch yang paling cepat kedaluwarsa beserta sisa hari dan penjelasan ramah awam.
- **Aktivitas Terbaru & Stok Perhatian:** ringkasan cepat mutasi terakhir dan SKU di bawah *reorder point* (ROP).

---

## 5. Mengelola Katalog Produk & Multi-Satuan

1. Buka menu **Katalog & Multi-Satuan**.
2. Gunakan kolom pencarian dan filter status untuk menemukan produk.
3. Klik tambah SKU baru (atau ubah SKU yang ada):
   - Lengkapi SKU, nama, kategori, supplier, harga eceran/grosir, ROP, dan stok target.
   - Atur **Satuan & konversi** (contoh: `1 Dus = 12 Pcs`) agar stok beli dan jual otomatis dihitung dalam satuan dasar.
4. Klik detail/rincian batch untuk melihat urutan **`#1 Keluar dulu`** berdasarkan FEFO.

---

## 6. Menerima Stok Masuk (PO) & Draft PO

1. Buka menu **Stok Masuk (Pembelian / PO)**.
2. Pilih produk, jumlah beli, satuan beli, harga beli, kode batch, dan tanggal kedaluwarsa (`YYYY-MM-DD` atau `DD/MM/YYYY`), lalu simpan untuk menambah batch aktif dan mencatat mutasi `PO_MASUK`.
3. Untuk perencanaan pembelian ulang, buka **Draft PO** (produk di bawah ROP dikelompokkan otomatis per supplier). Kamu dapat menyalin format **WhatsApp PO** atau mencetak PDF **A4 multipage**. Draft PO tidak mengubah stok sampai barang diterima lewat Stok Masuk.

---

## 7. Menggunakan Kasir / POS, FEFO & Mencetak Nota

1. Buka menu **Kasir & Penjualan**.
2. Cari produk, lalu klik tombol **`+`** (`44×44px`) untuk menambahkan produk ke keranjang.
3. Atur jumlah dan satuan pembelian (`Pcs`, `Dus`, dll.) serta tier harga.
   - Sistem otomatis menghitung **alokasi FEFO split-batch** (`#1`, `#2`) beserta margin `%` (khusus Pemilik).
   - Apabila total kuantitas lintas baris/satuan melebihi stok layak jual, validasi **anti-overselling** akan menolak checkout.
4. Pilih metode pembayaran, lalu selesaikan checkout.
5. Setelah transaksi berhasil, buka modal **Nota** untuk memilih format cetak **`58mm`**, **`80mm`**, atau **`A4`** (1 halaman) maupun pratinjau pesan **WhatsApp**.

---

## 8. Melakukan Retur Penjualan

1. Pada **Kasir & Penjualan**, buka tab **Riwayat & Retur**.
2. Pilih transaksi yang ingin diretur.
3. Masukkan kuantitas retur sebagian/penuh dan pilih kondisi:
   - **Layak jual (`RETUR_MASUK`):** stok dikembalikan ke batch asal.
   - **Rusak (`RETUR_RUSAK`):** dicatat pada audit log tanpa menambah stok layak jual.

---

## 9. Kartu Stok, Batch & Kedaluwarsa, serta Stock Opname

Buka menu **Kartu Stok & Batch** (tersedia 3 tab; pada mobile `360×800` seluruh label terbungkus 2 baris agar mudah dibaca):
1. **Riwayat Mutasi:** seluruh pergerakan stok permanen (*append-only ledger*: `PO_MASUK`, `JUAL_KELUAR`, `RETUR_MASUK`, `RETUR_RUSAK`, `OPNAME_KOREKSI`, `WRITE_OFF`) dengan filter SKU, jenis, peran, dan tanggal.
2. **Stok Rusak / Kedaluwarsa:** daftar batch aktif/karantina dan aksi **write-off** beralasan untuk mengeluarkan barang rusak/kedaluwarsa dari stok layak jual.
3. **Stock Opname:** cocokkan stok fisik gudang terhadap catatan sistem; selisih selain `0` wajib disertai alasan untuk jejak audit.

---

## 10. Menggunakan BI Copilot

1. Klik tombol bulat **BI Copilot** di pojok bawah layar untuk membuka drawer asisten read-only.
2. Ajukan pertanyaan bisnis, stok rendah, risiko kedaluwarsa, prioritas supplier, atau rekomendasi operasional.
3. Jawaban mengikuti hak akses peran aktif (RBAC): peran **Kasir** dan **Gudang** tidak menerima nominal HPP/laba kotor/estimasi biaya PO.
4. Badge sumber menampilkan jujur apakah jawaban berasal dari **`Analisis lokal`** (selalu aktif) atau **`Analisis AI`** (opsional bila proxy Gemini dikonfigurasi).

---

## 11. Backup, Restore & Reset Demo

1. Buka **Pengaturan** melalui ikon/menu pengaturan.
2. **Ekspor CSV:** unduh data tabel (format UTF-8 BOM, aman dari *CSV formula injection*).
3. **Backup JSON:** unduh snapshot tervalidasi (`schemaVersion: 1`).
4. **Restore JSON:** pulihkan file backup valid. Sistem otomatis memvalidasi skema & integritas ledger, serta menormalkan `referenceDate` ke tanggal hari ini tanpa mengubah stok atau transaksi lama.
5. **Reset Demo:** mengembalikan aplikasi ke dataset awal deterministik (`14 SKU`, `4 supplier`).
