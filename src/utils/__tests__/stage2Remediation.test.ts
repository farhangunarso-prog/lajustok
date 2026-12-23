import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createSeedState } from '../../data/seedData.ts';
import { SupabaseRepository } from '../../services/inventoryRepository.ts';
import {
  checkoutCart,
  previewFefoAllocation,
  processReturn,
  receivePO,
  reconcileOpnameBatch,
  toggleProductActive,
  writeOffBatch,
} from '../inventoryEngine.ts';
import { verifyLedgerIntegrity } from '../phase3Helpers.ts';
import { loadInventoryState, saveInventoryState } from '../storage.ts';

const REF_DATE = '2026-12-23';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

interface MockCallRecord {
  readonly kind: 'rpc' | 'from';
  readonly name: string;
  readonly op: string;
  readonly args?: unknown;
}

function createMockSupabase(options?: {
  rpcError?: string | null;
  rpcThrow?: Error | null;
  emptySelect?: boolean;
}) {
  const calls: MockCallRecord[] = [];
  const client = {
    rpc: async (fnName: string, args?: unknown) => {
      calls.push({ kind: 'rpc', name: fnName, op: 'rpc', args });
      if (options?.rpcThrow) {
        throw options.rpcThrow;
      }
      if (options?.rpcError) {
        return { data: null, error: { message: options.rpcError } };
      }
      return { data: { ok: true }, error: null };
    },
    from: (table: string) => ({
      select: () => ({
        order: async () => {
          calls.push({ kind: 'from', name: table, op: 'select' });
          return { data: options?.emptySelect ? [] : null, error: null };
        },
      }),
      upsert: async (payload: unknown) => {
        calls.push({ kind: 'from', name: table, op: 'upsert', args: payload });
        return { data: null, error: null };
      },
      insert: async (payload: unknown) => {
        calls.push({ kind: 'from', name: table, op: 'insert', args: payload });
        return { data: null, error: null };
      },
    }),
  } as unknown as SupabaseClient;

  return { client, calls };
}

