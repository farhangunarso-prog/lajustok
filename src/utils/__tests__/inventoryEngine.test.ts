import { describe, expect, it } from 'vitest';
import { createSeedState } from '../../data/seedData.ts';
import type { InventoryState } from '../../types/inventory.ts';
import {
  addSupplier,
  checkoutCart,
  computeMetrics,
  convertToBaseQty,
  getAvailableStock,
  getExpiredBatches,
  processReturn,
  receivePO,
  reconcileOpname,
  toggleProductActive,
  writeOffBatch,
} from '../inventoryEngine.ts';

const REF_DATE = '2026-12-22';

function makeSeed(): InventoryState {
  return createSeedState(REF_DATE);
}

describe('inventoryEngine — Konversi Multi-Satuan', () => {
  it('mengonversi 1 Dus (12) + 5 Pcs menjadi total 17 Pcs satuan dasar', () => {
    const state = makeSeed();
    const kopi = state.products.find((p) => p.id === 'prod-kop-001');
    expect(kopi).toBeDefined();

    const dusRes = convertToBaseQty(kopi!, 'Dus', 1);
    const pcsRes = convertToBaseQty(kopi!, 'Pcs', 5);

    expect(dusRes.ok).toBe(true);
    expect(pcsRes.ok).toBe(true);
    if (dusRes.ok && pcsRes.ok) {
      expect(dusRes.baseQty + pcsRes.baseQty).toBe(17);
    }
  });

  it('menolak satuan yang tidak terdaftar pada SKU', () => {
    const state = makeSeed();
    const kopi = state.products.find((p) => p.id === 'prod-kop-001')!;

    const res = convertToBaseQty(kopi, 'Karung', 1);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('UNKNOWN_UNIT');
    }
  });
});

