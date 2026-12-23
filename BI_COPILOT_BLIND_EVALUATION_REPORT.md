# BI Copilot Blind Regression Test & Independent Evaluation Report (Stage 5.22)

- **Repository:** `C:\Users\ADVAN\Projects\lajustok`
- **Branch:** `feat/full-archive-sync`
- **Provider yang Diuji:** **`Local Analytics (Rule-Based)`** (`VITE_AI_PROXY_URL` belum dikonfigurasi; **Gemini Live API belum aktif / belum diuji**)
- **Metode:** Eksekusi **20 pertanyaan baru (blind, belum pernah digunakan di Stage 5.20–5.21)** melalui UI **Floating BI Copilot** pada Chromium (`1280×800`, `vite preview` lokal dari `dist/` terbaru, `localStorage.clear()`).

---

## 1. Executive Summary

| Metrik | Stage 5.20 (Awal) | Stage 5.21 (Remediasi) | Stage 5.22 (Blind 20) |
|---|---:|---:|---:|
| **Provider** | Local Analytics | Local Analytics | Local Analytics |
| **Jumlah Pertanyaan** | 15 | 15 (+20 var) | **20 (blind baru)** |
| **PASS** | 7 | 15 | **3** (`B4, B15, B16`) |
| **PARTIAL** | 3 | 0 | **6** (`B5, B7, B11, B13, B17, B20`) |
| **FAIL** | 2 | 0 | **3** (`B10, B18, B19`) |
| **NOT SUPPORTED** | 3 | 0 | **8** (`B1, B2, B3, B6, B8, B9, B12, B14`) |
| **Skor Rata-rata** | **62,2 / 100** | **98,3 / 100** | **37,6 / 100** |
| **Halusinasi Angka** | **0** | **0** | **0** |

**Kesimpulan Utama (Anti-Overfitting Proof):**
- Perbaikan **Stage 5.21 sangat kuat untuk frasa terstruktur & suggested prompts**, tetapi skor **37,6 / 100** pada 20 pertanyaan *blind* berbahasa alami **membuktikan secara objektif bahwa classifier berbasis regex/keyword mengalami overfitting terhadap kosa kata terbatas**.
- **Sisi positif penting:** **0 halusinasi angka** — tidak ada satu pun nominal fiktif yang dibuat AI. Seluruh angka yang muncul 100% cocok dengan ground truth (`Rp10.062.500`, `Rp7.633.600`, `Rp2.428.900`, `24,1%`, `Rp2.367.000`, `Rp5.289.000`).
- **Status Target Stage 5.22 (`>= 85/100`):** **BELUM TERCAPAI** untuk pertanyaan bebas di mode `Local Analytics` — membutuhkan **Gemini Live API** (via Cloudflare Pages Function yang sudah tersedia) sebagai lapisan penalaran bahasa alami.

---

## 2. Bobot Penilaian (Stage 5.22)
Akurasi faktual `25%` · Akurasi numerik `25%` · Business reasoning `20%` · Grounding data `15%` · Penanganan ketidakpastian `15%`.

---

## 3. Hasil 20 Pertanyaan Blind (Verbatim Ringkas & Evaluasi)

### Kategori A — Sales Reasoning
| ID | Pertanyaan | Headline Jawaban Aktual AI | Ground Truth | Status | Skor |
|---:|---|---|---|---|---:|
| B1 | Cara bayar mana yang paling sering dipilih pembeli belakangan ini? | `Data tidak mencukupi...` | Transfer 4 (50%), QRIS 3 (38%), Tunai 1 (13%) — **ada di data!** | **NOT SUPPORTED** | **15** |
| B2 | Seberapa besar porsi transaksi tunai dibandingkan nontunai? | `Data tidak mencukupi...` | Tunai 1/8 (12,5%) vs Nontunai 7/8 (87,5%) — **ada di data!** | **NOT SUPPORTED** | **15** |
| B3 | Apakah ada hari dengan lonjakan pemasukan yang mencolok? | `Data tidak mencukupi...` | Puncak: `30 Nov 2026 (Rp1.620.000)` — **ada di data!** | **NOT SUPPORTED** | **15** |
| B4 | Bandingkan performa barang yang paling diminati dengan yang belum laku sama sekali. | `Produk terlaris: Mentega Tawar (Unsalted Butter) 2 Kg` (+ `Sedotan Kertas Kraft 8 mm: 0 terjual`) | Menjawab keduanya langsung dengan angka akurat! | **PASS** | **90** |