describe('Stage 2.1 Remediation — DEF-001 (Public Signup Role Hardening)', () => {
  it('mengunci trigger handle_new_user() ke role kasir dan memblokir eskalasi metadata klien', () => {
    const sql = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/003_security_and_rpc_hardening.sql'),
      'utf-8',
    );
    expect(sql).toMatch(/create or replace function public\.handle_new_user\(\)/i);
    expect(sql).toMatch(/'kasir'::public\.app_role/);
    expect(sql).not.toMatch(/requested_role\s*:=\s*lower\(coalesce\(new\.raw_user_meta_data/i);
    expect(sql).toMatch(/create or replace function public\.admin_set_user_role/i);
    expect(sql).toMatch(/LAST_OWNER_PROTECTED/);

    const authSrc = readFileSync(resolve(process.cwd(), 'src/state/AuthContext.tsx'), 'utf-8');
    expect(authSrc).not.toMatch(/role:\s*dbRole/);
    expect(authSrc).not.toMatch(/user_metadata\?\.role/);

    expect(existsSync(resolve(process.cwd(), 'src/components/auth/LoginScreen.tsx'))).toBe(false);
  });
});

describe('Stage 2.1 Remediation — DEF-002 (Safe Cloud Restore / Reset / Bootstrap)', () => {
  it('menolak restore Backup JSON & resetDemo pada Cloud mode tanpa mengubah localStorage atau melakukan upsert parsial', async () => {
    const mem = createMemoryStorage();
    const seed = createSeedState(REF_DATE);
    saveInventoryState(seed, mem);
    const snapshotBefore = loadInventoryState(REF_DATE, mem).state;

    const mock = createMockSupabase();
    const repo = new SupabaseRepository({ getClient: async () => mock.client, storage: mem });

    const modified = checkoutCart(seed, {
      customerName: 'Uji Restore',
      paymentMethod: 'TUNAI',
      lines: [{ lineId: 'l1', productId: 'prod-kop-001', unitName: 'Pcs', qty: 1, priceTier: 'RETAIL' }],
    });
    expect(modified.ok).toBe(true);
    if (!modified.ok) return;

    const restoreRes = await repo.saveState(modified.nextState, 'pemilik');
    expect(restoreRes.ok).toBe(false);
    expect(restoreRes.error).toMatch(/immutable|parsial/i);
    expect(mock.calls).toEqual([]);
    expect(loadInventoryState(REF_DATE, mem).state.transactions.length).toBe(
      snapshotBefore.transactions.length,
    );

    await expect(repo.resetDemo(REF_DATE, 'pemilik')).rejects.toThrow(/immutable/i);
    expect(mock.calls).toEqual([]);
  });

  it('melakukan bootstrap database Cloud kosong secara atomik via bootstrap_empty_demo_rpc', async () => {
    const mem = createMemoryStorage();
    const mock = createMockSupabase({ emptySelect: true });
    const repo = new SupabaseRepository({ getClient: async () => mock.client, storage: mem });

    const loaded = await repo.loadState(REF_DATE);
    expect(loaded.warning).toBeUndefined();
    const rpcCall = mock.calls.find((c) => c.kind === 'rpc' && c.name === 'bootstrap_empty_demo_rpc');
    expect(rpcCall).toBeDefined();
    expect(mock.calls.some((c) => c.op === 'upsert' || c.op === 'insert')).toBe(false);
  });
});

describe('Stage 2.1 Remediation — DEF-003 (Authoritative RPCs & No Direct Writes)', () => {
  it('mencabut seluruh direct write policy tabel operasional & ledger sambil mempertahankan RLS', () => {
    const sql = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/003_security_and_rpc_hardening.sql'),
      'utf-8',
    );
    const droppedPolicies = [
      'batches_insert_warehouse',
      'batches_update_warehouse',
      'po_insert_warehouse',
      'opnames_insert_warehouse',
      'writeoffs_insert_warehouse',
      'tx_insert_pos',
      'tx_items_insert_pos',
      'returns_insert_pos',
      'ledger_insert_role_checked',
    ];
    for (const name of droppedPolicies) {
      expect(sql).toContain(`drop policy if exists ${name}`);
    }
    expect(sql).toContain('revoke insert, update, delete on public.stock_ledger from anon, authenticated;');
    expect(sql).not.toMatch(/disable row level security/i);
  });

  it('mengarahkan CHECKOUT, PO, RETURN, OPNAME, dan WRITE-OFF hanya lewat RPC tanpa direct table write', async () => {
    const mem = createMemoryStorage();
    const seed = createSeedState(REF_DATE);
    const mock = createMockSupabase();
    const repo = new SupabaseRepository({ getClient: async () => mock.client, storage: mem });

    const sale = checkoutCart(seed, {
      customerName: 'Uji RPC',
      paymentMethod: 'QRIS',
      lines: [{ lineId: 'l1', productId: 'prod-kop-001', unitName: 'Pcs', qty: 1, priceTier: 'RETAIL' }],
    });
    expect(sale.ok).toBe(true);
    if (!sale.ok) return;
    expect((await repo.syncDelta(seed, sale.nextState, 'kasir')).ok).toBe(true);

    const po = receivePO(sale.nextState, {
      supplierId: 'sup-kopi',
      productId: 'prod-kop-001',
      unitName: 'Pcs',
      qty: 5,
      unitCostBase: 92_000,
      batchCode: 'RPC-PO-01',
      expiryDate: '2027-09-01',
    });
    expect(po.ok).toBe(true);
    if (!po.ok) return;
    expect((await repo.syncDelta(sale.nextState, po.nextState, 'gudang')).ok).toBe(true);

    const ret = processReturn(po.nextState, {
      transactionId: sale.record.id,
      lineId: 'l1',
      returnBaseQty: 1,
      condition: 'SELLABLE',
      reason: 'Uji RPC retur',
    });
    expect(ret.ok).toBe(true);
    if (!ret.ok) return;
    expect((await repo.syncDelta(po.nextState, ret.nextState, 'kasir')).ok).toBe(true);

    const opn = reconcileOpnameBatch(ret.nextState, {
      items: [{ batchId: po.record.batch.id, physicalBaseQty: 4, reason: 'Uji RPC opname' }],
    });
    expect(opn.ok).toBe(true);
    if (!opn.ok) return;
    expect((await repo.syncDelta(ret.nextState, opn.nextState, 'gudang')).ok).toBe(true);

    const expired = opn.nextState.batches.find((b) => b.batchCode === 'CRM-EXP01')!;
    const wo = writeOffBatch(opn.nextState, { batchId: expired.id, reason: 'Uji RPC write-off' });
    expect(wo.ok).toBe(true);
    if (!wo.ok) return;
    expect((await repo.syncDelta(opn.nextState, wo.nextState, 'gudang')).ok).toBe(true);

    expect(mock.calls.filter((c) => c.kind === 'from').length).toBe(0);
    expect(mock.calls.filter((c) => c.kind === 'rpc').map((c) => c.name)).toEqual([
      'process_fefo_checkout',
      'receive_po_rpc',
      'process_return_rpc',
      'reconcile_opname_batch_rpc',
      'write_off_batch_rpc',
    ]);
  });
});

