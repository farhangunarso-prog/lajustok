import type { InventoryState } from '../types/inventory.ts';
import { addDaysIso, diffDaysIso } from './format.ts';
import { computeMetrics, getExpiredBatches } from './inventoryEngine.ts';
import { getFefoPromoSuggestions } from './phase3Helpers.ts';
import { computePeriodKpiSummary } from './presentation.ts';

export type BiPeriodDays = 7 | 14 | 30;

export interface BiPeriodComparison {
  readonly days: BiPeriodDays;
  readonly startDate: string;
  readonly endDate: string;
  readonly revenue: number;
  readonly grossProfit: number;
  readonly marginPct: number;
  readonly transactionCount: number;
  readonly prevStartDate: string;
  readonly prevEndDate: string;
  readonly prevRevenue: number;
  readonly prevGrossProfit: number;
  readonly prevTransactionCount: number;
  /** `null` jika periode sebelumnya bernilai 0 (menghindari pembagian nol / klaim % palsu). */
  readonly revenueDeltaPct: number | null;
  readonly profitDeltaPct: number | null;
  readonly peakDay: { readonly date: string; readonly revenue: number } | null;
  readonly avgOrderValue: number;
}

export interface BiInventoryItem {
  readonly productId: string;
  readonly sku: string;
  readonly name: string;
  readonly baseUnit: string;
  readonly availableStock: number;
  readonly reorderPoint: number;
  readonly targetStock: number;
  readonly daysOfInventory: number | null;
  readonly estimatedRestockQty: number;
  readonly estimatedRestockCost: number;
}

export interface BiExpiryBatchItem {
  readonly batchId: string;
  readonly batchCode: string;
  readonly productId: string;
  readonly sku: string;
  readonly productName: string;
  readonly baseUnit: string;
  readonly remainingBaseQty: number;
  readonly expiryDate: string;
  readonly daysLeft: number;
  readonly unitCost: number;
  readonly atRiskValue: number;
  readonly statusLabel: 'KEDALUWARSA' | 'KRITIS_7H' | 'WASPADA_14H' | 'PANTAU_30H';
}

export interface BiProductPerformance {
  readonly productId: string;
  readonly sku: string;
  readonly name: string;
  readonly category: string;
  readonly baseUnit: string;
  readonly qtySold: number;
  readonly netRevenue: number;
  readonly cogs: number;
  readonly grossProfit: number;
  readonly marginPct: number | null;
  readonly availableStock: number;
}

export interface BiCategoryPerformance {
  readonly category: string;
  readonly skuCount: number;
  readonly netRevenue: number;
  readonly grossProfit: number;
  readonly marginPct: number | null;
}

export interface BiRecommendation {
  readonly id: string;
  readonly priority: 'HIGH' | 'MEDIUM' | 'LOW';
  readonly category: 'RESTOCK' | 'FEFO_EXPIRY' | 'PROFIT' | 'SALES';
  readonly title: string;
  readonly reason: string;
  readonly supportingData: string;
  readonly supportingDataNoCogs?: string;
}

/**
 * Structured BI Context Snapshot: hanya memuat agregasi relevan & terverifikasi
 * (TIDAK pernah mengirim dump database mentah atau data PII pelanggan ke model eksternal).
 */
export interface BiSupplierSummary {
  readonly supplierId: string;
  readonly name: string;
  readonly phone: string;
  readonly leadTimeDays: number;
  readonly activeSkuCount: number;
  readonly lowStockSkuCount: number;
  readonly suggestedPoItems: number;
  readonly suggestedPoCost: number;
  readonly purchaseOrderCount: number;
}

