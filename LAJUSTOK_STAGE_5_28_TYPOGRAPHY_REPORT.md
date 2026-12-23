# LAJUSTOK Typography Redesign Report (Stage 5.28)

- **Repository:** `C:\Users\ADVAN\Projects\lajustok`
- **Branch aktual:** `feat/full-archive-sync` *(bukan `main`; tidak dilakukan perpindahan branch).*
- **Tanggal:** 23 Desember 2026
- **Status:** **PASS** — Manrope & Geist Mono self-hosted variable fonts aktif, terverifikasi live di Chromium, `0` responsive regression, `0` console error.

---

## 1. Font Sebelum vs Sesudah
| Peran | Sebelum | Sesudah |
|---|---|---|
| **Primary UI (`--font-sans`, `--font-body`)** | `"Plus Jakarta Sans", "Inter", system-ui, ...` (tidak self-hosted — jatuh ke fallback OS di offline/CI) | **`"Manrope"`** Variable Font (`200..800`, self-hosted WOFF2, `font-display: swap`) + system fallback |
| **Monospace / Identifier (`--font-mono`)** | Belum didefinisikan | **`"Geist Mono"`** Variable Font (`100..900`, self-hosted WOFF2, `font-display: swap`) + system fallback |

---

## 2. Font Assets (Self-Hosted, OFL 1.1, Offline-Safe)
| File | Ukuran | Format | Weight |
|---|---:|---|---|
| `public/fonts/manrope-latin-variable.woff2` | **24.532 B (~24,5 KB)** | `wOF2` (Latin subset) | `200 800` |
| `public/fonts/geist-mono-latin-variable.woff2` | **23.128 B (~23,1 KB)** | `wOF2` (Latin subset) | `100 900` |
| **Total Payload** | **47.660 B (~47,6 KB)** | — | — |

- Tidak ada ketergantungan runtime pada Google Fonts.
- Tidak ada instalasi dependency npm baru.
- Kedua file otomatis tersalin ke `dist/fonts/` saat `npm run build`.

---

## 3. File yang Diubah
1. `public/fonts/manrope-latin-variable.woff2` & `public/fonts/geist-mono-latin-variable.woff2` — asset font resmi.
2. [index.html](file:///C:/Users/ADVAN/Projects/lajustok/index.html) — `<link rel="preload" as="font" type="font/woff2" href="/fonts/manrope-latin-variable.woff2" crossorigin />` dan pembaruan inline boot font ke `"Manrope"`.
3. [src/index.css](file:///C:/Users/ADVAN/Projects/lajustok/src/index.css) — deklarasi `@font-face` (`Manrope`, `Geist Mono`) dan token `--font-sans`, `--font-body`, `--font-mono`.
4. [Dashboard.tsx](file:///C:/Users/ADVAN/Projects/lajustok/src/components/dashboard/Dashboard.tsx) — `font-mono` pada kode transaksi (`row.code`) di tabel desktop & kartu mobile.
5. [Catalog.tsx](file:///C:/Users/ADVAN/Projects/lajustok/src/components/catalog/Catalog.tsx) — `font-mono` pada `row.product.sku`.
6. [Cashier.tsx](file:///C:/Users/ADVAN/Projects/lajustok/src/components/cashier/Cashier.tsx) — `font-mono` pada `product.sku`.
7. [StockCard.tsx](file:///C:/Users/ADVAN/Projects/lajustok/src/components/ledger/StockCard.tsx) — `font-mono` pada `entry.referenceCode`.
8. [BatchTab.tsx](file:///C:/Users/ADVAN/Projects/lajustok/src/components/ledger/BatchTab.tsx) — `font-mono` pada `batch.batchCode`.

---

## 4. Verifikasi Live Font Loading (Chromium `document.fonts`)
- `Manrope` (`weight: "200 800"`): **`loaded`**
- `Geist Mono` (`weight: "100 900"`): **`loaded`**
- Computed `body`: `Manrope, ui-sans-serif, system-ui, ...`
- Computed `h1`: `Manrope, ui-sans-serif, system-ui, ...`
- Computed `.font-mono`: `"Geist Mono", ui-monospace, SFMono-Regular, ...`

---

## 5. Responsive QA (6 Viewport × 4 Modul = 24 Checks)
| Viewport | Overflow | Lebar `h1` (`px`) | Truncated `Rp` |
|---|---|---|---|
| `1440×900` | `0` | `530–705` | `[]` |
| `1280×800` | `0` | `370–545` | `[]` |
| `1024×768` | `0` | `294–469` | `[]` |
| `768×1024` | `0` | `259–434` | `[]` |
| `390×844` | `0` | `208` | `[]` |
| `360×800` | `0` | `178` | `[]` |

- **`TOTAL_ISSUES=0`**, **`ERRORS=0`**.
- **Typecheck (`tsc --noEmit -p tsconfig.json`):** **PASS (`0` error)**.
- **Production Build (`npm run build`):** **PASS (`6.14s`)**.
- **Junction sementara `node_modules`:** Sudah dilepas dengan aman.

---

## 6. Known Issues & Rekomendasi Final
- **Tidak ada regression** pada layout, nominal Rupiah (`tabular-nums`), maupun fungsi bisnis.
- **Screenshot pixel-by-pixel before/after** tidak disimpan ke disk untuk menjaga ruang disk `C:` (~`0.21 GB` free).
- **Rekomendasi:** Siap di-review secara visual di browser lokal/staging lalu di-commit bersama seluruh rangkaian perubahan di branch `feat/full-archive-sync`.