describe('inventoryEngine — Alokasi Split-Batch FEFO & COGS/HPP', () => {
  it('memotong 8 Pcs dari batch terdekat lalu 4 Pcs dari batch berikutnya dengan HPP masing-masing', () => {
    const state = makeSeed();
    // Seed kopi: KOP-A01 sisa 8 Pcs @ Rp92.000 (exp +18d), KOP-B02 sisa 24 Pcs @ Rp98.000 (exp +90d)
    const result = checkoutCart(state, {
      customerName: 'Kafe Uji FEFO',
      paymentMethod: 'QRIS',
      lines: [
        {
          lineId: 'line-1',
          productId: 'prod-kop-001',
          unitName: 'Dus',
          qty: 1, // 12 Pcs
          priceTier: 'RETAIL', // Rp135.000 / Pcs
        },
      ],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const item = result.record.items[0]!;
    expect(item.baseQty).toBe(12);
    expect(item.allocations).toHaveLength(2);
    expect(item.allocations[0]).toMatchObject({
      batchCode: 'KOP-A01',
      allocatedBaseQty: 8,
      unitCost: 92_000,
      subtotalCost: 736_000,
    });
    expect(item.allocations[1]).toMatchObject({
      batchCode: 'KOP-B02',
      allocatedBaseQty: 4,
      unitCost: 98_000,
      subtotalCost: 392_000,
    });

    // COGS = 736.000 + 392.000 = 1.128.000; Revenue = 12 * 135.000 = 1.620.000; GrossProfit = 492.000
    expect(result.record.totalRevenue).toBe(1_620_000);
    expect(result.record.totalCogs).toBe(1_128_000);
    expect(result.record.grossProfit).toBe(492_000);

    // Batch A01 habis (DEPLETED), Batch B02 sisa 20
    const batchA = result.nextState.batches.find((b) => b.batchCode === 'KOP-A01')!;
    const batchB = result.nextState.batches.find((b) => b.batchCode === 'KOP-B02')!;
    expect(batchA.remainingBaseQty).toBe(0);
    expect(batchA.status).toBe('DEPLETED');
    expect(batchB.remainingBaseQty).toBe(20);
    expect(batchB.status).toBe('ACTIVE');

    // Ledger bertambah 2 entri JUAL_KELUAR tanpa mengubah entri lama
    expect(result.nextState.ledger.length).toBe(state.ledger.length + 2);
    const addedLedger = result.nextState.ledger.slice(-2);
    expect(addedLedger[0]?.type).toBe('JUAL_KELUAR');
    expect(addedLedger[0]?.qtyDeltaBase).toBe(-8);
    expect(addedLedger[1]?.type).toBe('JUAL_KELUAR');
    expect(addedLedger[1]?.qtyDeltaBase).toBe(-4);
  });

  it('mengecualikan batch kedaluwarsa saat penjualan normal', () => {
    const state = makeSeed();
    // Whipping Cream: CRM-EXP01 (5 Pcs, expired -4d, QUARANTINED), CRM-A02 (6 Pcs, active +9d)
    expect(getAvailableStock(state, 'prod-crm-001')).toBe(6);
    expect(getExpiredBatches(state).some((b) => b.batchCode === 'CRM-EXP01')).toBe(true);

    // Mencoba beli 7 Pcs harus ditolak karena hanya 6 Pcs yang layak jual
    const failed = checkoutCart(state, {
      customerName: 'Kafe Uji Expired',
      paymentMethod: 'TUNAI',
      lines: [
        {
          lineId: 'l1',
          productId: 'prod-crm-001',
          unitName: 'Pcs',
          qty: 7,
          priceTier: 'RETAIL',
        },
      ],
    });
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.errors[0]?.code).toBe('INSUFFICIENT_STOCK');
    }

    // Membeli 6 Pcs tepat menghabiskan CRM-A02 dan tidak menyentuh CRM-EXP01
    const ok = checkoutCart(state, {
      customerName: 'Kafe Uji Boundary',
      paymentMethod: 'TUNAI',
      lines: [
        {
          lineId: 'l1',
          productId: 'prod-crm-001',
          unitName: 'Pcs',
          qty: 6,
          priceTier: 'RETAIL',
        },
      ],
    });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;

    const expiredBatch = ok.nextState.batches.find((b) => b.batchCode === 'CRM-EXP01')!;
    const activeBatch = ok.nextState.batches.find((b) => b.batchCode === 'CRM-A02')!;
    expect(expiredBatch.remainingBaseQty).toBe(5);
    expect(activeBatch.remainingBaseQty).toBe(0);
    expect(activeBatch.status).toBe('DEPLETED');
    expect(getAvailableStock(ok.nextState, 'prod-crm-001')).toBe(0);
  });
});

describe('inventoryEngine — Anti-Overselling Akumulatif & Atomisitas', () => {
  it('menolak checkout jika total gabungan SKU sama lintas satuan (Dus + Pcs) melebihi stok layak jual', () => {
    const state = makeSeed();
    // Stok Kopi Arabika = 32 Pcs (8 + 24). Pesan 2 Dus (24) + 10 Pcs = 34 Pcs -> harus ditolak atomik
    const res = checkoutCart(state, {
      customerName: 'Kafe Oversell',
      paymentMethod: 'TRANSFER',
      lines: [
        {
          lineId: 'row-dus',
          productId: 'prod-kop-001',
          unitName: 'Dus',
          qty: 2,
          priceTier: 'WHOLESALE',
        },
        {
          lineId: 'row-pcs',
          productId: 'prod-kop-001',
          unitName: 'Pcs',
          qty: 10,
          priceTier: 'RETAIL',
        },
      ],
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.code === 'INSUFFICIENT_STOCK')).toBe(true);
      expect(res.errors[0]?.message).toContain('34 Pcs');
      expect(res.errors[0]?.message).toContain('32 Pcs');
    }
    // State awal tetap utuh tanpa mutasi parsial
    expect(getAvailableStock(state, 'prod-kop-001')).toBe(32);
  });

  it('tidak memodifikasi item pertama jika validasi item kedua gagal (atomisitas)', () => {
    const state = makeSeed();
    const res = checkoutCart(state, {
      customerName: 'Kafe Atomik',
      paymentMethod: 'TUNAI',
      lines: [
        {
          lineId: 'valid-line',
          productId: 'prod-kop-002',
          unitName: 'Pcs',
          qty: 2,
          priceTier: 'RETAIL',
        },
        {
          lineId: 'invalid-line',
          productId: 'prod-crm-001',
          unitName: 'Dus',
          qty: 5, // 60 Pcs > 6 Pcs
          priceTier: 'WHOLESALE',
        },
      ],
    });

    expect(res.ok).toBe(false);
    expect(getAvailableStock(state, 'prod-kop-002')).toBe(23);
  });
});