export interface BiContextSnapshot {
  readonly referenceDate: string;
  readonly periodDays: BiPeriodDays;
  readonly hasAnyTransactions: boolean;
  readonly hasTransactionsInPeriod: boolean;
  readonly business: BiPeriodComparison;
  readonly inventory: {
    readonly totalActiveSku: number;
    readonly totalAvailableUnits: number;
    readonly totalInventoryValue: number;
    readonly lowStockItems: readonly BiInventoryItem[];
    readonly overstockItems: readonly BiInventoryItem[];
    readonly totalRestockEstimate: number;
    readonly suggestedPoSupplierCount: number;
  };
  readonly suppliers: {
    readonly totalSuppliers: number;
    readonly totalPurchaseOrders: number;
    readonly items: readonly BiSupplierSummary[];
    readonly priorityRestockSuppliers: readonly BiSupplierSummary[];
  };
  readonly expiry: {
    readonly expiredBatches: readonly BiExpiryBatchItem[];
    readonly expiringSoonBatches: readonly BiExpiryBatchItem[];
    readonly totalExpiredLossRisk: number;
    readonly totalExpiringSoonRisk: number;
  };
  readonly sales: {
    /** Alias default ranking berdasarkan omzet bersih (`topProductsByRevenue`). */
    readonly topProducts: readonly BiProductPerformance[];
    readonly topProductsByRevenue: readonly BiProductPerformance[];
    readonly topProductsByQty: readonly BiProductPerformance[];
    readonly topProductsByGrossProfit: readonly BiProductPerformance[];
    readonly slowProducts: readonly BiProductPerformance[];
    readonly categoryBreakdown: readonly BiCategoryPerformance[];
    readonly paymentMix: readonly { readonly method: string; readonly count: number }[];
  };
  readonly profit: {
    readonly totalCogsInPeriod: number;
    readonly lowestMarginProducts: readonly BiProductPerformance[];
    readonly totalWriteOffLossInPeriod: number;
    readonly avgMarginPct: number | null;
  };
  readonly recommendations: readonly BiRecommendation[];
}

function computeDeltaPct(current: number, previous: number): number | null {
  if (previous <= 0) {
    return null;
  }
  return ((current - previous) / previous) * 100;
}

/**
 * Menghitung snapshot BI terverifikasi secara murni (read-only, tanpa efek samping).
 */
