import type {
  ActorRoleLabel,
  Batch,
  InventoryState,
  Product,
  ValidationError,
} from '../../types/inventory.ts';
import { diffDaysIso } from '../format.ts';

export const EXPIRING_SOON_DEFAULT_DAYS = 30;
export const METRIC_WINDOW_DEFAULT_DAYS = 30;

export function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

export function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function padSeq(seq: number, width = 4): string {
  return String(seq).padStart(width, '0');
}

let fallbackIdCounter = 0;
let deterministicIdSeq: Map<string, number> | null = null;

/**
 * Hanya digunakan oleh `createSeedState()` agar data demo awal & `resetDemoState()`
 * tetap 100% deterministik, sementara seluruh operasi runtime memakai UUID unik (DEF-007).
 */
export function withDeterministicIds<T>(fn: () => T): T {
  const prev = deterministicIdSeq;
  deterministicIdSeq = new Map<string, number>();
  try {
    return fn();
  } finally {
    deterministicIdSeq = prev;
  }
}

/**
 * Menghasilkan ID unik bebas tabrakan lintas perangkat/sesi konkuren (DEF-007).
 */
export function createUniqueId(prefix: string): string {
  if (deterministicIdSeq) {
    const next = (deterministicIdSeq.get(`id:${prefix}`) ?? 0) + 1;
    deterministicIdSeq.set(`id:${prefix}`, next);
    return `${prefix}-${padSeq(next, prefix === 'ldg' ? 5 : 4)}`;
  }
  const token =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${(fallbackIdCounter += 1).toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${token}`;
}

/**
 * Menghasilkan kode dokumen unik aman konkuren, mis. `INV-20261223-A1B2C3D4` (DEF-007).
 */
export function createUniqueDocCode(docPrefix: string, businessDate: string): string {
  const datePart = businessDate.replaceAll('-', '');
  if (deterministicIdSeq) {
    const next = (deterministicIdSeq.get(`doc:${docPrefix}`) ?? 0) + 1;
    deterministicIdSeq.set(`doc:${docPrefix}`, next);
    return `${docPrefix}-${datePart}-${padSeq(next, 3)}`;
  }
  const suffix =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8).toUpperCase()
      : `${Date.now().toString(36).slice(-4)}${(fallbackIdCounter += 1).toString(36).padStart(4, '0')}`.toUpperCase();
  return `${docPrefix}-${datePart}-${suffix}`;
}

export function makeTimestamp(businessDate: string, timestamp?: string): string {
  if (timestamp && timestamp.trim().length > 0) {
    return timestamp;
  }
  return `${businessDate}T09:00:00+07:00`;
}

export function resolveActor(
  actorRole?: ActorRoleLabel,
  actorName?: string,
  fallbackRole: ActorRoleLabel = 'Pemilik',
): { readonly actorRole: ActorRoleLabel; readonly actorName: string } {
  const role = actorRole ?? fallbackRole;
  const defaultName =
    role === 'Kasir' ? 'Kasir (Demo)' : role === 'Gudang' ? 'Staf Gudang (Demo)' : 'Pemilik (Demo)';
  return {
    actorRole: role,
    actorName: actorName && actorName.trim().length > 0 ? actorName.trim() : defaultName,
  };
}

export function isBatchSellable(batch: Batch, referenceDate: string): boolean {
  return (
    batch.status === 'ACTIVE' &&
    batch.remainingBaseQty > 0 &&
    batch.expiryDate >= referenceDate
  );
}

export function isBatchExpired(batch: Batch, referenceDate: string): boolean {
  return (
    (batch.status === 'ACTIVE' || batch.status === 'QUARANTINED') &&
    batch.remainingBaseQty > 0 &&
    batch.expiryDate < referenceDate
  );
}

export function getUnitFactor(product: Product, unitName: string): number | undefined {
  if (unitName === product.baseUnit) {
    return 1;
  }
  const match = product.secondaryUnits.find((u) => u.unitName === unitName);
  return match?.factorToBase;
}

export function convertToBaseQty(
  product: Product,
  unitName: string,
  qty: number,
):
  | { readonly ok: true; readonly baseQty: number; readonly factor: number }
  | { readonly ok: false; readonly error: ValidationError } {
  if (!isPositiveInteger(qty)) {
    return {
      ok: false,
      error: {
        field: 'qty',
        code: 'INVALID_QTY',
        message: 'Kuantitas harus berupa bilangan bulat lebih dari 0.',
      },
    };
  }
  const factor = getUnitFactor(product, unitName);
  if (factor === undefined || !isPositiveInteger(factor)) {
    return {
      ok: false,
      error: {
        field: 'unitName',
        code: 'UNKNOWN_UNIT',
        message: `Satuan "${unitName}" tidak terdaftar pada SKU ${product.sku}.`,
      },
    };
  }
  return {
    ok: true,
    baseQty: qty * factor,
    factor,
  };
}

export function getAvailableStock(
  state: InventoryState,
  productId: string,
  referenceDate: string = state.referenceDate,
): number {
  let total = 0;
  for (const batch of state.batches) {
    if (batch.productId === productId && isBatchSellable(batch, referenceDate)) {
      total += batch.remainingBaseQty;
    }
  }
  return total;
}

export function getExpiredBatches(
  state: InventoryState,
  referenceDate: string = state.referenceDate,
): readonly Batch[] {
  return state.batches
    .filter((batch) => isBatchExpired(batch, referenceDate))
    .toSorted((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.id.localeCompare(b.id));
}

export function getExpiringSoonBatches(
  state: InventoryState,
  days: number = EXPIRING_SOON_DEFAULT_DAYS,
  referenceDate: string = state.referenceDate,
): readonly Batch[] {
  const safeDays = isNonNegativeInteger(days) ? days : EXPIRING_SOON_DEFAULT_DAYS;
  return state.batches
    .filter((batch) => {
      if (!isBatchSellable(batch, referenceDate)) {
        return false;
      }
      const remainingDays = diffDaysIso(referenceDate, batch.expiryDate);
      return remainingDays >= 0 && remainingDays <= safeDays;
    })
    .toSorted((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.id.localeCompare(b.id));
}

export function getAlreadyReturnedBaseQty(
  state: InventoryState,
  transactionId: string,
  lineId: string,
): number {
  let total = 0;
  for (const ret of state.returns) {
    if (ret.transactionId === transactionId && ret.lineId === lineId) {
      total += ret.baseQty;
    }
  }
  return total;
}

export function getSellableBatchesFEFO(
  batches: readonly Batch[],
  productId: string,
  referenceDate: string,
): readonly Batch[] {
  return batches
    .filter((batch) => batch.productId === productId && isBatchSellable(batch, referenceDate))
    .toSorted(
      (a, b) =>
        a.expiryDate.localeCompare(b.expiryDate) ||
        a.receivedAt.localeCompare(b.receivedAt) ||
        a.id.localeCompare(b.id),
    );
}
