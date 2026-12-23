import type { Batch, InventoryState, LedgerEntry, Product, ProductMetrics } from '../types/inventory.ts';
import type { Tone } from '../types/ui.ts';
import { addDaysIso, diffDaysIso } from './format.ts';

export const LEDGER_META: Record<LedgerEntry['type'], { label: string; tone: Tone }> = {
  PO_MASUK: { label: 'PO Masuk', tone: 'success' },
  JUAL_KELUAR: { label: 'Jual Keluar', tone: 'brand' },
  RETUR_MASUK: { label: 'Retur Layak', tone: 'success' },
  RETUR_RUSAK: { label: 'Retur Rusak', tone: 'warning' },
  OPNAME_KOREKSI: { label: 'Opname', tone: 'neutral' },
  WRITE_OFF: { label: 'Write-Off', tone: 'danger' },
};

export interface BatchLabel {
  text: string;
  tone: Tone;
  daysLeft: number;
}

export function describeBatch(batch: Batch, referenceDate: string): BatchLabel {
  const daysLeft = diffDaysIso(referenceDate, batch.expiryDate);
  if (batch.status === 'WRITTEN_OFF') {
    return { text: 'Di-write-off', tone: 'neutral', daysLeft };
  }
  if (batch.status === 'DEPLETED' || batch.remainingBaseQty === 0) {
    return { text: 'Habis', tone: 'neutral', daysLeft };
  }
  if (daysLeft < 0) {
    return { text: `Kedaluwarsa ${-daysLeft} hari lalu · karantina`, tone: 'danger', daysLeft };
  }
  if (daysLeft === 0) {
    return { text: 'Kedaluwarsa hari ini', tone: 'warning', daysLeft };
  }
  if (daysLeft <= 30) {
    return { text: `${daysLeft} hari lagi`, tone: 'warning', daysLeft };
  }
  return { text: 'Aktif', tone: 'success', daysLeft };
}

export interface StockStatus {
  text: string;
  tone: Tone;
}

export function describeStock(product: Product, metric: ProductMetrics): StockStatus {
  if (!product.isActive) {
    return { text: 'Nonaktif', tone: 'neutral' };
  }
  if (metric.availableStock === 0) {
    return { text: 'Habis', tone: 'danger' };
  }
  if (metric.isBelowReorderPoint) {
    return { text: 'Menipis', tone: 'warning' };
  }
  return { text: 'Aman', tone: 'success' };
}

export interface DailyPoint {
  date: string;
  revenue: number;
  grossProfit: number;
  transactionCount: number;
}

export interface PeriodKpiSummary {
  readonly days: number;
  readonly startDate: string;
  readonly endDate: string;
  readonly totalRevenue: number;
  readonly grossProfit: number;
  readonly marginPct: number;
  readonly transactionCount: number;
}

/**
 * Menghitung ringkasan KPI inklusif untuk rentang tanggal ISO (`startDate` s.d. `endDate`).
 * Digunakan bersama oleh periode rolling (`computePeriodKpiSummary`) dan periode kalender
 * (bulan berjalan / bulan lalu / tahun berjalan) agar seluruh lapisan memakai rumus identik.
 */
export function computeRangeKpiSummary(
  state: InventoryState,
  startDate: string,
  endDate: string,
): PeriodKpiSummary {
  const safeDays = Math.max(1, diffDaysIso(startDate, endDate) + 1);
  let totalRevenue = 0;
  let grossProfit = 0;
  let transactionCount = 0;

  for (const tx of state.transactions) {
    if (tx.businessDate >= startDate && tx.businessDate <= endDate) {
      totalRevenue += tx.totalRevenue;
      grossProfit += tx.grossProfit;
      transactionCount += 1;
    }
  }
  for (const ret of state.returns) {
    if (ret.businessDate >= startDate && ret.businessDate <= endDate) {
      totalRevenue -= ret.refundAmount;
      const profitDelta =
        ret.condition === 'SELLABLE' ? ret.refundAmount - ret.cogsReversed : ret.refundAmount;
      grossProfit -= profitDelta;
    }
  }

  const marginPct = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;
  return {
    days: safeDays,
    startDate,
    endDate,
    totalRevenue,
    grossProfit,
    marginPct,
    transactionCount,
  };
}

/**
 * DEF-012: Ringkasan KPI periode tunggal (pembilang & penyebut margin selalu berasal
 * dari rentang tanggal yang sama, tanpa clamping harian, dan aman terhadap pembagian nol).
 */
export function computePeriodKpiSummary(
  state: InventoryState,
  days = 30,
  referenceDate: string = state.referenceDate,
): PeriodKpiSummary {
  const safeDays = Math.max(1, Math.trunc(days));
  const startDate = addDaysIso(referenceDate, -(safeDays - 1));
  return computeRangeKpiSummary(state, startDate, referenceDate);
}

/** Omzet & laba kotor bersih harian (penjualan dikurangi retur) untuk `days` hari berakhir di `referenceDate`. */
export function buildDailyRevenueSeries(
  state: InventoryState,
  days = 30,
  referenceDate: string = state.referenceDate,
): DailyPoint[] {
  const revenueByDate = new Map<string, number>();
  const profitByDate = new Map<string, number>();
  const countByDate = new Map<string, number>();
  for (const tx of state.transactions) {
    revenueByDate.set(tx.businessDate, (revenueByDate.get(tx.businessDate) ?? 0) + tx.totalRevenue);
    profitByDate.set(tx.businessDate, (profitByDate.get(tx.businessDate) ?? 0) + tx.grossProfit);
    countByDate.set(tx.businessDate, (countByDate.get(tx.businessDate) ?? 0) + 1);
  }
  for (const ret of state.returns) {
    revenueByDate.set(ret.businessDate, (revenueByDate.get(ret.businessDate) ?? 0) - ret.refundAmount);
    const profitDelta = ret.condition === 'SELLABLE' ? ret.refundAmount - ret.cogsReversed : ret.refundAmount;
    profitByDate.set(ret.businessDate, (profitByDate.get(ret.businessDate) ?? 0) - profitDelta);
  }
  const points: DailyPoint[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = addDaysIso(referenceDate, -offset);
    points.push({
      date,
      revenue: revenueByDate.get(date) ?? 0,
      grossProfit: Math.max(0, profitByDate.get(date) ?? 0),
      transactionCount: countByDate.get(date) ?? 0,
    });
  }
  return points;
}
