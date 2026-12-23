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
  getAlreadyReturnedBaseQty,
  isPositiveInteger,
  makeTimestamp,
  padSeq,
  resolveActor,
} from './shared.ts';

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