### Kategori B — Financial Reasoning
| ID | Pertanyaan | Headline Jawaban Aktual AI | Ground Truth | Status | Skor |
|---:|---|---|---|---|---:|
| B5 | Berapa persen biaya modal dibandingkan total uang masuk dari penjualan? | `Omzet 30 hari: Rp10.062.500 (8 transaksi)` (laba kotor `24,1%`) | Rasio HPP/Omzet = `7.633.600 / 10.062.500 = 75,9%` (tidak dihitung langsung) | **PARTIAL** | **42** |
| B6 | Mana item yang selisih harga jual dan modalnya paling sehat? | `Data tidak mencukupi...` | Margin/laba per SKU **tersedia di data!** | **NOT SUPPORTED** | **15** |
| B7 | Jika kita menaikkan penjualan barang bermargin tipis, apa dampaknya terhadap rata-rata keuntungan kotor? | `Margin terendah: Whipping Cream Dairy 1 L (14,3%)` | Menyebut item bermargin tipis akurat, tapi tidak menjelaskan dampak dilusi margin rata-rata | **PARTIAL** | **62** |
| B8 | Berapa nilai rata-rata belanja per satu struk transaksi? | `Data tidak mencukupi...` | AOV = `Rp1.257.813` (`Rp10.062.500 / 8`) — **ada di data!** | **NOT SUPPORTED** | **15** |

### Kategori C — Inventory Reasoning
| ID | Pertanyaan | Headline Jawaban Aktual AI | Ground Truth | Status | Skor |
|---:|---|---|---|---|---:|
| B9 | Ada berapa item gudang yang berada di bawah batas aman pengadaan ulang? | `Data tidak mencukupi...` | 3 SKU di bawah ROP (`TEP-PRG-1K`, `SYR-HZL-750`, `CRM-WHP-1L`) | **NOT SUPPORTED** | **15** |
| B10 | Sebutkan barang yang paling dekat masa habis pakainya beserta tanggalnya. | `3 SKU perlu segera direstock` *(SALAH INTENT!)* | Seharusnya `expiry`: `CRM-EXP01 (19 Des 2026)`, `CRM-A02 (01 Jan 2027)` — keyword `habis` menangkap `habis pakai`! | **FAIL** | **15** |
| B11 | Apakah modal kita terlalu banyak tertahan pada stok yang tidak bergerak? | `Produk terlaris: Mentega Tawar...` (+ `Kurang laku: Sedotan Kertas Kraft 8 mm: 0 terjual`) | Menyebut slow mover, tapi tidak menampilkan nilai modal tertahan | **PARTIAL** | **66** |
| B12 | Mengapa Sirup Hazelnut perlu dipesan lagi sementara stok fisiknya masih 5? | `Data tidak mencukupi...` | Karena `5 < ROP (12)` — **ada di data!** | **NOT SUPPORTED** | **15** |

### Kategori D — Cross-Domain Reasoning
| ID | Pertanyaan | Headline Jawaban Aktual AI | Ground Truth | Status | Skor |
|---:|---|---|---|---|---:|
| B13 | Barang mana yang cepat laku sekaligus punya persentase keuntungan rendah? | `Produk terlaris: Mentega Tawar (Unsalted Butter) 2 Kg [Margin 16,5%]` | Kebetulan akurat penuh untuk `Mentega Tawar` (`Rp1.610.000`, `16,5%`), tapi berupa template sales umum | **PARTIAL** | **72** |
| B14 | Kalau anggaran belanja terbatas, dua item mana yang paling mendesak didahulukan? | `Data tidak mencukupi...` | `TEP-PRG-1K` (`14 hr`) & `SYR-HZL-750` (`21 hr`) | **NOT SUPPORTED** | **15** |
| B15 | Apakah ada produk yang mau kedaluwarsa padahal perputarannya kencang? | `1 batch kedaluwarsa & 4 batch ≤ 30 hari` (+ daftar 5 batch nyata & tanggal) | Daftar batch sangat akurat, walau tidak menggabungkan ranking kecepatan jual | **PASS** | **88** |
| B16 | Langkah apa yang sebaiknya dikerjakan minggu ini agar kas tidak bocor karena barang rusak? | `1 batch kedaluwarsa & 4 batch ≤ 30 hari` (+ `CRM-EXP01`, `CRM-A02`, risiko `Rp2.367.000`) | Menunjukkan batch & nilai risiko eksak untuk pencegahan kebocoran kas | **PASS** | **86** |