describe('inventoryEngine — Retur (Layak Jual, Rusak, & Over-Return)', () => {
  it('memproses retur sebagian layak jual kembali ke batch asal dan mencatat RETUR_MASUK', () => {
    const state = makeSeed();
    const checkout = checkoutCart(state, {
      customerName: 'Kafe Retur',
      paymentMethod: 'TUNAI',
      lines: [
        {
          lineId: 'l-kopi',
          productId: 'prod-kop-001',
          unitName: 'Dus',
          qty: 1, // 12 Pcs: 8 dari KOP-A01 (DEPLETED), 4 dari KOP-B02
          priceTier: 'RETAIL',
        },
      ],
    });
    expect(checkout.ok).toBe(true);
    if (!checkout.ok) return;

    const ret = processReturn(checkout.nextState, {
      transactionId: checkout.record.id,
      lineId: 'l-kopi',
      returnBaseQty: 3,
      condition: 'SELLABLE',
      reason: 'Kelebihan kirim sesuai pesanan pelanggan',
    });

    expect(ret.ok).toBe(true);
    if (!ret.ok) return;

    // KOP-A01 yang sempat DEPLETED kembali ACTIVE dengan saldo 3
    const batchA = ret.nextState.batches.find((b) => b.batchCode === 'KOP-A01')!;
    expect(batchA.remainingBaseQty).toBe(3);
    expect(batchA.status).toBe('ACTIVE');

    const lastLedger = ret.nextState.ledger.at(-1)!;
    expect(lastLedger.type).toBe('RETUR_MASUK');
    expect(lastLedger.qtyDeltaBase).toBe(3);
    expect(lastLedger.batchCode).toBe('KOP-A01');
  });

  it('mencatat retur rusak sebagai RETUR_RUSAK tanpa menambah stok layak jual', () => {
    const state = makeSeed();
    const tx = state.transactions[0]!;
    const item = tx.items[0]!;
    const stockBefore = getAvailableStock(state, item.productId);

    const ret = processReturn(state, {
      transactionId: tx.id,
      lineId: item.lineId,
      returnBaseQty: 2,
      condition: 'DAMAGED',
      reason: 'Kemasan bocor saat pengiriman',
    });

    expect(ret.ok).toBe(true);
    if (!ret.ok) return;

    expect(getAvailableStock(ret.nextState, item.productId)).toBe(stockBefore);
    const lastLedger = ret.nextState.ledger.at(-1)!;
    expect(lastLedger.type).toBe('RETUR_RUSAK');
    expect(lastLedger.qtyDeltaBase).toBe(0);
  });

  it('menolak over-return yang melebihi qtyTerjual - qtySudahDiretur', () => {
    const state = makeSeed();
    const tx = state.transactions[0]!;
    const item = tx.items[0]!; // baseQty = 6

    const firstRet = processReturn(state, {
      transactionId: tx.id,
      lineId: item.lineId,
      returnBaseQty: 4,
      condition: 'SELLABLE',
      reason: 'Retur tahap 1',
    });
    expect(firstRet.ok).toBe(true);
    if (!firstRet.ok) return;

    const overRet = processReturn(firstRet.nextState, {
      transactionId: tx.id,
      lineId: item.lineId,
      returnBaseQty: 3, // sisa hanya 2
      condition: 'SELLABLE',
      reason: 'Retur tahap 2 berlebih',
    });

    expect(overRet.ok).toBe(false);
    if (!overRet.ok) {
      expect(overRet.errors.some((e) => e.code === 'OVER_RETURN')).toBe(true);
    }
  });
});

