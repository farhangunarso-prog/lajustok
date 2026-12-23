import type {
  Batch,
  EngineResult,
  InventoryState,
  LedgerEntry,
  OpnameRecord,
  ReconcileOpnameInput,
  ValidationError,
  WriteOffBatchInput,
  WriteOffRecord,
} from '../../types/inventory.ts';
import { isValidIsoDate } from '../format.ts';
import { isNonNegativeInteger, makeTimestamp, padSeq, resolveActor } from './shared.ts';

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
