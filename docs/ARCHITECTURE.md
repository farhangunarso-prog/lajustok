# Arsitektur Sistem — LajuStok (AXIS 2026 | Kategori A)

Dokumen ini merangkum arsitektur modul, *state machine* transaksi, skema data (ERD), serta matriks keterlacakan kebutuhan Kategori A sebagai referensi teknis dan bahan penyusunan dokumen ringkasan PDF (3–5 halaman).

---

## 1. Arsitektur Modul (Frontend-Only Clean Boundaries)

Seluruh logika bisnis inventori ditempatkan sebagai fungsi murni & atomik di lapisan domain (`src/utils/inventoryEngine.ts`) tanpa ketergantungan React atau DOM. UI hanya membaca state terderivasi dan memanggil aksi mesin melalui reducer terpusat.

```mermaid
flowchart TD
    UI["Lapisan UI React (Dashboard, Katalog, PO, Kasir, Ledger, Opname)"]
    Ctx["State Context + Reducer (Auto-save & Toast)"]
    Engine["inventoryEngine.ts (Fungsi Murni & Atomik FEFO)"]
    Format["format.ts (Formatter id-ID, Rupiah, Tanggal ISO Lokal)"]
    Storage["storage.ts (Adapter localStorage v1 + Recovery)"]
    Export["exportUtils.ts (CSV BOM + Anti-Injection, Backup JSON v1)"]
    Seed["seedData.ts (14 SKU, 4 Supplier, 30 Hari Riwayat Relatif)"]
    Types["types/inventory.ts (Kontrak Tipe Ketat TS Strict)"]

    UI --> Ctx
    UI --> Format
    Ctx --> Engine
    Ctx --> Storage
    Ctx --> Export
    Storage --> Seed
    Seed --> Engine
    Engine --> Types
    Storage --> Types
    Export --> Engine
```

### Prinsip Invarian Utama
1. **Single Source of Truth:** `Product` tidak menyimpan field `stock`. Stok layak jual (`availableStock`) selalu dihitung dinamis dari penjumlahan `remainingBaseQty` batch berstatus `ACTIVE` dengan `expiryDate >= referenceDate`.
2. **Aritmetika Bilangan Bulat:** Seluruh kuantitas stok disimpan dalam bilangan bulat satuan dasar (`baseUnit`) dan seluruh nominal uang dalam bilangan bulat Rupiah untuk mencegah galat *floating-point*.
3. **Immutable Stock Ledger:** Riwayat `transactions` dan `ledger` tidak pernah dihapus atau ditimpa; seluruh pembatalan/koreksi menggunakan entri kompensasi (`RETUR_MASUK`, `RETUR_RUSAK`, `OPNAME_KOREKSI`, `WRITE_OFF`).

---

## 2. State Machine Batch & Siklus Transaksi

```mermaid
stateDiagram-v2
    [*] --> ACTIVE : receivePO (PO_MASUK)
    ACTIVE --> ACTIVE : checkoutCart sebagian (JUAL_KELUAR)
    ACTIVE --> DEPLETED : checkoutCart tepat habis (remaining = 0)
    DEPLETED --> ACTIVE : processReturn SELLABLE (RETUR_MASUK)
    ACTIVE --> ACTIVE : processReturn DAMAGED (RETUR_RUSAK, qtyDelta = 0)
    ACTIVE --> ACTIVE : reconcileOpname (+ / - / 0) (OPNAME_KOREKSI)
    ACTIVE --> QUARANTINED : expiryDate < referenceDate
    QUARANTINED --> WRITTEN_OFF : writeOffBatch (WRITE_OFF, remaining = 0)
    ACTIVE --> WRITTEN_OFF : writeOffBatch rusak (WRITE_OFF, remaining = 0)
    WRITTEN_OFF --> [*]
```

---

## 3. Skema Data (Entity-Relationship Diagram)

