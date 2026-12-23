import { describe, expect, it } from 'vitest';
import { createSeedState } from '../../data/seedData.ts';
import type { InventoryState, Product, ProductDraft } from '../../types/inventory.ts';
import { addProduct, productHasHistory, updateProduct } from '../inventoryEngine.ts';

const REF_DATE = '2026-12-22';

function makeDraft(overrides: Partial<ProductDraft> = {}): ProductDraft {
  return {
    sku: 'TEH-HTM-250',
    name: 'Teh Hitam Premium 250 g',
    category: 'Kopi & Teh',
    baseUnit: 'Pack',
    secondaryUnits: [{ unitName: 'Box', factorToBase: 10 }],
    primaryPurchaseUnit: 'Box',
    retailPrice: 42_000,
    wholesalePrice: 38_000,
    reorderPoint: 6,
    targetStock: 24,
    supplierId: 'sup-kopi',
    isActive: true,
    ...overrides,
  };
}

function draftFrom(product: Product, overrides: Partial<ProductDraft> = {}): ProductDraft {
  const { id: _id, ...rest } = product;
  return { ...rest, ...overrides };
}

function mustAdd(state: InventoryState, draft: ProductDraft): { state: InventoryState; product: Product } {
  const result = addProduct(state, draft);
  if (!result.ok) {
    throw new Error(result.errors.map((e) => e.message).join('; '));
  }
  return { state: result.nextState, product: result.record };
}

describe('addProduct', () => {
  it('menambah SKU valid tanpa mengubah produk lain dan tanpa menyimpan field stock', () => {
    const state = createSeedState(REF_DATE);
    const { state: next, product } = mustAdd(state, makeDraft({ sku: '  TEH-HTM-250  ' }));

    expect(next.products).toHaveLength(state.products.length + 1);
    expect(product.sku).toBe('TEH-HTM-250');
    expect(product).not.toHaveProperty('stock');
    expect(next.batches).toBe(state.batches);
    expect(next.ledger).toBe(state.ledger);
    expect(state.products.some((p: Product) => p.id === product.id)).toBe(false);
  });

  it.each([
    ['SKU duplikat persis', { sku: 'KOP-ARB-1K' }, 'DUPLICATE_SKU'],
    ['SKU duplikat beda huruf besar/kecil', { sku: 'kop-arb-1k' }, 'DUPLICATE_SKU'],
    ['SKU kosong', { sku: '   ' }, 'EMPTY_SKU'],
    ['nama kosong', { name: '   ' }, 'EMPTY_NAME'],
    ['harga eceran 0', { retailPrice: 0 }, 'INVALID_RETAIL_PRICE'],
    ['harga eceran negatif', { retailPrice: -1_000 }, 'INVALID_RETAIL_PRICE'],
    ['harga grosir desimal', { wholesalePrice: 1_000.5 }, 'INVALID_WHOLESALE_PRICE'],
    ['harga grosir NaN', { wholesalePrice: Number.NaN }, 'INVALID_WHOLESALE_PRICE'],
    ['reorder point negatif', { reorderPoint: -1 }, 'INVALID_REORDER_POINT'],
    ['reorder point desimal', { reorderPoint: 2.5 }, 'INVALID_REORDER_POINT'],
    ['target stok di bawah reorder point', { reorderPoint: 10, targetStock: 5 }, 'TARGET_BELOW_REORDER'],
    ['supplier tidak dikenal', { supplierId: 'sup-hantu' }, 'SUPPLIER_NOT_FOUND'],
    ['satuan beli utama tidak terdaftar', { primaryPurchaseUnit: 'Karung' }, 'UNKNOWN_PURCHASE_UNIT'],
  ] as const)('menolak %s', (_label, overrides, code) => {
    const state = createSeedState(REF_DATE);
    const result = addProduct(state, makeDraft(overrides));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map((e) => e.code)).toContain(code);
    }
    expect(state.products).toHaveLength(14);
  });

  it.each([
    ['faktor desimal', 2.5],
    ['faktor 1', 1],
    ['faktor 0', 0],
    ['faktor negatif', -12],
    ['faktor NaN', Number.NaN],
  ])('menolak satuan sekunder dengan %s', (_label, factor) => {
    const state = createSeedState(REF_DATE);
    const result = addProduct(
      state,
      makeDraft({ secondaryUnits: [{ unitName: 'Box', factorToBase: factor }] }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map((e) => e.code)).toContain('INVALID_UNIT_FACTOR');
    }
  });

  it('menolak nama satuan sekunder duplikat atau sama dengan satuan dasar', () => {
    const state = createSeedState(REF_DATE);
    const sameAsBase = addProduct(
      state,
      makeDraft({ secondaryUnits: [{ unitName: 'pack', factorToBase: 10 }] }),
    );
    const duplicated = addProduct(
      state,
      makeDraft({
        secondaryUnits: [
          { unitName: 'Box', factorToBase: 10 },
          { unitName: 'BOX', factorToBase: 20 },
        ],
      }),
    );

    expect(sameAsBase.ok).toBe(false);
    expect(duplicated.ok).toBe(false);
  });
});

