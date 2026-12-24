import { describe, expect, it } from 'vitest';
import { createSeedState } from '../../data/seedData.ts';
import { queryBiCopilot } from '../../services/biCopilotService.ts';
import type { Batch, InventoryState } from '../../types/inventory.ts';
import { buildBiContextSnapshot } from '../biAnalytics.ts';
import { addDaysIso } from '../format.ts';

const REF_DATE = '2026-12-23';

function makeBatch(overrides: Partial<Batch> & { id: string; batchCode: string; expiryDate: string }): Batch {
  return {
    productId: 'prod-kop-001',
    receivedAt: `${REF_DATE}T08:00:00+07:00`,
    unitCost: 100_000,
    initialBaseQty: 20,
    remainingBaseQty: 10,
    status: 'ACTIVE',
    poId: 'po-test',
    ...overrides,
  };
}

describe('biAnalytics — Rekomendasi FEFO per batch (0–30 hari) & RBAC', () => {
  it('menghasilkan rekomendasi individual tanpa penggabungan pada batas 0, 7, 8, 14, 15, dan 30 hari serta mengecualikan >30 hari', () => {
    const base = createSeedState(REF_DATE);
    const customBatches: Batch[] = [
      makeBatch({ id: 'b-30', batchCode: 'B-H30', expiryDate: addDaysIso(REF_DATE, 30), remainingBaseQty: 5 }),
      makeBatch({ id: 'b-15', batchCode: 'B-H15', expiryDate: addDaysIso(REF_DATE, 15), remainingBaseQty: 6 }),
      makeBatch({ id: 'b-14', batchCode: 'B-H14', expiryDate: addDaysIso(REF_DATE, 14), remainingBaseQty: 7 }),
      makeBatch({ id: 'b-08', batchCode: 'B-H08', expiryDate: addDaysIso(REF_DATE, 8), remainingBaseQty: 8 }),
      makeBatch({ id: 'b-07', batchCode: 'B-H07', expiryDate: addDaysIso(REF_DATE, 7), remainingBaseQty: 9 }),
      makeBatch({ id: 'b-00', batchCode: 'B-H00', expiryDate: addDaysIso(REF_DATE, 0), remainingBaseQty: 4 }),
      makeBatch({ id: 'b-31', batchCode: 'B-H31', expiryDate: addDaysIso(REF_DATE, 31), remainingBaseQty: 10 }),
    ];
    const state: InventoryState = { ...base, batches: customBatches };

    const snap = buildBiContextSnapshot(state, 30, REF_DATE);
    const fefoRecs = snap.recommendations.filter((r) => r.id.startsWith('rec-fefo-'));

    // Tepat 6 rekomendasi (0, 7, 8, 14, 15, 30); hari ke-31 dikecualikan
    expect(fefoRecs.map((r) => r.id)).toEqual([
      'rec-fefo-b-00',
      'rec-fefo-b-07',
      'rec-fefo-b-08',
      'rec-fefo-b-14',
      'rec-fefo-b-15',
      'rec-fefo-b-30',
    ]);

    // Prioritas sesuai rentang & isi wajib (batchCode, qty, exp, HPP)
    expect(fefoRecs.map((r) => r.priority)).toEqual(['HIGH', 'HIGH', 'MEDIUM', 'MEDIUM', 'LOW', 'LOW']);
    expect(fefoRecs[0]!.title).toContain('B-H00');
    expect(fefoRecs[0]!.reason).toMatch(/clearance segera/i);
    expect(fefoRecs[0]!.reason).toMatch(/diskon.*margin/i);
    expect(fefoRecs[0]!.supportingData).toContain(`4 `);
    expect(fefoRecs[0]!.supportingData).toContain(addDaysIso(REF_DATE, 0));
    expect(fefoRecs[0]!.supportingData).toContain('Rp400.000');

    expect(fefoRecs[2]!.reason).toMatch(/bundling|promo terarah/i);
    expect(fefoRecs[4]!.reason).toMatch(/FEFO/i);
  });

  it('menghasilkan rekomendasi terpisah untuk banyak batch dalam rentang tanggal sama tanpa duplikasi', () => {
    const base = createSeedState(REF_DATE);
    const state: InventoryState = {
      ...base,
      batches: [
        makeBatch({ id: 'b-same-a', batchCode: 'LOT-A', expiryDate: addDaysIso(REF_DATE, 3), remainingBaseQty: 5 }),
        makeBatch({ id: 'b-same-b', batchCode: 'LOT-B', expiryDate: addDaysIso(REF_DATE, 3), remainingBaseQty: 8 }),
        makeBatch({ id: 'b-same-c', batchCode: 'LOT-C', expiryDate: addDaysIso(REF_DATE, 10), remainingBaseQty: 6 }),
        makeBatch({ id: 'b-same-d', batchCode: 'LOT-D', expiryDate: addDaysIso(REF_DATE, 10), remainingBaseQty: 9 }),
      ],
    };

    const snap = buildBiContextSnapshot(state, 30, REF_DATE);
    const ids = snap.recommendations.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);

    const fefoIds = ids.filter((id) => id.startsWith('rec-fefo-'));
    expect(fefoIds).toEqual([
      'rec-fefo-b-same-a',
      'rec-fefo-b-same-b',
      'rec-fefo-b-same-c',
      'rec-fefo-b-same-d',
    ]);
  });

  it('mengecualikan batch expired, QUARANTINED, DEPLETED, WRITTEN_OFF, dan stok nol dari rekomendasi clearance', () => {
    const base = createSeedState(REF_DATE);
    const state: InventoryState = {
      ...base,
      batches: [
        makeBatch({ id: 'b-exp', batchCode: 'B-EXP', expiryDate: addDaysIso(REF_DATE, -1), status: 'ACTIVE', remainingBaseQty: 5 }),
        makeBatch({ id: 'b-quar', batchCode: 'B-QUAR', expiryDate: addDaysIso(REF_DATE, 5), status: 'QUARANTINED', remainingBaseQty: 5 }),
        makeBatch({ id: 'b-depl', batchCode: 'B-DEPL', expiryDate: addDaysIso(REF_DATE, 5), status: 'DEPLETED', remainingBaseQty: 0 }),
        makeBatch({ id: 'b-wo', batchCode: 'B-WO', expiryDate: addDaysIso(REF_DATE, 5), status: 'WRITTEN_OFF', remainingBaseQty: 0 }),
        makeBatch({ id: 'b-zero', batchCode: 'B-ZERO', expiryDate: addDaysIso(REF_DATE, 5), status: 'ACTIVE', remainingBaseQty: 0 }),
        makeBatch({ id: 'b-ok', batchCode: 'B-OK', expiryDate: addDaysIso(REF_DATE, 5), status: 'ACTIVE', remainingBaseQty: 3 }),
      ],
    };

    const snap = buildBiContextSnapshot(state, 30, REF_DATE);
    const fefoRecs = snap.recommendations.filter((r) => r.id.startsWith('rec-fefo-'));
    expect(fefoRecs.map((r) => r.id)).toEqual(['rec-fefo-b-ok']);
    expect(snap.expiry.expiredBatches.map((b) => b.batchId)).toEqual(['b-exp']);
  });

  it('mengurutkan seluruh rekomendasi berdasarkan prioritas HIGH -> MEDIUM -> LOW', () => {
    const base = createSeedState(REF_DATE);
    const state: InventoryState = {
      ...base,
      batches: [
        ...base.batches,
        makeBatch({ id: 'b-high', batchCode: 'B-HI', expiryDate: addDaysIso(REF_DATE, 2), remainingBaseQty: 5 }),
        makeBatch({ id: 'b-med', batchCode: 'B-MD', expiryDate: addDaysIso(REF_DATE, 11), remainingBaseQty: 5 }),
        makeBatch({ id: 'b-low', batchCode: 'B-LO', expiryDate: addDaysIso(REF_DATE, 25), remainingBaseQty: 5 }),
      ],
    };

    const snap = buildBiContextSnapshot(state, 30, REF_DATE);
    const rank = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const;
    for (let i = 1; i < snap.recommendations.length; i += 1) {
      expect(rank[snap.recommendations[i]!.priority]).toBeGreaterThanOrEqual(
        rank[snap.recommendations[i - 1]!.priority],
      );
    }
  });

  it('RBAC menyembunyikan nominal HPP & item profit pada respons rekomendasi Copilot untuk Kasir/Gudang dan tetap read-only', async () => {
    const base = createSeedState(REF_DATE);
    const beforeBatches = base.batches.reduce((s, b) => s + b.remainingBaseQty, 0);

    const ownerRes = await queryBiCopilot(base, 'Berikan rekomendasi prioritas hari ini', 30, {
      canViewFinancials: true,
      canViewCogs: true,
    });
    expect(ownerRes.items.some((i) => i.detail.includes('HPP Rp'))).toBe(true);

    const kasirRes = await queryBiCopilot(base, 'Berikan rekomendasi prioritas hari ini', 30, {
      canViewFinancials: false,
      canViewCogs: false,
    });
    for (const item of kasirRes.items) {
      expect(item.detail).not.toMatch(/HPP\s+Rp|omzet\s+bersih\s+Rp|total\s+PO\s+Rp/i);
    }
    expect(kasirRes.notes.some((n) => /disembunyikan/i.test(n))).toBe(true);

    // Pastikan read-only
    expect(base.batches.reduce((s, b) => s + b.remainingBaseQty, 0)).toBe(beforeBatches);
  });
});
