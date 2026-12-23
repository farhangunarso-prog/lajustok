import type {
  Batch,
  BatchAllocation,
  EngineResult,
  InventoryState,
  LedgerEntry,
  ProcessReturnInput,
  ReturnRecord,
  ValidationError,
} from '../../types/inventory.ts';
import { isValidIsoDate } from '../format.ts';
import {
  createUniqueDocCode,
  createUniqueId,
  getAlreadyReturnedBaseQty,
  isPositiveInteger,
  makeTimestamp,
  resolveActor,
} from './shared.ts';

/**
 * Menghitung pendapatan bersih efektif per baris setelah prorata diskon level transaksi
 * secara deterministik (integer exact, sisa pembulatan diserap oleh baris layak terakhir).
 */
function getEffectiveNetLineRevenue(
  transaction: InventoryState['transactions'][number],
  lineId: string,
): number {
  const sumLineDiscounts = transaction.items.reduce((sum, item) => sum + item.lineDiscount, 0);
  const txLevelDiscount = Math.max(0, transaction.totalDiscount - sumLineDiscounts);
  const eligible = transaction.items.map((item) => ({
    lineId: item.lineId,
    netBefore: Math.max(0, item.lineRevenue - item.lineDiscount),
  }));
  const sumNetBefore = eligible.reduce((sum, item) => sum + item.netBefore, 0);
  const target = eligible.find((item) => item.lineId === lineId);
  if (!target) {
    return 0;
  }
  if (txLevelDiscount <= 0 || sumNetBefore <= 0 || target.netBefore <= 0) {
    return target.netBefore;
  }

  let lastEligibleIndex = -1;
  for (let i = eligible.length - 1; i >= 0; i -= 1) {
    if ((eligible[i]?.netBefore ?? 0) > 0) {
      lastEligibleIndex = i;
      break;
    }
  }

  let allocatedSoFar = 0;
  for (let i = 0; i < eligible.length; i += 1) {
    const row = eligible[i];
    if (!row || row.netBefore <= 0) {
      continue;
    }
    const share =
      i === lastEligibleIndex
        ? Math.min(row.netBefore, Math.max(0, txLevelDiscount - allocatedSoFar))
        : Math.min(row.netBefore, Math.floor((txLevelDiscount * row.netBefore) / sumNetBefore));
    allocatedSoFar += share;
    if (row.lineId === lineId) {
      return Math.max(0, row.netBefore - share);
    }
  }

  return target.netBefore;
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

  const returnId = createUniqueId('ret');
  const returnNumber = createUniqueDocCode('RET', businessDate);
  const timestamp = makeTimestamp(businessDate, input.timestamp);

  // DEF-004: Hitung refund berdasarkan nilai bayar aktual setelah prorata diskon transaksi,
  // kumulatif tepat Rupiah untuk retur bertahap, dan dibatasi sisa tagihan yang belum direfund.
  const effectiveNetLineRevenue = getEffectiveNetLineRevenue(transaction, txItem.lineId);
  const alreadyReturned = getAlreadyReturnedBaseQty(state, transaction.id, txItem.lineId);
  let alreadyRefundedForLine = 0;
  let alreadyRefundedForTx = 0;
  for (const prevRet of state.returns) {
    if (prevRet.transactionId === transaction.id) {
      alreadyRefundedForTx += prevRet.refundAmount;
      if (prevRet.lineId === txItem.lineId) {
        alreadyRefundedForLine += prevRet.refundAmount;
      }
    }
  }
  const newTotalReturned = alreadyReturned + input.returnBaseQty;
  const rawRefund =
    newTotalReturned === txItem.baseQty
      ? Math.max(0, effectiveNetLineRevenue - alreadyRefundedForLine)
      : Math.max(
          0,
          Math.round((effectiveNetLineRevenue * newTotalReturned) / txItem.baseQty) -
            alreadyRefundedForLine,
        );
  const maxTxRefundable = Math.max(0, transaction.totalRevenue - alreadyRefundedForTx);
  const refundAmount = Math.min(rawRefund, maxTxRefundable);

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
  const actor = resolveActor(input.actorRole, input.actorName, 'Kasir');

  for (const alloc of restoredAllocations) {
    const currentBatch = nextBatchById.get(alloc.batchId) ?? batchById.get(alloc.batchId);
    const balanceAfter = currentBatch?.remainingBaseQty ?? 0;

    if (input.condition === 'SELLABLE') {
      newLedgerEntries.push({
        id: createUniqueId('ldg'),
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
        id: createUniqueId('ldg'),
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
