import type {
  Batch,
  EngineResult,
  InventoryState,
  LedgerEntry,
  PurchaseOrder,
  ReceivePOInput,
  ValidationError,
} from '../../types/inventory.ts';
import { isValidIsoDate } from '../format.ts';
import {
  convertToBaseQty,
  isPositiveInteger,
  makeTimestamp,
  padSeq,
  resolveActor,
} from './shared.ts';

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