export function buildBiContextSnapshot(
  state: InventoryState,
  periodDays: BiPeriodDays = 30,
  referenceDate: string = state.referenceDate,
): BiContextSnapshot {
  const metrics = computeMetrics(state, referenceDate);
  const current = computePeriodKpiSummary(state, periodDays, referenceDate);
  const prevEndDate = addDaysIso(current.startDate, -1);
  const prev = computePeriodKpiSummary(state, periodDays, prevEndDate);

  const productById = new Map(state.products.map((p) => [p.id, p]));
  const activeProducts = state.products.filter((p) => p.isActive);

  // Hitung puncak penjualan & COGS bersih dalam periode aktif
  const revByDate = new Map<string, number>();
  const paymentCounts = new Map<string, number>();
  let totalCogsInPeriod = 0;

  const prodAgg = new Map<
    string,
    { qtySold: number; netRevenue: number; cogs: number }
  >();
  for (const p of activeProducts) {
    prodAgg.set(p.id, { qtySold: 0, netRevenue: 0, cogs: 0 });
  }

  for (const tx of state.transactions) {
    if (tx.businessDate < current.startDate || tx.businessDate > referenceDate) {
      continue;
    }
    revByDate.set(tx.businessDate, (revByDate.get(tx.businessDate) ?? 0) + tx.totalRevenue);
    paymentCounts.set(tx.paymentMethod, (paymentCounts.get(tx.paymentMethod) ?? 0) + 1);
    totalCogsInPeriod += tx.totalCogs;

    const sumLineDisc = tx.items.reduce((s, i) => s + i.lineDiscount, 0);
    const txLevelDisc = Math.max(0, tx.totalDiscount - sumLineDisc);
    const sumNetBefore = tx.items.reduce(
      (s, i) => s + Math.max(0, i.lineRevenue - i.lineDiscount),
      0,
    );

    for (const item of tx.items) {
      const netBefore = Math.max(0, item.lineRevenue - item.lineDiscount);
      const proratedTxDisc =
        txLevelDisc > 0 && sumNetBefore > 0
          ? Math.round((txLevelDisc * netBefore) / sumNetBefore)
          : 0;
      const lineNet = Math.max(0, netBefore - proratedTxDisc);
      const cur = prodAgg.get(item.productId) ?? { qtySold: 0, netRevenue: 0, cogs: 0 };
      cur.qtySold += item.baseQty;
      cur.netRevenue += lineNet;
      cur.cogs += item.lineCogs;
      prodAgg.set(item.productId, cur);
    }
  }

  for (const ret of state.returns) {
    if (ret.businessDate < current.startDate || ret.businessDate > referenceDate) {
      continue;
    }
    revByDate.set(ret.businessDate, (revByDate.get(ret.businessDate) ?? 0) - ret.refundAmount);
    if (ret.condition === 'SELLABLE') {
      totalCogsInPeriod -= ret.cogsReversed;
    }
    const cur = prodAgg.get(ret.productId);
    if (cur) {
      cur.netRevenue -= ret.refundAmount;
      if (ret.condition === 'SELLABLE') {
        cur.cogs -= ret.cogsReversed;
        cur.qtySold = Math.max(0, cur.qtySold - ret.baseQty);
      }
    }
  }

  let peakDay: { date: string; revenue: number } | null = null;
  for (const [date, revenue] of revByDate.entries()) {
    if (revenue > 0 && (!peakDay || revenue > peakDay.revenue)) {
      peakDay = { date, revenue };
    }
  }

  // Inventory intelligence
  const lowStockItems: BiInventoryItem[] = [];
  const overstockItems: BiInventoryItem[] = [];
  const restockByProduct = new Map<string, { qty: number; cost: number }>();
  for (const group of metrics.suggestedOrdersBySupplier) {
    for (const item of group.items) {
      restockByProduct.set(item.productId, {
        qty: item.suggestedBaseQty,
        cost: item.estimatedSubtotal,
      });
    }
  }

  for (const product of activeProducts) {
    const pm = metrics.byProduct.get(product.id);
    if (!pm) continue;
    const restock = restockByProduct.get(product.id);
    const row: BiInventoryItem = {
      productId: product.id,
      sku: product.sku,
      name: product.name,
      baseUnit: product.baseUnit,
      availableStock: pm.availableStock,
      reorderPoint: product.reorderPoint,
      targetStock: product.targetStock,
      daysOfInventory: pm.daysOfInventory,
      estimatedRestockQty: restock?.qty ?? 0,
      estimatedRestockCost: restock?.cost ?? 0,
    };
    if (pm.isBelowReorderPoint) {
      lowStockItems.push(row);
    } else if (
      pm.availableStock > Math.ceil(product.targetStock * 1.5) ||
      (pm.availableStock >= product.targetStock &&
        pm.daysOfInventory !== null &&
        pm.daysOfInventory > 90)
    ) {
      overstockItems.push(row);
    }
  }

  // Ranking stok rendah berbasis rasio pemenuhan ROP (availableStock / reorderPoint):
  // semakin kecil rasionya semakin prioritas, aman lintas satuan (Kg/Pcs/Botol) & aman bila ROP = 0.
  const ropFulfillmentRatio = (item: BiInventoryItem): number => {
    if (item.reorderPoint <= 0) {
      return item.availableStock <= 0 ? 0 : Number.POSITIVE_INFINITY;
    }
    return item.availableStock / item.reorderPoint;
  };
  lowStockItems.sort(
    (a, b) =>
      ropFulfillmentRatio(a) - ropFulfillmentRatio(b) ||
      a.availableStock - a.reorderPoint - (b.availableStock - b.reorderPoint) ||
      a.sku.localeCompare(b.sku, 'id-ID'),
  );
  overstockItems.sort((a, b) => b.availableStock - b.targetStock - (a.availableStock - a.targetStock));

  const totalRestockEstimate = metrics.suggestedOrdersBySupplier.reduce(
    (sum, g) => sum + g.totalEstimatedCost,
    0,
  );
  // Single source of truth: nilai persediaan layak jual berasal dari computeMetrics()
  const totalInventoryValue = metrics.totalInventoryValue;

  // Expiry intelligence
  const expiredRaw = getExpiredBatches(state, referenceDate);
  const expiredBatches: BiExpiryBatchItem[] = expiredRaw.map((b) => {
    const p = productById.get(b.productId);
    return {
      batchId: b.id,
      batchCode: b.batchCode,
      productId: b.productId,
      sku: p?.sku ?? b.productId,
      productName: p?.name ?? b.productId,
      baseUnit: p?.baseUnit ?? 'unit',
      remainingBaseQty: b.remainingBaseQty,
      expiryDate: b.expiryDate,
      daysLeft: diffDaysIso(referenceDate, b.expiryDate),
      unitCost: b.unitCost,
      atRiskValue: b.remainingBaseQty * b.unitCost,
      statusLabel: 'KEDALUWARSA',
    };
  });

  const promoSummary = getFefoPromoSuggestions(state, referenceDate);
  const expiringSoonBatches: BiExpiryBatchItem[] = promoSummary.suggestions.map((s) => ({
    batchId: s.batch.id,
    batchCode: s.batch.batchCode,
    productId: s.product.id,
    sku: s.product.sku,
    productName: s.product.name,
    baseUnit: s.product.baseUnit,
    remainingBaseQty: s.batch.remainingBaseQty,
    expiryDate: s.batch.expiryDate,
    daysLeft: s.daysLeft,
    unitCost: s.batch.unitCost,
    atRiskValue: s.atRiskValue,
    statusLabel: s.daysLeft <= 7 ? 'KRITIS_7H' : s.daysLeft <= 14 ? 'WASPADA_14H' : 'PANTAU_30H',
  }));

  const totalExpiredLossRisk = expiredBatches.reduce((sum, b) => sum + b.atRiskValue, 0);
  const totalExpiringSoonRisk = expiringSoonBatches.reduce((sum, b) => sum + b.atRiskValue, 0);

  // Sales & profit intelligence
  const perfList: BiProductPerformance[] = activeProducts.map((p) => {
    const agg = prodAgg.get(p.id) ?? { qtySold: 0, netRevenue: 0, cogs: 0 };
    const gp = agg.netRevenue - agg.cogs;
    const availableStock = metrics.byProduct.get(p.id)?.availableStock ?? 0;
    return {
      productId: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      baseUnit: p.baseUnit,
      qtySold: agg.qtySold,
      netRevenue: agg.netRevenue,
      cogs: agg.cogs,
      grossProfit: gp,
      marginPct: agg.netRevenue > 0 ? (gp / agg.netRevenue) * 100 : null,
      availableStock,
    };
  });

  const soldProducts = perfList.filter((p) => p.netRevenue > 0 || p.qtySold > 0);
  const topProductsByRevenue = soldProducts
    .toSorted(
      (a, b) =>
        b.netRevenue - a.netRevenue ||
        b.qtySold - a.qtySold ||
        a.name.localeCompare(b.name, 'id-ID'),
    )
    .slice(0, 5);
  const topProductsByQty = soldProducts
    .toSorted(
      (a, b) =>
        b.qtySold - a.qtySold ||
        b.netRevenue - a.netRevenue ||
        a.name.localeCompare(b.name, 'id-ID'),
    )
    .slice(0, 5);
  const topProductsByGrossProfit = soldProducts
    .toSorted(
      (a, b) =>
        b.grossProfit - a.grossProfit ||
        b.netRevenue - a.netRevenue ||
        a.name.localeCompare(b.name, 'id-ID'),
    )
    .slice(0, 5);
  // Default ranking: omzet bersih (`topProductsByRevenue`)
  const topProducts = topProductsByRevenue;

  const slowProducts = perfList
    .filter((p) => p.qtySold === 0)
    .toSorted((a, b) => a.name.localeCompare(b.name, 'id-ID'))
    .slice(0, 5);

  const catMap = new Map<string, { skuCount: number; netRevenue: number; grossProfit: number }>();
  for (const p of perfList) {
    const prevCat = catMap.get(p.category) ?? { skuCount: 0, netRevenue: 0, grossProfit: 0 };
    prevCat.skuCount += 1;
    prevCat.netRevenue += p.netRevenue;
    prevCat.grossProfit += p.grossProfit;
    catMap.set(p.category, prevCat);
  }
  const categoryBreakdown: BiCategoryPerformance[] = Array.from(catMap.entries())
    .map(([category, v]) => ({
      category,
      skuCount: v.skuCount,
      netRevenue: v.netRevenue,
      grossProfit: v.grossProfit,
      marginPct: v.netRevenue > 0 ? (v.grossProfit / v.netRevenue) * 100 : null,
    }))
    .toSorted((a, b) => b.netRevenue - a.netRevenue);

  const lowestMarginProducts = perfList
    .filter((p) => p.marginPct !== null)
    .toSorted((a, b) => (a.marginPct ?? 0) - (b.marginPct ?? 0))
    .slice(0, 5);

  const totalWriteOffLossInPeriod = state.writeOffs
    .filter((wo) => wo.businessDate >= current.startDate && wo.businessDate <= referenceDate)
    .reduce((sum, wo) => sum + wo.lossValue, 0);

  // Supplier & procurement intelligence (read-only dari state.suppliers, purchaseOrders, suggestedOrdersBySupplier)
  const suggestedGroupBySupplier = new Map(
    metrics.suggestedOrdersBySupplier.map((g) => [g.supplierId, g]),
  );
  const activeSkuCountBySupplier = new Map<string, number>();
  const lowStockCountBySupplier = new Map<string, number>();
  for (const product of activeProducts) {
    activeSkuCountBySupplier.set(
      product.supplierId,
      (activeSkuCountBySupplier.get(product.supplierId) ?? 0) + 1,
    );
    if (metrics.byProduct.get(product.id)?.isBelowReorderPoint) {
      lowStockCountBySupplier.set(
        product.supplierId,
        (lowStockCountBySupplier.get(product.supplierId) ?? 0) + 1,
      );
    }
  }
  const poCountBySupplier = new Map<string, number>();
  for (const po of state.purchaseOrders) {
    poCountBySupplier.set(po.supplierId, (poCountBySupplier.get(po.supplierId) ?? 0) + 1);
  }
  const supplierItems: BiSupplierSummary[] = state.suppliers
    .map((sup) => {
      const grp = suggestedGroupBySupplier.get(sup.id);
      return {
        supplierId: sup.id,
        name: sup.name,
        phone: sup.phone,
        leadTimeDays: sup.leadTimeDays,
        activeSkuCount: activeSkuCountBySupplier.get(sup.id) ?? 0,
        lowStockSkuCount: lowStockCountBySupplier.get(sup.id) ?? 0,
        suggestedPoItems: grp?.items.length ?? 0,
        suggestedPoCost: grp?.totalEstimatedCost ?? 0,
        purchaseOrderCount: poCountBySupplier.get(sup.id) ?? 0,
      };
    })
    .toSorted(
      (a, b) =>
        b.lowStockSkuCount - a.lowStockSkuCount ||
        b.suggestedPoCost - a.suggestedPoCost ||
        a.leadTimeDays - b.leadTimeDays ||
        a.name.localeCompare(b.name, 'id-ID'),
    );
  const priorityRestockSuppliers = supplierItems.filter((s) => s.suggestedPoItems > 0);

  const paymentMix = Array.from(paymentCounts.entries())
    .map(([method, count]) => ({
      method: method === 'TUNAI' ? 'Tunai' : method === 'QRIS' ? 'QRIS' : 'Transfer',
      count,
    }))
    .toSorted((a, b) => b.count - a.count);

  // Smart recommendations (read-only advice with exact supporting data)
  const recommendations: BiRecommendation[] = [];

  if (expiredBatches.length > 0) {
    recommendations.push({
      id: 'rec-expired-wo',
      priority: 'HIGH',
      category: 'FEFO_EXPIRY',
      title: `Karantina & write-off ${expiredBatches.length} batch kedaluwarsa`,
      reason: 'Batch yang sudah melewati tanggal kedaluwarsa otomatis diblokir FEFO dan tidak boleh kembali ke peredaran.',
      supportingData: `${expiredBatches.length} batch · estimasi nilai HPP Rp${totalExpiredLossRisk.toLocaleString('id-ID')}`,
      supportingDataNoCogs: `${expiredBatches.length} batch kedaluwarsa`,
    });
  }

  // Rekomendasi individual untuk SELURUH batch aktif 0–30 hari (tidak digabung / tidak hanya .find())
  const seenBatchIds = new Set<string>();
  const orderedExpiringBatches = expiringSoonBatches
    .filter((b) => b.daysLeft >= 0 && b.daysLeft <= 30 && b.remainingBaseQty > 0)
    .toSorted(
      (a, b) =>
        a.daysLeft - b.daysLeft ||
        a.expiryDate.localeCompare(b.expiryDate) ||
        a.batchCode.localeCompare(b.batchCode, 'id-ID') ||
        a.batchId.localeCompare(b.batchId),
    );

  for (const batch of orderedExpiringBatches) {
    if (seenBatchIds.has(batch.batchId)) {
      continue;
    }
    seenBatchIds.add(batch.batchId);

    const priority: BiRecommendation['priority'] =
      batch.daysLeft <= 7 ? 'HIGH' : batch.daysLeft <= 14 ? 'MEDIUM' : 'LOW';
    const qtyAndDate = `${batch.remainingBaseQty} ${batch.baseUnit} · exp ${batch.expiryDate}`;
    const supportingData = `${qtyAndDate} · risiko HPP Rp${batch.atRiskValue.toLocaleString('id-ID')}`;

    if (batch.daysLeft <= 7) {
      recommendations.push({
        id: `rec-fefo-${batch.batchId}`,
        priority,
        category: 'FEFO_EXPIRY',
        title: `Clearance segera: ${batch.productName} (Batch ${batch.batchCode})`,
        reason: `Batch ${batch.batchCode} tersisa ${batch.daysLeft} hari sebelum kedaluwarsa (${batch.expiryDate}). Prioritaskan clearance segera dan evaluasi diskon dengan mempertimbangkan margin.`,
        supportingData,
        supportingDataNoCogs: qtyAndDate,
      });
    } else if (batch.daysLeft <= 14) {
      recommendations.push({
        id: `rec-fefo-${batch.batchId}`,
        priority,
        category: 'FEFO_EXPIRY',
        title: `Bundling/promo terarah: ${batch.productName} (Batch ${batch.batchCode})`,
        reason: `Batch ${batch.batchCode} tersisa ${batch.daysLeft} hari sebelum kedaluwarsa (${batch.expiryDate}). Tawarkan bundling atau promo terarah untuk mempercepat perputaran stok.`,
        supportingData,
        supportingDataNoCogs: qtyAndDate,
      });
    } else {
      recommendations.push({
        id: `rec-fefo-${batch.batchId}`,
        priority,
        category: 'FEFO_EXPIRY',
        title: `Pantau & prioritaskan FEFO: ${batch.productName} (Batch ${batch.batchCode})`,
        reason: `Batch ${batch.batchCode} tersisa ${batch.daysLeft} hari sebelum kedaluwarsa (${batch.expiryDate}). Pantau stok harian dan pastikan keluar lebih dulu sesuai prioritas FEFO.`,
        supportingData,
        supportingDataNoCogs: qtyAndDate,
      });
    }
  }

  if (lowStockItems.length > 0) {
    const names = lowStockItems.slice(0, 2).map((i) => i.sku).join(', ');
    recommendations.push({
      id: 'rec-restock',
      priority: 'HIGH',
      category: 'RESTOCK',
      title: `Segera buat Draf PO untuk ${lowStockItems.length} SKU stok menipis`,
      reason: `Stok layak jual (${names}${lowStockItems.length > 2 ? ', dll.' : ''}) sudah berada di bawah batas reorder point.`,
      supportingData: `Estimasi total PO Rp${totalRestockEstimate.toLocaleString('id-ID')} dari ${metrics.suggestedOrdersBySupplier.length} pemasok`,
      supportingDataNoCogs: `${lowStockItems.length} SKU dari ${metrics.suggestedOrdersBySupplier.length} pemasok`,
    });
  }

  const lowMargin = lowestMarginProducts.find((p) => (p.marginPct ?? 100) < 20);
  if (lowMargin && lowMargin.marginPct !== null) {
    recommendations.push({
      id: `rec-margin-${lowMargin.productId}`,
      priority: 'MEDIUM',
      category: 'PROFIT',
      title: `Evaluasi harga/HPP ${lowMargin.name}`,
      reason: 'Margin kotor produk ini di bawah 20% pada periode aktif sehingga rentan tergerus diskon atau biaya operasional.',
      supportingData: `Margin ${lowMargin.marginPct.toFixed(1).replace('.', ',')}% · omzet bersih Rp${lowMargin.netRevenue.toLocaleString('id-ID')}`,
      supportingDataNoCogs: 'Akses detail margin & omzet dibatasi sesuai peran',
    });
  }

  if (slowProducts.length > 0 && current.transactionCount > 0) {
    recommendations.push({
      id: 'rec-slow-mover',
      priority: 'LOW',
      category: 'SALES',
      title: `Tinjau ${slowProducts.length} SKU tanpa pergerakan dalam ${periodDays} hari`,
      reason: 'Produk tanpa penjualan menahan modal kerja di persediaan.',
      supportingData: slowProducts.slice(0, 3).map((p) => p.sku).join(', '),
      supportingDataNoCogs: slowProducts.slice(0, 3).map((p) => p.sku).join(', '),
    });
  }

  const priorityRank: Readonly<Record<BiRecommendation['priority'], number>> = {
    HIGH: 0,
    MEDIUM: 1,
    LOW: 2,
  };
  recommendations.sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority]);

  return {
    referenceDate,
    periodDays,
    hasAnyTransactions: state.transactions.length > 0,
    hasTransactionsInPeriod: current.transactionCount > 0,
    business: {
      days: periodDays,
      startDate: current.startDate,
      endDate: referenceDate,
      revenue: current.totalRevenue,
      grossProfit: current.grossProfit,
      marginPct: current.marginPct,
      transactionCount: current.transactionCount,
      prevStartDate: addDaysIso(prevEndDate, -(periodDays - 1)),
      prevEndDate,
      prevRevenue: prev.totalRevenue,
      prevGrossProfit: prev.grossProfit,
      prevTransactionCount: prev.transactionCount,
      revenueDeltaPct: computeDeltaPct(current.totalRevenue, prev.totalRevenue),
      profitDeltaPct: computeDeltaPct(current.grossProfit, prev.grossProfit),
      peakDay,
      avgOrderValue:
        current.transactionCount > 0 ? Math.round(current.totalRevenue / current.transactionCount) : 0,
    },
    inventory: {
      totalActiveSku: activeProducts.length,
      totalAvailableUnits: metrics.totalAvailableUnits,
      totalInventoryValue,
      lowStockItems,
      overstockItems,
      totalRestockEstimate,
      suggestedPoSupplierCount: metrics.suggestedOrdersBySupplier.length,
    },
    suppliers: {
      totalSuppliers: state.suppliers.length,
      totalPurchaseOrders: state.purchaseOrders.length,
      items: supplierItems,
      priorityRestockSuppliers,
    },
    expiry: {
      expiredBatches,
      expiringSoonBatches,
      totalExpiredLossRisk,
      totalExpiringSoonRisk,
    },
    sales: {
      topProducts,
      topProductsByRevenue,
      topProductsByQty,
      topProductsByGrossProfit,
      slowProducts,
      categoryBreakdown,
      paymentMix,
    },
    profit: {
      totalCogsInPeriod,
      lowestMarginProducts,
      totalWriteOffLossInPeriod,
      avgMarginPct: current.totalRevenue > 0 ? current.marginPct : null,
    },
    recommendations,
  };
}
