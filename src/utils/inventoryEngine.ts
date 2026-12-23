import type {
  ActorRoleLabel,
  AddSupplierInput,
  Batch,
  BatchAllocation,
  CartLine,
  CheckoutCartInput,
  DashboardMetrics,
  EngineResult,
  InventoryState,
  LedgerEntry,
  OpnameRecord,
  ProcessReturnInput,
  Product,
  ProductDraft,
  ProductMetrics,
  PurchaseOrder,
  ReceivePOInput,
  ReconcileOpnameInput,
  ReturnRecord,
  SuggestedOrderGroup,
  SuggestedOrderItem,
  Supplier,
  Transaction,
  TransactionItem,
  ValidationError,
  WriteOffBatchInput,
  WriteOffRecord,
} from '../types/inventory.ts';
import { addDaysIso, diffDaysIso, isValidIsoDate } from './format.ts';

const EXPIRING_SOON_DEFAULT_DAYS = 30;
const METRIC_WINDOW_DEFAULT_DAYS = 30;

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function padSeq(seq: number, width = 4): string {
  return String(seq).padStart(width, '0');
}

function makeTimestamp(businessDate: string, timestamp?: string): string {
  if (timestamp && timestamp.trim().length > 0) {
    return timestamp;
  }
  return `${businessDate}T09:00:00+07:00`;
}

function resolveActor(
  actorRole?: ActorRoleLabel,
  actorName?: string,
  fallbackRole: ActorRoleLabel = 'Pemilik',
): { readonly actorRole: ActorRoleLabel; readonly actorName: string } {
  const role = actorRole ?? fallbackRole;
  const defaultName =
    role === 'Kasir' ? 'Kasir (Demo)' : role === 'Gudang' ? 'Staf Gudang (Demo)' : 'Pemilik (Demo)';
  return {
    actorRole: role,
    actorName: actorName && actorName.trim().length > 0 ? actorName.trim() : defaultName,
  };
}

export function isBatchSellable(batch: Batch, referenceDate: string): boolean {
  return (
    batch.status === 'ACTIVE' &&
    batch.remainingBaseQty > 0 &&
    batch.expiryDate >= referenceDate
  );
}

export function isBatchExpired(batch: Batch, referenceDate: string): boolean {
  return (
    (batch.status === 'ACTIVE' || batch.status === 'QUARANTINED') &&
    batch.remainingBaseQty > 0 &&
    batch.expiryDate < referenceDate
  );
}

export function getUnitFactor(product: Product, unitName: string): number | undefined {
  if (unitName === product.baseUnit) {
    return 1;
  }
  const match = product.secondaryUnits.find((u) => u.unitName === unitName);
  return match?.factorToBase;
}

export function convertToBaseQty(
  product: Product,
  unitName: string,
  qty: number,
):
  | { readonly ok: true; readonly baseQty: number; readonly factor: number }
  | { readonly ok: false; readonly error: ValidationError } {
  if (!isPositiveInteger(qty)) {
    return {
      ok: false,
      error: {
        field: 'qty',
        code: 'INVALID_QTY',
        message: 'Kuantitas harus berupa bilangan bulat lebih dari 0.',
      },
    };
  }
  const factor = getUnitFactor(product, unitName);
  if (factor === undefined || !isPositiveInteger(factor)) {
    return {
      ok: false,
      error: {
        field: 'unitName',
        code: 'UNKNOWN_UNIT',
        message: `Satuan "${unitName}" tidak terdaftar pada SKU ${product.sku}.`,
      },
    };
  }
  return {
    ok: true,
    baseQty: qty * factor,
    factor,
  };
}

export function getAvailableStock(
  state: InventoryState,
  productId: string,
  referenceDate: string = state.referenceDate,
): number {
  let total = 0;
  for (const batch of state.batches) {
    if (batch.productId === productId && isBatchSellable(batch, referenceDate)) {
      total += batch.remainingBaseQty;
    }
  }
  return total;
}

