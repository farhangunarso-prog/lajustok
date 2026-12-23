import type {
  Batch,
  BatchAllocation,
  CartLine,
  InventoryState,
  Product,
  ValidationError,
} from '../../types/inventory.ts';
import {
  convertToBaseQty,
  getSellableBatchesFEFO,
  isBatchSellable,
  isNonNegativeInteger,
} from './shared.ts';

export interface FefoPreviewLine {
  readonly lineId: string;
  readonly productId: string;
  readonly baseQty: number;
  readonly unitFactor: number;
  readonly unitPriceBase: number;
  readonly lineRevenue: number;
  readonly lineDiscount: number;
  readonly allocations: readonly BatchAllocation[];
  readonly lineCogs: number;
}

export type FefoPreviewResult =
  | {
      readonly ok: true;
      readonly lines: readonly FefoPreviewLine[];
      readonly subtotalRevenue: number;
      readonly totalDiscount: number;
      readonly totalRevenue: number;
      readonly totalCogs: number;
      readonly grossProfit: number;
    }
  | {
      readonly ok: false;
      readonly errors: readonly ValidationError[];
    };

/**
 * Pratinjau alokasi FEFO lintas baris keranjang (validasi anti-overselling akumulatif).
 * Dapat dipakai baik oleh UI Kasir (real-time preview) maupun oleh `checkoutCart`.
 */
