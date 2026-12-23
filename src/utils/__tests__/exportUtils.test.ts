import { describe, expect, it } from 'vitest';
import { createSeedState } from '../../data/seedData.ts';
import {
  buildCsvString,
  exportInventorySummaryToCsv,
  exportLedgerToCsv,
  neutralizeCsvCell,
  parseAndValidateBackupJson,
  serializeBackupJson,
} from '../exportUtils.ts';

const REF_DATE = '2026-12-22';

describe('exportUtils — CSV', () => {
  it('diawali BOM UTF-8 tepat satu kali di awal berkas', () => {
    const csv = buildCsvString(['Nama'], [['Kopi'], ['Susu']]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.indexOf('\uFEFF', 1)).toBe(-1);
  });

  it.each([
    '=1+1',
    '+1+1',
    '+62812',
    '-SUM(A1)',
    '-1+1',
    "-cmd|'/C calc'!A0",
    '@SUM(1,2)',
    '  =HYPERLINK("x")',
    '\t=cmd',
    "' =1+1",
  ])('menetralkan sel teks berawalan formula berbahaya: %j', (cell) => {
    const result = neutralizeCsvCell(cell);
    const unquoted = result.startsWith('"') ? result.slice(1) : result;
    expect(unquoted.startsWith("'")).toBe(true);
    if (cell.startsWith("'")) {
      expect(unquoted.startsWith("''")).toBe(true);
    }
  });

  it('tidak mengubah teks biasa dan mengutip sel berisi koma, kutip, atau baris baru', () => {
    expect(neutralizeCsvCell('Kopi Arabika')).toBe('Kopi Arabika');
    expect(neutralizeCsvCell('Kopi, Gayo')).toBe('"Kopi, Gayo"');
    expect(neutralizeCsvCell('Ukuran "L"')).toBe('"Ukuran ""L"""');
    expect(neutralizeCsvCell('baris1\nbaris2')).toBe('"baris1\nbaris2"');
    expect(neutralizeCsvCell(null)).toBe('');
    expect(neutralizeCsvCell(undefined)).toBe('');
  });

  it('menjaga angka murni dan string angka polos tetap numerik', () => {
    expect(neutralizeCsvCell(-8)).toBe('-8');
    expect(neutralizeCsvCell(0)).toBe('0');
    expect(neutralizeCsvCell('-10')).toBe('-10');
    expect(neutralizeCsvCell('-12.5')).toBe('-12.5');
    expect(neutralizeCsvCell(Number.NaN)).toBe('');
  });

  it('ekspor ledger memuat BOM, delta negatif numerik, dan menetralkan catatan berbahaya', () => {
    const seed = createSeedState(REF_DATE);
    const firstEntry = seed.ledger.find((entry) => entry.type === 'JUAL_KELUAR');
    expect(firstEntry).toBeDefined();
    const tampered = {
      ...seed,
      ledger: seed.ledger.map((entry) =>
        entry.id === firstEntry?.id ? { ...entry, note: '=cmd|calc' } : entry,
      ),
    };

    const csv = exportLedgerToCsv(tampered);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain("'=cmd|calc");
    expect(csv).toMatch(/,-\d+,/);
    expect(csv.split('\r\n')).toHaveLength(seed.ledger.length + 1);
  });

  it('ekspor ringkasan stok menampilkan label untuk SKU tanpa pergerakan, bukan Infinity/NaN', () => {
    const csv = exportInventorySummaryToCsv(createSeedState(REF_DATE));
    expect(csv).toContain('Belum ada pergerakan');
    expect(csv).not.toContain('Infinity');
    expect(csv).not.toContain('NaN');
  });
});

describe('exportUtils — impor backup JSON', () => {
  const seed = createSeedState(REF_DATE);

  it('menerima backup valid (berpembungkus maupun state mentah) dan mengembalikan state identik', () => {
    const wrapped = parseAndValidateBackupJson(serializeBackupJson(seed));
    expect(wrapped.ok).toBe(true);
    if (wrapped.ok) {
      expect(wrapped.state).toEqual(seed);
    }
    const raw = parseAndValidateBackupJson(JSON.stringify(seed));
    expect(raw.ok).toBe(true);
  });

  it.each([
    ['string kosong', ''],
    ['JSON rusak', '{"schemaVersion": 1, '],
    ['root berupa array', '[]'],
    ['root berupa angka', '42'],
    ['null', 'null'],
    ['versi skema salah', JSON.stringify({ schemaVersion: 2, state: seed })],
    ['tanpa versi skema', JSON.stringify({ state: seed })],
  ])('menolak impor: %s', (_label, text) => {
    const result = parseAndValidateBackupJson(text);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.length).toBeGreaterThan(0);
    }
  });

  it('menolak data bernilai tidak valid (stok negatif, desimal, array hilang, enum ledger salah)', () => {
    const firstBatch = seed.batches[0];
    const firstLedger = seed.ledger[0];
    expect(firstBatch).toBeDefined();
    expect(firstLedger).toBeDefined();
    if (!firstBatch || !firstLedger) {
      return;
    }
    const wrap = (state: unknown): string => JSON.stringify({ schemaVersion: 1, state });

    const negative = { ...seed, batches: [{ ...firstBatch, remainingBaseQty: -1 }] };
    const decimal = { ...seed, batches: [{ ...firstBatch, remainingBaseQty: 2.5 }] };
    const missing = { ...seed, ledger: undefined };
    const badType = { ...seed, ledger: [{ ...firstLedger, type: 'HAPUS_RIWAYAT' }] };

    for (const candidate of [negative, decimal, missing, badType]) {
      expect(parseAndValidateBackupJson(wrap(candidate)).ok).toBe(false);
    }
  });
});
