import { describe, expect, it } from 'vitest';
import { createSeedState } from '../../data/seedData.ts';
import { addSupplier, checkoutCart, receivePO } from '../../utils/inventoryEngine.ts';
import {
  LocalRepository,
  SupabaseRepository,
  canPerformRepositoryMutation,
  createInventoryRepository,
  detectMutationKind,
  type RepositoryMutationKind,
} from '../inventoryRepository.ts';
import {
  PRODUCTION_AUTH_IMPLEMENTED,
  canAutoLoginDemo,
  dbRoleToUserRole,
  getDemoAccountPresets,
  getDemoPresetByRole,
  isSupabaseConfigured,
  normalizeDbRole,
  readSupabaseEnv,
  userRoleToDbRole,
} from '../supabaseClient.ts';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('Production Auth Flag & Supabase Environment Detection', () => {
  it('mengaktifkan PRODUCTION_AUTH_IMPLEMENTED = true secara eksplisit', () => {
    expect(PRODUCTION_AUTH_IMPLEMENTED).toBe(true);
  });

  it('mendeteksi konfigurasi VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY dan menolak placeholder', () => {
    expect(isSupabaseConfigured({})).toBe(false);
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: 'https://your-project-ref.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'your-public-anon-jwt-key',
      }),
    ).toBe(false);
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: 'not-a-valid-url',
        VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiJ9.real',
      }),
    ).toBe(false);

    const valid = readSupabaseEnv({
      VITE_SUPABASE_URL: 'https://abcxyz123.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.real-anon-key',
    });
    expect(valid).toEqual({
      url: 'https://abcxyz123.supabase.co',
      anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.real-anon-key',
    });
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: 'https://abcxyz123.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.real-anon-key',
      }),
    ).toBe(true);
  });

  it('memetakan peran database (pemilik/kasir/gudang) dua arah dengan UserRole UI dan menyediakan 3 preset demo', () => {
    expect(dbRoleToUserRole('pemilik')).toBe('ADMIN');
    expect(dbRoleToUserRole('kasir')).toBe('KASIR');
    expect(dbRoleToUserRole('gudang')).toBe('GUDANG');

    expect(userRoleToDbRole('ADMIN')).toBe('pemilik');
    expect(userRoleToDbRole('KASIR')).toBe('kasir');
    expect(userRoleToDbRole('GUDANG')).toBe('gudang');

    expect(normalizeDbRole('pemilik')).toBe('pemilik');
    expect(normalizeDbRole('tidak-dikenal')).toBe('kasir');

    const presets = getDemoAccountPresets({ VITE_DEMO_PASSWORD: '' });
    expect(presets.map((p) => p.dbRole)).toEqual(['pemilik', 'kasir', 'gudang']);
    expect(getDemoPresetByRole('kasir').email).toBe('kasir.demo@lajustok.id');
  });

  it('mengontrol Zero-Friction Auto-Login Cloud Demo berdasarkan env & flag manual logout', () => {
    const fullCloudEnv = {
      VITE_SUPABASE_URL: 'https://abcxyz123.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.real',
      VITE_DEMO_PASSWORD: 'DemoPassword123!',
    };
    const noPasswordEnv = {
      VITE_SUPABASE_URL: 'https://abcxyz123.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.real',
    };

    // Aktif bila env lengkap dan belum logout manual
    expect(canAutoLoginDemo(fullCloudEnv, false)).toBe(true);
    // Berhenti otomatis bila pengguna sudah menekan "Keluar / Login Manual"
    expect(canAutoLoginDemo(fullCloudEnv, true)).toBe(false);
    // Tidak aktif bila VITE_DEMO_PASSWORD belum disetel atau env Supabase kosong
    expect(canAutoLoginDemo(noPasswordEnv, false)).toBe(false);
    expect(canAutoLoginDemo({}, false)).toBe(false);
  });

  it('memilih SupabaseRepository saat env tersedia dan LocalRepository saat mode sandbox/offline', () => {
    const cloudRepo = createInventoryRepository('auto', {
      VITE_SUPABASE_URL: 'https://abcxyz123.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.real',
    });
    expect(cloudRepo).toBeInstanceOf(SupabaseRepository);
    expect(cloudRepo.mode).toBe('supabase');

    const fallbackRepo = createInventoryRepository('auto', {});
    expect(fallbackRepo).toBeInstanceOf(LocalRepository);
    expect(fallbackRepo.mode).toBe('local');

    const forcedLocal = createInventoryRepository('local', {
      VITE_SUPABASE_URL: 'https://abcxyz123.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.real',
    });
    expect(forcedLocal).toBeInstanceOf(LocalRepository);
  });
});