```mermaid
erDiagram
    SUPPLIER ||--o{ PRODUCT : memasok
    SUPPLIER ||--o{ PURCHASE_ORDER : menerima
    PRODUCT ||--o{ BATCH : memiliki
    PRODUCT ||--o{ LEDGER_ENTRY : dicatat_pada
    BATCH ||--o{ LEDGER_ENTRY : mutasi
    PURCHASE_ORDER ||--o{ BATCH : menghasilkan
    TRANSACTION ||--o{ RETURN_RECORD : diretur_oleh
    BATCH ||--o{ OPNAME_RECORD : direkonsiliasi
    BATCH ||--o{ WRITE_OFF_RECORD : dihapusbukukan

    SUPPLIER {
        string id PK
        string code
        string name
        int leadTimeDays
    }
    PRODUCT {
        string id PK
        string sku
        string name
        string baseUnit
        string primaryPurchaseUnit
        int retailPrice
        int wholesalePrice
        int reorderPoint
        int targetStock
        string supplierId FK
    }
    BATCH {
        string id PK
        string productId FK
        string batchCode
        string expiryDate
        int unitCost
        int initialBaseQty
        int remainingBaseQty
        string status
    }
    TRANSACTION {
        string id PK
        string invoiceNumber
        string businessDate
        int totalRevenue
        int totalCogs
        int grossProfit
    }
    LEDGER_ENTRY {
        string id PK
        string type
        string productId FK
        string batchId FK
        int qtyDeltaBase
        int balanceAfterBatchBase
        string referenceCode
    }
```

---

## 4. Matriks Keterlacakan Kebutuhan Kategori A

| Kode | Kebutuhan Bisnis (AXIS 2026 Kategori A) | Modul Implementasi | Verifikasi Unit Test (`Vitest`) |
| --- | --- | --- | --- |
| KB-01 | Konversi multi-satuan bulat (`Dus`, `Pack`, `Karung`, `Box` ↔ satuan dasar) | `inventoryEngine.ts` (`convertToBaseQty`), `format.ts` (`formatDualUnit`) | Uji konversi `1 Dus (12) + 5 Pcs = 17 Pcs` & tolak satuan tak dikenal |
| KB-02 | Alokasi FEFO otomatis & *split-batch* + HPP/COGS per batch | `inventoryEngine.ts` (`previewFefoAllocation`, `checkoutCart`) | Uji pesanan 12 Pcs memotong 8 Pcs Batch A + 4 Pcs Batch B dengan HPP berbeda |
| KB-03 | Eksklusi batch kedaluwarsa & karantina / write-off | `inventoryEngine.ts` (`isBatchSellable`, `getExpiredBatches`, `writeOffBatch`) | Uji batch kedaluwarsa tidak terpotong saat jual & write-off mengurangi saldo ke 0 |
| KB-04 | Anti-overselling akumulatif lintas baris & satuan | `inventoryEngine.ts` (`previewFefoAllocation`, `checkoutCart`) | Uji 2 baris keranjang SKU sama (`Dus` + `Pcs`) ditolak secara atomik tanpa mutasi parsial |
| KB-05 | Retur layak jual, retur rusak, dan pencegahan over-return | `inventoryEngine.ts` (`processReturn`, `getAlreadyReturnedBaseQty`) | Uji `RETUR_MASUK`, `RETUR_RUSAK` (stok tidak naik), & blokir over-return |
| KB-06 | Stock opname & rekonsiliasi selisih (`+`, `-`, `0`) | `inventoryEngine.ts` (`reconcileOpname`) | Uji selisih `+`, `-`, `0`, serta penolakan selisih `!= 0` tanpa alasan |
| KB-07 | Analitik cerdas (`atRiskValue`, `avgDailyOut`, `daysOfInventory`, draf PO per supplier) | `inventoryEngine.ts` (`computeMetrics`) | Uji `daysOfInventory === null` saat penjualan 0 & pengelompokan draf PO per supplier |
| KB-08 | Ketahanan penyimpanan lokal & Reset Demo deterministik | `storage.ts` (`loadInventoryState`, `resetDemoState`), `seedData.ts` | Uji pemulihan `localStorage` korup, determinisme `resetDemoState`, & konsistensi ledger seed |
| KB-09 | Ekspor CSV aman (BOM UTF-8 + anti-injection) & Backup/Restore JSON berversi | `exportUtils.ts` (`buildCsvString`, `parseAndValidateBackupJson`) | Uji BOM `\uFEFF`, netralisasi `=`, `+`, `-`, `@`, & penolakan JSON korup/skema salah |