describe('Stage 2.1 Remediation — DEF-004 (Prorated Return Refund & Cap)', () => {
  it('tidak menyebabkan over-refund saat retur penuh transaksi berdiskon level transaksi', () => {
    const seed = createSeedState(REF_DATE);
    const sale = checkoutCart(seed, {
      customerName: 'Uji Diskon Retur',
      paymentMethod: 'TUNAI',
      transactionDiscount: 50_000,
      lines: [{ lineId: 'l1', productId: 'prod-kop-001', unitName: 'Pcs', qty: 1, priceTier: 'RETAIL' }],
    });
    expect(sale.ok).toBe(true);
    if (!sale.ok) return;
    expect(sale.record.totalRevenue).toBe(85_000);

    const ret = processReturn(sale.nextState, {
      transactionId: sale.record.id,
      lineId: 'l1',
      returnBaseQty: 1,
      condition: 'SELLABLE',
      reason: 'Retur penuh transaksi diskon',
    });
    expect(ret.ok).toBe(true);
    if (!ret.ok) return;
    expect(ret.record.refundAmount).toBe(85_000);
  });

  it('memprorata diskon multi-item secara tepat Rupiah dan menjaga jumlah retur bertahap === totalRevenue', () => {
    const seed = createSeedState(REF_DATE);
    const sale = checkoutCart(seed, {
      customerName: 'Uji Prorata Multi-Item',
      paymentMethod: 'QRIS',
      transactionDiscount: 33_333,
      lines: [
        { lineId: 'l1', productId: 'prod-kop-001', unitName: 'Pcs', qty: 3, priceTier: 'RETAIL' },
        { lineId: 'l2', productId: 'prod-kop-002', unitName: 'Pcs', qty: 2, priceTier: 'RETAIL' },
      ],
    });
    expect(sale.ok).toBe(true);
    if (!sale.ok) return;

    // Retur bertahap baris 1 (1 Pcs, 1 Pcs, 1 Pcs)
    let current = sale.nextState;
    let totalRefunded = 0;
    for (let i = 0; i < 3; i += 1) {
      const r = processReturn(current, {
        transactionId: sale.record.id,
        lineId: 'l1',
        returnBaseQty: 1,
        condition: 'SELLABLE',
        reason: `Retur bertahap l1 #${i + 1}`,
      });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      totalRefunded += r.record.refundAmount;
      current = r.nextState;
    }

    // Retur penuh baris 2
    const r2 = processReturn(current, {
      transactionId: sale.record.id,
      lineId: 'l2',
      returnBaseQty: 2,
      condition: 'SELLABLE',
      reason: 'Retur penuh l2',
    });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    totalRefunded += r2.record.refundAmount;

    expect(totalRefunded).toBe(sale.record.totalRevenue);
  });
});

describe('Stage 2.1 Remediation — DEF-005 (Reject Inactive Product at Checkout)', () => {
  it('menolak previewFefoAllocation & checkoutCart untuk produk nonaktif yang sudah ada di keranjang', () => {
    const seed = createSeedState(REF_DATE);
    const deactivated = toggleProductActive(seed, 'prod-kop-001');
    expect(deactivated.ok).toBe(true);
    if (!deactivated.ok) return;

    const lines = [
      { lineId: 'l-inactive', productId: 'prod-kop-001', unitName: 'Pcs', qty: 1, priceTier: 'RETAIL' as const },
    ];
    const preview = previewFefoAllocation(deactivated.nextState, lines);
    expect(preview.ok).toBe(false);
    if (!preview.ok) {
      expect(preview.errors.some((e) => e.code === 'PRODUCT_INACTIVE')).toBe(true);
    }

    const checkout = checkoutCart(deactivated.nextState, {
      customerName: 'Uji SKU Nonaktif',
      paymentMethod: 'TUNAI',
      lines,
    });
    expect(checkout.ok).toBe(false);
    if (!checkout.ok) {
      expect(checkout.errors.some((e) => e.code === 'PRODUCT_INACTIVE')).toBe(true);
    }
  });
});

