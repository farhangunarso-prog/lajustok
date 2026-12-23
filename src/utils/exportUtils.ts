import { SCHEMA_VERSION, type InventoryState } from '../types/inventory.ts';
import { computeMetrics } from './inventoryEngine.ts';
import { validateInventoryState } from './storage.ts';

const UTF8_BOM = '\uFEFF';
const PLAIN_NUMBER_REGEX = /^-?\d+(\.\d+)?$/;
const DANGEROUS_FORMULA_PREFIX_REGEX = /^[\s'\u0000-\u001f]*[=+\-@]|^[\t\r]/;

/**
 * Menetralkan nilai sel CSV dari potensi CSV Formula Injection (Excel/Calc)
 * dan membungkus dengan kutip ganda sesuai RFC 4180 bila perlu.
 * Pengecualian nilai negatif HANYA untuk angka murni atau string angka polos.
 */
export function neutralizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  const str = value;
  const isPlainNumber = PLAIN_NUMBER_REGEX.test(str);
  const safe = !isPlainNumber && DANGEROUS_FORMULA_PREFIX_REGEX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

export function buildCsvString(
  headers: readonly string[],
  rows: readonly (readonly (string | number | null | undefined)[])[],
): string {
  const headerLine = headers.map((h) => neutralizeCsvCell(h)).join(',');
  const bodyLines = rows.map((row) => row.map((cell) => neutralizeCsvCell(cell)).join(','));
  return `${UTF8_BOM}${[headerLine, ...bodyLines].join('\r\n')}`;
}

export function exportLedgerToCsv(state: InventoryState): string {
  const productById = new Map(state.products.map((p) => [p.id, p]));
  const headers = [
    'ID Ledger',
    'Tanggal Bisnis',
    'Timestamp',
    'Jenis Mutasi',
    'SKU',
    'Nama Produk',
    'Kode Batch',
    'Delta Satuan Dasar',
    'Saldo Batch Setelah',
    'HPP Satuan Dasar (Rp)',
    'Referensi',
    'Catatan',
  ];

  const rows = state.ledger.map((entry) => {
    const product = productById.get(entry.productId);
    return [
      entry.id,
      entry.businessDate,
      entry.timestamp,
      entry.type,
      product?.sku ?? entry.productId,
      product?.name ?? 'Produk Tidak Dikenal',
      entry.batchCode,
      entry.qtyDeltaBase,
      entry.balanceAfterBatchBase,
      entry.unitCostBase,
      entry.referenceCode,
      entry.note,
    ];
  });

  return buildCsvString(headers, rows);
}

export function exportInventorySummaryToCsv(state: InventoryState): string {
  const metrics = computeMetrics(state);
  const supplierById = new Map(state.suppliers.map((s) => [s.id, s]));
  const headers = [
    'SKU',
    'Nama Produk',
    'Kategori',
    'Supplier',
    'Satuan Dasar',
    'Stok Layak Jual',
    'Stok Karantina',
    'Reorder Point',
    'Harga Eceran (Rp)',
    'Harga Grosir (Rp)',
    'Nilai Risiko <=30 Hari (Rp)',
    'Estimasi Sisa Hari Stok',
  ];

  const rows = state.products.map((product) => {
    const m = metrics.byProduct.get(product.id);
    const supplier = supplierById.get(product.supplierId);
    return [
      product.sku,
      product.name,
      product.category,
      supplier?.name ?? product.supplierId,
      product.baseUnit,
      m?.availableStock ?? 0,
      m?.quarantinedStock ?? 0,
      product.reorderPoint,
      product.retailPrice,
      product.wholesalePrice,
      m?.atRiskValue ?? 0,
      m?.daysOfInventory ?? 'Belum ada pergerakan',
    ];
  });

  return buildCsvString(headers, rows);
}

export interface BackupPayload {
  readonly schemaVersion: typeof SCHEMA_VERSION;
  readonly exportedAt: string;
  readonly app: 'LajuStok';
  readonly state: InventoryState;
}

export function serializeBackupJson(
  state: InventoryState,
  exportedAt: string = new Date().toISOString(),
): string {
  const payload: BackupPayload = {
    schemaVersion: SCHEMA_VERSION,
    exportedAt,
    app: 'LajuStok',
    state,
  };
  return JSON.stringify(payload, null, 2);
}

export type ParseBackupResult =
  | { readonly ok: true; readonly state: InventoryState }
  | { readonly ok: false; readonly error: string };

/**
 * Memvalidasi file backup JSON secara ketat sebelum mengganti state berjalan.
 */
export function parseAndValidateBackupJson(jsonText: string): ParseBackupResult {
  if (jsonText.trim().length === 0) {
    return { ok: false, error: 'File JSON kosong.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'Format JSON tidak valid atau rusak.' };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: 'Struktur root backup JSON harus berupa objek.' };
  }

  const record = parsed as Record<string, unknown>;
  if (record.schemaVersion !== SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Versi skema tidak didukung (ditemukan: ${String(record.schemaVersion)}, diharapkan: ${SCHEMA_VERSION}).`,
    };
  }

  const candidateState = 'state' in record ? record.state : record;
  if (!validateInventoryState(candidateState)) {
    return {
      ok: false,
      error: 'Struktur data inventori pada file backup tidak lengkap atau mengandung nilai tidak valid.',
    };
  }

  return { ok: true, state: candidateState };
}
