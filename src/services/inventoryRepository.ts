import { createSeedState } from '../data/seedData.ts';
import {
  SCHEMA_VERSION,
  type ActorRoleLabel,
  type Batch,
  type BatchAllocation,
  type BatchStatus,
  type InventoryState,
  type LedgerEntry,
  type LedgerType,
  type OpnameRecord,
  type PaymentMethod,
  type PriceTier,
  type Product,
  type PurchaseOrder,
  type PurchaseOrderItem,
  type ReturnCondition,
  type ReturnRecord,
  type Supplier,
  type Transaction,
  type TransactionItem,
  type UnitConversion,
  type WriteOffRecord,
} from '../types/inventory.ts';
import { toLocalIsoDate } from '../utils/format.ts';
import {
  loadInventoryState,
  resetDemoState,
  saveInventoryState,
  type LoadStateResult,
} from '../utils/storage.ts';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  type DbRole,
} from './supabaseClient.ts';

export type StorageMode = 'supabase' | 'local';

export type RepositoryMutationKind =
  | 'CATALOG_WRITE'
  | 'SUPPLIER_WRITE'
  | 'PO_RECEIVE'
  | 'CHECKOUT_SALE'
  | 'RETURN_PROCESS'
  | 'OPNAME_RECONCILE'
  | 'BATCH_WRITEOFF'
  | 'BACKUP_RESTORE'
  | 'RESET_DEMO';

export interface RoleGuardCheck {
  readonly allowed: boolean;
  readonly reason?: string;
}

/**
 * Guard otorisasi di level Repository yang mencerminkan aturan PostgreSQL RLS (`001_schema_and_rls.sql`).
 */
export function canPerformRepositoryMutation(
  dbRole: DbRole,
  kind: RepositoryMutationKind,
): RoleGuardCheck {
  if (dbRole === 'pemilik') {
    return { allowed: true };
  }

  if (dbRole === 'kasir') {
    if (kind === 'CHECKOUT_SALE' || kind === 'RETURN_PROCESS') {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `Akses ditolak (RLS Kasir): peran Kasir tidak diizinkan menjalankan aksi ${kind}.`,
    };
  }

  // dbRole === 'gudang'
  if (
    kind === 'CATALOG_WRITE' ||
    kind === 'SUPPLIER_WRITE' ||
    kind === 'PO_RECEIVE' ||
    kind === 'OPNAME_RECONCILE' ||
    kind === 'BATCH_WRITEOFF'
  ) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: `Akses ditolak (RLS Gudang): peran Staf Gudang tidak diizinkan menjalankan aksi ${kind}.`,
  };
}

export function detectMutationKind(
  prev: InventoryState,
  next: InventoryState,
): RepositoryMutationKind | null {
  if (next.transactions.length > prev.transactions.length) {
    return 'CHECKOUT_SALE';
  }
  if (next.returns.length > prev.returns.length) {
    return 'RETURN_PROCESS';
  }
  if (next.purchaseOrders.length > prev.purchaseOrders.length) {
    return 'PO_RECEIVE';
  }
  if (next.opnames.length > prev.opnames.length) {
    return 'OPNAME_RECONCILE';
  }
  if (next.writeOffs.length > prev.writeOffs.length) {
    return 'BATCH_WRITEOFF';
  }
  if (next.suppliers.length > prev.suppliers.length) {
    return 'SUPPLIER_WRITE';
  }
  if (next.products !== prev.products) {
    return 'CATALOG_WRITE';
  }
  return null;
}

export interface RepositorySyncResult {
  readonly ok: boolean;
  readonly error?: string;
}

export interface InventoryRepository {
  readonly mode: StorageMode;
  loadState(referenceDate?: string): Promise<LoadStateResult>;
  saveState(state: InventoryState, dbRole?: DbRole): Promise<RepositorySyncResult>;
  syncDelta(
    prev: InventoryState,
    next: InventoryState,
    dbRole?: DbRole,
  ): Promise<RepositorySyncResult>;
  resetDemo(referenceDate?: string, dbRole?: DbRole): Promise<InventoryState>;
}

