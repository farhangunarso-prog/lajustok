import type {
  Batch,
  EngineResult,
  InventoryState,
  LedgerEntry,
  OpnameRecord,
  ReconcileOpnameBatchInput,
  ReconcileOpnameInput,
  ValidationError,
  WriteOffBatchInput,
  WriteOffRecord,
} from '../../types/inventory.ts';
import { isValidIsoDate } from '../format.ts';
import {
  createUniqueDocCode,
  createUniqueId,
  isNonNegativeInteger,
  makeTimestamp,
  resolveActor,
} from './shared.ts';

/**
 * DEF-007: Rekonsiliasi multi-batch stock opname secara atomik.
 * Seluruh baris divalidasi terlebih dahulu; jika 1 baris gagal, tidak ada batch yang berubah.
 */
export function reconcileOpnameBatch(
  state: InventoryState,
  input: ReconcileOpnameBatchInput,
): EngineResult<readonly OpnameRecord[]> {
  const errors: ValidationError[] = [];
  const businessDate = input.businessDate ?? state.referenceDate;

  if (!isValidIsoDate(businessDate)) {
    errors.push({
      field: 'businessDate',
      code: 'INVALID_BUSINESS_DATE',
      message: 'Tanggal stock opname tidak valid.',
    });
  }

  if (input.items.length === 0) {
    errors.push({
      field: 'items',
      code: 'EMPTY_OPNAME_BATCH',
      message: 'Tidak ada baris stock opname untuk disimpan.',
    });
  }

  const batchById = new Map<string, Batch>(state.batches.map((b) => [b.id, b]));
  const seenBatchIds = new Set<string>();

  for (let i = 0; i < input.items.length; i += 1) {
    const item = input.items[i];
    if (!item) continue;
    const reason = item.reason.trim();

    if (seenBatchIds.has(item.batchId)) {
      errors.push({
        field: `items[${i}].batchId`,
        code: 'DUPLICATE_OPNAME_BATCH',
        message: 'Batch yang sama tidak boleh direkonsiliasi dua kali dalam satu operasi.',
      });
      continue;
    }
    seenBatchIds.add(item.batchId);

    if (!isNonNegativeInteger(item.physicalBaseQty)) {
      errors.push({
        field: `items[${i}].physicalBaseQty`,
        code: 'INVALID_PHYSICAL_QTY',
        message: 'Hitungan fisik harus berupa bilangan bulat >= 0.',
      });
    }

    const targetBatch = batchById.get(item.batchId);
    if (!targetBatch) {
      errors.push({
        field: `items[${i}].batchId`,
        code: 'BATCH_NOT_FOUND',
        message: `Batch tidak ditemukan (${item.batchId}).`,
      });
      continue;
    }

    if (targetBatch.status === 'WRITTEN_OFF') {
      errors.push({
        field: `items[${i}].batchId`,
        code: 'BATCH_WRITTEN_OFF',
        message: `Batch ${targetBatch.batchCode} yang sudah di-write-off tidak dapat diopname.`,
      });
      continue;
    }

    if (isNonNegativeInteger(item.physicalBaseQty)) {
      const diff = item.physicalBaseQty - targetBatch.remainingBaseQty;
      if (diff !== 0 && reason.length === 0) {
        errors.push({
          field: `items[${i}].reason`,
          code: 'REASON_REQUIRED_FOR_DIFF',
          message: `Alasan wajib diisi apabila terdapat selisih stock opname pada ${targetBatch.batchCode}.`,
        });
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const timestamp = makeTimestamp(businessDate, input.timestamp);
  const actor = resolveActor(input.actorRole, input.actorName, 'Gudang');
  const updatesByBatchId = new Map(input.items.map((item) => [item.batchId, item]));
  const newOpnames: OpnameRecord[] = [];
  const newLedgerEntries: LedgerEntry[] = [];

  const nextBatches: Batch[] = state.batches.map((batch) => {
    const item = updatesByBatchId.get(batch.id);
    if (!item) {
      return batch;
    }
    const reason = item.reason.trim();
    const diffBaseQty = item.physicalBaseQty - batch.remainingBaseQty;
    const opnameId = createUniqueId('opn');
    const opnameNumber = createUniqueDocCode('OPN', businessDate);
    const finalReason = reason.length > 0 ? reason : 'Hasil stock opname sesuai buku';

    let nextStatus = batch.status;
    if (item.physicalBaseQty === 0 && batch.status === 'ACTIVE') {
      nextStatus = 'DEPLETED';
    } else if (item.physicalBaseQty > 0 && batch.status === 'DEPLETED') {
      nextStatus = 'ACTIVE';
    }

    newOpnames.push({
      id: opnameId,
      opnameNumber,
      createdAt: timestamp,
      businessDate,
      productId: batch.productId,
      batchId: batch.id,
      batchCode: batch.batchCode,
      systemBaseQty: batch.remainingBaseQty,
      physicalBaseQty: item.physicalBaseQty,
      diffBaseQty,
      reason: finalReason,
    });

    newLedgerEntries.push({
      id: createUniqueId('ldg'),
      timestamp,
      businessDate,
      type: 'OPNAME_KOREKSI',
      productId: batch.productId,
      batchId: batch.id,
      batchCode: batch.batchCode,
      qtyDeltaBase: diffBaseQty,
      balanceAfterBatchBase: item.physicalBaseQty,
      unitCostBase: batch.unitCost,
      referenceId: opnameId,
      referenceCode: opnameNumber,
      note: `Stock opname (buku ${batch.remainingBaseQty} → fisik ${item.physicalBaseQty}, selisih ${diffBaseQty >= 0 ? `+${diffBaseQty}` : String(diffBaseQty)}): ${finalReason}`,
      actorRole: actor.actorRole,
      actorName: actor.actorName,
    });

    return {
      ...batch,
      remainingBaseQty: item.physicalBaseQty,
      status: nextStatus,
    };
  });

  return {
    ok: true,
    nextState: {
      ...state,
      batches: nextBatches,
      opnames: [...state.opnames, ...newOpnames],
      ledger: [...state.ledger, ...newLedgerEntries],
    },
    record: newOpnames,
  };
}

export function reconcileOpname(
  state: InventoryState,
  input: ReconcileOpnameInput,
): EngineResult<OpnameRecord> {
  const res = reconcileOpnameBatch(state, {
    items: [
      {
        batchId: input.batchId,
        physicalBaseQty: input.physicalBaseQty,
        reason: input.reason,
      },
    ],
    ...(input.businessDate !== undefined ? { businessDate: input.businessDate } : {}),
    ...(input.timestamp !== undefined ? { timestamp: input.timestamp } : {}),
    ...(input.actorRole !== undefined ? { actorRole: input.actorRole } : {}),
    ...(input.actorName !== undefined ? { actorName: input.actorName } : {}),
  });
  if (!res.ok) {
    return res;
  }
  const single = res.record[0]!;
  return { ok: true, nextState: res.nextState, record: single };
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

  const woId = createUniqueId('wo');
  const woNumber = createUniqueDocCode('WO', businessDate);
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

  const actor = resolveActor(input.actorRole, input.actorName, 'Gudang');
  const ledgerEntry: LedgerEntry = {
    id: createUniqueId('ldg'),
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
