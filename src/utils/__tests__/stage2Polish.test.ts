import { describe, expect, it } from 'vitest';
import {
  computeLinePromoDiscount,
  toEngineLines,
  type CartUiLine,
} from '../../components/cashier/useCart.ts';
import { createSeedState } from '../../data/seedData.ts';
import type { InventoryState } from '../../types/inventory.ts';
import { addDaysIso } from '../format.ts';
import { checkoutCart, previewFefoAllocation, processReturn } from '../inventoryEngine.ts';
import { computePeriodKpiSummary } from '../presentation.ts';

const REF_DATE = '2026-12-23';

function makeProductMap(state: InventoryState) {
  return new Map(state.products.map((p) => [p.id, p]));
}

describe('Final Polish Stage 2 — DEF-011 (Line-Level Margin Rescue Promo)', () => {
  it('1. promo pada keranjang tanpa diskon menghitung diskon tepat per baris & tanpa double discount', () => {
    const seed = createSeedState(REF_DATE);
    const productById = makeProductMap(seed);
    const lines: CartUiLine[] = [
      {
        lineId: 'l1',
        productId: 'prod-kop-001', // retail Rp135.000
        unitName: 'Pcs',
        qty: '1',
        priceTier: 'RETAIL',
        promoDiscountPct: 20,
        promoBatchCode: 'KOP-A01',
      },
    ];
    const engineLines = toEngineLines(lines, productById);
    expect(engineLines[0]?.discountAmount).toBe(27_000);

    const preview = previewFefoAllocation(seed, engineLines, 0);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.subtotalRevenue).toBe(135_000);
    expect(preview.totalDiscount).toBe(27_000);
    expect(preview.totalRevenue).toBe(108_000);
  });

  it('2. promo pada keranjang dengan diskon global sebelumnya tidak menimpa diskon transaksi', () => {
    const seed = createSeedState(REF_DATE);
    const productById = makeProductMap(seed);
    const lines: CartUiLine[] = [
      {
        lineId: 'l1',
        productId: 'prod-kop-001', // Rp135.000, promo 20% = Rp27.000
        unitName: 'Pcs',
        qty: '1',
        priceTier: 'RETAIL',
        promoDiscountPct: 20,
      },
      {
        lineId: 'l2',
        productId: 'prod-kop-002', // Rp92.000, tanpa promo
        unitName: 'Pcs',
        qty: '1',
        priceTier: 'RETAIL',
      },
    ];
    const globalTxDiscount = 15_000;
    const engineLines = toEngineLines(lines, productById);
    const preview = previewFefoAllocation(seed, engineLines, globalTxDiscount);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.subtotalRevenue).toBe(227_000);
    expect(preview.totalDiscount).toBe(42_000); // 27.000 line + 15.000 global
    expect(preview.totalRevenue).toBe(185_000);
  });

  it('3 & 4. promo pada qty > 1 dan perubahan kuantitas ikut memperbarui diskon baris secara proporsional', () => {
    const seed = createSeedState(REF_DATE);
    const productById = makeProductMap(seed);
    const kopi = productById.get('prod-kop-001')!;

    const lineQty2: CartUiLine = {
      lineId: 'l1',
      productId: kopi.id,
      unitName: 'Pcs',
      qty: '2',
      priceTier: 'RETAIL',
      promoDiscountPct: 10,
    };
    expect(computeLinePromoDiscount(lineQty2, kopi)).toBe(27_000); // 10% * 270.000

    const lineQty4: CartUiLine = { ...lineQty2, qty: '4' };
    expect(computeLinePromoDiscount(lineQty4, kopi)).toBe(54_000); // 10% * 540.000

    // Clamp > 100% agar tidak pernah menghasilkan total negatif
    const lineClamped: CartUiLine = { ...lineQty2, promoDiscountPct: 150 };
    expect(computeLinePromoDiscount(lineClamped, kopi)).toBe(270_000);
  });

  it('5. penghapusan produk promo menghilangkan diskon promo tanpa menyentuh diskon global item lain', () => {
    const seed = createSeedState(REF_DATE);
    const productById = makeProductMap(seed);
    const afterRemovePromo: CartUiLine[] = [
      {
        lineId: 'l2',
        productId: 'prod-kop-002', // Rp92.000
        unitName: 'Pcs',
        qty: '1',
        priceTier: 'RETAIL',
      },
    ];
    const preview = previewFefoAllocation(seed, toEngineLines(afterRemovePromo, productById), 10_000);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.totalDiscount).toBe(10_000);
    expect(preview.totalRevenue).toBe(82_000);
  });

  it('6. checkout & retur prorata menggunakan nilai bersih aktual pasca promo baris + diskon global', () => {
    const seed = createSeedState(REF_DATE);
    const productById = makeProductMap(seed);
    const lines: CartUiLine[] = [
      {
        lineId: 'l1',
        productId: 'prod-kop-001', // 135.000 * 2 = 270.000, promo 20% = 54.000 -> net 216.000
        unitName: 'Pcs',
        qty: '2',
        priceTier: 'RETAIL',
        promoDiscountPct: 20,
      },
    ];
    const checkout = checkoutCart(seed, {
      customerName: 'Uji Promo Checkout',
      paymentMethod: 'QRIS',
      transactionDiscount: 16_000, // total bayar akhir = 200.000
      lines: toEngineLines(lines, productById),
    });
    expect(checkout.ok).toBe(true);
    if (!checkout.ok) return;
    expect(checkout.record.totalDiscount).toBe(70_000);
    expect(checkout.record.totalRevenue).toBe(200_000);

    // Retur penuh 2 Pcs harus tepat Rp200.000 (tanpa over-refund)
    const ret = processReturn(checkout.nextState, {
      transactionId: checkout.record.id,
      lineId: 'l1',
      returnBaseQty: 2,
      condition: 'SELLABLE',
      reason: 'Uji retur promo baris',
    });
    expect(ret.ok).toBe(true);
    if (!ret.ok) return;
    expect(ret.record.refundAmount).toBe(200_000);
  });
});

