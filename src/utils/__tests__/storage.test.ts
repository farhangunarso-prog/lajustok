import { beforeEach, describe, expect, it } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createSeedState } from '../../data/seedData.ts';
import {
  buildCsvString,
  neutralizeCsvCell,
  parseAndValidateBackupJson,
  serializeBackupJson,
} from '../exportUtils.ts';
import { formatDualUnit, formatRupiah, toLocalIsoDate } from '../format.ts';
import {
  LEGACY_BACKUP_STORAGE_KEY,
  STORAGE_KEY,
  isLegacySupabaseSeedState,
  loadInventoryState,
  resetDemoState,
} from '../storage.ts';
import { computeMetrics, addProduct, checkoutCart } from '../inventoryEngine.ts';
import { computePeriodKpiSummary } from '../presentation.ts';
import { buildBiContextSnapshot } from '../biAnalytics.ts';
import { isBatchExpired, isBatchSellable } from '../engine/shared.ts';
import { ToastProvider } from '../../components/ui/Toast.tsx';
import { AuthProvider } from '../../state/AuthContext.tsx';
import { RoleProvider } from '../../state/RoleContext.tsx';
import { InventoryProvider, syncReferenceDate, useInventory } from '../../state/InventoryContext.tsx';

const REF_DATE = '2026-12-22';