describe('updateProduct', () => {
  it('mengubah nama, harga, dan reorder point SKU berriwayat tanpa mengubah batch/ledger', () => {
    const state = createSeedState(REF_DATE);
    const kopi = state.products.find((p: Product) => p.id === 'prod-kop-001');
    expect(kopi).toBeDefined();
    if (!kopi) {
      return;
    }
    expect(productHasHistory(state, kopi.id)).toBe(true);

    const result = updateProduct(
      state,
      kopi.id,
      draftFrom(kopi, { name: 'Kopi Arabika Gayo Premium 1 Kg', retailPrice: 140_000, reorderPoint: 20 }),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.record.name).toBe('Kopi Arabika Gayo Premium 1 Kg');
    expect(result.nextState.batches).toBe(state.batches);
    expect(result.nextState.ledger).toBe(state.ledger);
    expect(result.nextState.transactions).toBe(state.transactions);
    expect(state.products.find((p: Product) => p.id === kopi.id)?.retailPrice).toBe(135_000);
  });

  it('menolak perubahan satuan dasar pada SKU yang sudah punya riwayat dengan pesan jelas', () => {
    const state = createSeedState(REF_DATE);
    const kopi = state.products.find((p: Product) => p.id === 'prod-kop-001');
    if (!kopi) {
      throw new Error('Seed produk tidak ditemukan');
    }

    const result = updateProduct(state, kopi.id, draftFrom(kopi, { baseUnit: 'Kg' }));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      const locked = result.errors.find((e) => e.code === 'BASE_UNIT_LOCKED');
      expect(locked?.field).toBe('baseUnit');
      expect(locked?.message).toContain('riwayat');
    }
  });

  it('menolak penghapusan maupun perubahan faktor satuan sekunder yang sudah dipakai', () => {
    const state = createSeedState(REF_DATE);
    const kopi = state.products.find((p: Product) => p.id === 'prod-kop-001');
    if (!kopi) {
      throw new Error('Seed produk tidak ditemukan');
    }

    const removed = updateProduct(
      state,
      kopi.id,
      draftFrom(kopi, { secondaryUnits: [], primaryPurchaseUnit: 'Pcs' }),
    );
    const refactored = updateProduct(
      state,
      kopi.id,
      draftFrom(kopi, { secondaryUnits: [{ unitName: 'Dus', factorToBase: 24 }] }),
    );
    const renamed = updateProduct(
      state,
      kopi.id,
      draftFrom(kopi, {
        secondaryUnits: [{ unitName: 'Karton', factorToBase: 12 }],
        primaryPurchaseUnit: 'Karton',
      }),
    );

    expect(removed.ok).toBe(false);
    expect(refactored.ok).toBe(false);
    expect(renamed.ok).toBe(false);
    if (!removed.ok) {
      expect(removed.errors.map((e) => e.code)).toContain('USED_UNIT_REMOVED');
    }
    if (!refactored.ok) {
      expect(refactored.errors.map((e) => e.code)).toContain('USED_UNIT_FACTOR_LOCKED');
    }
  });

  it('mengizinkan SKU baru tanpa riwayat mengubah satuan dasar dan faktor konversi', () => {
    const { state, product } = mustAdd(createSeedState(REF_DATE), makeDraft());
    expect(productHasHistory(state, product.id)).toBe(false);

    const result = updateProduct(
      state,
      product.id,
      draftFrom(product, {
        baseUnit: 'Kaleng',
        secondaryUnits: [{ unitName: 'Karton', factorToBase: 24 }],
        primaryPurchaseUnit: 'Karton',
      }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.record.baseUnit).toBe('Kaleng');
      expect(result.record.secondaryUnits[0]?.factorToBase).toBe(24);
    }
  });

  it('menolak SKU yang bentrok dengan produk lain tetapi menerima SKU miliknya sendiri', () => {
    const state = createSeedState(REF_DATE);
    const kopi = state.products.find((p: Product) => p.id === 'prod-kop-001');
    if (!kopi) {
      throw new Error('Seed produk tidak ditemukan');
    }

    const clash = updateProduct(state, kopi.id, draftFrom(kopi, { sku: 'kop-rob-1k' }));
    const sameCase = updateProduct(state, kopi.id, draftFrom(kopi, { sku: 'kop-arb-1k' }));

    expect(clash.ok).toBe(false);
    expect(sameCase.ok).toBe(true);
  });

  it('menolak produk yang tidak ada dan data tidak valid tanpa mengubah state', () => {
    const state = createSeedState(REF_DATE);
    const kopi = state.products.find((p: Product) => p.id === 'prod-kop-001');
    if (!kopi) {
      throw new Error('Seed produk tidak ditemukan');
    }

    const missing = updateProduct(state, 'prod-tidak-ada', makeDraft());
    const invalid = updateProduct(state, kopi.id, draftFrom(kopi, { name: '', retailPrice: 0 }));

    expect(missing.ok).toBe(false);
    expect(invalid.ok).toBe(false);
    expect(state.products.find((p: Product) => p.id === kopi.id)?.name).toBe(kopi.name);
  });
});