describe('Stage 2.1 Remediation — DEF-006 (No Premature localStorage Write on Cloud Failure)', () => {
  it('tidak mengubah localStorage saat RPC gagal atau lempar error jaringan, dan baru menulis saat sukses', async () => {
    const mem = createMemoryStorage();
    const seed = createSeedState(REF_DATE);
    saveInventoryState(seed, mem);

    const sale = checkoutCart(seed, {
      customerName: 'Uji Rollback',
      paymentMethod: 'TUNAI',
      lines: [{ lineId: 'l1', productId: 'prod-kop-001', unitName: 'Pcs', qty: 1, priceTier: 'RETAIL' }],
    });
    expect(sale.ok).toBe(true);
    if (!sale.ok) return;

    // 1. RPC ditolak server
    const failRepo = new SupabaseRepository({
      getClient: async () => createMockSupabase({ rpcError: 'INSUFFICIENT_STOCK' }).client,
      storage: mem,
    });
    const failRes = await failRepo.syncDelta(seed, sale.nextState, 'kasir');
    expect(failRes.ok).toBe(false);
    expect(loadInventoryState(REF_DATE, mem).state.transactions.length).toBe(seed.transactions.length);

    // 2. Network throw
    const throwRepo = new SupabaseRepository({
      getClient: async () => createMockSupabase({ rpcThrow: new Error('Failed to fetch') }).client,
      storage: mem,
    });
    const throwRes = await throwRepo.syncDelta(seed, sale.nextState, 'kasir');
    expect(throwRes.ok).toBe(false);
    expect(loadInventoryState(REF_DATE, mem).state.transactions.length).toBe(seed.transactions.length);

    // 3. RPC sukses -> cache lokal baru diperbarui
    const okRepo = new SupabaseRepository({
      getClient: async () => createMockSupabase().client,
      storage: mem,
    });
    const okRes = await okRepo.syncDelta(seed, sale.nextState, 'kasir');
    expect(okRes.ok).toBe(true);
    expect(loadInventoryState(REF_DATE, mem).state.transactions.length).toBe(seed.transactions.length + 1);
  });
});

describe('Stage 2.1 Remediation — DEF-007 (Atomic Multi-Batch Opname & Collision-Safe IDs)', () => {
  it('membatalkan seluruh opname multi-batch jika salah satu baris gagal validasi (atomik)', () => {
    const seed = createSeedState(REF_DATE);
    const b1 = seed.batches.find((b) => b.batchCode === 'KOP-A01')!;
    const b2 = seed.batches.find((b) => b.batchCode === 'KOP-B02')!;

    const partialFail = reconcileOpnameBatch(seed, {
      items: [
        { batchId: b1.id, physicalBaseQty: b1.remainingBaseQty - 1, reason: 'Selisih valid' },
        { batchId: b2.id, physicalBaseQty: b2.remainingBaseQty + 2, reason: '   ' },
      ],
    });
    expect(partialFail.ok).toBe(false);
    if (!partialFail.ok) {
      expect(partialFail.errors.some((e) => e.code === 'REASON_REQUIRED_FOR_DIFF')).toBe(true);
    }

    const dupFail = reconcileOpnameBatch(seed, {
      items: [
        { batchId: b1.id, physicalBaseQty: b1.remainingBaseQty - 1, reason: 'A' },
        { batchId: b1.id, physicalBaseQty: b1.remainingBaseQty - 2, reason: 'B' },
      ],
    });
    expect(dupFail.ok).toBe(false);
    if (!dupFail.ok) {
      expect(dupFail.errors.some((e) => e.code === 'DUPLICATE_OPNAME_BATCH')).toBe(true);
    }

    const okBatch = reconcileOpnameBatch(seed, {
      items: [
        { batchId: b1.id, physicalBaseQty: b1.remainingBaseQty - 1, reason: 'Tumpah' },
        { batchId: b2.id, physicalBaseQty: b2.remainingBaseQty + 1, reason: 'Ditemukan di gudang' },
      ],
    });
    expect(okBatch.ok).toBe(true);
    if (!okBatch.ok) return;
    expect(okBatch.record).toHaveLength(2);
    expect(okBatch.nextState.opnames.length).toBe(seed.opnames.length + 2);
    expect(okBatch.nextState.ledger.length).toBe(seed.ledger.length + 2);
    expect(verifyLedgerIntegrity(okBatch.nextState).isConsistent).toBe(true);
  });

  it('menghasilkan ID & nomor dokumen unik tanpa tabrakan saat 2 kasir checkout dari snapshot yang sama', () => {
    const seed = createSeedState(REF_DATE);
    const txA = checkoutCart(seed, {
      customerName: 'Kasir A',
      paymentMethod: 'TUNAI',
      lines: [{ lineId: 'l1', productId: 'prod-kop-001', unitName: 'Pcs', qty: 1, priceTier: 'RETAIL' }],
    });
    const txB = checkoutCart(seed, {
      customerName: 'Kasir B',
      paymentMethod: 'QRIS',
      lines: [{ lineId: 'l1', productId: 'prod-kop-002', unitName: 'Pcs', qty: 1, priceTier: 'RETAIL' }],
    });
    expect(txA.ok && txB.ok).toBe(true);
    if (!txA.ok || !txB.ok) return;

    expect(txA.record.id).not.toBe(txB.record.id);
    expect(txA.record.invoiceNumber).not.toBe(txB.record.invoiceNumber);
    expect(txA.nextState.ledger.at(-1)?.id).not.toBe(txB.nextState.ledger.at(-1)?.id);
  });
});