describe('storage & exportUtils — Ketahanan State, Reset Demo, CSV & JSON Backup', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('memulihkan state secara bersih ke seed data saat localStorage korup', () => {
    window.localStorage.setItem(STORAGE_KEY, '{corrupted_json_!!!');

    const loaded = loadInventoryState(REF_DATE);
    expect(loaded.recoveredFromCorruption).toBe(true);
    expect(loaded.warning).toBeDefined();
    expect(loaded.state.products.length).toBeGreaterThanOrEqual(12);
    expect(loaded.state.referenceDate).toBe(REF_DATE);
  });

  it('memulihkan state jika skema versi di localStorage tidak sesuai', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ schemaVersion: 999, referenceDate: REF_DATE }),
    );

    const loaded = loadInventoryState(REF_DATE);
    expect(loaded.recoveredFromCorruption).toBe(true);
    expect(loaded.state.schemaVersion).toBe(1);
  });

  it('menghasilkan state identik setiap kali resetDemoState dipanggil dengan referenceDate sama', () => {
    const first = resetDemoState(REF_DATE);
    const second = resetDemoState(REF_DATE);

    expect(second).toEqual(first);
  });

  it('menyetarakan ekspor CSV dengan BOM UTF-8 dan menetralkan potensi CSV formula injection', () => {
    expect(neutralizeCsvCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(neutralizeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(neutralizeCsvCell('-1+1')).toBe("'-1+1");
    expect(neutralizeCsvCell('@HYPERLINK("http://x")')).toBe('"\'@HYPERLINK(""http://x"")"');

    const csv = buildCsvString(['Nama', 'Catatan'], [['Kopi', '=1+1']]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain("'=1+1");
  });

  it('menerima backup JSON valid dan menolak backup JSON korup / versi salah', () => {
    const seed = createSeedState(REF_DATE);
    const json = serializeBackupJson(seed, '2026-12-22T10:00:00Z');

    const valid = parseAndValidateBackupJson(json);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.state).toEqual(seed);
    }

    const badJson = parseAndValidateBackupJson('{not valid json');
    expect(badJson.ok).toBe(false);

    const wrongVersion = parseAndValidateBackupJson(
      JSON.stringify({ schemaVersion: 2, state: seed }),
    );
    expect(wrongVersion.ok).toBe(false);

    const negativeStock = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: {
          ...seed,
          batches: [{ ...seed.batches[0]!, remainingBaseQty: -5 }],
        },
      }),
    );
    expect(negativeStock.ok).toBe(false);
  });

  it('DEF-010: menolak objek rusak pada transactions/returns/PO/opnames/writeOffs, duplikasi ID, referensi tidak valid, & ledger tidak konsisten', () => {
    const seed = createSeedState(REF_DATE);

    // 1. Field wajib hilang & tipe data salah pada transactions/returns
    const garbageTx = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: { ...seed, transactions: [{ garbage: true }] },
      }),
    );
    expect(garbageTx.ok).toBe(false);

    const badReturnType = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: { ...seed, returns: ['not-an-object'] },
      }),
    );
    expect(badReturnType.ok).toBe(false);

    // 2. Duplikasi ID transaksi
    const dupTx = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: { ...seed, transactions: [seed.transactions[0]!, seed.transactions[0]!] },
      }),
    );
    expect(dupTx.ok).toBe(false);
    if (!dupTx.ok) {
      expect(dupTx.error).toMatch(/duplikat/i);
    }

    // 3. Transaksi merujuk produk tidak valid
    const firstTx = seed.transactions[0]!;
    const badProductRef = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: {
          ...seed,
          transactions: [
            {
              ...firstTx,
              items: [{ ...firstTx.items[0]!, productId: 'prod-tidak-ada' }],
            },
            ...seed.transactions.slice(1),
          ],
        },
      }),
    );
    expect(badProductRef.ok).toBe(false);
    if (!badProductRef.ok) {
      expect(badProductRef.error).toMatch(/produk tidak valid/i);
    }

    // 4. Saldo batch tidak konsisten dengan stock ledger
    const mismatchedLedger = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: {
          ...seed,
          batches: [{ ...seed.batches[0]!, remainingBaseQty: seed.batches[0]!.remainingBaseQty + 3 }, ...seed.batches.slice(1)],
        },
      }),
    );
    expect(mismatchedLedger.ok).toBe(false);
    if (!mismatchedLedger.ok) {
      expect(mismatchedLedger.error).toMatch(/ledger tidak konsisten/i);
    }

    // 5. Array transaksi kosong TETAP valid bila batch & ledger konsisten
    const emptyTxValid = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: {
          ...seed,
          batches: seed.batches.map((b) => ({ ...b, remainingBaseQty: 0, status: 'DEPLETED' })),
          transactions: [],
          returns: [],
          ledger: [],
        },
      }),
    );
    expect(emptyTxValid.ok).toBe(true);
  });

  it('memformat Rupiah id-ID dan multi-satuan secara konsisten', () => {
    expect(formatRupiah(12_500)).toBe('Rp12.500');
    expect(formatRupiah(-5_000)).toBe('-Rp5.000');

    const seed = createSeedState(REF_DATE);
    const kopi = seed.products.find((p) => p.id === 'prod-kop-001')!;
    expect(formatDualUnit(24, kopi)).toBe('2 Dus · 24 Pcs');
    expect(formatDualUnit(17, kopi)).toBe('1 Dus + 5 Pcs (17 Pcs)');
  });

  it('Mobile Audit: mendeteksi & mengarsipkan cache legacy supabase/seed.sql (5 SKU, Rp5.536.000, 0 tx) lalu memuat seed 14 SKU konsisten', () => {
    const legacyState = {
      schemaVersion: 1,
      referenceDate: '2026-12-23',
      suppliers: [
        { id: 'sup-kopi', code: 'SUP-01', name: 'PT Gayo', contactName: 'A', phone: '081', address: 'BDG', leadTimeDays: 3 },
        { id: 'sup-dairy', code: 'SUP-02', name: 'CV Laktosa', contactName: 'B', phone: '082', address: 'JKT', leadTimeDays: 2 },
        { id: 'sup-baking', code: 'SUP-03', name: 'PT Patiseri', contactName: 'C', phone: '083', address: 'SBY', leadTimeDays: 4 },
      ],
      products: [
        { id: 'prod-kop-001', sku: 'KOP-ARB-1K', name: 'Kopi Arabika', category: 'Kopi & Teh', baseUnit: 'Pcs', secondaryUnits: [{ unitName: 'Dus', factorToBase: 12 }], primaryPurchaseUnit: 'Dus', retailPrice: 135000, wholesalePrice: 125000, reorderPoint: 15, targetStock: 48, supplierId: 'sup-kopi', isActive: true },
        { id: 'prod-kop-002', sku: 'KOP-ROB-1K', name: 'Kopi Robusta', category: 'Kopi & Teh', baseUnit: 'Pcs', secondaryUnits: [{ unitName: 'Dus', factorToBase: 12 }], primaryPurchaseUnit: 'Dus', retailPrice: 92000, wholesalePrice: 85000, reorderPoint: 18, targetStock: 48, supplierId: 'sup-kopi', isActive: true },
        { id: 'prod-syr-001', sku: 'SAU-ARN-1L', name: 'Gula Aren', category: 'Sirup & Pemanis', baseUnit: 'Botol', secondaryUnits: [{ unitName: 'Dus', factorToBase: 12 }], primaryPurchaseUnit: 'Dus', retailPrice: 36000, wholesalePrice: 33000, reorderPoint: 20, targetStock: 60, supplierId: 'sup-baking', isActive: true },
        { id: 'prod-dry-001', sku: 'SUS-UHT-1L', name: 'Susu UHT', category: 'Susu & Dairy', baseUnit: 'Pcs', secondaryUnits: [{ unitName: 'Dus', factorToBase: 12 }], primaryPurchaseUnit: 'Dus', retailPrice: 22500, wholesalePrice: 20500, reorderPoint: 36, targetStock: 96, supplierId: 'sup-dairy', isActive: true },
        { id: 'prod-dry-002', sku: 'CRM-WHP-1L', name: 'Whipping Cream', category: 'Susu & Dairy', baseUnit: 'Pcs', secondaryUnits: [{ unitName: 'Dus', factorToBase: 12 }], primaryPurchaseUnit: 'Dus', retailPrice: 68000, wholesalePrice: 64000, reorderPoint: 12, targetStock: 36, supplierId: 'sup-dairy', isActive: true },
      ],
      batches: [
        { id: 'bat-kop-a01', productId: 'prod-kop-001', batchCode: 'KOP-A01', expiryDate: '2027-01-10', receivedAt: '2026-11-28', unitCost: 92000, initialBaseQty: 24, remainingBaseQty: 8, status: 'ACTIVE' },
        { id: 'bat-kop-b02', productId: 'prod-kop-001', batchCode: 'KOP-B02', expiryDate: '2027-03-23', receivedAt: '2026-12-13', unitCost: 98000, initialBaseQty: 24, remainingBaseQty: 24, status: 'ACTIVE' },
        { id: 'bat-crm-a02', productId: 'prod-dry-002', batchCode: 'CRM-A02', expiryDate: '2027-01-01', receivedAt: '2026-12-03', unitCost: 54000, initialBaseQty: 12, remainingBaseQty: 6, status: 'ACTIVE' },
        { id: 'bat-rob-a01', productId: 'prod-kop-002', batchCode: 'ROB-A01', expiryDate: '2027-02-26', receivedAt: '2026-12-05', unitCost: 64000, initialBaseQty: 36, remainingBaseQty: 18, status: 'ACTIVE' },
        { id: 'bat-arn-a01', productId: 'prod-syr-001', batchCode: 'ARN-A01', expiryDate: '2027-01-16', receivedAt: '2026-12-07', unitCost: 24000, initialBaseQty: 48, remainingBaseQty: 24, status: 'ACTIVE' },
        { id: 'bat-uht-a01', productId: 'prod-dry-001', batchCode: 'UHT-A01', expiryDate: '2027-01-04', receivedAt: '2026-12-08', unitCost: 16500, initialBaseQty: 60, remainingBaseQty: 24, status: 'ACTIVE' },
      ],
      transactions: [],
      returns: [],
      purchaseOrders: [],
      opnames: [],
      writeOffs: [],
      ledger: [
        { id: 'l1', timestamp: '2026-11-28T01:00:00Z', businessDate: '2026-11-28', type: 'PO_MASUK', productId: 'prod-kop-001', batchId: 'bat-kop-a01', batchCode: 'KOP-A01', qtyDeltaBase: 8, balanceAfterBatchBase: 8, unitCostBase: 92000, referenceId: 'po1', referenceCode: 'PO1', note: 'seed' },
        { id: 'l2', timestamp: '2026-12-13T01:00:00Z', businessDate: '2026-12-13', type: 'PO_MASUK', productId: 'prod-kop-001', batchId: 'bat-kop-b02', batchCode: 'KOP-B02', qtyDeltaBase: 24, balanceAfterBatchBase: 24, unitCostBase: 98000, referenceId: 'po2', referenceCode: 'PO2', note: 'seed' },
        { id: 'l3', timestamp: '2026-12-03T01:00:00Z', businessDate: '2026-12-03', type: 'PO_MASUK', productId: 'prod-dry-002', batchId: 'bat-crm-a02', batchCode: 'CRM-A02', qtyDeltaBase: 6, balanceAfterBatchBase: 6, unitCostBase: 54000, referenceId: 'po3', referenceCode: 'PO3', note: 'seed' },
        { id: 'l4', timestamp: '2026-12-05T01:00:00Z', businessDate: '2026-12-05', type: 'PO_MASUK', productId: 'prod-kop-002', batchId: 'bat-rob-a01', batchCode: 'ROB-A01', qtyDeltaBase: 18, balanceAfterBatchBase: 18, unitCostBase: 64000, referenceId: 'po4', referenceCode: 'PO4', note: 'seed' },
        { id: 'l5', timestamp: '2026-12-07T01:00:00Z', businessDate: '2026-12-07', type: 'PO_MASUK', productId: 'prod-syr-001', batchId: 'bat-arn-a01', batchCode: 'ARN-A01', qtyDeltaBase: 24, balanceAfterBatchBase: 24, unitCostBase: 24000, referenceId: 'po5', referenceCode: 'PO5', note: 'seed' },
        { id: 'l6', timestamp: '2026-12-08T01:00:00Z', businessDate: '2026-12-08', type: 'PO_MASUK', productId: 'prod-dry-001', batchId: 'bat-uht-a01', batchCode: 'UHT-A01', qtyDeltaBase: 24, balanceAfterBatchBase: 24, unitCostBase: 16500, referenceId: 'po6', referenceCode: 'PO6', note: 'seed' },
      ],
    };

    // Verifikasi angka persis cocok dengan screenshot HP user (5 SKU, Rp5.536.000, 0 transaksi)
    const legacyMetrics = computeMetrics(legacyState as never, '2026-12-23');
    expect(legacyMetrics.totalInventoryValue).toBe(5_536_000);
    expect(isLegacySupabaseSeedState(legacyState as never)).toBe(true);

    const rawLegacy = JSON.stringify(legacyState);
    window.localStorage.setItem(STORAGE_KEY, rawLegacy);

    const loaded = loadInventoryState('2026-12-23');
    expect(loaded.migratedFromLegacySeed).toBe(true);
    expect(loaded.warning).toMatch(/5 SKU/);
    // Data lama diarsipkan utuh, tidak dihapus diam-diam
    expect(window.localStorage.getItem(LEGACY_BACKUP_STORAGE_KEY)).toBe(rawLegacy);
    // State aktif kini konsisten 14 SKU (desktop & mobile)
    expect(loaded.state.products.length).toBe(14);
    const kpi30 = computePeriodKpiSummary(loaded.state, 30, '2026-12-23');
    const historySum = loaded.state.transactions.reduce((s, t) => s + t.totalRevenue, 0);
    const biSnap = buildBiContextSnapshot(loaded.state, 30, '2026-12-23');
    expect(kpi30.totalRevenue).toBe(10_062_500);
    expect(historySum).toBe(kpi30.totalRevenue);
    expect(biSnap.business.revenue).toBe(kpi30.totalRevenue);
    expect(computeMetrics(loaded.state, '2026-12-23').totalInventoryValue).toBe(15_864_600);

    // State 14 SKU modern tidak pernah dianggap legacy
    expect(isLegacySupabaseSeedState(loaded.state)).toBe(false);
    const secondLoad = loadInventoryState('2026-12-23');
    expect(secondLoad.migratedFromLegacySeed).toBeUndefined();
    expect(secondLoad.state.products.length).toBe(14);
  });

  it('Mobile Demo Data: alur penuh browser baru -> tambah produk -> transaksi -> refresh -> konsistensi KPI -> error kuota', () => {
    const ref = '2026-12-23';
    // 1. Browser baru / localStorage kosong: data awal 14 SKU muncul konsisten
    window.localStorage.clear();
    const fresh = loadInventoryState(ref);
    expect(fresh.recoveredFromCorruption).toBe(false);
    expect(fresh.warning).toBeUndefined();
    expect(fresh.state.products.length).toBe(14);
    expect(fresh.state.transactions.length).toBe(8);
    expect(computeMetrics(fresh.state, ref).totalInventoryValue).toBe(15_864_600);
    expect(computePeriodKpiSummary(fresh.state, 30, ref).totalRevenue).toBe(10_062_500);

    // 2. Tambah produk & transaksi penjualan -> stok berkurang sesuai FEFO & tersimpan di localStorage
    const added = addProduct(fresh.state, {
      sku: 'TST-DEMO-01',
      name: 'Teh Uji Demo 250 g',
      category: 'Kopi & Teh',
      baseUnit: 'Pcs',
      secondaryUnits: [],
      primaryPurchaseUnit: 'Pcs',
      retailPrice: 50_000,
      wholesalePrice: 45_000,
      reorderPoint: 5,
      targetStock: 20,
      supplierId: 'sup-kopi',
      isActive: true,
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    const kopiBefore = computeMetrics(added.nextState, ref).byProduct.get('prod-kop-001')!.availableStock;
    const revBefore = computePeriodKpiSummary(added.nextState, 30, ref).totalRevenue;
    const sale = checkoutCart(added.nextState, {
      customerName: 'Uji Mobile',
      paymentMethod: 'QRIS',
      lines: [{ lineId: 'l1', productId: 'prod-kop-001', unitName: 'Pcs', qty: 2, priceTier: 'RETAIL' }],
    });
    expect(sale.ok).toBe(true);
    if (!sale.ok) return;

    const saved = window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sale.nextState));
    expect(saved).toBeUndefined();

    // 3. Refresh: data valid pengguna dipertahankan (TIDAK ditimpa seed awal)
    const reloaded = loadInventoryState(ref);
    expect(reloaded.recoveredFromCorruption).toBe(false);
    expect(reloaded.migratedFromLegacySeed).toBeUndefined();
    expect(reloaded.state.products.length).toBe(15);
    expect(reloaded.state.products.some((p) => p.sku === 'TST-DEMO-01')).toBe(true);
    expect(computeMetrics(reloaded.state, ref).byProduct.get('prod-kop-001')!.availableStock).toBe(kopiBefore - 2);
    expect(computePeriodKpiSummary(reloaded.state, 30, ref).totalRevenue).toBe(revBefore + 270_000);
    expect(buildBiContextSnapshot(reloaded.state, 30, ref).business.revenue).toBe(revBefore + 270_000);

    // 4. Mode privat / kuota penuh: error penyimpanan ditampilkan jelas
    const quotaStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const failedSave = loadInventoryState(ref, quotaStorage);
    expect(failedSave.warning).toMatch(/Gagal menyimpan data ke localStorage/i);
    expect(failedSave.warning).toMatch(/QuotaExceededError/i);
  });
});