describe('inventoryEngine — Stock Opname & Write-Off Batch', () => {
  it('menangani opname selisih positif, negatif, nol, dan menolak selisih bukan nol tanpa alasan', () => {
    const state = makeSeed();
    const targetBatch = state.batches.find((b) => b.batchCode === 'KOP-A01')!; // remaining = 8

    // Selisih bukan nol tanpa alasan -> ditolak
    const noReason = reconcileOpname(state, {
      batchId: targetBatch.id,
      physicalBaseQty: 10,
      reason: '   ',
    });
    expect(noReason.ok).toBe(false);
    if (!noReason.ok) {
      expect(noReason.errors[0]?.code).toBe('REASON_REQUIRED_FOR_DIFF');
    }

    // Selisih positif (+2)
    const plus = reconcileOpname(state, {
      batchId: targetBatch.id,
      physicalBaseQty: 10,
      reason: 'Ditemukan 2 Pcs di rak cadangan',
    });
    expect(plus.ok).toBe(true);
    if (!plus.ok) return;
    expect(plus.record.diffBaseQty).toBe(2);
    expect(plus.nextState.ledger.at(-1)?.type).toBe('OPNAME_KOREKSI');
    expect(plus.nextState.ledger.at(-1)?.qtyDeltaBase).toBe(2);

    // Selisih negatif (-3)
    const minus = reconcileOpname(plus.nextState, {
      batchId: targetBatch.id,
      physicalBaseQty: 7,
      reason: 'Sampel uji seduh barista',
    });
    expect(minus.ok).toBe(true);
    if (!minus.ok) return;
    expect(minus.record.diffBaseQty).toBe(-3);
    expect(minus.nextState.ledger.at(-1)?.qtyDeltaBase).toBe(-3);

    // Selisih nol (alasan opsional)
    const zero = reconcileOpname(minus.nextState, {
      batchId: targetBatch.id,
      physicalBaseQty: 7,
      reason: '',
    });
    expect(zero.ok).toBe(true);
    if (!zero.ok) return;
    expect(zero.record.diffBaseQty).toBe(0);
    expect(zero.nextState.ledger.at(-1)?.qtyDeltaBase).toBe(0);
  });

  it('menjalankan write-off batch kedaluwarsa hingga saldo 0 dan mencatat kerugian', () => {
    const state = makeSeed();
    const expiredBatch = state.batches.find((b) => b.batchCode === 'CRM-EXP01')!; // remaining 5 @ 52.000

    const noReason = writeOffBatch(state, { batchId: expiredBatch.id, reason: '' });
    expect(noReason.ok).toBe(false);

    const wo = writeOffBatch(state, {
      batchId: expiredBatch.id,
      reason: 'Pemusnahan barang kedaluwarsa sesuai SOP',
    });
    expect(wo.ok).toBe(true);
    if (!wo.ok) return;

    expect(wo.record.writtenOffBaseQty).toBe(5);
    expect(wo.record.lossValue).toBe(260_000);
    const updated = wo.nextState.batches.find((b) => b.id === expiredBatch.id)!;
    expect(updated.remainingBaseQty).toBe(0);
    expect(updated.status).toBe('WRITTEN_OFF');
    expect(wo.nextState.ledger.at(-1)?.type).toBe('WRITE_OFF');
    expect(wo.nextState.ledger.at(-1)?.qtyDeltaBase).toBe(-5);
  });
});