// ---------------------------------------------------------------------------
// 1. LOCAL REPOSITORY (Sandbox Lokal / Offline / Playwright E2E)
// ---------------------------------------------------------------------------

export class LocalRepository implements InventoryRepository {
  readonly mode: StorageMode = 'local';
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined;

  constructor(storage?: Pick<Storage, 'getItem' | 'setItem'>) {
    this.storage =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  }

  loadInitialSync(referenceDate: string = toLocalIsoDate()): LoadStateResult {
    return loadInventoryState(referenceDate, this.storage);
  }

  async loadState(referenceDate: string = toLocalIsoDate()): Promise<LoadStateResult> {
    return loadInventoryState(referenceDate, this.storage);
  }

  async saveState(
    state: InventoryState,
    dbRole: DbRole = 'pemilik',
  ): Promise<RepositorySyncResult> {
    const guard = canPerformRepositoryMutation(dbRole, 'BACKUP_RESTORE');
    if (!guard.allowed) {
      return { ok: false, ...(guard.reason ? { error: guard.reason } : {}) };
    }
    return saveInventoryState(state, this.storage);
  }

  async syncDelta(
    prev: InventoryState,
    next: InventoryState,
    dbRole: DbRole = 'pemilik',
  ): Promise<RepositorySyncResult> {
    const kind = detectMutationKind(prev, next);
    if (kind) {
      const guard = canPerformRepositoryMutation(dbRole, kind);
      if (!guard.allowed) {
        return { ok: false, ...(guard.reason ? { error: guard.reason } : {}) };
      }
    }
    return saveInventoryState(next, this.storage);
  }

  async resetDemo(
    referenceDate: string = toLocalIsoDate(),
    dbRole: DbRole = 'pemilik',
  ): Promise<InventoryState> {
    const guard = canPerformRepositoryMutation(dbRole, 'RESET_DEMO');
    if (!guard.allowed) {
      throw new Error(guard.reason ?? 'Reset demo hanya diizinkan untuk Pemilik.');
    }
    return resetDemoState(referenceDate, this.storage);
  }
}

// ---------------------------------------------------------------------------
// 2. SUPABASE REPOSITORY (PostgreSQL + JWT Auth + Row Level Security + RPC)
// ---------------------------------------------------------------------------

function asNumber(val: unknown, fallback = 0): number {
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) ? num : fallback;
}

function asActorRole(val: unknown): ActorRoleLabel | undefined {
  if (val === 'Pemilik' || val === 'Kasir' || val === 'Gudang') {
    return val;
  }
  return undefined;
}

export interface SupabaseRepositoryDeps {
  readonly getClient?: () => Promise<
    Awaited<ReturnType<typeof getSupabaseClient>>
  >;
  readonly storage?: Pick<Storage, 'getItem' | 'setItem'>;
}

export class SupabaseRepository implements InventoryRepository {
  readonly mode: StorageMode = 'supabase';
  private readonly getClientFn: () => Promise<
    Awaited<ReturnType<typeof getSupabaseClient>>
  >;
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined;

  constructor(deps?: SupabaseRepositoryDeps) {
    this.getClientFn = deps?.getClient ?? getSupabaseClient;
    this.storage =
      deps?.storage ??
      (typeof window !== 'undefined' ? window.localStorage : undefined);
  }

