import type { Product } from '../types/inventory.ts';

const LOCALE_ID = 'id-ID';

const integerFormatter = new Intl.NumberFormat(LOCALE_ID, {
  maximumFractionDigits: 0,
});

const dateFormatter = new Intl.DateTimeFormat(LOCALE_ID, {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const dateTimeFormatter = new Intl.DateTimeFormat(LOCALE_ID, {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Jakarta',
});

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DMY_DATE_REGEX = /^(\d{2})\/(\d{2})\/(\d{4})$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) {
    return false;
  }
  const parts = value.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

/**
 * Menormalisasi tanggal `YYYY-MM-DD` atau format lokal `DD/MM/YYYY` ke `YYYY-MM-DD`.
 * Mengembalikan `null` bila format tidak dikenali atau tanggal kalender tidak valid (mis. `31/02/2026`).
 */
export function normalizeToIsoDate(value: string): string | null {
  const trimmed = value.trim();
  if (ISO_DATE_REGEX.test(trimmed)) {
    return isValidIsoDate(trimmed) ? trimmed : null;
  }
  const dmyMatch = DMY_DATE_REGEX.exec(trimmed);
  if (dmyMatch) {
    const [, day, month, year] = dmyMatch;
    const isoCandidate = `${year}-${month}-${day}`;
    return isValidIsoDate(isoCandidate) ? isoCandidate : null;
  }
  return null;
}

const jakartaIsoFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Menghasilkan tanggal ISO lokal zona waktu `Asia/Jakarta` (`YYYY-MM-DD`)
 * agar seluruh perangkat (laptop, HP, CI) sepakat pada tanggal operasional WIB.
 */
export function toLocalIsoDate(date: Date = new Date()): string {
  const parts = jakartaIsoFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (year && month && day) {
    return `${year}-${month}-${day}`;
  }
  const fallbackYear = date.getFullYear();
  const fallbackMonth = String(date.getMonth() + 1).padStart(2, '0');
  const fallbackDay = String(date.getDate()).padStart(2, '0');
  return `${fallbackYear}-${fallbackMonth}-${fallbackDay}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  if (!isValidIsoDate(isoDate)) {
    throw new Error(`Tanggal ISO tidak valid: ${isoDate}`);
  }
  const parts = isoDate.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Selisih hari bulat (`toIso - fromIso`). Positif bila `toIso` di masa depan.
 */
export function diffDaysIso(fromIso: string, toIso: string): number {
  if (!isValidIsoDate(fromIso) || !isValidIsoDate(toIso)) {
    throw new Error(`Tanggal ISO tidak valid: ${fromIso} / ${toIso}`);
  }
  const parseUtcMs = (iso: string): number => {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1);
  };
  const MS_PER_DAY = 86_400_000;
  return Math.round((parseUtcMs(toIso) - parseUtcMs(fromIso)) / MS_PER_DAY);
}

export function formatInteger(value: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  return integerFormatter.format(Math.trunc(value));
}

/**
 * Format mata uang Indonesia konsisten tanpa desimal berlebih: `Rp12.500`, `-Rp5.000`.
 */
export function formatRupiah(amount: number): string {
  if (!Number.isFinite(amount)) {
    return 'Rp0';
  }
  const truncated = Math.trunc(amount);
  const absFormatted = integerFormatter.format(Math.abs(truncated));
  return truncated < 0 ? `-Rp${absFormatted}` : `Rp${absFormatted}`;
}

const compactFormatter = new Intl.NumberFormat(LOCALE_ID, {
  notation: 'compact',
  maximumFractionDigits: 1,
});

/** Format ringkas untuk sumbu grafik, contoh: `Rp1,2 jt`. */
export function formatRupiahCompact(amount: number): string {
  if (!Number.isFinite(amount)) {
    return 'Rp0';
  }
  return `Rp${compactFormatter.format(Math.trunc(amount))}`;
}

export function formatDateID(isoDate: string): string {
  if (!isValidIsoDate(isoDate)) {
    return isoDate;
  }
  const [y, m, d] = isoDate.split('-').map(Number);
  return dateFormatter.format(new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1)));
}

export function formatDateTimeID(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return isoTimestamp;
  }
  return `${dateTimeFormatter.format(parsed)} WIB`;
}

/**
 * Format stok multi-satuan eksplisit, contoh: `2 Dus · 24 Pcs` atau `1 Dus + 5 Pcs (17 Pcs)`.
 */
export function formatDualUnit(
  baseQty: number,
  product: Pick<Product, 'baseUnit' | 'secondaryUnits' | 'primaryPurchaseUnit'>,
): string {
  const safeQty = Number.isFinite(baseQty) ? Math.trunc(baseQty) : 0;
  const primaryConversion = product.secondaryUnits.find(
    (u) => u.unitName === product.primaryPurchaseUnit && u.factorToBase > 1,
  );
  if (!primaryConversion) {
    return `${formatInteger(safeQty)} ${product.baseUnit}`;
  }
  const major = Math.trunc(safeQty / primaryConversion.factorToBase);
  const remainder = safeQty % primaryConversion.factorToBase;
  if (major === 0) {
    return `${formatInteger(safeQty)} ${product.baseUnit}`;
  }
  if (remainder === 0) {
    return `${formatInteger(major)} ${primaryConversion.unitName} · ${formatInteger(safeQty)} ${product.baseUnit}`;
  }
  return `${formatInteger(major)} ${primaryConversion.unitName} + ${formatInteger(remainder)} ${product.baseUnit} (${formatInteger(safeQty)} ${product.baseUnit})`;
}