describe('inventoryEngine — Ketahanan Input & Analitik', () => {
  it.each([0, -5, Number.NaN, 1.5, Number.POSITIVE_INFINITY])(
    'menolak kuantitas tidak valid (%s) pada checkoutCart dan receivePO',
    (badQty) => {
      const state = makeSeed();

      const checkoutRes = checkoutCart(state, {
        customerName: 'Pelanggan Uji',
        paymentMethod: 'TUNAI',
        lines: [
          {
            lineId: 'bad',
            productId: 'prod-kop-001',
            unitName: 'Pcs',
            qty: badQty,
            priceTier: 'RETAIL',
          },
        ],
      });
      expect(checkoutRes.ok).toBe(false);

      const poRes = receivePO(state, {
        supplierId: 'sup-kopi',
        productId: 'prod-kop-001',
        unitName: 'Dus',
        qty: badQty,
        unitCostBase: 95_000,
        batchCode: 'TEST-01',
        expiryDate: '2027-06-01',
      });
      expect(poRes.ok).toBe(false);
    },
  );

  it('menghitung daysOfInventory = null (bukan Infinity/NaN) bila tidak ada penjualan 30 hari & mengelompokkan saran PO per supplier', () => {
    const state = makeSeed();
    const metrics = computeMetrics(state, REF_DATE);

    // Sedotan Kertas (prod-kms-002) tidak memiliki penjualan 30 hari
    const sedotanMetric = metrics.byProduct.get('prod-kms-002')!;
    expect(sedotanMetric.soldBaseQty30d).toBe(0);
    expect(sedotanMetric.daysOfInventory).toBeNull();

    // Minimal 2 SKU di bawah reorderPoint dan dikelompokkan per supplier
    expect(metrics.lowStockProductCount).toBeGreaterThanOrEqual(2);
    expect(metrics.suggestedOrdersBySupplier.length).toBeGreaterThanOrEqual(2);
    expect(metrics.atRiskValue).toBeGreaterThan(0);
  });

  it('memastikan seluruh saldo batch seed konsisten 100% dengan akumulasi immutable ledger', () => {
    const state = makeSeed();
    const sumDeltaByBatch = new Map<string, number>();

    for (const entry of state.ledger) {
      sumDeltaByBatch.set(
        entry.batchId,
        (sumDeltaByBatch.get(entry.batchId) ?? 0) + entry.qtyDeltaBase,
      );
    }

    for (const batch of state.batches) {
      expect(sumDeltaByBatch.get(batch.id)).toBe(batch.remainingBaseQty);
    }
  });

  it('mencatat actorRole dan actorName pada setiap mutasi ledger & transaksi', () => {
    const seed = makeSeed();

    const po = receivePO(seed, {
      supplierId: 'sup-kopi',
      productId: 'prod-kop-001',
      unitName: 'Pcs',
      qty: 5,
      unitCostBase: 95_000,
      batchCode: 'ROLE-PO-01',
      expiryDate: '2027-06-01',
      actorRole: 'Gudang',
      actorName: 'Staf Gudang (Demo)',
    });
    expect(po.ok).toBe(true);
    if (!po.ok) return;
    expect(po.nextState.ledger.at(-1)?.actorRole).toBe('Gudang');
    expect(po.nextState.ledger.at(-1)?.actorName).toBe('Staf Gudang (Demo)');

    const sale = checkoutCart(po.nextState, {
      customerName: 'Kafe Uji Peran',
      paymentMethod: 'QRIS',
      actorRole: 'Kasir',
      actorName: 'Kasir (Demo)',
      lines: [
        {
          lineId: 'l-role',
          productId: 'prod-kop-001',
          unitName: 'Pcs',
          qty: 2,
          priceTier: 'RETAIL',
        },
      ],
    });
    expect(sale.ok).toBe(true);
    if (!sale.ok) return;
    expect(sale.record.actorRole).toBe('Kasir');
    expect(sale.nextState.ledger.at(-1)?.actorRole).toBe('Kasir');

    const opname = reconcileOpname(sale.nextState, {
      batchId: po.record.batch.id,
      physicalBaseQty: 4,
      reason: 'Audit fisik peran pemilik',
      actorRole: 'Pemilik',
      actorName: 'Pemilik (Demo)',
    });
    expect(opname.ok).toBe(true);
    if (!opname.ok) return;
    expect(opname.nextState.ledger.at(-1)?.actorRole).toBe('Pemilik');
  });

  it('memvalidasi uang diterima (TUNAI) untuk kembalian serta toggleProductActive (soft-delete aman)', () => {
    const seed = makeSeed();

    const shortCash = checkoutCart(seed, {
      customerName: 'Pelanggan Tunai',
      paymentMethod: 'TUNAI',
      cashReceived: 10_000,
      lines: [
        {
          lineId: 'l-cash',
          productId: 'prod-kop-001',
          unitName: 'Pcs',
          qty: 1,
          priceTier: 'RETAIL',
        },
      ],
    });
    expect(shortCash.ok).toBe(false);
    if (!shortCash.ok) {
      expect(shortCash.errors.some((e) => e.code === 'INSUFFICIENT_CASH')).toBe(true);
    }

    const okCash = checkoutCart(seed, {
      customerName: 'Pelanggan Tunai',
      paymentMethod: 'TUNAI',
      cashReceived: 200_000,
      lines: [
        {
          lineId: 'l-cash',
          productId: 'prod-kop-001',
          unitName: 'Pcs',
          qty: 1,
          priceTier: 'RETAIL',
        },
      ],
    });
    expect(okCash.ok).toBe(true);
    if (!okCash.ok) return;
    expect(okCash.record.cashReceived).toBe(200_000);
    expect(okCash.record.cashReceived! - okCash.record.totalRevenue).toBeGreaterThan(0);

    const toggled = toggleProductActive(okCash.nextState, 'prod-kop-001');
    expect(toggled.ok).toBe(true);
    if (!toggled.ok) return;
    expect(toggled.record.isActive).toBe(false);
    expect(toggled.nextState.ledger.length).toBe(okCash.nextState.ledger.length);

    const dupSup = addSupplier(toggled.nextState, {
      code: seed.suppliers[0]!.code,
      name: 'Duplikat',
      contactName: 'PIC',
      phone: '',
      address: '',
      leadTimeDays: 3,
    });
    expect(dupSup.ok).toBe(false);

    const okSup = addSupplier(toggled.nextState, {
      code: 'sup-99',
      name: 'PT Bahan Kue Nusantara',
      contactName: 'Rina',
      phone: '0812-0000-0000',
      address: 'Semarang',
      leadTimeDays: 4,
    });
    expect(okSup.ok).toBe(true);
    if (!okSup.ok) return;
    expect(okSup.record.code).toBe('SUP-99');
    expect(okSup.nextState.suppliers.length).toBe(seed.suppliers.length + 1);
  });
});

