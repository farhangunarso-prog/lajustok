import { describe, expect, it } from 'vitest';
import { createSeedState, DEMO_SPLIT_BATCH_PRODUCT_ID } from '../../data/seedData.ts';
import { checkoutCart, computeMetrics, processReturn, reconcileOpname } from '../inventoryEngine.ts';
import {
  buildDraftPOsBySupplier,
  evaluateJudgeGuideProgress,
  formatDaysOfInventory,
  getFefoPromoSuggestions,
  summarizeBackupState,
  verifyLedgerIntegrity,
} from '../phase3Helpers.ts';
import { createInitialSessionMetrics } from '../storage.ts';

const REF_DATE = '2026-12-22';

describe('phase3Helpers — Draf PO, daysOfInventory, Saran Promo FEFO & Detektor Uji Juri', () => {
  it('mengelompokkan SKU di bawah reorderPoint per supplier dalam satuan beli utama', () => {
    const state = createSeedState(REF_DATE);
    const groups = buildDraftPOsBySupplier(state, REF_DATE);

    expect(groups.length).toBeGreaterThanOrEqual(2);
    for (const group of groups) {
      expect(group.items.length).toBeGreaterThan(0);
      expect(group.totalEstimatedCost).toBeGreaterThan(0);
      for (const item of group.items) {
        expect(item.availableStock).toBeLessThan(item.reorderPoint);
        expect(item.suggestedOrderQty).toBeGreaterThanOrEqual(1);
        expect(item.suggestedBaseQty).toBe(item.suggestedOrderQty * item.purchaseUnitFactor);
      }
    }
  });

  it('menangani daysOfInventory === null dengan label "Belum ada pergerakan"', () => {
    const state = createSeedState(REF_DATE);
    const metrics = computeMetrics(state, REF_DATE);
    const sedotan = metrics.byProduct.get('prod-kms-002');

    expect(sedotan?.daysOfInventory).toBeNull();
    expect(formatDaysOfInventory(sedotan?.daysOfInventory ?? null)).toBe('Belum ada pergerakan');
    expect(formatDaysOfInventory(14)).toBe('14 hari');
  });

  it('menghasilkan saran promo FEFO hanya untuk batch aktif 0..30 hari dan mengecualikan batch kedaluwarsa', () => {
    const state = createSeedState(REF_DATE);
    const promo = getFefoPromoSuggestions(state, REF_DATE);

    expect(promo.suggestions.length).toBeGreaterThanOrEqual(2);
    expect(promo.totalAtRiskValue).toBeGreaterThan(0);
    // Batch kedaluwarsa CRM-EXP01 TIDAK boleh masuk saran promo
    expect(promo.suggestions.some((s) => s.batch.batchCode === 'CRM-EXP01')).toBe(false);
    // Semua saran berada dalam rentang 0..30 hari dan memiliki tier yang sesuai
    for (const item of promo.suggestions) {
      expect(item.daysLeft).toBeGreaterThanOrEqual(0);
      expect(item.daysLeft).toBeLessThanOrEqual(30);
      if (item.daysLeft <= 7) {
        expect(item.tier).toBe('URGENT_CLEARANCE');
      } else if (item.daysLeft <= 14) {
        expect(item.tier).toBe('WHOLESALE_BUNDLE');
      } else {
        expect(item.tier).toBe('FEFO_PRIORITY');
      }
    }
  });

  it('mendeteksi progres Panduan Uji Juri 60 Detik dari state & ledger nyata (0/3 -> 3/3)', () => {
    const seed = createSeedState(REF_DATE);
    let session = createInitialSessionMetrics(seed);

    // Awal: 0/3
    const initial = evaluateJudgeGuideProgress(seed, session);
    expect(initial).toEqual({
      splitBatchFefoDone: false,
      oversellingBlockedDone: false,
      returnOrOpnameDone: false,
      completedCount: 0,
      totalCount: 3,
    });

    // 1. Lakukan checkout split-batch FEFO (1 Dus = 12 Pcs pada SKU demo split-batch)
    const txRes = checkoutCart(seed, {
      customerName: 'Juri AXIS',
      paymentMethod: 'QRIS',
      lines: [
        {
          lineId: 'l-demo',
          productId: DEMO_SPLIT_BATCH_PRODUCT_ID,
          unitName: 'Dus',
          qty: 1,
          priceTier: 'RETAIL',
        },
      ],
    });
    expect(txRes.ok).toBe(true);
    if (!txRes.ok) return;

    const afterFefo = evaluateJudgeGuideProgress(txRes.nextState, session);
    expect(afterFefo.splitBatchFefoDone).toBe(true);
    expect(afterFefo.completedCount).toBe(1);

    // 2. Catat pemblokiran overselling
    session = { ...session, oversellingBlockedCount: 1 };
    const afterOversell = evaluateJudgeGuideProgress(txRes.nextState, session);
    expect(afterOversell.oversellingBlockedDone).toBe(true);
    expect(afterOversell.completedCount).toBe(2);

    // 3a. Deteksi retur
    const retRes = processReturn(txRes.nextState, {
      transactionId: txRes.record.id,
      lineId: 'l-demo',
      returnBaseQty: 2,
      condition: 'SELLABLE',
      reason: 'Uji retur juri',
    });
    expect(retRes.ok).toBe(true);
    if (!retRes.ok) return;

    const afterReturn = evaluateJudgeGuideProgress(retRes.nextState, session);
    expect(afterReturn.returnOrOpnameDone).toBe(true);
    expect(afterReturn.completedCount).toBe(3);

    // 3b. Verifikasi opname saja juga mendeteksi langkah 3
    const firstActiveBatch = txRes.nextState.batches.find((b) => b.remainingBaseQty > 0)!;
    const opRes = reconcileOpname(txRes.nextState, {
      batchId: firstActiveBatch.id,
      physicalBaseQty: firstActiveBatch.remainingBaseQty - 1,
      reason: 'Uji opname juri',
    });
    expect(opRes.ok).toBe(true);
    if (!opRes.ok) return;
    expect(evaluateJudgeGuideProgress(opRes.nextState, session).returnOrOpnameDone).toBe(true);
  });

  it('meringkas isi state backup JSON dengan akurat', () => {
    const seed = createSeedState(REF_DATE);
    const summary = summarizeBackupState(seed);

    expect(summary).toEqual({
      skuCount: seed.products.length,
      batchCount: seed.batches.length,
      transactionCount: seed.transactions.length,
      ledgerCount: seed.ledger.length,
      referenceDate: REF_DATE,
    });
  });
});