describe('Final Polish Stage 2 — DEF-012 (Dashboard KPI Margin Period Consistency)', () => {
  it('1–4. menghitung omzet, laba kotor, & margin dari rentang 7/14/30 hari yang sama dan mengecualikan transaksi di luar rentang', () => {
    const seed = createSeedState(REF_DATE);
    const p7 = computePeriodKpiSummary(seed, 7, REF_DATE);
    const p14 = computePeriodKpiSummary(seed, 14, REF_DATE);
    const p30 = computePeriodKpiSummary(seed, 30, REF_DATE);

    expect(p7.days).toBe(7);
    expect(p14.days).toBe(14);
    expect(p30.days).toBe(30);

    // Konsistensi pembilang & penyebut margin di setiap rentang
    for (const p of [p7, p14, p30]) {
      const expectedMargin = p.totalRevenue > 0 ? (p.grossProfit / p.totalRevenue) * 100 : 0;
      expect(p.marginPct).toBeCloseTo(expectedMargin, 6);
    }

    // Semakin lebar rentang, omzet seed bersifat monoton tidak turun
    expect(p30.totalRevenue).toBeGreaterThanOrEqual(p14.totalRevenue);
    expect(p14.totalRevenue).toBeGreaterThanOrEqual(p7.totalRevenue);

    // Tambahkan transaksi historis 45 hari lalu -> harus dikecualikan dari 7, 14, dan 30 hari
    const oldDate = addDaysIso(REF_DATE, -45);
    const withOldTx: InventoryState = {
      ...seed,
      transactions: [
        ...seed.transactions,
        {
          ...seed.transactions[0]!,
          id: 'tx-old-45d',
          invoiceNumber: 'INV-OLD-45D',
          businessDate: oldDate,
          totalRevenue: 9_999_999,
          grossProfit: 5_000_000,
        },
      ],
    };
    const p30After = computePeriodKpiSummary(withOldTx, 30, REF_DATE);
    expect(p30After.totalRevenue).toBe(p30.totalRevenue);
    expect(p30After.grossProfit).toBe(p30.grossProfit);
  });

  it('5. menangani kondisi tanpa transaksi tanpa NaN / Infinity (marginPct = 0)', () => {
    const emptyState: InventoryState = {
      ...createSeedState(REF_DATE),
      transactions: [],
      returns: [],
    };
    const p7 = computePeriodKpiSummary(emptyState, 7, REF_DATE);
    expect(p7.totalRevenue).toBe(0);
    expect(p7.grossProfit).toBe(0);
    expect(p7.marginPct).toBe(0);
    expect(p7.transactionCount).toBe(0);
    expect(Number.isFinite(p7.marginPct)).toBe(true);
  });

  it('6. konsisten menghitung laba kotor bersih saat terdapat retur (tidak di-clamp harian ke 0)', () => {
    const seed = createSeedState(REF_DATE);
    const tx = seed.transactions.at(-1)!;
    const item = tx.items[0]!;
    const ret = processReturn(seed, {
      transactionId: tx.id,
      lineId: item.lineId,
      returnBaseQty: item.baseQty,
      condition: 'DAMAGED',
      reason: 'Uji retur rusak dalam periode',
      businessDate: REF_DATE,
    });
    expect(ret.ok).toBe(true);
    if (!ret.ok) return;

    const p30Before = computePeriodKpiSummary(seed, 30, REF_DATE);
    const p30After = computePeriodKpiSummary(ret.nextState, 30, REF_DATE);
    expect(p30After.totalRevenue).toBe(p30Before.totalRevenue - ret.record.refundAmount);
    expect(p30After.grossProfit).toBe(p30Before.grossProfit - ret.record.refundAmount);
  });
});
