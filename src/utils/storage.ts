import { createSeedState } from '../data/seedData.ts';
import { SCHEMA_VERSION, type InventoryState } from '../types/inventory.ts';
import { isValidIsoDate, toLocalIsoDate } from './format.ts';

export const STORAGE_KEY = 'lajustok_state_v1';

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

export function validateInventoryState(raw: unknown): raw is InventoryState {
  if (!isRecord(raw)) {
    return false;
  }
  if (raw.schemaVersion !== SCHEMA_VERSION) {
    return false;
  }
  if (typeof raw.referenceDate !== 'string' || !isValidIsoDate(raw.referenceDate)) {
    return false;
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
      return false;
    }
  }

  for (const supplier of raw.suppliers as unknown[]) {
    if (
      !isRecord(supplier) ||
      !isNonEmptyString(supplier.id) ||
      !isNonEmptyString(supplier.name) ||
      !isPositiveInt(supplier.leadTimeDays)
    ) {
      return false;
    }
  }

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
      return false;
    }
    for (const conv of product.secondaryUnits as unknown[]) {
      if (
        !isRecord(conv) ||
        !isNonEmptyString(conv.unitName) ||
        !isPositiveInt(conv.factorToBase)
      ) {
        return false;
      }
    }
  }

  const validStatuses = new Set(['ACTIVE', 'DEPLETED', 'QUARANTINED', 'WRITTEN_OFF']);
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
      !validStatuses.has(batch.status)
    ) {
      return false;
    }
  }

  const validLedgerTypes = new Set([
    'PO_MASUK',
    'JUAL_KELUAR',
    'RETUR_MASUK',
    'RETUR_RUSAK',
    'OPNAME_KOREKSI',
    'WRITE_OFF',
  ]);
  for (const entry of raw.ledger as unknown[]) {
    if (
      !isRecord(entry) ||
      !isNonEmptyString(entry.id) ||
      typeof entry.type !== 'string' ||
      !validLedgerTypes.has(entry.type) ||
      !isNonEmptyString(entry.productId) ||
      !isNonEmptyString(entry.batchId) ||
      typeof entry.qtyDeltaBase !== 'number' ||
      !Number.isInteger(entry.qtyDeltaBase) ||
      !isNonNegativeInt(entry.balanceAfterBatchBase)
    ) {
      return false;
    }
  }

  return true;
}

export interface LoadStateResult {
  readonly state: InventoryState;
  readonly recoveredFromCorruption: boolean;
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
    saveInventoryState(fresh, storage);
    return {
      state: fresh,
      recoveredFromCorruption: false,
    };
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    if (validateInventoryState(parsed)) {
      return {
        state: parsed,
        recoveredFromCorruption: false,
      };
    }
  } catch {
    // Akan dipulihkan di bawah
  }

  const recovered = createSeedState(referenceDate);
  saveInventoryState(recovered, storage);
  return {
    state: recovered,
    recoveredFromCorruption: true,
    warning: 'Data lokal terdeteksi rusak atau tidak sesuai skema. State telah dipulihkan ke data demo awal.',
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
