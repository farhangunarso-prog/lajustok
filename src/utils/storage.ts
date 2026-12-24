import { createSeedState } from '../data/seedData.ts';
import { SCHEMA_VERSION, type InventoryState } from '../types/inventory.ts';
import { isValidIsoDate, toLocalIsoDate } from './format.ts';

export const STORAGE_KEY = 'lajustok_state_v1';
export const LEGACY_BACKUP_STORAGE_KEY = 'lajustok_state_v1_legacy_backup';

/**
 * Mendeteksi snapshot cache `localStorage` lama dari era `supabase/seed.sql` (pra-Pure Demo Mode)
 * yang memiliki tepat 5 SKU dengan SKU legacy `SAU-ARN-1L` (di `seedData.ts` terbaru adalah `SAU-GUL-1L`).
 */
export function isLegacySupabaseSeedState(state: InventoryState): boolean {
  if (state.products.length !== 5) {
    return false;
  }
  const hasLegacyArn = state.products.some(
    (p) => p.id === 'prod-syr-001' && p.sku === 'SAU-ARN-1L',
  );
  const hasLegacyCream = state.products.some(
    (p) => p.id === 'prod-dry-002' && p.sku === 'CRM-WHP-1L',
  );
  return hasLegacyArn && hasLegacyCream;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

export type ValidateStateResult =
  | { readonly ok: true; readonly state: InventoryState }
  | { readonly ok: false; readonly error: string };

const VALID_BATCH_STATUSES = new Set(['ACTIVE', 'DEPLETED', 'QUARANTINED', 'WRITTEN_OFF']);
const VALID_PAYMENT_METHODS = new Set(['TUNAI', 'QRIS', 'TRANSFER']);
const VALID_RETURN_CONDITIONS = new Set(['SELLABLE', 'DAMAGED']);
const VALID_PO_STATUSES = new Set(['DRAFT', 'RECEIVED']);
const VALID_LEDGER_TYPES = new Set([
  'PO_MASUK',
  'JUAL_KELUAR',
  'RETUR_MASUK',
  'RETUR_RUSAK',
  'OPNAME_KOREKSI',
  'WRITE_OFF',
]);

/**
 * DEF-010: Validasi menyeluruh skema, tipe data, keunikan ID, integritas referensi,
 * serta konsistensi saldo batch terhadap akumulasi stock ledger sebelum state dipulihkan.
 */
export function validateInventoryStateDetailed(raw: unknown): ValidateStateResult {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Struktur state backup harus berupa objek JSON.' };
  }
  if (raw.schemaVersion !== SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Versi skema tidak didukung (ditemukan: ${String(raw.schemaVersion)}, diharapkan: ${SCHEMA_VERSION}).`,
    };
  }
  if (typeof raw.referenceDate !== 'string' || !isValidIsoDate(raw.referenceDate)) {
    return { ok: false, error: 'Tanggal referensi (referenceDate) tidak valid.' };
  }

  const requiredArrays = [
    'suppliers',
    'products',
    'batches',
    'transactions',
    'returns',
    'purchaseOrders',
    'opnames',
    'writeOffs',
    'ledger',
  ] as const;

  for (const key of requiredArrays) {
    if (!Array.isArray(raw[key])) {
      return { ok: false, error: `Array wajib "${key}" tidak ditemukan atau bukan array.` };
    }
  }

  const supplierIds = new Set<string>();
  for (const supplier of raw.suppliers as unknown[]) {
    if (
      !isRecord(supplier) ||
      !isNonEmptyString(supplier.id) ||
      !isNonEmptyString(supplier.name) ||
      !isPositiveInt(supplier.leadTimeDays)
    ) {
      return { ok: false, error: 'Data supplier tidak lengkap atau tidak valid.' };
    }
    if (supplierIds.has(supplier.id)) {
      return { ok: false, error: `ID supplier duplikat ditemukan: ${supplier.id}.` };
    }
    supplierIds.add(supplier.id);
  }

  const productIds = new Set<string>();
  const productSkus = new Set<string>();
  for (const product of raw.products as unknown[]) {
    if (
      !isRecord(product) ||
      !isNonEmptyString(product.id) ||
      !isNonEmptyString(product.sku) ||
      !isNonEmptyString(product.name) ||
      !isNonEmptyString(product.baseUnit) ||
      !Array.isArray(product.secondaryUnits) ||
      !isPositiveInt(product.retailPrice) ||
      !isPositiveInt(product.wholesalePrice) ||
      !isNonNegativeInt(product.reorderPoint) ||
      !isPositiveInt(product.targetStock) ||
      !isNonEmptyString(product.supplierId)
    ) {
      return { ok: false, error: 'Data produk tidak lengkap atau memiliki nilai numerik tidak valid.' };
    }
    if (productIds.has(product.id)) {
      return { ok: false, error: `ID produk duplikat ditemukan: ${product.id}.` };
    }
    const skuKey = product.sku.trim().toLowerCase();
    if (productSkus.has(skuKey)) {
      return { ok: false, error: `SKU produk duplikat ditemukan: ${product.sku}.` };
    }
    if (!supplierIds.has(product.supplierId)) {
      return { ok: false, error: `Produk ${product.sku} merujuk supplier tidak valid (${product.supplierId}).` };
    }
    for (const conv of product.secondaryUnits as unknown[]) {
      if (
        !isRecord(conv) ||
        !isNonEmptyString(conv.unitName) ||
        !isPositiveInt(conv.factorToBase)
      ) {
        return { ok: false, error: `Konversi satuan produk ${product.sku} tidak valid.` };
      }
    }
    productIds.add(product.id);
    productSkus.add(skuKey);
  }

  const batchIds = new Set<string>();
  for (const batch of raw.batches as unknown[]) {
    if (
      !isRecord(batch) ||
      !isNonEmptyString(batch.id) ||
      !isNonEmptyString(batch.productId) ||
      !isNonEmptyString(batch.batchCode) ||
      typeof batch.expiryDate !== 'string' ||
      !isValidIsoDate(batch.expiryDate) ||
      !isPositiveInt(batch.unitCost) ||
      !isPositiveInt(batch.initialBaseQty) ||
      !isNonNegativeInt(batch.remainingBaseQty) ||
      typeof batch.status !== 'string' ||
      !VALID_BATCH_STATUSES.has(batch.status)
    ) {
      return { ok: false, error: 'Data batch tidak lengkap atau memiliki status/stok tidak valid.' };
    }
    if (batchIds.has(batch.id)) {
      return { ok: false, error: `ID batch duplikat ditemukan: ${batch.id}.` };
    }
    if (!productIds.has(batch.productId)) {
      return { ok: false, error: `Batch ${batch.batchCode} merujuk produk tidak valid (${batch.productId}).` };
    }
    batchIds.add(batch.id);
  }

  const txIds = new Set<string>();
  const invoiceNumbers = new Set<string>();
  for (const tx of raw.transactions as unknown[]) {
    if (
      !isRecord(tx) ||
      !isNonEmptyString(tx.id) ||
      !isNonEmptyString(tx.invoiceNumber) ||
      typeof tx.businessDate !== 'string' ||
      !isValidIsoDate(tx.businessDate) ||
      !isNonEmptyString(tx.customerName) ||
      typeof tx.paymentMethod !== 'string' ||
      !VALID_PAYMENT_METHODS.has(tx.paymentMethod) ||
      !Array.isArray(tx.items) ||
      !isNonNegativeInt(tx.subtotalRevenue) ||
      !isNonNegativeInt(tx.totalDiscount) ||
      !isNonNegativeInt(tx.totalRevenue) ||
      !isNonNegativeInt(tx.totalCogs) ||
      !isSafeInt(tx.grossProfit)
    ) {
      return { ok: false, error: 'Data transaksi tidak lengkap atau memiliki tipe nilai tidak valid.' };
    }
    if (txIds.has(tx.id)) {
      return { ok: false, error: `ID transaksi duplikat ditemukan: ${tx.id}.` };
    }
    if (invoiceNumbers.has(tx.invoiceNumber)) {
      return { ok: false, error: `Nomor nota duplikat ditemukan: ${tx.invoiceNumber}.` };
    }
    for (const item of tx.items as unknown[]) {
      if (
        !isRecord(item) ||
        !isNonEmptyString(item.lineId) ||
        !isNonEmptyString(item.productId) ||
        !isPositiveInt(item.unitFactor) ||
        !isPositiveInt(item.inputQty) ||
        !isPositiveInt(item.baseQty) ||
        !isNonNegativeInt(item.lineRevenue) ||
        !isNonNegativeInt(item.lineDiscount) ||
        !isNonNegativeInt(item.lineCogs) ||
        !Array.isArray(item.allocations)
      ) {
        return { ok: false, error: `Item transaksi pada ${tx.invoiceNumber} tidak valid.` };
      }
      if (!productIds.has(item.productId)) {
        return { ok: false, error: `Transaksi ${tx.invoiceNumber} merujuk produk tidak valid (${item.productId}).` };
      }
      for (const alloc of item.allocations as unknown[]) {
        if (
          !isRecord(alloc) ||
          !isNonEmptyString(alloc.batchId) ||
          !isPositiveInt(alloc.allocatedBaseQty)
        ) {
          return { ok: false, error: `Alokasi FEFO pada ${tx.invoiceNumber} tidak valid.` };
        }
        if (!batchIds.has(alloc.batchId)) {
          return { ok: false, error: `Transaksi ${tx.invoiceNumber} merujuk batch tidak valid (${alloc.batchId}).` };
        }
      }
    }
    txIds.add(tx.id);
    invoiceNumbers.add(tx.invoiceNumber);
  }

  const returnIds = new Set<string>();
  const returnNumbers = new Set<string>();
  for (const ret of raw.returns as unknown[]) {
    if (
      !isRecord(ret) ||
      !isNonEmptyString(ret.id) ||
      !isNonEmptyString(ret.returnNumber) ||
      !isNonEmptyString(ret.transactionId) ||
      !isNonEmptyString(ret.lineId) ||
      !isNonEmptyString(ret.productId) ||
      typeof ret.businessDate !== 'string' ||
      !isValidIsoDate(ret.businessDate) ||
      !isPositiveInt(ret.baseQty) ||
      typeof ret.condition !== 'string' ||
      !VALID_RETURN_CONDITIONS.has(ret.condition) ||
      !isNonEmptyString(ret.reason) ||
      !Array.isArray(ret.restoredAllocations) ||
      !isNonNegativeInt(ret.refundAmount) ||
      !isNonNegativeInt(ret.cogsReversed)
    ) {
      return { ok: false, error: 'Data retur tidak lengkap atau memiliki tipe nilai tidak valid.' };
    }
    if (returnIds.has(ret.id)) {
      return { ok: false, error: `ID retur duplikat ditemukan: ${ret.id}.` };
    }
    if (returnNumbers.has(ret.returnNumber)) {
      return { ok: false, error: `Nomor retur duplikat ditemukan: ${ret.returnNumber}.` };
    }
    if (!txIds.has(ret.transactionId)) {
      return { ok: false, error: `Retur ${ret.returnNumber} merujuk transaksi tidak valid (${ret.transactionId}).` };
    }
    if (!productIds.has(ret.productId)) {
      return { ok: false, error: `Retur ${ret.returnNumber} merujuk produk tidak valid (${ret.productId}).` };
    }
    returnIds.add(ret.id);
    returnNumbers.add(ret.returnNumber);
  }

  const poIds = new Set<string>();
  const poNumbers = new Set<string>();
  for (const po of raw.purchaseOrders as unknown[]) {
    if (
      !isRecord(po) ||
      !isNonEmptyString(po.id) ||
      !isNonEmptyString(po.poNumber) ||
      !isNonEmptyString(po.supplierId) ||
      typeof po.businessDate !== 'string' ||
      !isValidIsoDate(po.businessDate) ||
      typeof po.status !== 'string' ||
      !VALID_PO_STATUSES.has(po.status) ||
      !Array.isArray(po.items) ||
      !isNonNegativeInt(po.totalCost)
    ) {
      return { ok: false, error: 'Data Purchase Order tidak lengkap atau tidak valid.' };
    }
    if (poIds.has(po.id)) {
      return { ok: false, error: `ID Purchase Order duplikat ditemukan: ${po.id}.` };
    }
    if (poNumbers.has(po.poNumber)) {
      return { ok: false, error: `Nomor Purchase Order duplikat ditemukan: ${po.poNumber}.` };
    }
    if (!supplierIds.has(po.supplierId)) {
      return { ok: false, error: `PO ${po.poNumber} merujuk supplier tidak valid (${po.supplierId}).` };
    }
    for (const item of po.items as unknown[]) {
      if (!isRecord(item) || !isNonEmptyString(item.productId) || !productIds.has(item.productId)) {
        return { ok: false, error: `Item pada PO ${po.poNumber} merujuk produk tidak valid.` };
      }
    }
    poIds.add(po.id);
    poNumbers.add(po.poNumber);
  }

  const opnameIds = new Set<string>();
  const opnameNumbers = new Set<string>();
  for (const op of raw.opnames as unknown[]) {
    if (
      !isRecord(op) ||
      !isNonEmptyString(op.id) ||
      !isNonEmptyString(op.opnameNumber) ||
      typeof op.businessDate !== 'string' ||
      !isValidIsoDate(op.businessDate) ||
      !isNonEmptyString(op.productId) ||
      !isNonEmptyString(op.batchId) ||
      !isNonNegativeInt(op.systemBaseQty) ||
      !isNonNegativeInt(op.physicalBaseQty) ||
      !isSafeInt(op.diffBaseQty)
    ) {
      return { ok: false, error: 'Data stock opname tidak lengkap atau tidak valid.' };
    }
    if (opnameIds.has(op.id)) {
      return { ok: false, error: `ID stock opname duplikat ditemukan: ${op.id}.` };
    }
    if (opnameNumbers.has(op.opnameNumber)) {
      return { ok: false, error: `Nomor stock opname duplikat ditemukan: ${op.opnameNumber}.` };
    }
    if (!productIds.has(op.productId) || !batchIds.has(op.batchId)) {
      return { ok: false, error: `Opname ${op.opnameNumber} merujuk produk/batch tidak valid.` };
    }
    opnameIds.add(op.id);
    opnameNumbers.add(op.opnameNumber);
  }

  const woIds = new Set<string>();
  const woNumbers = new Set<string>();
  for (const wo of raw.writeOffs as unknown[]) {
    if (
      !isRecord(wo) ||
      !isNonEmptyString(wo.id) ||
      !isNonEmptyString(wo.writeOffNumber) ||
      typeof wo.businessDate !== 'string' ||
      !isValidIsoDate(wo.businessDate) ||
      !isNonEmptyString(wo.productId) ||
      !isNonEmptyString(wo.batchId) ||
      !isPositiveInt(wo.writtenOffBaseQty) ||
      !isPositiveInt(wo.unitCostBase) ||
      !isNonNegativeInt(wo.lossValue) ||
      !isNonEmptyString(wo.reason)
    ) {
      return { ok: false, error: 'Data write-off tidak lengkap atau tidak valid.' };
    }
    if (woIds.has(wo.id)) {
      return { ok: false, error: `ID write-off duplikat ditemukan: ${wo.id}.` };
    }
    if (woNumbers.has(wo.writeOffNumber)) {
      return { ok: false, error: `Nomor write-off duplikat ditemukan: ${wo.writeOffNumber}.` };
    }
    if (!productIds.has(wo.productId) || !batchIds.has(wo.batchId)) {
      return { ok: false, error: `Write-off ${wo.writeOffNumber} merujuk produk/batch tidak valid.` };
    }
    woIds.add(wo.id);
    woNumbers.add(wo.writeOffNumber);
  }

  const ledgerIds = new Set<string>();
  const ledgerSumByBatch = new Map<string, number>();
  for (const entry of raw.ledger as unknown[]) {
    if (
      !isRecord(entry) ||
      !isNonEmptyString(entry.id) ||
      typeof entry.type !== 'string' ||
      !VALID_LEDGER_TYPES.has(entry.type) ||
      !isNonEmptyString(entry.productId) ||
      !isNonEmptyString(entry.batchId) ||
      !isSafeInt(entry.qtyDeltaBase) ||
      !isNonNegativeInt(entry.balanceAfterBatchBase)
    ) {
      return { ok: false, error: 'Entri stock ledger tidak lengkap atau tidak valid.' };
    }
    if (ledgerIds.has(entry.id)) {
      return { ok: false, error: `ID entri stock ledger duplikat ditemukan: ${entry.id}.` };
    }
    if (!productIds.has(entry.productId) || !batchIds.has(entry.batchId)) {
      return { ok: false, error: `Entri ledger ${entry.id} merujuk produk/batch tidak valid.` };
    }
    ledgerIds.add(entry.id);
    ledgerSumByBatch.set(
      entry.batchId,
      (ledgerSumByBatch.get(entry.batchId) ?? 0) + entry.qtyDeltaBase,
    );
  }

  // Konsistensi lintas-entitas: saldo setiap batch harus cocok 100% dengan akumulasi stock ledger
  for (const batch of raw.batches as Record<string, unknown>[]) {
    const id = batch.id as string;
    const expected = ledgerSumByBatch.get(id) ?? 0;
    if (expected !== batch.remainingBaseQty) {
      return {
        ok: false,
        error: `Integritas ledger tidak konsisten pada batch ${String(batch.batchCode)} (saldo batch: ${String(batch.remainingBaseQty)}, akumulasi ledger: ${expected}).`,
      };
    }
  }

  return { ok: true, state: raw as unknown as InventoryState };
}

export function validateInventoryState(raw: unknown): raw is InventoryState {
  return validateInventoryStateDetailed(raw).ok;
}

export interface LoadStateResult {
  readonly state: InventoryState;
  readonly recoveredFromCorruption: boolean;
  readonly migratedFromLegacySeed?: boolean;
  readonly loadError?: boolean;
  readonly warning?: string;
}

export function saveInventoryState(
  state: InventoryState,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined,
): { readonly ok: boolean; readonly error?: string } {
  if (!storage) {
    return { ok: false, error: 'Penyimpanan lokal (localStorage) tidak tersedia.' };
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : 'Kuota penuh atau mode privat aktif.';
    return {
      ok: false,
      error: `Gagal menyimpan data ke localStorage: ${detail}`,
    };
  }
}

export function loadInventoryState(
  referenceDate: string = toLocalIsoDate(),
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined,
): LoadStateResult {
  if (!storage) {
    return {
      state: createSeedState(referenceDate),
      recoveredFromCorruption: false,
    };
  }

  let rawText: string | null = null;
  try {
    rawText = storage.getItem(STORAGE_KEY);
  } catch {
    return {
      state: createSeedState(referenceDate),
      recoveredFromCorruption: true,
      warning: 'Akses localStorage dibatasi browser. Menggunakan data demo awal di memori.',
    };
  }

  if (rawText === null) {
    const fresh = createSeedState(referenceDate);
    const saved = saveInventoryState(fresh, storage);
    return {
      state: fresh,
      recoveredFromCorruption: false,
      ...(saved.ok ? {} : { warning: saved.error }),
    };
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    if (validateInventoryState(parsed)) {
      if (isLegacySupabaseSeedState(parsed)) {
        // Arsipkan snapshot lama tanpa menghapus data pengguna, lalu segarkan ke seed 14 SKU terbaru
        try {
          storage.setItem(LEGACY_BACKUP_STORAGE_KEY, rawText);
        } catch {
          // Abaikan bila kuota penuh saat mengarsipkan cadangan legacy
        }
        const migrated = createSeedState(referenceDate);
        const saved = saveInventoryState(migrated, storage);
        return {
          state: migrated,
          recoveredFromCorruption: false,
          migratedFromLegacySeed: true,
          warning: saved.ok
            ? 'Cache versi cloud lama (5 SKU) ditemukan dan diarsipkan. Aplikasi kini memuat data demo terbaru (14 SKU).'
            : `Cache versi cloud lama (5 SKU) ditemukan, namun gagal menyimpan data baru: ${saved.error ?? 'penyimpanan tidak tersedia.'}`,
        };
      }
      return {
        state: { ...parsed, referenceDate },
        recoveredFromCorruption: false,
      };
    }
  } catch {
    // Akan dipulihkan di bawah
  }

  // Arsipkan data lokal korup/tidak kompatibel agar tidak terhapus diam-diam
  try {
    storage.setItem(LEGACY_BACKUP_STORAGE_KEY, rawText);
  } catch {
    // Abaikan bila kuota penuh saat mengarsipkan
  }

  const recovered = createSeedState(referenceDate);
  const saved = saveInventoryState(recovered, storage);
  return {
    state: recovered,
    recoveredFromCorruption: true,
    warning: saved.ok
      ? 'Data lokal terdeteksi rusak atau tidak sesuai skema. Salinan lama diarsipkan dan state dipulihkan ke data demo awal.'
      : `Data lokal terdeteksi rusak atau tidak sesuai skema, dan gagal menyimpan pemulihan: ${saved.error ?? 'penyimpanan tidak tersedia.'}`,
  };
}

export function resetDemoState(
  referenceDate: string = toLocalIsoDate(),
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined,
): InventoryState {
  const fresh = createSeedState(referenceDate);
  saveInventoryState(fresh, storage);
  return fresh;
}

// ---------------------------------------------------------------------------
// Metrik Sesi Uji Juri (terpisah dari skema backup JSON schemaVersion: 1)
// ---------------------------------------------------------------------------

export const SESSION_STORAGE_KEY = 'lajustok_session_v1';

export interface DemoSessionMetrics {
  readonly baselineLedgerIds: readonly string[];
  readonly oversellingBlockedCount: number;
}

export function createInitialSessionMetrics(state: InventoryState): DemoSessionMetrics {
  return {
    baselineLedgerIds: state.ledger.map((entry) => entry.id),
    oversellingBlockedCount: 0,
  };
}

export function saveSessionMetrics(
  session: DemoSessionMetrics,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined,
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Abaikan kegagalan penyimpanan sesi non-kritis (mode privat / kuota penuh).
  }
}

export function loadSessionMetrics(
  fallbackState: InventoryState,
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined,
): DemoSessionMetrics {
  const fresh = createInitialSessionMetrics(fallbackState);
  if (!storage) {
    return fresh;
  }
  try {
    const raw = storage.getItem(SESSION_STORAGE_KEY);
    if (!raw) {
      saveSessionMetrics(fresh, storage);
      return fresh;
    }
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      Array.isArray((parsed as Record<string, unknown>).baselineLedgerIds) &&
      typeof (parsed as Record<string, unknown>).oversellingBlockedCount === 'number' &&
      Number.isInteger((parsed as Record<string, unknown>).oversellingBlockedCount) &&
      ((parsed as Record<string, unknown>).oversellingBlockedCount as number) >= 0
    ) {
      const ids = ((parsed as Record<string, unknown>).baselineLedgerIds as unknown[]).filter(
        (id): id is string => typeof id === 'string',
      );
      return {
        baselineLedgerIds: ids,
        oversellingBlockedCount: (parsed as Record<string, unknown>).oversellingBlockedCount as number,
      };
    }
  } catch {
    // Pulihkan bersih
  }
  saveSessionMetrics(fresh, storage);
  return fresh;
}

export function resetSessionMetrics(
  freshState: InventoryState,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined,
): DemoSessionMetrics {
  const fresh = createInitialSessionMetrics(freshState);
  saveSessionMetrics(fresh, storage);
  return fresh;
}