describe('referenceDate sync — loadInventoryState & replaceState normalization', () => {
  it('data 24 Des dibuka 27 Des memakai 27 Des tanpa mengubah stok/tx lama, blokir barang expired < 27 Des, & restore backup 24 Des', () => {
    const store = new Map<string, string>();
    const memStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };

    // 1. Buat data valid pada 24 Desember 2026
    const dec24 = '2026-12-24';
    const dec27 = '2026-12-27';
    const baseState = createSeedState(dec24);
    const expiringProduct = baseState.products[0]!;
    const oldBatchSnapshot = baseState.batches.map((b) => ({ ...b }));
    const oldTxSnapshot = baseState.transactions.map((t) => ({ ...t }));
    store.set(STORAGE_KEY, JSON.stringify(baseState));

    // 2. Buka kembali pada 27 Desember 2026 -> referenceDate langsung 27 Des, stok & tx lama tidak berubah
    const reloaded = loadInventoryState(dec27, memStorage);
    expect(reloaded.recoveredFromCorruption).toBe(false);
    expect(reloaded.migratedFromLegacySeed).toBeUndefined();
    expect(reloaded.state.referenceDate).toBe(dec27);
    expect(reloaded.state.batches).toEqual(oldBatchSnapshot);
    expect(reloaded.state.transactions).toEqual(oldTxSnapshot);

    // 3. Transaksi baru menggunakan businessDate 27 Desember 2026
    const sale = checkoutCart(reloaded.state, {
      customerName: 'Uji Tanggal Baru',
      paymentMethod: 'TUNAI',
      lines: [{ lineId: 'l-new', productId: expiringProduct.id, unitName: expiringProduct.baseUnit, qty: 1, priceTier: 'RETAIL' }],
    });
    expect(sale.ok).toBe(true);
    if (sale.ok) {
      expect(sale.record.businessDate).toBe(dec27);
    }

    // 4. Batas kedaluwarsa sesuai aturan bisnis existing (isBatchSellable: expiryDate >= referenceDate)
    const exp26State = {
      ...reloaded.state,
      batches: reloaded.state.batches.map((b) =>
        b.productId === expiringProduct.id ? { ...b, expiryDate: '2026-12-26' } : b,
      ),
    };
    const batch26 = exp26State.batches.find((b) => b.productId === expiringProduct.id && b.status === 'ACTIVE' && b.remainingBaseQty > 0)!;
    expect(isBatchExpired(batch26, dec27)).toBe(true);
    expect(isBatchSellable(batch26, dec27)).toBe(false);
    const blockedSale = checkoutCart(exp26State, {
      customerName: 'Uji Expired 26 Des',
      paymentMethod: 'TUNAI',
      lines: [{ lineId: 'l-exp', productId: expiringProduct.id, unitName: expiringProduct.baseUnit, qty: 1, priceTier: 'RETAIL' }],
    });
    expect(blockedSale.ok).toBe(false);

    const exp27State = {
      ...reloaded.state,
      batches: reloaded.state.batches.map((b) =>
        b.productId === expiringProduct.id ? { ...b, expiryDate: '2026-12-27' } : b,
      ),
    };
    const batch27 = exp27State.batches.find((b) => b.productId === expiringProduct.id && b.status === 'ACTIVE' && b.remainingBaseQty > 0)!;
    expect(isBatchExpired(batch27, dec27)).toBe(false);
    expect(isBatchSellable(batch27, dec27)).toBe(true);
    const allowedSale27 = checkoutCart(exp27State, {
      customerName: 'Uji Tepat Hari H 27 Des',
      paymentMethod: 'TUNAI',
      lines: [{ lineId: 'l-hday', productId: expiringProduct.id, unitName: expiringProduct.baseUnit, qty: 1, priceTier: 'RETAIL' }],
    });
    expect(allowedSale27.ok).toBe(true);
    if (allowedSale27.ok) {
      expect(allowedSale27.record.businessDate).toBe(dec27);
    }

    // 5. Restore backup 24 Des pada 27 Des -> syncReferenceDate menormalkan ke 27 Des tanpa kehilangan data
    const backupJson = serializeBackupJson(baseState, '2026-12-24T12:00:00Z');
    const parsedBackup = parseAndValidateBackupJson(backupJson);
    expect(parsedBackup.ok).toBe(true);
    if (parsedBackup.ok) {
      const normalized = syncReferenceDate(parsedBackup.state, dec27);
      expect(normalized.referenceDate).toBe(dec27);
      expect(normalized.products.length).toBe(baseState.products.length);
      expect(normalized.batches).toEqual(baseState.batches);
      expect(normalized.transactions).toEqual(baseState.transactions);
    }

    // 6. Backup rusak tetap ditolak & memicu pemulihan state pada referenceDate hari ini
    const corrupted = parseAndValidateBackupJson('{rusak');
    expect(corrupted.ok).toBe(false);
    store.set(STORAGE_KEY, '{rusak');
    const recovered = loadInventoryState(dec27, memStorage);
    expect(recovered.recoveredFromCorruption).toBe(true);
    expect(recovered.state.referenceDate).toBe(dec27);
  });

  it('replaceState sesungguhnya menormalkan referenceDate sebelum menulis localStorage dan memperbarui React state', () => {
    const store = new Map<string, string>();
    const writeLog: string[] = [];
    const mockLocalStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => {
        store.clear();
      },
      getItem: (key: string) => store.get(key) ?? null,
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
      setItem: (key: string, value: string) => {
        if (key === STORAGE_KEY) {
          writeLog.push(value);
        }
        store.set(key, value);
      },
    };

    const originalDesc = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: mockLocalStorage,
    });
    const prevActEnv = (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let capturedApi: ReturnType<typeof useInventory> | null = null;

    function Probe() {
      capturedApi = useInventory();
      return null;
    }

    try {
      act(() => {
        root.render(
          React.createElement(
            ToastProvider,
            null,
            React.createElement(
              AuthProvider,
              null,
              React.createElement(
                RoleProvider,
                null,
                React.createElement(InventoryProvider, null, React.createElement(Probe)),
              ),
            ),
          ),
        );
      });

      expect(capturedApi).not.toBeNull();
      const today = toLocalIsoDate();
      const staleBackup = createSeedState('2026-12-24');
      writeLog.length = 0;

      let ok = false;
      act(() => {
        ok = capturedApi!.replaceState(staleBackup);
      });

      expect(ok).toBe(true);
      // 1. localStorage langsung menerima referenceDate hari ini (bukan 2026-12-24)
      expect(writeLog.length).toBeGreaterThanOrEqual(1);
      const firstSaved = JSON.parse(writeLog[0]!) as {
        referenceDate: string;
        batches: typeof staleBackup.batches;
        transactions: typeof staleBackup.transactions;
      };
      expect(firstSaved.referenceDate).toBe(today);
      expect(firstSaved.batches).toEqual(staleBackup.batches);
      expect(firstSaved.transactions).toEqual(staleBackup.transactions);

      // 2. React state juga memakai referenceDate hari ini tanpa kehilangan data
      expect(capturedApi!.state.referenceDate).toBe(today);
      expect(capturedApi!.state.products.length).toBe(staleBackup.products.length);
      expect(capturedApi!.state.batches).toEqual(staleBackup.batches);
      expect(capturedApi!.state.transactions).toEqual(staleBackup.transactions);
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
      (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = prevActEnv;
      if (originalDesc) {
        Object.defineProperty(window, 'localStorage', originalDesc);
      }
    }
  });
});