describe('Repository RBAC / RLS Role Guards & Dual-Mode Sync', () => {
  const ALL_KINDS: readonly RepositoryMutationKind[] = [
    'CATALOG_WRITE',
    'SUPPLIER_WRITE',
    'PO_RECEIVE',
    'CHECKOUT_SALE',
    'RETURN_PROCESS',
    'OPNAME_RECONCILE',
    'BATCH_WRITEOFF',
    'BACKUP_RESTORE',
    'RESET_DEMO',
  ];

  it('mengizinkan Pemilik untuk seluruh 9 jenis mutasi', () => {
    for (const kind of ALL_KINDS) {
      expect(canPerformRepositoryMutation('pemilik', kind).allowed).toBe(true);
    }
  });

  it('membatasi Kasir hanya pada penjualan & retur serta menolak mutasi gudang/katalog/backup', () => {
    expect(canPerformRepositoryMutation('kasir', 'CHECKOUT_SALE').allowed).toBe(true);
    expect(canPerformRepositoryMutation('kasir', 'RETURN_PROCESS').allowed).toBe(true);

    const forbiddenForKasir: readonly RepositoryMutationKind[] = [
      'CATALOG_WRITE',
      'SUPPLIER_WRITE',
      'PO_RECEIVE',
      'OPNAME_RECONCILE',
      'BATCH_WRITEOFF',
      'BACKUP_RESTORE',
      'RESET_DEMO',
    ];
    for (const kind of forbiddenForKasir) {
      const res = canPerformRepositoryMutation('kasir', kind);
      expect(res.allowed).toBe(false);
      expect(res.reason).toContain('RLS Kasir');
    }
  });

  it('membatasi Staf Gudang pada persediaan/PO/opname serta menolak checkout kasir & reset demo', () => {
    const allowedForGudang: readonly RepositoryMutationKind[] = [
      'CATALOG_WRITE',
      'SUPPLIER_WRITE',
      'PO_RECEIVE',
      'OPNAME_RECONCILE',
      'BATCH_WRITEOFF',
    ];
    for (const kind of allowedForGudang) {
      expect(canPerformRepositoryMutation('gudang', kind).allowed).toBe(true);
    }

    for (const kind of ['CHECKOUT_SALE', 'RETURN_PROCESS', 'BACKUP_RESTORE', 'RESET_DEMO'] as const) {
      const res = canPerformRepositoryMutation('gudang', kind);
      expect(res.allowed).toBe(false);
      expect(res.reason).toContain('RLS Gudang');
    }
  });

  it('mendeteksi jenis mutasi dari delta InventoryState secara akurat', () => {
    const seed = createSeedState('2026-12-23');

    const sale = checkoutCart(seed, {
      customerName: 'Uji Delta',
      paymentMethod: 'TUNAI',
      lines: [{ lineId: 'l1', productId: 'prod-kop-001', unitName: 'Pcs', qty: 1, priceTier: 'RETAIL' }],
    });
    expect(sale.ok).toBe(true);
    if (sale.ok) {
      expect(detectMutationKind(seed, sale.nextState)).toBe('CHECKOUT_SALE');
    }

    const po = receivePO(seed, {
      supplierId: 'sup-kopi',
      productId: 'prod-kop-001',
      unitName: 'Pcs',
      qty: 4,
      unitCostBase: 92_000,
      batchCode: 'PO-DELTA-01',
      expiryDate: '2027-08-01',
    });
    expect(po.ok).toBe(true);
    if (po.ok) {
      expect(detectMutationKind(seed, po.nextState)).toBe('PO_RECEIVE');
    }

    const sup = addSupplier(seed, {
      code: 'SUP-77',
      name: 'CV Delta Uji',
      contactName: 'Rudi',
      phone: '-',
      address: '-',
      leadTimeDays: 3,
    });
    expect(sup.ok).toBe(true);
    if (sup.ok) {
      expect(detectMutationKind(seed, sup.nextState)).toBe('SUPPLIER_WRITE');
    }
  });

  it('menyinkronkan mutasi sah dan menolak mutasi terlarang pada LocalRepository', async () => {
    const mem = createMemoryStorage();
    const repo = new LocalRepository(mem);
    const loaded = await repo.loadState('2026-12-23');
    expect(loaded.state.products.length).toBe(14);

    const po = receivePO(loaded.state, {
      supplierId: 'sup-kopi',
      productId: 'prod-kop-001',
      unitName: 'Pcs',
      qty: 6,
      unitCostBase: 92_000,
      batchCode: 'REPO-01',
      expiryDate: '2027-09-01',
    });
    expect(po.ok).toBe(true);
    if (!po.ok) return;

    // Kasir ditolak menyimpan PO_RECEIVE
    const denied = await repo.syncDelta(loaded.state, po.nextState, 'kasir');
    expect(denied.ok).toBe(false);

    // Gudang diizinkan menyimpan PO_RECEIVE
    const allowed = await repo.syncDelta(loaded.state, po.nextState, 'gudang');
    expect(allowed.ok).toBe(true);

    const reloaded = await repo.loadState('2026-12-23');
    expect(reloaded.state.purchaseOrders.length).toBe(loaded.state.purchaseOrders.length + 1);
  });

  it('menolak resetDemo oleh Kasir/Gudang dan mengizinkan resetDemo oleh Pemilik', async () => {
    const mem = createMemoryStorage();
    const repo = new LocalRepository(mem);
    await expect(repo.resetDemo('2026-12-23', 'kasir')).rejects.toThrow(/RLS Kasir/);
    await expect(repo.resetDemo('2026-12-23', 'gudang')).rejects.toThrow(/RLS Gudang/);

    const fresh = await repo.resetDemo('2026-12-23', 'pemilik');
    expect(fresh.products.length).toBe(14);
  });

  it('Mobile Audit: SupabaseRepository melaporkan loadError eksplisit bila query transactions/RLS gagal atau client null (tanpa fallback Rp0 diam-diam)', async () => {
    const mem = createMemoryStorage();
    const makeMockClient = (failTable?: string) => ({
      from: (table: string) => ({
        select: () => ({
          order: async () =>
            table === failTable
              ? { data: null, error: { message: `permission denied for table ${table}` } }
              : {
                  data:
                    table === 'suppliers'
                      ? [{ id: 'sup-1', code: 'S1', name: 'Sup' }]
                      : table === 'products'
                        ? [{ id: 'p-1', sku: 'SKU-1', name: 'Prod', supplier_id: 'sup-1', is_active: true }]
                        : [],
                  error: null,
                },
        }),
      }),
    });

    // 1. Kegagalan SELECT transactions TIDAK boleh dianggap array kosong / Rp0
    const failedTxRepo = new SupabaseRepository({
      storage: mem,
      getClient: async () => makeMockClient('transactions') as never,
    });
    const failedTx = await failedTxRepo.loadState('2026-12-23');
    expect(failedTx.loadError).toBe(true);
    expect(failedTx.warning).toContain('transactions');
    expect(failedTx.warning).toContain('permission denied');

    // 2. Client tidak tersedia TIDAK boleh diam-diam fallback ke Local Sandbox tanpa flag error
    const noClientRepo = new SupabaseRepository({
      storage: mem,
      getClient: async () => null,
    });
    const noClient = await noClientRepo.loadState('2026-12-23');
    expect(noClient.loadError).toBe(true);
    expect(noClient.warning).toContain('tidak tersedia');

    // 3. Array kosong resmi dengan error=null (tidak ada transaksi pada periode / RLS sah) tetap sukses
    const emptyOkRepo = new SupabaseRepository({
      storage: mem,
      getClient: async () => makeMockClient() as never,
    });
    const emptyOk = await emptyOkRepo.loadState('2026-12-23');
    expect(emptyOk.loadError).toBeUndefined();
    expect(emptyOk.state.transactions).toEqual([]);
  });
});
