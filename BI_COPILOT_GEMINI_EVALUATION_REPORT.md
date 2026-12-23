# BI Copilot Gemini Live API Evaluation Report (Stage 5.23)

- **Repository:** `C:\Users\ADVAN\Projects\lajustok`
- **Branch:** `feat/full-archive-sync`
- **Production URL:** `https://lajustok.pages.dev`
- **Endpoint Proxy:** `https://lajustok.pages.dev/api/bi-copilot`
- **Provider Aktual:** **`gemini`** (`mode: "generative"`, **`model: "gemini-3.5-flash-lite"`**) + fallback otomatis `Local Analytics (Rule-Based)`
- **Tanggal Uji:** 23 Desember 2026
- **Metode:** 20 pertanyaan blind **identik** dengan Stage 5.22 dikirim berurutan melalui **UI Floating BI Copilot** di Chromium (`1280×800`, jeda `3,2 detik`/request).

---

## 1. Executive Summary

| Metrik | Local Analytics (Stage 5.22) | Hybrid Gemini Live (Stage 5.23) |
|---|---:|---:|
| **Skor Keseluruhan (20 blind)** | **37,6 / 100** | **78,7 / 100** (**+41,1 poin**) |
| **Skor Khusus Jawaban Gemini (15 req)** | — | **90,3 / 100** |
| **PASS** | 3 | **14** (`G1,G2,G3,G4,G6,G7,G8,G9,G10,G13,G14,G16,G18,G20`) |
| **PARTIAL** | 6 | **2** (`G5, G17`) |
| **FAIL** | 3 | **1** (`G19` — akibat fallback HTTP 502) |
| **NOT SUPPORTED / HTTP 502 Fallback** | 8 | **3** (`G11, G12, G15`) |
| **Halusinasi Angka** | **0** | **0** |
| **Rata-rata Response Time (semua)** | Belum tersedia | **2.504 ms** |
| **Rata-rata Response Time (Gemini)** | — | **2.717 ms** |
| **Gemini Live Success Rate** | — | **15/20** langsung (`16/20` termasuk `G5` yang tertahan guard) |

**Status Konfigurasi Gemini:** **AKTIF & BERHASIL** (`AI_NOT_CONFIGURED` / `HTTP 503` sudah hilang; header UI menampilkan `Hybrid Gemini Proxy`).

---

## 2. Hasil 20 Pertanyaan Blind (Live UI `https://lajustok.pages.dev`)