---

## 5. Alur Fitur Inovasi Fase 3 (Draf PO, Opname, Promo FEFO & Uji Juri 60 Detik)

```mermaid
flowchart LR
    State["InventoryState (localStorage: lajustok_state_v1)"]
    Session["DemoSessionMetrics (localStorage: lajustok_session_v1)"]
    DraftPO["Draf PO Otomatis (Perencanaan, TIDAK mengubah stok)"]
    Receive["StockIn → receivePO() (Mutasi PO_MASUK)"]
    Opname["StockOpnameTab → reconcileOpname() (Mutasi OPNAME_KOREKSI)"]
    Promo["Saran Promo FEFO (Heuristik 0..30 hari; exclude expired)"]
    Judge["Panduan Uji Juri 60 Detik (Deteksi Otomatis 0/3 → 3/3)"]

    State --> DraftPO
    DraftPO -- "Teruskan item / Cetak" --> Receive
    Receive --> State
    State --> Opname
    Opname --> State
    State --> Promo
    State --> Judge
    Session --> Judge
```

### Batas Desain Fase 3
- **Draf PO vs Mutasi Stok:** `DraftPOModal` hanya menyusun rencana pembelian terkelompok per supplier (`buildDraftPOsBySupplier`) yang dapat diedit dan dicetak; mutasi stok baru terjadi saat pengguna meneruskan dan menyimpan penerimaan melalui `receivePO()`.
- **Kompatibilitas Backup JSON (`schemaVersion: 1`):** Metrik sesi Uji Juri (`baselineLedgerIds`, `oversellingBlockedCount`) disimpan di key terpisah `lajustok_session_v1` agar format backup JSON tidak berubah dan tetap tervalidasi penuh.
- **Saran Promo FEFO:** Aturan heuristik operasional bertingkat (`0–7`, `8–14`, `15–30 hari`) yang mengecualikan batch kedaluwarsa (`expiryDate < referenceDate`).

### Tambahan Matriks Keterlacakan Fase 3

| Kode | Kebutuhan Inovasi & Performa Fase 3 | Modul Implementasi | Verifikasi Unit Test (`Vitest`) |
| --- | --- | --- | --- |
| KB-10 | Draf PO 1-klik per supplier + `daysOfInventory` (`null` → `"Belum ada pergerakan"`) | `phase3Helpers.ts`, `DraftPOModal.tsx`, `Dashboard.tsx`, `Catalog.tsx` | `phase3Helpers.test.ts` (pengelompokan supplier & `daysOfInventory === null`) |
| KB-11 | Stock Opname multi-batch + Saran Promo FEFO bertingkat (exclude expired) | `StockOpnameTab.tsx`, `phase3Helpers.ts`, `Dashboard.tsx` | `inventoryEngine.test.ts` (opname `+`/`-`/`0`) & `phase3Helpers.test.ts` (promo 0..30 hari) |
| KB-12 | Panduan Uji Juri 60 Detik terverifikasi nyata + Backup/Restore JSON & CSV ketat | `JudgeGuideDrawer.tsx`, `DataBackupModal.tsx`, `exportUtils.ts`, `storage.ts` | `phase3Helpers.test.ts` (`0/3 → 3/3`) & `exportUtils.test.ts` (sanitasi formula ketat + JSON korup) |
