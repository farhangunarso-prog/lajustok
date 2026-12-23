import type {
  Batch,
  CartLine,
  CheckoutCartInput,
  EngineResult,
  InventoryState,
  LedgerEntry,
  Product,
  Transaction,
  TransactionItem,
  ValidationError,
} from '../../types/inventory.ts';
import { isValidIsoDate } from '../format.ts';
import { previewFefoAllocation } from './fefoPreview.ts';
import { makeTimestamp, padSeq, resolveActor } from './shared.ts';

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
