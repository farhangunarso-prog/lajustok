import type {
  DashboardMetrics,
  InventoryState,
  ProductMetrics,
  SuggestedOrderGroup,
  SuggestedOrderItem,
  Supplier,
} from '../../types/inventory.ts';
import { addDaysIso, diffDaysIso } from '../format.ts';
import {
  EXPIRING_SOON_DEFAULT_DAYS,
  METRIC_WINDOW_DEFAULT_DAYS,
  getUnitFactor,
  isBatchExpired,
  isBatchSellable,
  isPositiveInteger,
} from './shared.ts';

export function computeMetrics(
  state: InventoryState,
  referenceDate: string = state.referenceDate,
  windowDays: number = METRIC_WINDOW_DEFAULT_DAYS,
): DashboardMetrics {
  const safeWindowDays = isPositiveInteger(windowDays) ? windowDays : METRIC_WINDOW_DEFAULT_DAYS;
  const windowStartDate = addDaysIso(referenceDate, -(safeWindowDays - 1));

  const supplierById = new Map<string, Supplier>(state.suppliers.map((s) => [s.id, s]));

  // Akumulator per produk dalam satu iterasi batches
  const availableMap = new Map<string, number>();
  const quarantinedMap = new Map<string, number>();
  const expiringSoonMap = new Map<string, number>();
  const atRiskValueMap = new Map<string, number>();
  const latestUnitCostMap = new Map<string, number>();

  let totalAvailableUnits = 0;
  let totalInventoryValue = 0;
  let totalAtRiskValue = 0;
  let expiringSoonBatchCount = 0;
  let expiredBatchCount = 0;

  for (const batch of state.batches) {
    latestUnitCostMap.set(batch.productId, batch.unitCost);

    if (isBatchSellable(batch, referenceDate)) {
      availableMap.set(
        batch.productId,
        (availableMap.get(batch.productId) ?? 0) + batch.remainingBaseQty,
      );
      totalAvailableUnits += batch.remainingBaseQty;
      totalInventoryValue += batch.remainingBaseQty * batch.unitCost;

      const daysLeft = diffDaysIso(referenceDate, batch.expiryDate);
      if (daysLeft >= 0 && daysLeft <= EXPIRING_SOON_DEFAULT_DAYS) {
        const riskVal = batch.remainingBaseQty * batch.unitCost;
        expiringSoonMap.set(
          batch.productId,
          (expiringSoonMap.get(batch.productId) ?? 0) + batch.remainingBaseQty,
        );
        atRiskValueMap.set(
          batch.productId,
          (atRiskValueMap.get(batch.productId) ?? 0) + riskVal,
        );
        totalAtRiskValue += riskVal;
        expiringSoonBatchCount += 1;
      }
    } else if (isBatchExpired(batch, referenceDate)) {
      quarantinedMap.set(
        batch.productId,
        (quarantinedMap.get(batch.productId) ?? 0) + batch.remainingBaseQty,
      );
      expiredBatchCount += 1;
    }
  }

  // Hitung omzet, HPP, dan volume keluar 30 hari terakhir dalam satu iterasi transactions
  let totalRevenue = 0;
  let totalCogs = 0;
  const sold30dMap = new Map<string, number>();

  for (const tx of state.transactions) {
    totalRevenue += tx.totalRevenue;
    totalCogs += tx.totalCogs;

    if (tx.businessDate >= windowStartDate && tx.businessDate <= referenceDate) {
      for (const item of tx.items) {
        sold30dMap.set(item.productId, (sold30dMap.get(item.productId) ?? 0) + item.baseQty);
      }
    }
  }

  // Kurangi omzet/HPP bersih dari retur yang sudah dicatat
  for (const ret of state.returns) {
    totalRevenue -= ret.refundAmount;
    if (ret.condition === 'SELLABLE') {
      totalCogs -= ret.cogsReversed;
    }
  }

  const grossProfit = totalRevenue - totalCogs;

  const byProduct = new Map<string, ProductMetrics>();
  const suggestedItemsBySupplier = new Map<string, SuggestedOrderItem[]>();
  let lowStockProductCount = 0;

  for (const product of state.products) {
    const availableStock = availableMap.get(product.id) ?? 0;
    const quarantinedStock = quarantinedMap.get(product.id) ?? 0;
    const expiringSoonStock = expiringSoonMap.get(product.id) ?? 0;
    const atRiskValue = atRiskValueMap.get(product.id) ?? 0;
    const soldBaseQty30d = sold30dMap.get(product.id) ?? 0;
    const avgDailyOut = soldBaseQty30d / safeWindowDays;
    const daysOfInventory =
      avgDailyOut > 0 ? Math.floor(availableStock / avgDailyOut) : null;
    const isBelowReorderPoint = product.isActive && availableStock < product.reorderPoint;

    if (isBelowReorderPoint) {
      lowStockProductCount += 1;
      const deficitBaseQty = Math.max(1, product.targetStock - availableStock);
      const purchaseUnitFactor = getUnitFactor(product, product.primaryPurchaseUnit) ?? 1;
      const suggestedOrderQty = Math.ceil(deficitBaseQty / purchaseUnitFactor);
      const suggestedBaseQty = suggestedOrderQty * purchaseUnitFactor;
      const estimatedUnitCostBase =
        latestUnitCostMap.get(product.id) ?? Math.round(product.wholesalePrice * 0.8);
      const estimatedSubtotal = suggestedBaseQty * estimatedUnitCostBase;

      const list = suggestedItemsBySupplier.get(product.supplierId) ?? [];
      list.push({
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        availableStock,
        reorderPoint: product.reorderPoint,
        targetStock: product.targetStock,
        deficitBaseQty,
        purchaseUnitName: product.primaryPurchaseUnit,
        purchaseUnitFactor,
        suggestedOrderQty,
        suggestedBaseQty,
        estimatedUnitCostBase,
        estimatedSubtotal,
      });
      suggestedItemsBySupplier.set(product.supplierId, list);
    }

    byProduct.set(product.id, {
      productId: product.id,
      availableStock,
      quarantinedStock,
      expiringSoonStock,
      atRiskValue,
      soldBaseQty30d,
      avgDailyOut,
      daysOfInventory,
      isBelowReorderPoint,
    });
  }

  const suggestedOrdersBySupplier: SuggestedOrderGroup[] = [];
  for (const [supplierId, items] of suggestedItemsBySupplier.entries()) {
    const supplier = supplierById.get(supplierId);
    const totalEstimatedCost = items.reduce((acc, item) => acc + item.estimatedSubtotal, 0);
    suggestedOrdersBySupplier.push({
      supplierId,
      supplierName: supplier?.name ?? 'Supplier Tidak Dikenal',
      leadTimeDays: supplier?.leadTimeDays ?? 3,
      items,
      totalEstimatedCost,
    });
  }

  return {
    totalRevenue,
    totalCogs,
    grossProfit,
    totalAvailableUnits,
    totalInventoryValue,
    atRiskValue: totalAtRiskValue,
    expiringSoonBatchCount,
    expiredBatchCount,
    lowStockProductCount,
    byProduct,
    suggestedOrdersBySupplier: suggestedOrdersBySupplier.toSorted((a, b) =>
      a.supplierName.localeCompare(b.supplierName, 'id-ID'),
    ),
  };
}
