import type {
  Batch,
  EngineResult,
  InventoryState,
  LedgerEntry,
  PurchaseOrder,
  ReceivePOInput,
  ValidationError,
} from '../../types/inventory.ts';
import { normalizeToIsoDate } from '../format.ts';
import {
  convertToBaseQty,
  createUniqueDocCode,
  createUniqueId,
  isPositiveInteger,
  makeTimestamp,
  resolveActor,
} from './shared.ts';

export function receivePO(
  state: InventoryState,
  input: ReceivePOInput,
): EngineResult<{ readonly purchaseOrder: PurchaseOrder; readonly batch: Batch }> {
  const errors: ValidationError[] = [];
  const rawBusinessDate = input.businessDate ?? state.referenceDate;
  const businessDate = normalizeToIsoDate(rawBusinessDate);
  const expiryDate = normalizeToIsoDate(input.expiryDate);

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

  if (!businessDate) {
    errors.push({
      field: 'businessDate',
      code: 'INVALID_BUSINESS_DATE',
      message: 'Tanggal transaksi tidak valid.',
    });
  }

  if (!expiryDate) {
    errors.push({
      field: 'expiryDate',
      code: 'INVALID_EXPIRY_DATE',
      message: 'Tanggal kedaluwarsa harus berupa tanggal yang valid (DD/MM/YYYY atau YYYY-MM-DD).',
    });
  } else if (businessDate && expiryDate < businessDate) {
    errors.push({
      field: 'expiryDate',
      code: 'EXPIRED_PO_BATCH',
      message: 'Tanggal kedaluwarsa batch masuk tidak boleh sebelum tanggal penerimaan.',
    });
  }

  if (!isPositiveInteger(input.qty)) {
    errors.push({
      field: 'qty',
      code: 'INVALID_QTY',
      message: 'Kuantitas harus berupa bilangan bulat lebih dari 0.',
    });
  }

  let baseQty = 0;
  let unitFactor = 1;
  if (product && isPositiveInteger(input.qty)) {
    const conversion = convertToBaseQty(product, input.unitName, input.qty);
    if (!conversion.ok) {
      errors.push(conversion.error);
    } else {
      baseQty = conversion.baseQty;
      unitFactor = conversion.factor;
    }
  }

  if (errors.length > 0 || !product || !supplier || !businessDate || !expiryDate) {
    return { ok: false, errors };
  }

  const timestamp = makeTimestamp(businessDate, input.timestamp);
  const poId = createUniqueId('po');
  const poNumber = createUniqueDocCode('PO', businessDate);
  const batchId = createUniqueId('batch');
  const totalCost = baseQty * input.unitCostBase;

  const trimmedNotes = input.notes?.trim();

  const newBatch: Batch = {
    id: batchId,
    productId: product.id,
    batchCode,
    expiryDate,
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
        expiryDate,
      },
    ],
    totalCost,
    ...(trimmedNotes ? { notes: trimmedNotes } : {}),
  };

  const actor = resolveActor(input.actorRole, input.actorName, 'Gudang');

  const newLedgerEntry: LedgerEntry = {
    id: createUniqueId('ldg'),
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
