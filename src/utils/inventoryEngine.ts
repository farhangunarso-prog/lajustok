/**
 * Facade publik untuk mesin inventori FEFO LajuStok.
 *
 * Seluruh implementasi domain dipecah per tanggung jawab di `src/utils/engine/`
 * dengan graf ketergantungan asiklik (tanpa circular dependency), sementara file ini
 * mempertahankan 100% kompatibilitas API & signature impor bagi seluruh modul aplikasi dan tes.
 */

export {
  convertToBaseQty,
  getAlreadyReturnedBaseQty,
  getAvailableStock,
  getExpiredBatches,
  getExpiringSoonBatches,
  getUnitFactor,
  isBatchExpired,
  isBatchSellable,
} from './engine/shared.ts';

export {
  previewFefoAllocation,
  type FefoPreviewLine,
  type FefoPreviewResult,
} from './engine/fefoPreview.ts';

export { checkoutCart } from './engine/fefoCheckout.ts';
export { receivePO } from './engine/stockIn.ts';
export { processReturn } from './engine/returns.ts';
export { reconcileOpname, reconcileOpnameBatch, writeOffBatch } from './engine/opnameAndWriteOff.ts';
export { computeMetrics } from './engine/analyticsAndPo.ts';
export {
  addProduct,
  addSupplier,
  getUsedUnitNames,
  productHasHistory,
  toggleProductActive,
  updateProduct,
} from './engine/catalogAndSuppliers.ts';