describe('inventoryEngine — Regresi Validasi Stok Masuk / PO', () => {
  it('menerima productId valid, harga 108000, batch po-2026, tanggal 25/12/2026, serta menghitung 12 Box = 120 Pack dan total Rp12.960.000', () => {
    const state = makeSeed();
    const res = receivePO(state, {
      supplierId: 'sup-sirup',
      productId: 'prod-cok-001',
      unitName: 'Box',
      qty: 12,
      unitCostBase: 108_000,
      batchCode: '  po-2026  ',
      expiryDate: '25/12/2026',
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.record.purchaseOrder.items[0]?.productId).toBe('prod-cok-001');
    expect(res.record.purchaseOrder.items[0]?.unitFactor).toBe(10);
    expect(res.record.purchaseOrder.items[0]?.baseQty).toBe(120);
    expect(res.record.batch.initialBaseQty).toBe(120);
    expect(res.record.batch.remainingBaseQty).toBe(120);
    expect(res.record.batch.unitCost).toBe(108_000);
    expect(res.record.purchaseOrder.totalCost).toBe(12_960_000);
    expect(res.record.batch.batchCode).toBe('po-2026');
    expect(res.record.batch.expiryDate).toBe('2026-12-25');
    expect(res.record.purchaseOrder.items[0]?.expiryDate).toBe('2026-12-25');
  });

  it('menolak productId yang tidak ditemukan', () => {
    const state = makeSeed();
    const res = receivePO(state, {
      supplierId: 'sup-sirup',
      productId: 'prod-tidak-ada',
      unitName: 'Box',
      qty: 12,
      unitCostBase: 108_000,
      batchCode: 'po-2026',
      expiryDate: '25/12/2026',
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors.some((e) => e.field === 'productId' && e.code === 'PRODUCT_NOT_FOUND')).toBe(true);
  });

  it.each([
    ['kosong/NaN', Number.NaN],
    ['nol', 0],
    ['negatif', -108_000],
    ['bukan integer/string', 'abc' as unknown as number],
  ])('menolak harga beli satuan dasar tidak valid (%s)', (_label, badCost) => {
    const state = makeSeed();
    const res = receivePO(state, {
      supplierId: 'sup-sirup',
      productId: 'prod-cok-001',
      unitName: 'Box',
      qty: 12,
      unitCostBase: badCost,
      batchCode: 'po-2026',
      expiryDate: '25/12/2026',
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors.some((e) => e.field === 'unitCostBase' && e.code === 'INVALID_UNIT_COST')).toBe(true);
  });

  it.each(['', '   '])('menolak kode batch kosong (%j)', (badBatch) => {
    const state = makeSeed();
    const res = receivePO(state, {
      supplierId: 'sup-sirup',
      productId: 'prod-cok-001',
      unitName: 'Box',
      qty: 12,
      unitCostBase: 108_000,
      batchCode: badBatch,
      expiryDate: '25/12/2026',
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors.some((e) => e.field === 'batchCode' && e.code === 'EMPTY_BATCH_CODE')).toBe(true);
  });

  it.each(['31/02/2026', '2026-02-31', '99/99/2026', ''])('menolak tanggal kedaluwarsa tidak valid (%j)', (badDate) => {
    const state = makeSeed();
    const res = receivePO(state, {
      supplierId: 'sup-sirup',
      productId: 'prod-cok-001',
      unitName: 'Box',
      qty: 12,
      unitCostBase: 108_000,
      batchCode: 'po-2026',
      expiryDate: badDate,
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors.some((e) => e.field === 'expiryDate' && e.code === 'INVALID_EXPIRY_DATE')).toBe(true);
  });

  it('menampilkan error INVALID_QTY walaupun produk belum dipilih saat jumlah kosong/0/negatif', () => {
    const state = makeSeed();
    const res = receivePO(state, {
      supplierId: 'sup-sirup',
      productId: '',
      unitName: '',
      qty: Number.NaN,
      unitCostBase: Number.NaN,
      batchCode: '',
      expiryDate: '',
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors.some((e) => e.field === 'productId' && e.code === 'PRODUCT_NOT_FOUND')).toBe(true);
    expect(res.errors.some((e) => e.field === 'qty' && e.code === 'INVALID_QTY')).toBe(true);
    expect(res.errors.some((e) => e.field === 'unitCostBase' && e.code === 'INVALID_UNIT_COST')).toBe(true);
    expect(res.errors.some((e) => e.field === 'batchCode' && e.code === 'EMPTY_BATCH_CODE')).toBe(true);
    expect(res.errors.some((e) => e.field === 'expiryDate' && e.code === 'INVALID_EXPIRY_DATE')).toBe(true);
  });
});
