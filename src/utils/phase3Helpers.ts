import type { Batch, InventoryState, Product, SuggestedOrderGroup } from '../types/inventory.ts';
import type { Tone } from '../types/ui.ts';
import { diffDaysIso, formatInteger } from './format.ts';
import { computeMetrics, getExpiringSoonBatches } from './inventoryEngine.ts';
import type { DemoSessionMetrics } from './storage.ts';

export type PromoTier = 'URGENT_CLEARANCE' | 'WHOLESALE_BUNDLE' | 'FEFO_PRIORITY';

export interface FefoPromoSuggestion {
  readonly batch: Batch;
  readonly product: Product;
  readonly daysLeft: number;
  readonly atRiskValue: number;
  readonly tier: PromoTier;
  readonly tierLabel: string;
  readonly suggestedDiscountRange: string;
  readonly recommendation: string;
  readonly tone: Tone;
}

export interface FefoPromoSummary {
  readonly suggestions: readonly FefoPromoSuggestion[];
  readonly totalAtRiskValue: number;
}

export interface JudgeGuideProgress {
  readonly splitBatchFefoDone: boolean;
  readonly oversellingBlockedDone: boolean;
  readonly returnOrOpnameDone: boolean;
  readonly completedCount: number;
  readonly totalCount: 3;
}

export interface BackupSummary {
  readonly skuCount: number;
  readonly batchCount: number;
  readonly transactionCount: number;
  readonly ledgerCount: number;
  readonly referenceDate: string;
}

export function formatDaysOfInventory(days: number | null): string {
  if (days === null || !Number.isFinite(days)) {
    return 'Belum ada pergerakan';
  }
  return `${formatInteger(days)} hari`;
}

export function buildDraftPOsBySupplier(
  state: InventoryState,
  referenceDate: string = state.referenceDate,
): readonly SuggestedOrderGroup[] {
  return computeMetrics(state, referenceDate).suggestedOrdersBySupplier;
}

/**
 * Menghasilkan saran promo operasional bertingkat (heuristik, bukan prediksi AI)
 * HANYA untuk batch aktif yang kedaluwarsa dalam 0..30 hari.
 * Batch yang sudah kedaluwarsa (< referenceDate) selalu dikecualikan.
 */
export function getFefoPromoSuggestions(
  state: InventoryState,
  referenceDate: string = state.referenceDate,
): FefoPromoSummary {
  const productById = new Map(state.products.map((p) => [p.id, p]));
  const expiring = getExpiringSoonBatches(state, 30, referenceDate);
  const suggestions: FefoPromoSuggestion[] = [];
  let totalAtRiskValue = 0;

  for (const batch of expiring) {
    const product = productById.get(batch.productId);
    if (!product) {
      continue;
    }
    const daysLeft = diffDaysIso(referenceDate, batch.expiryDate);
    if (daysLeft < 0 || daysLeft > 30) {
      continue;
    }
    const atRiskValue = batch.remainingBaseQty * batch.unitCost;
    totalAtRiskValue += atRiskValue;

    if (daysLeft <= 7) {
      suggestions.push({
        batch,
        product,
        daysLeft,
        atRiskValue,
        tier: 'URGENT_CLEARANCE',
        tierLabel: 'Clearance 0–7 hari',
        suggestedDiscountRange: '25–35%',
        recommendation: 'Prioritas clearance cepat: diskon 25–35% atau paket promo harian.',
        tone: 'danger',
      });
    } else if (daysLeft <= 14) {
      suggestions.push({
        batch,
        product,
        daysLeft,
        atRiskValue,
        tier: 'WHOLESALE_BUNDLE',
        tierLabel: 'Bundling 8–14 hari',
        suggestedDiscountRange: '10–20%',
        recommendation: 'Tawarkan bundling atau potongan 10–20% ke pelanggan grosir.',
        tone: 'warning',
      });
    } else {
      suggestions.push({
        batch,
        product,
        daysLeft,
        atRiskValue,
        tier: 'FEFO_PRIORITY',
        tierLabel: 'Prioritas FEFO 15–30 hari',
        suggestedDiscountRange: '0–5%',
        recommendation: 'Prioritaskan alur keluar pertama FEFO & pantau harian.',
        tone: 'brand',
      });
    }
  }

  return { suggestions, totalAtRiskValue };
}

/**
 * Mendeteksi progres 3 skenario uji juri 60 detik secara objektif dari ledger & sesi aktual.
 */
export function evaluateJudgeGuideProgress(
  state: InventoryState,
  session: DemoSessionMetrics,
): JudgeGuideProgress {
  const baselineIds = new Set(session.baselineLedgerIds);
  const newEntries = state.ledger.filter((entry) => !baselineIds.has(entry.id));

  // 1. Split-Batch FEFO: ada transaksi JUAL_KELUAR baru yang memotong >= 2 batch berbeda untuk 1 SKU sama
  const batchesPerTxSku = new Map<string, Set<string>>();
  let splitBatchFefoDone = false;
  let returnOrOpnameDone = false;

  for (const entry of newEntries) {
    if (entry.type === 'JUAL_KELUAR') {
      const key = `${entry.referenceId}::${entry.productId}`;
      let batchSet = batchesPerTxSku.get(key);
      if (!batchSet) {
        batchSet = new Set<string>();
        batchesPerTxSku.set(key, batchSet);
      }
      batchSet.add(entry.batchId);
      if (batchSet.size >= 2) {
        splitBatchFefoDone = true;
      }
    } else if (
      entry.type === 'RETUR_MASUK' ||
      entry.type === 'RETUR_RUSAK' ||
      entry.type === 'OPNAME_KOREKSI'
    ) {
      returnOrOpnameDone = true;
    }
  }

  const oversellingBlockedDone = session.oversellingBlockedCount > 0;
  const completedCount =
    Number(splitBatchFefoDone) + Number(oversellingBlockedDone) + Number(returnOrOpnameDone);

  return {
    splitBatchFefoDone,
    oversellingBlockedDone,
    returnOrOpnameDone,
    completedCount,
    totalCount: 3,
  };
}

export function summarizeBackupState(state: InventoryState): BackupSummary {
  return {
    skuCount: state.products.length,
    batchCount: state.batches.length,
    transactionCount: state.transactions.length,
    ledgerCount: state.ledger.length,
    referenceDate: state.referenceDate,
  };
}

export interface LedgerIntegrityReport {
  readonly isConsistent: boolean;
  readonly totalBatchesChecked: number;
  readonly consistentBatchCount: number;
  readonly mismatchedBatchCodes: readonly string[];
}

/**
 * Memverifikasi secara real-time bahwa setiap `batch.remainingBaseQty`
 * cocok 100% dengan akumulasi `qtyDeltaBase` pada immutable stock ledger.
 */
export function verifyLedgerIntegrity(state: InventoryState): LedgerIntegrityReport {
  const sumByBatch = new Map<string, number>();
  for (const entry of state.ledger) {
    sumByBatch.set(entry.batchId, (sumByBatch.get(entry.batchId) ?? 0) + entry.qtyDeltaBase);
  }

  const mismatchedBatchCodes: string[] = [];
  for (const batch of state.batches) {
    const ledgerSum = sumByBatch.get(batch.id) ?? 0;
    if (ledgerSum !== batch.remainingBaseQty) {
      mismatchedBatchCodes.push(batch.batchCode);
    }
  }

  return {
    isConsistent: mismatchedBatchCodes.length === 0,
    totalBatchesChecked: state.batches.length,
    consistentBatchCount: state.batches.length - mismatchedBatchCodes.length,
    mismatchedBatchCodes,
  };
}
