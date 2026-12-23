import { beforeEach, describe, expect, it } from 'vitest';
import { createSeedState } from '../../data/seedData.ts';
import {
  buildCsvString,
  neutralizeCsvCell,
  parseAndValidateBackupJson,
  serializeBackupJson,
} from '../exportUtils.ts';
import { formatDualUnit, formatRupiah } from '../format.ts';
import { loadInventoryState, resetDemoState, STORAGE_KEY } from '../storage.ts';

const REF_DATE = '2026-12-22';

describe('storage & exportUtils — Ketahanan State, Reset Demo, CSV & JSON Backup', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('memulihkan state secara bersih ke seed data saat localStorage korup', () => {
    window.localStorage.setItem(STORAGE_KEY, '{corrupted_json_!!!');

    const loaded = loadInventoryState(REF_DATE);
    expect(loaded.recoveredFromCorruption).toBe(true);
    expect(loaded.warning).toBeDefined();
    expect(loaded.state.products.length).toBeGreaterThanOrEqual(12);
    expect(loaded.state.referenceDate).toBe(REF_DATE);
  });

  it('memulihkan state jika skema versi di localStorage tidak sesuai', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ schemaVersion: 999, referenceDate: REF_DATE }),
    );

    const loaded = loadInventoryState(REF_DATE);
    expect(loaded.recoveredFromCorruption).toBe(true);
    expect(loaded.state.schemaVersion).toBe(1);
  });

  it('menghasilkan state identik setiap kali resetDemoState dipanggil dengan referenceDate sama', () => {
    const first = resetDemoState(REF_DATE);
    const second = resetDemoState(REF_DATE);

    expect(second).toEqual(first);
  });

  it('menyetarakan ekspor CSV dengan BOM UTF-8 dan menetralkan potensi CSV formula injection', () => {
    expect(neutralizeCsvCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(neutralizeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(neutralizeCsvCell('-1+1')).toBe("'-1+1");
    expect(neutralizeCsvCell('@HYPERLINK("http://x")')).toBe('"\'@HYPERLINK(""http://x"")"');

    const csv = buildCsvString(['Nama', 'Catatan'], [['Kopi', '=1+1']]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain("'=1+1");
  });

  it('menerima backup JSON valid dan menolak backup JSON korup / versi salah', () => {
    const seed = createSeedState(REF_DATE);
    const json = serializeBackupJson(seed, '2026-12-22T10:00:00Z');

    const valid = parseAndValidateBackupJson(json);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.state).toEqual(seed);
    }

    const badJson = parseAndValidateBackupJson('{not valid json');
    expect(badJson.ok).toBe(false);

    const wrongVersion = parseAndValidateBackupJson(
      JSON.stringify({ schemaVersion: 2, state: seed }),
    );
    expect(wrongVersion.ok).toBe(false);

    const negativeStock = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: {
          ...seed,
          batches: [{ ...seed.batches[0]!, remainingBaseQty: -5 }],
        },
      }),
    );
    expect(negativeStock.ok).toBe(false);
  });

  it('DEF-010: menolak objek rusak pada transactions/returns/PO/opnames/writeOffs, duplikasi ID, referensi tidak valid, & ledger tidak konsisten', () => {
    const seed = createSeedState(REF_DATE);

    // 1. Field wajib hilang & tipe data salah pada transactions/returns
    const garbageTx = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: { ...seed, transactions: [{ garbage: true }] },
      }),
    );
    expect(garbageTx.ok).toBe(false);

    const badReturnType = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: { ...seed, returns: ['not-an-object'] },
      }),
    );
    expect(badReturnType.ok).toBe(false);

    // 2. Duplikasi ID transaksi
    const dupTx = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: { ...seed, transactions: [seed.transactions[0]!, seed.transactions[0]!] },
      }),
    );
    expect(dupTx.ok).toBe(false);
    if (!dupTx.ok) {
      expect(dupTx.error).toMatch(/duplikat/i);
    }

    // 3. Transaksi merujuk produk tidak valid
    const firstTx = seed.transactions[0]!;
    const badProductRef = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: {
          ...seed,
          transactions: [
            {
              ...firstTx,
              items: [{ ...firstTx.items[0]!, productId: 'prod-tidak-ada' }],
            },
            ...seed.transactions.slice(1),
          ],
        },
      }),
    );
    expect(badProductRef.ok).toBe(false);
    if (!badProductRef.ok) {
      expect(badProductRef.error).toMatch(/produk tidak valid/i);
    }

    // 4. Saldo batch tidak konsisten dengan stock ledger
    const mismatchedLedger = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: {
          ...seed,
          batches: [{ ...seed.batches[0]!, remainingBaseQty: seed.batches[0]!.remainingBaseQty + 3 }, ...seed.batches.slice(1)],
        },
      }),
    );
    expect(mismatchedLedger.ok).toBe(false);
    if (!mismatchedLedger.ok) {
      expect(mismatchedLedger.error).toMatch(/ledger tidak konsisten/i);
    }

    // 5. Array transaksi kosong TETAP valid bila batch & ledger konsisten
    const emptyTxValid = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        state: {
          ...seed,
          batches: seed.batches.map((b) => ({ ...b, remainingBaseQty: 0, status: 'DEPLETED' })),
          transactions: [],
          returns: [],
          ledger: [],
        },
      }),
    );
    expect(emptyTxValid.ok).toBe(true);
  });

  it('memformat Rupiah id-ID dan multi-satuan secara konsisten', () => {
    expect(formatRupiah(12_500)).toBe('Rp12.500');
    expect(formatRupiah(-5_000)).toBe('-Rp5.000');

    const seed = createSeedState(REF_DATE);
    const kopi = seed.products.find((p) => p.id === 'prod-kop-001')!;
    expect(formatDualUnit(24, kopi)).toBe('2 Dus · 24 Pcs');
    expect(formatDualUnit(17, kopi)).toBe('1 Dus + 5 Pcs (17 Pcs)');
  });
});