describe('phase3Helpers — Boundary Tier Promo, Pembulatan Draf PO & Proteksi Impor', () => {
  it('memetakan batas tepat 0/7/8/14/15/30 hari ke tier promo yang benar dan mengecualikan -1 serta 31 hari', () => {
    const seed = createSeedState(REF_DATE);
    const baseBatch = seed.batches[0]!;
    const makeBatch = (id: string, expiryDate: string) => ({
      ...baseBatch,
      id,
      batchCode: `BND-${id}`,
      expiryDate,
      remainingBaseQty: 4,
      status: 'ACTIVE' as const,
    });

    const customState = {
      ...seed,
      batches: [
        makeBatch('exp-minus-1', '2026-12-21'), // -1 hari (expired -> EXCLUDE)
        makeBatch('d0', '2026-12-22'),          // 0 hari -> URGENT_CLEARANCE
        makeBatch('d7', '2026-12-29'),          // 7 hari -> URGENT_CLEARANCE
        makeBatch('d8', '2026-12-30'),          // 8 hari -> WHOLESALE_BUNDLE
        makeBatch('d14', '2027-01-05'),         // 14 hari -> WHOLESALE_BUNDLE
        makeBatch('d15', '2027-01-06'),         // 15 hari -> FEFO_PRIORITY
        makeBatch('d30', '2027-01-21'),         // 30 hari -> FEFO_PRIORITY
        makeBatch('d31', '2027-01-22'),         // 31 hari -> EXCLUDE
      ],
    };

    const promo = getFefoPromoSuggestions(customState, REF_DATE);
    const byId = new Map(promo.suggestions.map((s) => [s.batch.id, s.tier]));

    expect(byId.has('exp-minus-1')).toBe(false);
    expect(byId.has('d31')).toBe(false);
    expect(byId.get('d0')).toBe('URGENT_CLEARANCE');
    expect(byId.get('d7')).toBe('URGENT_CLEARANCE');
    expect(byId.get('d8')).toBe('WHOLESALE_BUNDLE');
    expect(byId.get('d14')).toBe('WHOLESALE_BUNDLE');
    expect(byId.get('d15')).toBe('FEFO_PRIORITY');
    expect(byId.get('d30')).toBe('FEFO_PRIORITY');
    expect(promo.suggestions).toHaveLength(6);
  });

  it('membulatkan Draf PO ke atas (Math.ceil) dalam satuan beli utama', () => {
    const seed = createSeedState(REF_DATE);
    // Tepung: available 8 Kg, ROP 20 Kg, targetStock 75 Kg, deficit 67 Kg, Karung = 25 Kg -> ceil(67/25) = 3 Karung (75 Kg)
    const groups = buildDraftPOsBySupplier(seed, REF_DATE);
    const bakingGroup = groups.find((g) => g.supplierId === 'sup-baking');
    const tepungItem = bakingGroup?.items.find((i) => i.productId === 'prod-tep-001');

    expect(tepungItem).toBeDefined();
    expect(tepungItem?.purchaseUnitName).toBe('Karung');
    expect(tepungItem?.suggestedOrderQty).toBe(3);
    expect(tepungItem?.suggestedBaseQty).toBe(75);
  });

  it('menjaga formatDaysOfInventory aman dari NaN dan Infinity', () => {
    expect(formatDaysOfInventory(Number.NaN)).toBe('Belum ada pergerakan');
    expect(formatDaysOfInventory(Number.POSITIVE_INFINITY)).toBe('Belum ada pergerakan');
  });
});

describe('verifyLedgerIntegrity — Audit Real-Time Saldo Batch vs Ledger', () => {
  it('melaporkan 100% konsisten pada state seed dan mendeteksi ketidaksesuaian jika saldo dimanipulasi', () => {
    const seed = createSeedState(REF_DATE);
    const okReport = verifyLedgerIntegrity(seed);
    expect(okReport.isConsistent).toBe(true);
    expect(okReport.consistentBatchCount).toBe(seed.batches.length);
    expect(okReport.mismatchedBatchCodes).toEqual([]);

    const firstBatch = seed.batches[0]!;
    const tampered = {
      ...seed,
      batches: seed.batches.map((b, i) => (i === 0 ? { ...b, remainingBaseQty: b.remainingBaseQty + 5 } : b)),
    };
    const badReport = verifyLedgerIntegrity(tampered);
    expect(badReport.isConsistent).toBe(false);
    expect(badReport.mismatchedBatchCodes).toEqual([firstBatch.batchCode]);
  });
});