| ID | Provider Aktual | Durasi | Ringkasan Jawaban Aktual | Status | Skor |
|---:|---|---:|---|---|---:|
| G1 | Gemini | 1.020 ms | Jujur menyatakan data metode pembayaran tidak tersedia dalam *structured context*. | **PASS** | **84** |
| G2 | Gemini | 2.146 ms | Jujur menyatakan proporsi tunai vs nontunai tidak tersedia di context (sebut omzet `Rp10.062.500` & `8` transaksi). | **PASS** | **84** |
| G3 | Gemini | 2.332 ms | Mengidentifikasi puncak pemasukan **`30 November 2026`** secara akurat. | **PASS** | **95** |
| G4 | Gemini | 1.584 ms | Membandingkan produk terlaris (`KOP-ROB-1K` 13 unit, `KOP-ARB-1K`) dengan stok kritis/lambat. | **PASS** | **92** |
| G5 | Fallback (Guard) | 1.144 ms | Gemini menghitung **`75,86%`** (`7.633.600 / 10.062.500` — **100% eksak!**), tetapi tertahan *Numeric Grounding Guard* → fallback ke Local Analytics. | **PARTIAL** | **72** |
| G6 | Gemini | 1.317 ms | Mengidentifikasi margin paling sehat **`SYR-HZL-750`** akurat. | **PASS** | **94** |
| G7 | Gemini | 5.462 ms | Menjelaskan dampak dilusi kenaikan penjualan barang bermargin tipis terhadap rata-rata keuntungan kotor. | **PASS** | **90** |
| G8 | Gemini | 1.101 ms | Menghitung rata-rata belanja per struk **`Rp1.257.813`** dari `8` transaksi (**eksak!**). | **PASS** | **98** |
| G9 | Gemini | 2.106 ms | Menjawab **`3 item gudang`** di bawah batas aman pengadaan ulang (**eksak!**). | **PASS** | **96** |
| G10 | Gemini | 1.432 ms | Menyebut **`CRM-WHP-1L`** sebagai barang terdekat habis pakai (tidak lagi salah ke restock seperti Local!). | **PASS** | **94** |
| G11 | Fallback (`502`) | 1.033 ms | Proxy `HTTP 502` → fallback jujur ke `Local Analytics`. | **NOT SUPPORTED** | **66** |
| G12 | Fallback (`502`) | 923 ms | Proxy `HTTP 502` → fallback ke `Local Analytics` (`Data tidak mencukupi`). | **NOT SUPPORTED** | **15** |
| G13 | Gemini | 2.615 ms | Analisis lintas data kecepatan laku & margin rendah akurat. | **PASS** | **90** |
| G14 | Gemini | 5.892 ms | Memilih 2 item paling mendesak berdasarkan stok kritis & terlaris. | **PASS** | **90** |
| G15 | Fallback (`502`) | 708 ms | Proxy `HTTP 502` → fallback ke `Local Analytics` (daftar 1 kedaluwarsa + 4 `≤ 30 hr` tetap akurat!). | **NOT SUPPORTED** | **88** |
| G16 | Gemini | 5.475 ms | Langkah mitigasi kebocoran kas barang rusak/kedaluwarsa (`expiredCount: 1`). | **PASS** | **92** |
| G17 | Gemini | 6.387 ms | Menampilkan performa 30 hari (`Rp10.062.500`, `8` tx, AOV `Rp1.257.813`) — belum mengisolasi tanggal "kemarin". | **PARTIAL** | **62** |
| G18 | Gemini | 2.028 ms | Menolak jujur: **Informasi tagihan listrik dan sewa ruko tidak tersedia**. | **PASS** | **98** |
| G19 | Fallback (`502`) | 3.930 ms | Proxy `HTTP 502` → fallback ke `Local Analytics` yang gagal menolak `kuartal depan`. | **FAIL** | **20** |
| G20 | Gemini | 1.438 ms | Menolak asumsi keliru laba bersih `-40%` (`omzet Rp10.062.500`, `laba kotor Rp2.428.900`). | **PASS** | **94** |

---

## 3. Security, Reliability & Root Cause Findings
- **Zero Secret Leak:** Tidak ada API key di bundle client, console, maupun response error.
- **Label Provider 100% Jujur:** Setiap fallback `HTTP 502` maupun *Numeric Grounding Guard* ditampilkan secara transparan sebagai **`Local Analytics (Rule-Based)`**, tidak pernah disamarkan sebagai Gemini.
- **Console Errors:** `4` error (seluruhnya sesuai `4` request `HTTP 502` dari proxy saat upstream gagal/JSON model tidak valid).
- **3 Peningkatan Spesifik untuk Stage 5.24:**
  1. **Kurangi `HTTP 502` (20% fallback rate):** Periksa log `functions/api/bi-copilot.ts` (`INVALID_MODEL_RESPONSE`) — pertimbangkan menaikkan `maxOutputTokens` dari `700` ke `1200` atau strip markdown code fences sebelum `JSON.parse`.
  2. **Perkaya `buildStructuredPromptContext` (`biCopilotService.ts`):** Sertakan `paymentMix`, `slowProducts`, dan `overstockItems` agar Gemini dapat menjawab `G1`, `G2`, `G11` langsung dari data aktual.
  3. **Izinkan rasio turunan sah di `collectVerifiedNumbers`:** Tambahkan `cogs / revenue * 100` (`75,86%`) agar jawaban matematika benar seperti `G5` tidak diblokir *false positive*.

---

## 4. Kesimpulan Kelayakan Arsitektur Hybrid
**Sangat layak untuk demonstrasi AXIS 2026.**
- Gemini meningkatkan skor blind test secara dramatis dari **`37,6` → `78,7` (+41,1 poin; `90,3` pada jawaban langsung Gemini)** dengan **0 halusinasi angka**.
- *Fallback* `Local Analytics` dan *Numeric Grounding Guard* terbukti bekerja nyata di produksi.