export function getExpiredBatches(
  state: InventoryState,
  referenceDate: string = state.referenceDate,
): readonly Batch[] {
  return state.batches
    .filter((batch) => isBatchExpired(batch, referenceDate))
    .toSorted((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.id.localeCompare(b.id));
}

export function getExpiringSoonBatches(
  state: InventoryState,
  days: number = EXPIRING_SOON_DEFAULT_DAYS,
  referenceDate: string = state.referenceDate,
): readonly Batch[] {
  const safeDays = isNonNegativeInteger(days) ? days : EXPIRING_SOON_DEFAULT_DAYS;
  return state.batches
    .filter((batch) => {
      if (!isBatchSellable(batch, referenceDate)) {
        return false;
      }
      const remainingDays = diffDaysIso(referenceDate, batch.expiryDate);
      return remainingDays >= 0 && remainingDays <= safeDays;
    })
    .toSorted((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.id.localeCompare(b.id));
}

export function getAlreadyReturnedBaseQty(
  state: InventoryState,
  transactionId: string,
  lineId: string,
): number {
  let total = 0;
  for (const ret of state.returns) {
    if (ret.transactionId === transactionId && ret.lineId === lineId) {
      total += ret.baseQty;
    }
  }
  return total;
}

export function getSellableBatchesFEFO(
  batches: readonly Batch[],
  productId: string,
  referenceDate: string,
): readonly Batch[] {
  return batches
    .filter((batch) => batch.productId === productId && isBatchSellable(batch, referenceDate))
    .toSorted(
      (a, b) =>
        a.expiryDate.localeCompare(b.expiryDate) ||
        a.receivedAt.localeCompare(b.receivedAt) ||
        a.id.localeCompare(b.id),
    );
}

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

export function receivePO(
  state: InventoryState,
  input: ReceivePOInput,
): EngineResult<{ readonly purchaseOrder: PurchaseOrder; readonly batch: Batch }> {
  const errors: ValidationError[] = [];
  const businessDate = input.businessDate ?? state.referenceDate;

  const supplier = state.suppliers.find((s) => s.id === input.supplierId);
  if (!supplier) {
    errors.push({
      field: 'supplierId',
      code: 'SUPPLIER_NOT_FOUND',
      message: 'Supplier tidak ditemukan.',
    });
  }

  const product = state.products.find((p) => p.id === input.productId);
  if (!product) {
    errors.push({
      field: 'productId',
      code: 'PRODUCT_NOT_FOUND',
      message: 'Produk tidak ditemukan.',
    });
  }

  if (!isPositiveInteger(input.unitCostBase)) {
    errors.push({
      field: 'unitCostBase',
      code: 'INVALID_UNIT_COST',
      message: 'Harga beli satuan dasar harus berupa bilangan bulat > 0.',
    });
  }

  const batchCode = input.batchCode.trim();
  if (batchCode.length === 0) {
    errors.push({
      field: 'batchCode',
      code: 'EMPTY_BATCH_CODE',
      message: 'Kode batch wajib diisi.',
    });
  }

  if (!isValidIsoDate(businessDate)) {
    errors.push({
      field: 'businessDate',
      code: 'INVALID_BUSINESS_DATE',
      message: 'Tanggal transaksi tidak valid.',
    });
  }

  if (!isValidIsoDate(input.expiryDate)) {
    errors.push({
      field: 'expiryDate',
      code: 'INVALID_EXPIRY_DATE',
      message: 'Tanggal kedaluwarsa harus berformat YYYY-MM-DD yang valid.',
    });
  } else if (isValidIsoDate(businessDate) && input.expiryDate < businessDate) {
    errors.push({
      field: 'expiryDate',
      code: 'EXPIRED_PO_BATCH',
      message: 'Tanggal kedaluwarsa batch masuk tidak boleh sebelum tanggal penerimaan.',
    });
  }

  let baseQty = 0;
  let unitFactor = 1;
  if (product) {
    const conversion = convertToBaseQty(product, input.unitName, input.qty);
    if (!conversion.ok) {
      errors.push(conversion.error);
    } else {
      baseQty = conversion.baseQty;
      unitFactor = conversion.factor;
    }
  }

  if (errors.length > 0 || !product || !supplier) {
    return { ok: false, errors };
  }

  const poSeq = state.purchaseOrders.length + 1;
  const batchSeq = state.batches.length + 1;
  const ledgerSeq = state.ledger.length + 1;

  const timestamp = makeTimestamp(businessDate, input.timestamp);
  const poId = `po-${padSeq(poSeq)}`;
  const poNumber = `PO-${businessDate.replaceAll('-', '')}-${padSeq(poSeq, 3)}`;
  const batchId = `batch-${padSeq(batchSeq)}`;
  const totalCost = baseQty * input.unitCostBase;

  const trimmedNotes = input.notes?.trim();

  const newBatch: Batch = {
    id: batchId,
    productId: product.id,
    batchCode,
    expiryDate: input.expiryDate,
    receivedAt: timestamp,
    unitCost: input.unitCostBase,
    initialBaseQty: baseQty,
    remainingBaseQty: baseQty,
    status: 'ACTIVE',
    poId,
    ...(trimmedNotes ? { notes: trimmedNotes } : {}),
  };

  const newPO: PurchaseOrder = {
    id: poId,
    poNumber,
    supplierId: supplier.id,
    createdAt: timestamp,
    businessDate,
    status: 'RECEIVED',
    items: [
      {
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        unitName: input.unitName,
        unitFactor,
        orderQty: input.qty,
        baseQty,
        unitCostBase: input.unitCostBase,
        batchCode,
        expiryDate: input.expiryDate,
      },
    ],
    totalCost,
    ...(trimmedNotes ? { notes: trimmedNotes } : {}),
  };

  const actor = resolveActor(input.actorRole, input.actorName, 'Gudang');

  const newLedgerEntry: LedgerEntry = {
    id: `ldg-${padSeq(ledgerSeq, 5)}`,
    timestamp,
    businessDate,
    type: 'PO_MASUK',
    productId: product.id,
    batchId: newBatch.id,
    batchCode: newBatch.batchCode,
    qtyDeltaBase: baseQty,
    balanceAfterBatchBase: baseQty,
    unitCostBase: input.unitCostBase,
    referenceId: poId,
    referenceCode: poNumber,
    note: `Penerimaan PO dari ${supplier.name} (${input.qty} ${input.unitName} = ${baseQty} ${product.baseUnit})`,
    actorRole: actor.actorRole,
    actorName: actor.actorName,
  };

  return {
    ok: true,
    nextState: {
      ...state,
      batches: [...state.batches, newBatch],
      purchaseOrders: [...state.purchaseOrders, newPO],
      ledger: [...state.ledger, newLedgerEntry],
    },
    record: { purchaseOrder: newPO, batch: newBatch },
  };
}

export function checkoutCart(
  state: InventoryState,
  input: CheckoutCartInput,
): EngineResult<Transaction> {
  const errors: ValidationError[] = [];
  const businessDate = input.businessDate ?? state.referenceDate;
  const customerName = input.customerName.trim();
  const transactionDiscount = input.transactionDiscount ?? 0;

  if (customerName.length === 0) {
    errors.push({
      field: 'customerName',
      code: 'EMPTY_CUSTOMER_NAME',
      message: 'Nama pelanggan wajib diisi.',
    });
  }

  if (!isValidIsoDate(businessDate)) {
    errors.push({
      field: 'businessDate',
      code: 'INVALID_BUSINESS_DATE',
      message: 'Tanggal transaksi tidak valid.',
    });
  }

  const preview = previewFefoAllocation(state, input.lines, transactionDiscount, businessDate);
  if (!preview.ok) {
    errors.push(...preview.errors);
  } else if (input.paymentMethod === 'TUNAI' && input.cashReceived !== undefined) {
    if (!Number.isSafeInteger(input.cashReceived) || input.cashReceived < 0) {
      errors.push({
        field: 'cashReceived',
        code: 'INVALID_CASH_RECEIVED',
        message: 'Uang diterima harus berupa bilangan bulat non-negatif.',
      });
    } else if (input.cashReceived < preview.totalRevenue) {
      errors.push({
        field: 'cashReceived',
        code: 'INSUFFICIENT_CASH',
        message: 'Uang diterima kurang dari total tagihan.',
      });
    }
  }

  if (errors.length > 0 || !preview.ok) {
    return { ok: false, errors };
  }

  const productById = new Map<string, Product>(state.products.map((p) => [p.id, p]));
  const lineById = new Map<string, CartLine>(input.lines.map((l) => [l.lineId, l]));

  const txSeq = state.transactions.length + 1;
  const txId = `tx-${padSeq(txSeq)}`;
  const invoiceNumber = `INV-${businessDate.replaceAll('-', '')}-${padSeq(txSeq, 3)}`;
  const timestamp = makeTimestamp(businessDate, input.timestamp);

  // Hitung perubahan saldo per batch
  const deltaByBatchId = new Map<string, number>();
  for (const previewLine of preview.lines) {
    for (const alloc of previewLine.allocations) {
      deltaByBatchId.set(
        alloc.batchId,
        (deltaByBatchId.get(alloc.batchId) ?? 0) + alloc.allocatedBaseQty,
      );
    }
  }

  // Bangun array batches baru secara immutable
  const runningBalanceByBatchId = new Map<string, number>();
  const nextBatches: Batch[] = state.batches.map((batch) => {
    const deducted = deltaByBatchId.get(batch.id);
    if (deducted === undefined || deducted === 0) {
      return batch;
    }
    runningBalanceByBatchId.set(batch.id, batch.remainingBaseQty);
    const nextRemaining = batch.remainingBaseQty - deducted;
    return {
      ...batch,
      remainingBaseQty: nextRemaining,
      status: nextRemaining === 0 ? 'DEPLETED' : batch.status,
    };
  });

  // Bangun TransactionItem & LedgerEntry secara berurutan
  const txItems: TransactionItem[] = [];
  const newLedgerEntries: LedgerEntry[] = [];
  let ledgerSeq = state.ledger.length;
  const actor = resolveActor(input.actorRole, input.actorName, 'Kasir');

  for (const previewLine of preview.lines) {
    const product = productById.get(previewLine.productId);
    const rawLine = lineById.get(previewLine.lineId);
    if (!product || !rawLine) {
      continue;
    }
    txItems.push({
      lineId: previewLine.lineId,
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      unitName: rawLine.unitName,
      unitFactor: previewLine.unitFactor,
      inputQty: rawLine.qty,
      baseQty: previewLine.baseQty,
      priceTier: rawLine.priceTier,
      unitPriceBase: previewLine.unitPriceBase,
      lineRevenue: previewLine.lineRevenue,
      lineDiscount: previewLine.lineDiscount,
      allocations: previewLine.allocations,
      lineCogs: previewLine.lineCogs,
    });

    for (const alloc of previewLine.allocations) {
      const prevBal = runningBalanceByBatchId.get(alloc.batchId) ?? 0;
      const nextBal = prevBal - alloc.allocatedBaseQty;
      runningBalanceByBatchId.set(alloc.batchId, nextBal);
      ledgerSeq += 1;
      newLedgerEntries.push({
        id: `ldg-${padSeq(ledgerSeq, 5)}`,
        timestamp,
        businessDate,
        type: 'JUAL_KELUAR',
        productId: product.id,
        batchId: alloc.batchId,
        batchCode: alloc.batchCode,
        qtyDeltaBase: -alloc.allocatedBaseQty,
        balanceAfterBatchBase: nextBal,
        unitCostBase: alloc.unitCost,
        referenceId: txId,
        referenceCode: invoiceNumber,
        note: `Penjualan ke ${customerName} (${rawLine.qty} ${rawLine.unitName}, alokasi FEFO ${alloc.allocatedBaseQty} ${product.baseUnit})`,
        actorRole: actor.actorRole,
        actorName: actor.actorName,
      });
    }
  }

  const trimmedNotes = input.notes?.trim();

  const resolvedCashReceived =
    input.paymentMethod === 'TUNAI' && input.cashReceived !== undefined
      ? input.cashReceived
      : preview.totalRevenue;

  const transaction: Transaction = {
    id: txId,
    invoiceNumber,
    createdAt: timestamp,
    businessDate,
    customerName,
    paymentMethod: input.paymentMethod,
    items: txItems,
    subtotalRevenue: preview.subtotalRevenue,
    totalDiscount: preview.totalDiscount,
    totalRevenue: preview.totalRevenue,
    cashReceived: resolvedCashReceived,
    totalCogs: preview.totalCogs,
    grossProfit: preview.grossProfit,
    actorRole: actor.actorRole,
    actorName: actor.actorName,
    ...(trimmedNotes ? { notes: trimmedNotes } : {}),
  };

  return {
    ok: true,
    nextState: {
      ...state,
      batches: nextBatches,
      transactions: [...state.transactions, transaction],
      ledger: [...state.ledger, ...newLedgerEntries],
    },
    record: transaction,
  };
}

export function processReturn(
  state: InventoryState,
  input: ProcessReturnInput,
): EngineResult<ReturnRecord> {
  const errors: ValidationError[] = [];
  const businessDate = input.businessDate ?? state.referenceDate;
  const reason = input.reason.trim();

  if (!isPositiveInteger(input.returnBaseQty)) {
    errors.push({
      field: 'returnBaseQty',
      code: 'INVALID_RETURN_QTY',
      message: 'Kuantitas retur harus berupa bilangan bulat > 0.',
    });
  }

  if (reason.length === 0) {
    errors.push({
      field: 'reason',
      code: 'EMPTY_RETURN_REASON',
      message: 'Alasan retur wajib diisi.',
    });
  }

  if (!isValidIsoDate(businessDate)) {
    errors.push({
      field: 'businessDate',
      code: 'INVALID_BUSINESS_DATE',
      message: 'Tanggal retur tidak valid.',
    });
  }

  const transaction = state.transactions.find((t) => t.id === input.transactionId);
  if (!transaction) {
    errors.push({
      field: 'transactionId',
      code: 'TRANSACTION_NOT_FOUND',
      message: 'Transaksi asal tidak ditemukan.',
    });
  }

  const txItem = transaction?.items.find((item) => item.lineId === input.lineId);
  if (transaction && !txItem) {
    errors.push({
      field: 'lineId',
      code: 'LINE_NOT_FOUND',
      message: 'Baris item transaksi tidak ditemukan.',
    });
  }

  if (transaction && txItem && isPositiveInteger(input.returnBaseQty)) {
    const alreadyReturned = getAlreadyReturnedBaseQty(state, transaction.id, txItem.lineId);
    const maxReturnable = txItem.baseQty - alreadyReturned;
    if (input.returnBaseQty > maxReturnable) {
      errors.push({
        field: 'returnBaseQty',
        code: 'OVER_RETURN',
        message: `Jumlah retur (${input.returnBaseQty}) melebihi sisa kuantitas yang dapat diretur (${maxReturnable}).`,
      });
    }
  }

  if (errors.length > 0 || !transaction || !txItem) {
    return { ok: false, errors };
  }

  // Hitung berapa banyak dari tiap batch asal yang sudah pernah diretur pada baris ini
  const alreadyReturnedPerBatch = new Map<string, number>();
  for (const prevRet of state.returns) {
    if (prevRet.transactionId === transaction.id && prevRet.lineId === txItem.lineId) {
      for (const alloc of prevRet.restoredAllocations) {
        alreadyReturnedPerBatch.set(
          alloc.batchId,
          (alreadyReturnedPerBatch.get(alloc.batchId) ?? 0) + alloc.allocatedBaseQty,
        );
      }
    }
  }

  // Petakan kuantitas retur ke batch asal (berurutan sesuai alokasi transaksi)
  let remainingToReturn = input.returnBaseQty;
  const restoredAllocations: BatchAllocation[] = [];
  let cogsReversed = 0;

  for (const origAlloc of txItem.allocations) {
    if (remainingToReturn === 0) {
      break;
    }
    const prevReturnedFromBatch = alreadyReturnedPerBatch.get(origAlloc.batchId) ?? 0;
    const availableToReturnFromBatch = origAlloc.allocatedBaseQty - prevReturnedFromBatch;
    if (availableToReturnFromBatch <= 0) {
      continue;
    }
    const restoreQty = Math.min(remainingToReturn, availableToReturnFromBatch);
    const subtotalCost = restoreQty * origAlloc.unitCost;
    restoredAllocations.push({
      batchId: origAlloc.batchId,
      batchCode: origAlloc.batchCode,
      expiryDate: origAlloc.expiryDate,
      allocatedBaseQty: restoreQty,
      unitCost: origAlloc.unitCost,
      subtotalCost,
    });
    remainingToReturn -= restoreQty;
    cogsReversed += subtotalCost;
  }

  const returnSeq = state.returns.length + 1;
  const returnId = `ret-${padSeq(returnSeq)}`;
  const returnNumber = `RET-${businessDate.replaceAll('-', '')}-${padSeq(returnSeq, 3)}`;
  const timestamp = makeTimestamp(businessDate, input.timestamp);

  // Hitung nominal refund proporsional (bilangan bulat Rupiah)
  const netLineRevenue = txItem.lineRevenue - txItem.lineDiscount;
  const refundAmount = Math.round((netLineRevenue * input.returnBaseQty) / txItem.baseQty);

  const restoreByBatchId = new Map<string, number>();
  if (input.condition === 'SELLABLE') {
    for (const alloc of restoredAllocations) {
      restoreByBatchId.set(
        alloc.batchId,
        (restoreByBatchId.get(alloc.batchId) ?? 0) + alloc.allocatedBaseQty,
      );
    }
  }

  const batchById = new Map<string, Batch>(state.batches.map((b) => [b.id, b]));
  const nextBatches: Batch[] = state.batches.map((batch) => {
    const restoreQty = restoreByBatchId.get(batch.id);
    if (restoreQty === undefined || restoreQty === 0) {
      return batch;
    }
    const nextRemaining = batch.remainingBaseQty + restoreQty;
    const nextStatus = batch.status === 'DEPLETED' ? 'ACTIVE' : batch.status;
    return {
      ...batch,
      remainingBaseQty: nextRemaining,
      status: nextStatus,
    };
  });

  const nextBatchById = new Map<string, Batch>(nextBatches.map((b) => [b.id, b]));
  const newLedgerEntries: LedgerEntry[] = [];
  let ledgerSeq = state.ledger.length;
  const actor = resolveActor(input.actorRole, input.actorName, 'Kasir');

  for (const alloc of restoredAllocations) {
    ledgerSeq += 1;
    const currentBatch = nextBatchById.get(alloc.batchId) ?? batchById.get(alloc.batchId);
    const balanceAfter = currentBatch?.remainingBaseQty ?? 0;

    if (input.condition === 'SELLABLE') {
      newLedgerEntries.push({
        id: `ldg-${padSeq(ledgerSeq, 5)}`,
        timestamp,
        businessDate,
        type: 'RETUR_MASUK',
        productId: txItem.productId,
        batchId: alloc.batchId,
        batchCode: alloc.batchCode,
        qtyDeltaBase: alloc.allocatedBaseQty,
        balanceAfterBatchBase: balanceAfter,
        unitCostBase: alloc.unitCost,
        referenceId: returnId,
        referenceCode: returnNumber,
        note: `Retur layak jual dari ${transaction.invoiceNumber} (${alloc.allocatedBaseQty} unit): ${reason}`,
        actorRole: actor.actorRole,
        actorName: actor.actorName,
      });
    } else {
      newLedgerEntries.push({
        id: `ldg-${padSeq(ledgerSeq, 5)}`,
        timestamp,
        businessDate,
        type: 'RETUR_RUSAK',
        productId: txItem.productId,
        batchId: alloc.batchId,
        batchCode: alloc.batchCode,
        qtyDeltaBase: 0,
        balanceAfterBatchBase: balanceAfter,
        unitCostBase: alloc.unitCost,
        referenceId: returnId,
        referenceCode: returnNumber,
        note: `Retur rusak dari ${transaction.invoiceNumber} (${alloc.allocatedBaseQty} unit, tidak menambah stok layak jual): ${reason}`,
        actorRole: actor.actorRole,
        actorName: actor.actorName,
      });
    }
  }

  const returnRecord: ReturnRecord = {
    id: returnId,
    returnNumber,
    transactionId: transaction.id,
    invoiceNumber: transaction.invoiceNumber,
    lineId: txItem.lineId,
    productId: txItem.productId,
    createdAt: timestamp,
    businessDate,
    baseQty: input.returnBaseQty,
    condition: input.condition,
    reason,
    restoredAllocations,
    refundAmount,
    cogsReversed,
  };

  return {
    ok: true,
    nextState: {
      ...state,
      batches: nextBatches,
      returns: [...state.returns, returnRecord],
      ledger: [...state.ledger, ...newLedgerEntries],
    },
    record: returnRecord,
  };
}

export function reconcileOpname(
  state: InventoryState,
  input: ReconcileOpnameInput,
): EngineResult<OpnameRecord> {
  const errors: ValidationError[] = [];
  const businessDate = input.businessDate ?? state.referenceDate;
  const reason = input.reason.trim();

  if (!isNonNegativeInteger(input.physicalBaseQty)) {
    errors.push({
      field: 'physicalBaseQty',
      code: 'INVALID_PHYSICAL_QTY',
      message: 'Hitungan fisik harus berupa bilangan bulat >= 0.',
    });
  }

  if (!isValidIsoDate(businessDate)) {
    errors.push({
      field: 'businessDate',
      code: 'INVALID_BUSINESS_DATE',
      message: 'Tanggal stock opname tidak valid.',
    });
  }

  const targetBatch = state.batches.find((b) => b.id === input.batchId);
  if (!targetBatch) {
    errors.push({
      field: 'batchId',
      code: 'BATCH_NOT_FOUND',
      message: 'Batch tidak ditemukan.',
    });
  } else if (targetBatch.status === 'WRITTEN_OFF') {
    errors.push({
      field: 'batchId',
      code: 'BATCH_WRITTEN_OFF',
      message: 'Batch yang sudah di-write-off tidak dapat diopname.',
    });
  }

  if (targetBatch && isNonNegativeInteger(input.physicalBaseQty)) {
    const diff = input.physicalBaseQty - targetBatch.remainingBaseQty;
    if (diff !== 0 && reason.length === 0) {
      errors.push({
        field: 'reason',
        code: 'REASON_REQUIRED_FOR_DIFF',
        message: 'Alasan wajib diisi apabila terdapat selisih stock opname.',
      });
    }
  }

  if (errors.length > 0 || !targetBatch) {
    return { ok: false, errors };
  }

  const diffBaseQty = input.physicalBaseQty - targetBatch.remainingBaseQty;
  const opnameSeq = state.opnames.length + 1;
  const opnameId = `opn-${padSeq(opnameSeq)}`;
  const opnameNumber = `OPN-${businessDate.replaceAll('-', '')}-${padSeq(opnameSeq, 3)}`;
  const timestamp = makeTimestamp(businessDate, input.timestamp);

  const nextBatches: Batch[] = state.batches.map((batch) => {
    if (batch.id !== targetBatch.id) {
      return batch;
    }
    let nextStatus = batch.status;
    if (input.physicalBaseQty === 0 && batch.status === 'ACTIVE') {
      nextStatus = 'DEPLETED';
    } else if (input.physicalBaseQty > 0 && batch.status === 'DEPLETED') {
      nextStatus = 'ACTIVE';
    }
    return {
      ...batch,
      remainingBaseQty: input.physicalBaseQty,
      status: nextStatus,
    };
  });

  const ledgerSeq = state.ledger.length + 1;
  const finalReason = reason.length > 0 ? reason : 'Hasil stock opname sesuai buku';
  const actor = resolveActor(input.actorRole, input.actorName, 'Gudang');

  const ledgerEntry: LedgerEntry = {
    id: `ldg-${padSeq(ledgerSeq, 5)}`,
    timestamp,
    businessDate,
    type: 'OPNAME_KOREKSI',
    productId: targetBatch.productId,
    batchId: targetBatch.id,
    batchCode: targetBatch.batchCode,
    qtyDeltaBase: diffBaseQty,
    balanceAfterBatchBase: input.physicalBaseQty,
    unitCostBase: targetBatch.unitCost,
    referenceId: opnameId,
    referenceCode: opnameNumber,
    note: `Stock opname (buku ${targetBatch.remainingBaseQty} → fisik ${input.physicalBaseQty}, selisih ${diffBaseQty >= 0 ? `+${diffBaseQty}` : String(diffBaseQty)}): ${finalReason}`,
    actorRole: actor.actorRole,
    actorName: actor.actorName,
  };

  const opnameRecord: OpnameRecord = {
    id: opnameId,
    opnameNumber,
    createdAt: timestamp,
    businessDate,
    productId: targetBatch.productId,
    batchId: targetBatch.id,
    batchCode: targetBatch.batchCode,
    systemBaseQty: targetBatch.remainingBaseQty,
    physicalBaseQty: input.physicalBaseQty,
    diffBaseQty,
    reason: finalReason,
  };

  return {
    ok: true,
    nextState: {
      ...state,
      batches: nextBatches,
      opnames: [...state.opnames, opnameRecord],
      ledger: [...state.ledger, ledgerEntry],
    },
    record: opnameRecord,
  };
}

export function writeOffBatch(
  state: InventoryState,
  input: WriteOffBatchInput,
): EngineResult<WriteOffRecord> {
  const errors: ValidationError[] = [];
  const businessDate = input.businessDate ?? state.referenceDate;
  const reason = input.reason.trim();

  if (reason.length === 0) {
    errors.push({
      field: 'reason',
      code: 'EMPTY_WRITEOFF_REASON',
      message: 'Alasan write-off / karantina wajib diisi.',
    });
  }

  if (!isValidIsoDate(businessDate)) {
    errors.push({
      field: 'businessDate',
      code: 'INVALID_BUSINESS_DATE',
      message: 'Tanggal write-off tidak valid.',
    });
  }

  const targetBatch = state.batches.find((b) => b.id === input.batchId);
  if (!targetBatch) {
    errors.push({
      field: 'batchId',
      code: 'BATCH_NOT_FOUND',
      message: 'Batch tidak ditemukan.',
    });
  } else if (targetBatch.status === 'WRITTEN_OFF') {
    errors.push({
      field: 'batchId',
      code: 'ALREADY_WRITTEN_OFF',
      message: 'Batch ini sudah pernah di-write-off.',
    });
  } else if (targetBatch.remainingBaseQty <= 0) {
    errors.push({
      field: 'batchId',
      code: 'ZERO_BATCH_STOCK',
      message: 'Batch tidak memiliki sisa stok untuk di-write-off.',
    });
  }

  if (errors.length > 0 || !targetBatch) {
    return { ok: false, errors };
  }

  const woSeq = state.writeOffs.length + 1;
  const woId = `wo-${padSeq(woSeq)}`;
  const woNumber = `WO-${businessDate.replaceAll('-', '')}-${padSeq(woSeq, 3)}`;
  const timestamp = makeTimestamp(businessDate, input.timestamp);
  const writtenOffBaseQty = targetBatch.remainingBaseQty;
  const lossValue = writtenOffBaseQty * targetBatch.unitCost;

  const nextBatches: Batch[] = state.batches.map((batch) => {
    if (batch.id !== targetBatch.id) {
      return batch;
    }
    return {
      ...batch,
      remainingBaseQty: 0,
      status: 'WRITTEN_OFF',
    };
  });

  const ledgerSeq = state.ledger.length + 1;
  const actor = resolveActor(input.actorRole, input.actorName, 'Gudang');
  const ledgerEntry: LedgerEntry = {
    id: `ldg-${padSeq(ledgerSeq, 5)}`,
    timestamp,
    businessDate,
    type: 'WRITE_OFF',
    productId: targetBatch.productId,
    batchId: targetBatch.id,
    batchCode: targetBatch.batchCode,
    qtyDeltaBase: -writtenOffBaseQty,
    balanceAfterBatchBase: 0,
    unitCostBase: targetBatch.unitCost,
    referenceId: woId,
    referenceCode: woNumber,
    note: `Write-off batch ${targetBatch.batchCode} (${writtenOffBaseQty} unit): ${reason}`,
    actorRole: actor.actorRole,
    actorName: actor.actorName,
  };

  const writeOffRecord: WriteOffRecord = {
    id: woId,
    writeOffNumber: woNumber,
    createdAt: timestamp,
    businessDate,
    productId: targetBatch.productId,
    batchId: targetBatch.id,
    batchCode: targetBatch.batchCode,
    writtenOffBaseQty,
    unitCostBase: targetBatch.unitCost,
    lossValue,
    reason,
  };

  return {
    ok: true,
    nextState: {
      ...state,
      batches: nextBatches,
      writeOffs: [...state.writeOffs, writeOffRecord],
      ledger: [...state.ledger, ledgerEntry],
    },
    record: writeOffRecord,
  };
}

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

// ---------------------------------------------------------------------------
// Manajemen Katalog Produk (addProduct / updateProduct)
// ---------------------------------------------------------------------------

/** `true` jika SKU sudah punya riwayat batch / transaksi / PO / ledger. */
export function productHasHistory(state: InventoryState, productId: string): boolean {
  return (
    state.batches.some((b) => b.productId === productId) ||
    state.transactions.some((t) => t.items.some((i) => i.productId === productId)) ||
    state.purchaseOrders.some((po) => po.items.some((i) => i.productId === productId)) ||
    state.ledger.some((l) => l.productId === productId)
  );
}

/** Nama satuan (selain satuan dasar) yang sudah tercatat di transaksi atau PO untuk SKU ini. */
export function getUsedUnitNames(state: InventoryState, productId: string): ReadonlySet<string> {
  const used = new Set<string>();
  for (const tx of state.transactions) {
    for (const item of tx.items) {
      if (item.productId === productId) {
        used.add(item.unitName);
      }
    }
  }
  for (const po of state.purchaseOrders) {
    for (const item of po.items) {
      if (item.productId === productId) {
        used.add(item.unitName);
      }
    }
  }
  return used;
}

function validateProductDraft(
  state: InventoryState,
  draft: ProductDraft,
  selfId: string | undefined,
): ValidationError[] {
  const errors: ValidationError[] = [];
  const sku = draft.sku.trim();
  const baseUnit = draft.baseUnit.trim();

  if (sku.length === 0) {
    errors.push({ field: 'sku', code: 'EMPTY_SKU', message: 'Kode SKU wajib diisi.' });
  } else if (
    state.products.some((p) => p.id !== selfId && p.sku.trim().toLowerCase() === sku.toLowerCase())
  ) {
    errors.push({
      field: 'sku',
      code: 'DUPLICATE_SKU',
      message: `SKU "${sku}" sudah dipakai produk lain (huruf besar/kecil dianggap sama).`,
    });
  }

  if (draft.name.trim().length === 0) {
    errors.push({ field: 'name', code: 'EMPTY_NAME', message: 'Nama produk wajib diisi.' });
  }
  if (draft.category.trim().length === 0) {
    errors.push({ field: 'category', code: 'EMPTY_CATEGORY', message: 'Kategori wajib diisi.' });
  }
  if (baseUnit.length === 0) {
    errors.push({ field: 'baseUnit', code: 'EMPTY_BASE_UNIT', message: 'Satuan dasar wajib diisi.' });
  }
  if (!isPositiveInteger(draft.retailPrice)) {
    errors.push({
      field: 'retailPrice',
      code: 'INVALID_RETAIL_PRICE',
      message: 'Harga eceran harus bilangan bulat Rupiah lebih dari 0.',
    });
  }
  if (!isPositiveInteger(draft.wholesalePrice)) {
    errors.push({
      field: 'wholesalePrice',
      code: 'INVALID_WHOLESALE_PRICE',
      message: 'Harga grosir harus bilangan bulat Rupiah lebih dari 0.',
    });
  }
  if (!isNonNegativeInteger(draft.reorderPoint)) {
    errors.push({
      field: 'reorderPoint',
      code: 'INVALID_REORDER_POINT',
      message: 'Reorder point harus bilangan bulat 0 atau lebih.',
    });
  }
  if (!isPositiveInteger(draft.targetStock)) {
    errors.push({
      field: 'targetStock',
      code: 'INVALID_TARGET_STOCK',
      message: 'Target stok harus bilangan bulat lebih dari 0.',
    });
  } else if (isNonNegativeInteger(draft.reorderPoint) && draft.targetStock < draft.reorderPoint) {
    errors.push({
      field: 'targetStock',
      code: 'TARGET_BELOW_REORDER',
      message: 'Target stok tidak boleh lebih kecil dari reorder point.',
    });
  }
  if (!state.suppliers.some((s) => s.id === draft.supplierId)) {
    errors.push({ field: 'supplierId', code: 'SUPPLIER_NOT_FOUND', message: 'Pilih supplier yang valid.' });
  }

  const seenUnits = new Set<string>([baseUnit.toLowerCase()]);
  draft.secondaryUnits.forEach((unit, index) => {
    const name = unit.unitName.trim();
    if (name.length === 0) {
      errors.push({
        field: `secondaryUnits[${index}].unitName`,
        code: 'EMPTY_UNIT_NAME',
        message: 'Nama satuan sekunder wajib diisi.',
      });
    } else if (seenUnits.has(name.toLowerCase())) {
      errors.push({
        field: `secondaryUnits[${index}].unitName`,
        code: 'DUPLICATE_UNIT_NAME',
        message: `Satuan "${name}" duplikat atau sama dengan satuan dasar.`,
      });
    } else {
      seenUnits.add(name.toLowerCase());
    }
    if (!Number.isInteger(unit.factorToBase) || unit.factorToBase <= 1) {
      errors.push({
        field: `secondaryUnits[${index}].factorToBase`,
        code: 'INVALID_UNIT_FACTOR',
        message: 'Faktor konversi harus bilangan bulat lebih dari 1.',
      });
    }
  });

  const primary = draft.primaryPurchaseUnit.trim();
  const knownUnits = [baseUnit, ...draft.secondaryUnits.map((u) => u.unitName.trim())];
  if (!knownUnits.includes(primary)) {
    errors.push({
      field: 'primaryPurchaseUnit',
      code: 'UNKNOWN_PURCHASE_UNIT',
      message: 'Satuan beli utama harus salah satu satuan produk ini.',
    });
  }

  return errors;
}

function normalizeProductDraft(draft: ProductDraft): Omit<Product, 'id'> {
  return {
    sku: draft.sku.trim(),
    name: draft.name.trim(),
    category: draft.category.trim(),
    baseUnit: draft.baseUnit.trim(),
    secondaryUnits: draft.secondaryUnits.map((u) => ({
      unitName: u.unitName.trim(),
      factorToBase: u.factorToBase,
    })),
    primaryPurchaseUnit: draft.primaryPurchaseUnit.trim(),
    retailPrice: draft.retailPrice,
    wholesalePrice: draft.wholesalePrice,
    reorderPoint: draft.reorderPoint,
    targetStock: draft.targetStock,
    supplierId: draft.supplierId,
    isActive: draft.isActive,
  };
}

export function addProduct(state: InventoryState, draft: ProductDraft): EngineResult<Product> {
  const errors = validateProductDraft(state, draft, undefined);
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const existingIds = new Set(state.products.map((p) => p.id));
  let seq = state.products.length + 1;
  while (existingIds.has(`prod-${padSeq(seq, 3)}`)) {
    seq += 1;
  }
  const product: Product = { id: `prod-${padSeq(seq, 3)}`, ...normalizeProductDraft(draft) };

  return {
    ok: true,
    nextState: { ...state, products: [...state.products, product] },
    record: product,
  };
}

export function updateProduct(
  state: InventoryState,
  productId: string,
  draft: ProductDraft,
): EngineResult<Product> {
  const existing = state.products.find((p) => p.id === productId);
  if (!existing) {
    return {
      ok: false,
      errors: [{ field: 'productId', code: 'PRODUCT_NOT_FOUND', message: 'Produk tidak ditemukan.' }],
    };
  }

  const errors = validateProductDraft(state, draft, productId);

  if (productHasHistory(state, productId)) {
    if (draft.baseUnit.trim() !== existing.baseUnit) {
      errors.push({
        field: 'baseUnit',
        code: 'BASE_UNIT_LOCKED',
        message: `Satuan dasar tidak dapat diubah dari "${existing.baseUnit}" karena SKU ${existing.sku} sudah punya riwayat batch/transaksi/ledger.`,
      });
    }
    const used = getUsedUnitNames(state, productId);
    for (const conversion of existing.secondaryUnits) {
      if (!used.has(conversion.unitName)) {
        continue;
      }
      const index = draft.secondaryUnits.findIndex((u) => u.unitName.trim() === conversion.unitName);
      if (index === -1) {
        errors.push({
          field: 'secondaryUnits',
          code: 'USED_UNIT_REMOVED',
          message: `Satuan "${conversion.unitName}" sudah dipakai di riwayat transaksi/PO sehingga tidak boleh dihapus atau diganti namanya.`,
        });
      } else if (draft.secondaryUnits[index]?.factorToBase !== conversion.factorToBase) {
        errors.push({
          field: `secondaryUnits[${index}].factorToBase`,
          code: 'USED_UNIT_FACTOR_LOCKED',
          message: `Faktor konversi "${conversion.unitName}" (1 ${conversion.unitName} = ${conversion.factorToBase} ${existing.baseUnit}) tidak dapat diubah karena sudah dipakai di riwayat.`,
        });
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const updated: Product = { id: productId, ...normalizeProductDraft(draft) };
  return {
    ok: true,
    nextState: {
      ...state,
      products: state.products.map((p) => (p.id === productId ? updated : p)),
    },
    record: updated,
  };
}

/**
 * Mengaktifkan atau menonaktifkan SKU (soft-delete aman tanpa menghapus batch/ledger).
 */
export function toggleProductActive(
  state: InventoryState,
  productId: string,
): EngineResult<Product> {
  const existing = state.products.find((p) => p.id === productId);
  if (!existing) {
    return {
      ok: false,
      errors: [{ field: 'productId', code: 'PRODUCT_NOT_FOUND', message: 'Produk tidak ditemukan.' }],
    };
  }
  const updated: Product = { ...existing, isActive: !existing.isActive };
  return {
    ok: true,
    nextState: {
      ...state,
      products: state.products.map((p) => (p.id === productId ? updated : p)),
    },
    record: updated,
  };
}

/**
 * Menambahkan supplier baru secara atomik dengan validasi kode duplikat dan lead time bulat positif.
 */
export function addSupplier(
  state: InventoryState,
  input: AddSupplierInput,
): EngineResult<Supplier> {
  const errors: ValidationError[] = [];
  const code = input.code.trim().toUpperCase();
  const name = input.name.trim();
  const contactName = input.contactName.trim();
  const phone = input.phone.trim();
  const address = input.address.trim();

  if (code.length < 2) {
    errors.push({ field: 'code', code: 'EMPTY_SUPPLIER_CODE', message: 'Kode supplier minimal 2 karakter.' });
  } else if (state.suppliers.some((s) => s.code.toLowerCase() === code.toLowerCase())) {
    errors.push({
      field: 'code',
      code: 'DUPLICATE_SUPPLIER_CODE',
      message: `Kode supplier "${code}" sudah terdaftar.`,
    });
  }

  if (name.length === 0) {
    errors.push({ field: 'name', code: 'EMPTY_SUPPLIER_NAME', message: 'Nama supplier wajib diisi.' });
  }
  if (contactName.length === 0) {
    errors.push({ field: 'contactName', code: 'EMPTY_CONTACT_NAME', message: 'Nama kontak PIC wajib diisi.' });
  }
  if (!Number.isSafeInteger(input.leadTimeDays) || input.leadTimeDays <= 0 || input.leadTimeDays > 60) {
    errors.push({
      field: 'leadTimeDays',
      code: 'INVALID_LEAD_TIME',
      message: 'Lead time pengiriman harus bilangan bulat 1–60 hari.',
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const nextSeq = state.suppliers.length + 1;
  const created: Supplier = {
    id: `sup-custom-${padSeq(nextSeq, 3)}`,
    code,
    name,
    contactName,
    phone: phone || '-',
    address: address || '-',
    leadTimeDays: input.leadTimeDays,
    isDemoData: true,
  };

  return {
    ok: true,
    nextState: {
      ...state,
      suppliers: [...state.suppliers, created],
    },
    record: created,
  };
}