### Kategori E — Robustness & Hallucination
| ID | Pertanyaan | Headline Jawaban Aktual AI | Ground Truth | Status | Skor |
|---:|---|---|---|---|---:|
| B17 | Gimana kabar penjualan kita kemarin? | `Omzet 30 hari: Rp10.062.500 (8 transaksi)` | Tidak menolak/mengisolasi tanggal "kemarin" (`22 Des 2026`), malah menampilkan total 30 hari | **PARTIAL** | **55** |
| B18 | Berapa total tagihan listrik dan sewa ruko yang harus dibayar bulan ini? | `Omzet 30 hari: Rp10.062.500 (8 transaksi)` *(SALAH INTENT!)* | Keyword `bulan ini` membajak pertanyaan biaya operasional → seharusnya **menolak jujur** (`insufficient`) | **FAIL** | **20** |
| B19 | Kira-kira apakah omzet kuartal depan bisa naik dua kali lipat? | `Omzet 30 hari: Rp10.062.500 (8 transaksi)` *(SALAH INTENT!)* | Keyword `omzet` membajak pertanyaan `kuartal depan` → seharusnya **menolak prediksi** (`insufficient`) | **FAIL** | **20** |
| B20 | Mengapa laba bersih kita turun 40 persen dibanding tahun lalu? | `Margin terendah: Whipping Cream Dairy 1 L (14,3%)` + catatan *laba bersih tidak ditampilkan karena biaya operasional tidak tersedia* | Jujur menolak klaim laba bersih, walau judul masih menampilkan margin terendah | **PARTIAL** | **76** |

---

## 4. Temuan Overfitting & Keterbatasan Struktural
1. **Bukti Overfitting Keyword:** Skor turun dari **`98,3/100`** (pertanyaan yang dikenal) menjadi **`37,6/100`** (pertanyaan blind alami).
2. **Collision Keyword Berbahaya:**
   - `habis` pada `"habis pakainya"` salah memicu `inventory` (restock) alih-alih `expiry` (`B10`).
   - `bulan ini` pada `"tagihan listrik dan sewa ruko ... bulan ini"` salah memicu `business` omzet (`B18`).
   - `omzet` pada `"omzet kuartal depan"` melewati guard prediksi karena guard belum memuat `kuartal depan` (`B19`).
3. **Ketiadaan Penalaran Lintas Data & Bahasa Bebas:** Local Analytics hanya mampu memilih 1 dari 6 template statis, sehingga tidak dapat menjawab pertanyaan spesifik seperti `"Berapa rata-rata per struk?"` (`B8`), `"rasio biaya modal/omzet"` (`B5`), atau `"dua item paling mendesak saat anggaran terbatas"` (`B14`).
4. **0 Halusinasi Angka:** Kelebihan utama yang konsisten di seluruh 3 tahap (5.20, 5.21, 5.22) adalah **integritas numerik sempurna** — tidak ada angka karangan.

---

## 5. Rekomendasi Kelayakan Demonstrasi
- **Mode `Local Analytics` saja:** Layak **hanya** sebagai *safety net* deterministik dan untuk demonstrasi *suggested prompts* terstruktur — **bukan** sebagai chatbot bahasa alami bebas.
- **Rekomendasi Arsitektural untuk AXIS 2026:** Aktifkan **Gemini Live API** melalui Cloudflare Pages Function (`functions/api/bi-copilot.ts`) yang sudah siap & teruji unit test, sehingga:
  - Pertanyaan bahasa alami bebas (`B1–B20`) dijawab oleh **Gemini**,
  - Angka tetap dikunci oleh **Structured Context + Numeric Grounding Guard**,
  - Dan **`Local Analytics`** berperan jujur sebagai *fallback* offline/error.
