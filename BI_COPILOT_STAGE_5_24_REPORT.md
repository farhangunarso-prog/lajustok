# BI Copilot Intelligence & Reliability Remediation Report (Stage 5.24)

- **Repository:** `C:\Users\ADVAN\Projects\lajustok`
- **Branch:** `feat/full-archive-sync`
- **Tanggal:** 23 Desember 2026
- **Status:** Perbaikan lokal selesai & lolos unit test, typecheck, dan production build. *(Belum di-commit, belum di-deploy ke Cloudflare Pages, sehingga verifikasi ulang live `502` di produksi menunggu Stage 5.25).*

---

## 1. Root Cause & Detail Perubahan

### A. HTTP 502 pada Gemini Proxy — [functions/api/bi-copilot.ts](file:///C:/Users/ADVAN/Projects/lajustok/functions/api/bi-copilot.ts)
- **Root cause:**
  1. `maxOutputTokens: 700` berisiko memotong respons JSON panjang (`MAX_TOKENS`) pada pertanyaan kompleks (`G11, G12, G15, G19`).
  2. `extractGeminiJson()` hanya membaca `parts[0]?.text`, tidak melewati *thinking parts* (`thought: true`), tidak mengekstrak blok `{ ... }` jika dikelilingi teks tambahan, dan tidak membedakan `MODEL_OUTPUT_TRUNCATED` / `EMPTY_MODEL_RESPONSE` / `INVALID_MODEL_RESPONSE`.
- **Perbaikan:**
  - Menaikkan `maxOutputTokens` secara proporsional dari `700` → **`1200`**.
  - Menggabungkan seluruh `parts` bertipe teks dengan mengabaikan `thought: true`.
  - Mendeteksi `finishReason === 'MAX_TOKENS'` secara eksplisit (`MODEL_OUTPUT_TRUNCATED`).
  - Memisahkan kode error aman tanpa membocorkan secret (`MODEL_OUTPUT_TRUNCATED`, `EMPTY_MODEL_RESPONSE`, `INVALID_MODEL_RESPONSE`).
  - Ekstraksi defensif objek JSON terluar `{ ... }` setelah membersihkan markdown code fences.

### B. Kelengkapan Structured Context — [src/services/biCopilotService.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/biCopilotService.ts)
- **Root cause:** `buildStructuredPromptContext()` belum menyertakan `paymentMix`, `slowProducts`, `overstockCount`, serta pemisahan `hppRatioPct` vs `grossProfitMarginPct`.
- **Perbaikan:**
  - Menambahkan `paymentMix` (`method`, `count`, `pct` — hanya saat `canViewFinancials` dan ada transaksi).
  - Menambahkan `slowProducts` (`sku`, `name`, `qtySold` — hingga 5 SKU).
  - Menambahkan `overstockCount`.
  - Menambahkan `hppRatioPct` (`COGS / Revenue * 100`) dan `grossProfitMarginPct` (`(Revenue - COGS) / Revenue * 100`) secara terpisah dan aman terhadap pembagian nol (`null` saat `revenue <= 0`).

### C. Numeric Grounding Guard — [src/services/biCopilotService.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/biCopilotService.ts)
- **Root cause:** `collectVerifiedNumbers()` belum memasukkan rasio turunan deterministik (`75,86%` pada `G5`) sehingga jawaban matematika benar ditolak sebagai angka tak terverifikasi.
- **Perbaikan:**
  - Memperluas `add()` agar menyimpan presisi hingga 2 desimal (`Math.round(n * 100) / 100`).
  - Menambahkan rasio turunan deterministik (dengan guard pembagi `> 0`):
    - **HPP Ratio:** `(totalCogsInPeriod / revenue) * 100` (`75,86%` pada baseline)
    - **Gross Profit Margin:** `((revenue - totalCogsInPeriod) / revenue) * 100` (`24,14%` pada baseline)
    - **Porsi Payment Mix & Tunai vs Nontunai** dari `transactionCount > 0`
  - **Guard tetap ketat:** angka fiktif seperti `88,50%` tetap ditolak dan otomatis fallback jujur ke `Local Analytics (Rule-Based)`.

---

## 2. Pengujian Regresi Baru
- **[src/services/__tests__/geminiProxy.test.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/__tests__/geminiProxy.test.ts) (`7/7 PASS`):**
  - Menambahkan test pembeda `MODEL_OUTPUT_TRUNCATED` (`MAX_TOKENS`), `EMPTY_MODEL_RESPONSE`, `INVALID_MODEL_RESPONSE`, serta parsing `markdown fenced JSON` dengan *thinking parts* (`thought: true`).
- **[src/services/__tests__/biCopilotService.test.ts](file:///C:/Users/ADVAN/Projects/lajustok/src/services/__tests__/biCopilotService.test.ts) (`9/9 PASS`):**
  - Memverifikasi `paymentMix` dan `slowProducts` ada pada `buildStructuredPromptContext`.
  - Memverifikasi `hppRatioPct !== grossProfitMarginPct` dan jumlah keduanya `100%`.
  - Memverifikasi guard menerima `75,86%`/`24,14%` dan menolak `88,50%`.
  - Memverifikasi *division by zero safety* pada state kosong (`hppRatioPct: null`, `paymentMix: undefined`).

---

## 3. Hasil Validasi
- **TypeScript (`tsc --noEmit -p tsconfig.json`):** **PASS (`0` error)**
- **Unit & Proxy Tests (`vitest run`):** **PASS (`2/2` files, `16/16` tests, `113ms`)**
- **Production Build (`npm run build`):** **PASS (`6.11s`)**
- **Junction sementara `node_modules`:** Sudah dilepas dengan aman.

---

## 4. Known Limitations & Rekomendasi Stage 5.25
- Perubahan Stage 5.24 masih **lokal** di branch `feat/full-archive-sync` (belum di-commit, belum di-deploy ke `https://lajustok.pages.dev`).
- Verifikasi langsung penurunan rate `HTTP 502` di produksi dan peningkatan skor `G1, G2, G5, G11, G12, G15, G19` hanya dapat dibuktikan setelah **commit, push, merge PR, dan redeploy Cloudflare Pages** pada Stage 5.25.