export function previewFefoAllocation(
  state: InventoryState,
  lines: readonly CartLine[],
  transactionDiscount = 0,
  referenceDate: string = state.referenceDate,
): FefoPreviewResult {
  const errors: ValidationError[] = [];

  if (lines.length === 0) {
    errors.push({
      field: 'lines',
      code: 'EMPTY_CART',
      message: 'Keranjang belanja masih kosong.',
    });
  }

  if (!isNonNegativeInteger(transactionDiscount)) {
    errors.push({
      field: 'transactionDiscount',
      code: 'INVALID_DISCOUNT',
      message: 'Diskon transaksi harus berupa bilangan bulat >= 0.',
    });
  }

  const productById = new Map<string, Product>(state.products.map((p) => [p.id, p]));
  const requestedBaseByProduct = new Map<string, number>();

  interface ResolvedLine {
    readonly line: CartLine;
    readonly product: Product;
    readonly baseQty: number;
    readonly unitFactor: number;
    readonly lineDiscount: number;
  }

  const resolvedLines: ResolvedLine[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) {
      continue;
    }
    const product = productById.get(line.productId);
    if (!product) {
      errors.push({
        field: `lines[${i}].productId`,
        code: 'PRODUCT_NOT_FOUND',
        message: `Produk tidak ditemukan (${line.productId}).`,
      });
      continue;
    }
    if (!product.isActive) {
      errors.push({
        field: `lines[${i}].productId`,
        code: 'PRODUCT_INACTIVE',
        message: `${product.name}: Produk sedang nonaktif dan tidak dapat dijual. Hapus dari keranjang.`,
      });
      continue;
    }
    const conversion = convertToBaseQty(product, line.unitName, line.qty);
    if (!conversion.ok) {
      errors.push({
        field: `lines[${i}].${conversion.error.field}`,
        code: conversion.error.code,
        message: `${product.name}: ${conversion.error.message}`,
      });
      continue;
    }
    const lineDiscount = line.discountAmount ?? 0;
    if (!isNonNegativeInteger(lineDiscount)) {
      errors.push({
        field: `lines[${i}].discountAmount`,
        code: 'INVALID_LINE_DISCOUNT',
        message: `${product.name}: Diskon baris harus berupa bilangan bulat >= 0.`,
      });
      continue;
    }
    const unitPriceBase =
      line.priceTier === 'WHOLESALE' ? product.wholesalePrice : product.retailPrice;
    const lineRevenue = conversion.baseQty * unitPriceBase;
    if (lineDiscount > lineRevenue) {
      errors.push({
        field: `lines[${i}].discountAmount`,
        code: 'DISCOUNT_EXCEEDS_SUBTOTAL',
        message: `${product.name}: Diskon baris melebihi subtotal baris.`,
      });
      continue;
    }

    requestedBaseByProduct.set(
      product.id,
      (requestedBaseByProduct.get(product.id) ?? 0) + conversion.baseQty,
    );
    resolvedLines.push({
      line,
      product,
      baseQty: conversion.baseQty,
      unitFactor: conversion.factor,
      lineDiscount,
    });
  }

  // Hitung stok layak jual per SKU sekali jalan
  const availableByProduct = new Map<string, number>();
  for (const batch of state.batches) {
    if (isBatchSellable(batch, referenceDate)) {
      availableByProduct.set(
        batch.productId,
        (availableByProduct.get(batch.productId) ?? 0) + batch.remainingBaseQty,
      );
    }
  }

  // Validasi anti-overselling akumulatif per SKU lintas baris & satuan
  for (const [productId, totalRequested] of requestedBaseByProduct.entries()) {
    const product = productById.get(productId);
    const available = availableByProduct.get(productId) ?? 0;
    if (product && totalRequested > available) {
      errors.push({
        field: `stock.${productId}`,
        code: 'INSUFFICIENT_STOCK',
        message: `Total ${product.name} di keranjang (${totalRequested} ${product.baseUnit}) melebihi stok layak jual (${available} ${product.baseUnit}).`,
      });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  // Simulasi alokasi FEFO secara sekuensial agar baris SKU sama memotong batch secara akurat
  const workingRemainingByBatchId = new Map<string, number>();
  const sellableBatchesByProduct = new Map<string, readonly Batch[]>();

  for (const productId of requestedBaseByProduct.keys()) {
    const sorted = getSellableBatchesFEFO(state.batches, productId, referenceDate);
    sellableBatchesByProduct.set(productId, sorted);
    for (const batch of sorted) {
      workingRemainingByBatchId.set(batch.id, batch.remainingBaseQty);
    }
  }

  const previewLines: FefoPreviewLine[] = [];
  let subtotalRevenue = 0;
  let totalLineDiscount = 0;
  let totalCogs = 0;

  for (const resolved of resolvedLines) {
    const { line, product, baseQty, unitFactor, lineDiscount } = resolved;
    const candidateBatches = sellableBatchesByProduct.get(product.id) ?? [];
    let remainingToAllocate = baseQty;
    const allocations: BatchAllocation[] = [];
    let lineCogs = 0;

    for (const batch of candidateBatches) {
      if (remainingToAllocate === 0) {
        break;
      }
      const batchRemaining = workingRemainingByBatchId.get(batch.id) ?? 0;
      if (batchRemaining <= 0) {
        continue;
      }
      const take = Math.min(remainingToAllocate, batchRemaining);
      const subtotalCost = take * batch.unitCost;
      allocations.push({
        batchId: batch.id,
        batchCode: batch.batchCode,
        expiryDate: batch.expiryDate,
        allocatedBaseQty: take,
        unitCost: batch.unitCost,
        subtotalCost,
      });
      workingRemainingByBatchId.set(batch.id, batchRemaining - take);
      remainingToAllocate -= take;
      lineCogs += subtotalCost;
    }

    const unitPriceBase =
      line.priceTier === 'WHOLESALE' ? product.wholesalePrice : product.retailPrice;
    const lineRevenue = baseQty * unitPriceBase;

    subtotalRevenue += lineRevenue;
    totalLineDiscount += lineDiscount;
    totalCogs += lineCogs;

    previewLines.push({
      lineId: line.lineId,
      productId: product.id,
      baseQty,
      unitFactor,
      unitPriceBase,
      lineRevenue,
      lineDiscount,
      allocations,
      lineCogs,
    });
  }

  const totalDiscount = totalLineDiscount + transactionDiscount;
  if (totalDiscount > subtotalRevenue) {
    return {
      ok: false,
      errors: [
        {
          field: 'transactionDiscount',
          code: 'DISCOUNT_EXCEEDS_TOTAL',
          message: 'Total diskon melebihi subtotal transaksi.',
        },
      ],
    };
  }

  const totalRevenue = subtotalRevenue - totalDiscount;
  const grossProfit = totalRevenue - totalCogs;

  return {
    ok: true,
    lines: previewLines,
    subtotalRevenue,
    totalDiscount,
    totalRevenue,
    totalCogs,
    grossProfit,
  };
}