  async loadState(referenceDate: string = toLocalIsoDate()): Promise<LoadStateResult> {
    const client = await this.getClientFn();
    if (!client) {
      const fallback = loadInventoryState(referenceDate, this.storage);
      return {
        state: fallback.state,
        recoveredFromCorruption: false,
        loadError: true,
        warning:
          'Klien Supabase tidak tersedia. Data tidak boleh dianggap sebagai hasil cloud kosong (Rp0).',
      };
    }

    const [
      supRes,
      prodRes,
      batRes,
      poRes,
      txRes,
      txItemRes,
      retRes,
      opRes,
      woRes,
      ledRes,
    ] = await Promise.all([
      client.from('suppliers').select('*').order('id'),
      client.from('products').select('*').order('id'),
      client.from('batches').select('*').order('expiry_date'),
      client.from('purchase_orders').select('*').order('created_at'),
      client.from('transactions').select('*').order('created_at'),
      client.from('transaction_items').select('*').order('id'),
      client.from('returns').select('*').order('created_at'),
      client.from('opnames').select('*').order('created_at'),
      client.from('write_offs').select('*').order('created_at'),
      client.from('stock_ledger').select('*').order('created_at'),
    ]);

    // Catatan: Peran terbatas (mis. Gudang pada transactions, Kasir pada purchase_orders)
    // akan menerima array kosong dengan `error: null` karena RLS SELECT — itu valid.
    // Kegagalan query aktual (`error !== null`) pada tabel mana pun WAJIB dilaporkan sebagai error,
    // BUKAN diam-diam dianggap sebagai daftar kosong bernilai Rp0.
    const tableErrors: string[] = [];
    const checkErr = (label: string, res: { readonly error?: { readonly message?: string } | null }) => {
      if (res.error) {
        tableErrors.push(`${label}: ${res.error.message ?? 'query ditolak/gagal'}`);
      }
    };
    checkErr('suppliers', supRes);
    checkErr('products', prodRes);
    checkErr('batches', batRes);
    checkErr('purchase_orders', poRes);
    checkErr('transactions', txRes);
    checkErr('transaction_items', txItemRes);
    checkErr('returns', retRes);
    checkErr('opnames', opRes);
    checkErr('write_offs', woRes);
    checkErr('stock_ledger', ledRes);

    if (tableErrors.length > 0) {
      const fallback = loadInventoryState(referenceDate, this.storage);
      return {
        state: fallback.state,
        recoveredFromCorruption: false,
        loadError: true,
        warning: `Gagal memuat data Supabase (${tableErrors.join('; ')}).`,
      };
    }

    const suppliers: Supplier[] = (supRes.data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id ?? ''),
      code: String(row.code ?? ''),
      name: String(row.name ?? ''),
      contactName: String(row.contact_name ?? '-'),
      phone: String(row.phone ?? '-'),
      address: String(row.address ?? '-'),
      leadTimeDays: asNumber(row.lead_time_days, 3),
      isDemoData: true,
    }));

    const products: Product[] = (prodRes.data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id ?? ''),
      sku: String(row.sku ?? ''),
      name: String(row.name ?? ''),
      category: String(row.category ?? 'Umum'),
      baseUnit: String(row.base_unit ?? 'Pcs'),
      secondaryUnits: Array.isArray(row.secondary_units)
        ? (row.secondary_units as UnitConversion[])
        : [],
      primaryPurchaseUnit: String(row.primary_purchase_unit ?? row.base_unit ?? 'Pcs'),
      retailPrice: asNumber(row.retail_price, 1000),
      wholesalePrice: asNumber(row.wholesale_price, 1000),
      reorderPoint: asNumber(row.reorder_point, 0),
      targetStock: Math.max(1, asNumber(row.target_stock, 10)),
      supplierId: String(row.supplier_id ?? suppliers[0]?.id ?? 'sup-kopi'),
      isActive: Boolean(row.is_active ?? true),
    }));

    // Jika database Supabase baru pertama kali dibuat dan masih kosong, bootstrap atomik seluruh entitas via RPC.
    if (suppliers.length === 0 && products.length === 0) {
      const seeded = createSeedState(referenceDate);
      const bootRes = await this.bootstrapEmptyCloudDatabase(seeded);
      if (!bootRes.ok) {
        const fallback = loadInventoryState(referenceDate, this.storage);
        return {
          state: fallback.state,
          recoveredFromCorruption: false,
          warning: bootRes.error ?? 'Gagal melakukan bootstrap awal database Supabase.',
        };
      }
      saveInventoryState(seeded, this.storage);
      return { state: seeded, recoveredFromCorruption: false };
    }

    const batches: Batch[] = (batRes.data ?? []).map((row: Record<string, unknown>) => {
      const notes = typeof row.notes === 'string' && row.notes.length > 0 ? row.notes : undefined;
      const poId = typeof row.po_id === 'string' && row.po_id.length > 0 ? row.po_id : undefined;
      return {
        id: String(row.id ?? ''),
        productId: String(row.product_id ?? ''),
        batchCode: String(row.batch_code ?? ''),
        expiryDate: String(row.expiry_date ?? referenceDate),
        receivedAt: String(row.received_at ?? referenceDate),
        unitCost: asNumber(row.unit_cost, 1000),
        initialBaseQty: asNumber(row.initial_base_qty, 1),
        remainingBaseQty: asNumber(row.remaining_base_qty, 0),
        status: (row.status as BatchStatus) ?? 'ACTIVE',
        ...(poId ? { poId } : {}),
        ...(notes ? { notes } : {}),
      };
    });
    const batchCodeById = new Map(batches.map((b) => [b.id, b.batchCode]));

    const itemsByTxId = new Map<string, TransactionItem[]>();
    for (const raw of (txItemRes.data ?? []) as Record<string, unknown>[]) {
      const txId = String(raw.transaction_id ?? '');
      const list = itemsByTxId.get(txId) ?? [];
      list.push({
        lineId: String(raw.line_id ?? 'line-1'),
        productId: String(raw.product_id ?? ''),
        sku: String(raw.sku ?? ''),
        productName: String(raw.product_name ?? ''),
        unitName: String(raw.unit_name ?? 'Pcs'),
        unitFactor: asNumber(raw.unit_factor, 1),
        inputQty: asNumber(raw.input_qty, 1),
        baseQty: asNumber(raw.base_qty, 1),
        priceTier: (raw.price_tier as PriceTier) ?? 'RETAIL',
        unitPriceBase: asNumber(raw.unit_price_base, 1000),
        lineRevenue: asNumber(raw.line_revenue, 0),
        lineDiscount: asNumber(raw.line_discount, 0),
        allocations: Array.isArray(raw.allocations)
          ? (raw.allocations as BatchAllocation[])
          : [],
        lineCogs: asNumber(raw.line_cogs, 0),
      });
      itemsByTxId.set(txId, list);
    }

    const transactions: Transaction[] = (txRes.data ?? []).map((row: Record<string, unknown>) => {
      const id = String(row.id ?? '');
      const actorRole = asActorRole(row.actor_role);
      const actorName = typeof row.actor_name === 'string' ? row.actor_name : undefined;
      const notes = typeof row.notes === 'string' && row.notes.length > 0 ? row.notes : undefined;
      return {
        id,
        invoiceNumber: String(row.invoice_number ?? ''),
        createdAt: String(row.created_at ?? new Date().toISOString()),
        businessDate: String(row.business_date ?? referenceDate),
        customerName: String(row.customer_name ?? 'Pelanggan'),
        paymentMethod: (row.payment_method as PaymentMethod) ?? 'TUNAI',
        items: itemsByTxId.get(id) ?? [],
        subtotalRevenue: asNumber(row.subtotal_revenue, 0),
        totalDiscount: asNumber(row.total_discount, 0),
        totalRevenue: asNumber(row.total_revenue, 0),
        cashReceived: asNumber(row.cash_received, asNumber(row.total_revenue, 0)),
        totalCogs: asNumber(row.total_cogs, 0),
        grossProfit: asNumber(row.gross_profit, 0),
        ...(actorRole ? { actorRole } : {}),
        ...(actorName ? { actorName } : {}),
        ...(notes ? { notes } : {}),
      };
    });

    const purchaseOrders: PurchaseOrder[] = (poRes.data ?? []).map(
      (row: Record<string, unknown>) => {
        const notes = typeof row.notes === 'string' && row.notes.length > 0 ? row.notes : undefined;
        return {
          id: String(row.id ?? ''),
          poNumber: String(row.po_number ?? ''),
          supplierId: String(row.supplier_id ?? ''),
          createdAt: String(row.created_at ?? new Date().toISOString()),
          businessDate: String(row.business_date ?? referenceDate),
          status: row.status === 'DRAFT' ? 'DRAFT' : 'RECEIVED',
          items: Array.isArray(row.items) ? (row.items as PurchaseOrderItem[]) : [],
          totalCost: asNumber(row.total_cost, 0),
          ...(notes ? { notes } : {}),
        };
      },
    );

    const returns: ReturnRecord[] = (retRes.data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id ?? ''),
      returnNumber: String(row.return_number ?? ''),
      transactionId: String(row.transaction_id ?? ''),
      invoiceNumber: String(row.invoice_number ?? ''),
      lineId: String(row.line_id ?? ''),
      productId: String(row.product_id ?? ''),
      createdAt: String(row.created_at ?? new Date().toISOString()),
      businessDate: String(row.business_date ?? referenceDate),
      baseQty: asNumber(row.base_qty, 1),
      condition: (row.condition as ReturnCondition) ?? 'SELLABLE',
      reason: String(row.reason ?? '-'),
      restoredAllocations: Array.isArray(row.restored_allocations)
        ? (row.restored_allocations as BatchAllocation[])
        : [],
      refundAmount: asNumber(row.refund_amount, 0),
      cogsReversed: asNumber(row.cogs_reversed, 0),
    }));

    const opnames: OpnameRecord[] = (opRes.data ?? []).map((row: Record<string, unknown>) => {
      const batchId = String(row.batch_id ?? '');
      return {
        id: String(row.id ?? ''),
        opnameNumber: String(row.opname_number ?? ''),
        createdAt: String(row.created_at ?? new Date().toISOString()),
        businessDate: String(row.business_date ?? referenceDate),
        batchId,
        batchCode: String(row.batch_code ?? batchCodeById.get(batchId) ?? ''),
        productId: String(row.product_id ?? ''),
        systemBaseQty: asNumber(row.system_base_qty, 0),
        physicalBaseQty: asNumber(row.physical_base_qty, 0),
        diffBaseQty: asNumber(row.diff_base_qty, 0),
        reason: String(row.reason ?? ''),
      };
    });

    const writeOffs: WriteOffRecord[] = (woRes.data ?? []).map((row: Record<string, unknown>) => {
      const batchId = String(row.batch_id ?? '');
      return {
        id: String(row.id ?? ''),
        writeOffNumber: String(row.write_off_number ?? ''),
        createdAt: String(row.created_at ?? new Date().toISOString()),
        businessDate: String(row.business_date ?? referenceDate),
        batchId,
        batchCode: String(row.batch_code ?? batchCodeById.get(batchId) ?? ''),
        productId: String(row.product_id ?? ''),
        writtenOffBaseQty: asNumber(row.written_off_base_qty, 1),
        unitCostBase: asNumber(row.unit_cost, 1000),
        lossValue: asNumber(row.loss_value, 0),
        reason: String(row.reason ?? ''),
      };
    });

    const ledger: LedgerEntry[] = (ledRes.data ?? []).map((row: Record<string, unknown>) => {
      const actorRole = asActorRole(row.actor_role);
      const actorName = typeof row.actor_name === 'string' ? row.actor_name : undefined;
      return {
        id: String(row.id ?? ''),
        timestamp: String(row.created_at ?? new Date().toISOString()),
        businessDate: String(row.business_date ?? referenceDate),
        type: (row.type as LedgerType) ?? 'PO_MASUK',
        productId: String(row.product_id ?? ''),
        batchId: String(row.batch_id ?? ''),
        batchCode: String(row.batch_code ?? ''),
        qtyDeltaBase: asNumber(row.qty_delta_base, 0),
        balanceAfterBatchBase: asNumber(row.balance_after_batch_base, 0),
        unitCostBase: asNumber(row.unit_cost_base, 0),
        referenceId: String(row.reference_id ?? ''),
        referenceCode: String(row.reference_code ?? ''),
        note: String(row.note ?? ''),
        ...(actorRole ? { actorRole } : {}),
        ...(actorName ? { actorName } : {}),
      };
    });

    const state: InventoryState = {
      schemaVersion: SCHEMA_VERSION,
      referenceDate,
      suppliers,
      products,
      batches,
      transactions,
      returns,
      purchaseOrders,
      opnames,
      writeOffs,
      ledger,
    };

    saveInventoryState(state, this.storage);
    return { state, recoveredFromCorruption: false };
  }

  private async bootstrapEmptyCloudDatabase(
    seed: InventoryState,
  ): Promise<RepositorySyncResult> {
    const client = await this.getClientFn();
    if (!client) {
      return { ok: false, error: 'Klien Supabase tidak tersedia.' };
    }
    try {
      const { error } = await client.rpc('bootstrap_empty_demo_rpc', {
        p_payload: seed,
      });
      if (error) {
        return { ok: false, error: `Bootstrap Cloud ditolak: ${error.message}` };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: `Bootstrap Cloud gagal: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  async saveState(
    _state: InventoryState,
    dbRole: DbRole = 'pemilik',
  ): Promise<RepositorySyncResult> {
    const guard = canPerformRepositoryMutation(dbRole, 'BACKUP_RESTORE');
    if (!guard.allowed) {
      return { ok: false, ...(guard.reason ? { error: guard.reason } : {}) };
    }
    // DEF-002: Jangan lakukan upsert parsial yang menghilangkan transaksi/PO/retur/opname/write-off/ledger
    // dan jangan menimpa localStorage pada mode Cloud.
    return {
      ok: false,
      error:
        'Impor/Restore Backup JSON massal tidak didukung di mode Cloud PostgreSQL karena ledger bersifat immutable dan seluruh entitas tidak boleh ditimpa parsial. Gunakan Mode Sandbox Lokal atau prosedur restore DBA.',
    };
  }

  async syncDelta(
    prev: InventoryState,
    next: InventoryState,
    dbRole: DbRole = 'pemilik',
  ): Promise<RepositorySyncResult> {
    const kind = detectMutationKind(prev, next);
    if (!kind) {
      return { ok: true };
    }

    const guard = canPerformRepositoryMutation(dbRole, kind);
    if (!guard.allowed) {
      return { ok: false, ...(guard.reason ? { error: guard.reason } : {}) };
    }

    // DEF-006: Jangan menulis ke localStorage sebelum server Supabase mengonfirmasi sukses!
    const client = await this.getClientFn();
    if (!client) {
      return { ok: false, error: 'Koneksi Supabase tidak tersedia. Perubahan lokal dibatalkan.' };
    }

    try {
      // 1. Penjualan Kasir -> Atomic FEFO PostgreSQL RPC (`FOR UPDATE` row locking)
      if (kind === 'CHECKOUT_SALE') {
        const tx = next.transactions.at(-1);
        if (!tx) {
          return { ok: true };
        }
        const rpcLines = tx.items.map((item) => ({
          lineId: item.lineId,
          productId: item.productId,
          unitName: item.unitName,
          qty: item.inputQty,
          priceTier: item.priceTier,
          lineDiscount: item.lineDiscount,
        }));
        const { error } = await client.rpc('process_fefo_checkout', {
          p_tx_id: tx.id,
          p_invoice_number: tx.invoiceNumber,
          p_business_date: tx.businessDate,
          p_customer_name: tx.customerName,
          p_payment_method: tx.paymentMethod,
          p_discount: tx.totalDiscount,
          p_cash_received: tx.cashReceived ?? tx.totalRevenue,
          p_lines: rpcLines,
          p_notes: tx.notes ?? null,
        });
        if (error) {
          return { ok: false, error: `Supabase RPC ditolak: ${error.message}` };
        }
        saveInventoryState(next, this.storage);
        return { ok: true };
      }

      // 2. Tambah Supplier (master table via RLS)
      if (kind === 'SUPPLIER_WRITE') {
        const sup = next.suppliers.at(-1);
        if (!sup) return { ok: true };
        const { error } = await client.from('suppliers').upsert({
          id: sup.id,
          code: sup.code,
          name: sup.name,
          contact_name: sup.contactName,
          phone: sup.phone,
          address: sup.address,
          lead_time_days: sup.leadTimeDays,
        });
        if (error) {
          return { ok: false, error: `RLS Suppliers: ${error.message}` };
        }
        saveInventoryState(next, this.storage);
        return { ok: true };
      }

      // 3. Tambah / Ubah Katalog Produk (master table via RLS)
      if (kind === 'CATALOG_WRITE') {
        const changed = next.products.filter((p, idx) => prev.products[idx] !== p);
        if (changed.length === 0) return { ok: true };
        const { error } = await client.from('products').upsert(
          changed.map((p) => ({
            id: p.id,
            sku: p.sku,
            name: p.name,
            category: p.category,
            base_unit: p.baseUnit,
            secondary_units: p.secondaryUnits,
            primary_purchase_unit: p.primaryPurchaseUnit,
            retail_price: p.retailPrice,
            wholesale_price: p.wholesalePrice,
            reorder_point: p.reorderPoint,
            target_stock: p.targetStock,
            supplier_id: p.supplierId,
            is_active: p.isActive,
          })),
        );
        if (error) {
          return { ok: false, error: `RLS Products: ${error.message}` };
        }
        saveInventoryState(next, this.storage);
        return { ok: true };
      }

      // 4. Terima PO -> Authoritative RPC (DEF-003: tanpa direct write ke batches/PO/ledger)
      if (kind === 'PO_RECEIVE') {
        const po = next.purchaseOrders.at(-1);
        const batch = next.batches.at(-1);
        const ledger = next.ledger.at(-1);
        const poItem = po?.items[0];
        if (!po || !batch || !ledger || !poItem) {
          return { ok: false, error: 'Data penerimaan PO tidak lengkap untuk sinkronisasi.' };
        }
        const { error } = await client.rpc('receive_po_rpc', {
          p_po_id: po.id,
          p_po_number: po.poNumber,
          p_batch_id: batch.id,
          p_ledger_id: ledger.id,
          p_supplier_id: po.supplierId,
          p_product_id: poItem.productId,
          p_unit_name: poItem.unitName,
          p_qty: poItem.orderQty,
          p_unit_cost_base: poItem.unitCostBase,
          p_batch_code: poItem.batchCode,
          p_expiry_date: poItem.expiryDate,
          p_business_date: po.businessDate,
          p_notes: po.notes ?? null,
        });
        if (error) {
          return { ok: false, error: `Supabase RPC PO ditolak: ${error.message}` };
        }
        saveInventoryState(next, this.storage);
        return { ok: true };
      }

      // 5. Retur Penjualan -> Authoritative RPC (DEF-003 & DEF-004)
      if (kind === 'RETURN_PROCESS') {
        const ret = next.returns.at(-1);
        if (!ret) {
          return { ok: false, error: 'Data retur tidak ditemukan untuk sinkronisasi.' };
        }
        const { error } = await client.rpc('process_return_rpc', {
          p_return_id: ret.id,
          p_return_number: ret.returnNumber,
          p_transaction_id: ret.transactionId,
          p_line_id: ret.lineId,
          p_return_base_qty: ret.baseQty,
          p_condition: ret.condition,
          p_reason: ret.reason,
          p_business_date: ret.businessDate,
        });
        if (error) {
          return { ok: false, error: `Supabase RPC Retur ditolak: ${error.message}` };
        }
        saveInventoryState(next, this.storage);
        return { ok: true };
      }

      // 6. Stock Opname (single / multi-batch atomik) -> Authoritative RPC (DEF-003 & DEF-007)
      if (kind === 'OPNAME_RECONCILE') {
        const newOpnames = next.opnames.slice(prev.opnames.length);
        const newLedger = next.ledger.slice(prev.ledger.length);
        if (newOpnames.length === 0) {
          return { ok: true };
        }
        const ledgerByRef = new Map(newLedger.map((l) => [l.referenceId, l.id]));
        const rpcItems = newOpnames.map((o) => ({
          id: o.id,
          opnameNumber: o.opnameNumber,
          batchId: o.batchId,
          physicalBaseQty: o.physicalBaseQty,
          reason: o.reason,
          ledgerId: ledgerByRef.get(o.id) ?? null,
        }));
        const businessDate = newOpnames[0]?.businessDate ?? next.referenceDate;
        const { error } = await client.rpc('reconcile_opname_batch_rpc', {
          p_items: rpcItems,
          p_business_date: businessDate,
        });
        if (error) {
          return { ok: false, error: `Supabase RPC Opname ditolak: ${error.message}` };
        }
        saveInventoryState(next, this.storage);
        return { ok: true };
      }

      // 7. Write-Off Batch -> Authoritative RPC (DEF-003)
      if (kind === 'BATCH_WRITEOFF') {
        const wo = next.writeOffs.at(-1);
        const ledger = next.ledger.at(-1);
        if (!wo || !ledger) {
          return { ok: false, error: 'Data write-off tidak lengkap untuk sinkronisasi.' };
        }
        const { error } = await client.rpc('write_off_batch_rpc', {
          p_wo_id: wo.id,
          p_wo_number: wo.writeOffNumber,
          p_ledger_id: ledger.id,
          p_batch_id: wo.batchId,
          p_reason: wo.reason,
          p_business_date: wo.businessDate,
        });
        if (error) {
          return { ok: false, error: `Supabase RPC Write-Off ditolak: ${error.message}` };
        }
        saveInventoryState(next, this.storage);
        return { ok: true };
      }

      return { ok: false, error: `Jenis mutasi tidak didukung untuk sinkronisasi Cloud: ${kind}` };
    } catch (err) {
      return {
        ok: false,
        error: `Sinkronisasi Supabase gagal: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  async resetDemo(
    _referenceDate: string = toLocalIsoDate(),
    dbRole: DbRole = 'pemilik',
  ): Promise<InventoryState> {
    const guard = canPerformRepositoryMutation(dbRole, 'RESET_DEMO');
    if (!guard.allowed) {
      throw new Error(guard.reason ?? 'Reset demo hanya diizinkan untuk Pemilik.');
    }
    // DEF-002: Jangan lakukan reset/upsert parsial yang merusak histori Cloud.
    throw new Error(
      'Reset Data Demo tidak tersedia pada mode Cloud PostgreSQL karena ledger bersifat immutable. Gunakan Mode Sandbox Lokal untuk menguji reset demo.',
    );
  }
}

export function createInventoryRepository(
  preferMode: 'auto' | 'local' | 'supabase' = 'auto',
  envOverride?: Readonly<Record<string, string | undefined>>,
): InventoryRepository {
  if (preferMode === 'local') {
    return new LocalRepository();
  }
  if (preferMode === 'supabase' || isSupabaseConfigured(envOverride)) {
    return new SupabaseRepository();
  }
  return new LocalRepository();
}
