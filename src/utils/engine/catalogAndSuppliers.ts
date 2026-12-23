import type {
  AddSupplierInput,
  EngineResult,
  InventoryState,
  Product,
  ProductDraft,
  Supplier,
  ValidationError,
} from '../../types/inventory.ts';
import { isNonNegativeInteger, isPositiveInteger, padSeq } from './shared.ts';

/** `true` jika SKU sudah punya riwayat batch / transaksi / PO / ledger. */
export function productHasHistory(state: InventoryState, productId: string): boolean {
  return (
    state.batches.some((b) => b.productId === productId) ||
    state.transactions.some((t) => t.items.some((i) => i.productId === productId)) ||
    state.purchaseOrders.some((po) => po.items.some((i) => i.productId === productId)) ||
    state.ledger.some((l) => l.productId === productId)
  );
}

/** Nama satuan (selain satuan dasar) yang sudah tercatat di transaksi atau PO untuk SKU ini. */
export function getUsedUnitNames(state: InventoryState, productId: string): ReadonlySet<string> {
  const used = new Set<string>();
  for (const tx of state.transactions) {
    for (const item of tx.items) {
      if (item.productId === productId) {
        used.add(item.unitName);
      }
    }
  }
  for (const po of state.purchaseOrders) {
    for (const item of po.items) {
      if (item.productId === productId) {
        used.add(item.unitName);
      }
    }
  }
  return used;
}

function validateProductDraft(
  state: InventoryState,
  draft: ProductDraft,
  selfId: string | undefined,
): ValidationError[] {
  const errors: ValidationError[] = [];
  const sku = draft.sku.trim();
  const baseUnit = draft.baseUnit.trim();

  if (sku.length === 0) {
    errors.push({ field: 'sku', code: 'EMPTY_SKU', message: 'Kode SKU wajib diisi.' });
  } else if (
    state.products.some((p) => p.id !== selfId && p.sku.trim().toLowerCase() === sku.toLowerCase())
  ) {
    errors.push({
      field: 'sku',
      code: 'DUPLICATE_SKU',
      message: `SKU "${sku}" sudah dipakai produk lain (huruf besar/kecil dianggap sama).`,
    });
  }

  if (draft.name.trim().length === 0) {
    errors.push({ field: 'name', code: 'EMPTY_NAME', message: 'Nama produk wajib diisi.' });
  }
  if (draft.category.trim().length === 0) {
    errors.push({ field: 'category', code: 'EMPTY_CATEGORY', message: 'Kategori wajib diisi.' });
  }
  if (baseUnit.length === 0) {
    errors.push({ field: 'baseUnit', code: 'EMPTY_BASE_UNIT', message: 'Satuan dasar wajib diisi.' });
  }
  if (!isPositiveInteger(draft.retailPrice)) {
    errors.push({
      field: 'retailPrice',
      code: 'INVALID_RETAIL_PRICE',
      message: 'Harga eceran harus bilangan bulat Rupiah lebih dari 0.',
    });
  }
  if (!isPositiveInteger(draft.wholesalePrice)) {
    errors.push({
      field: 'wholesalePrice',
      code: 'INVALID_WHOLESALE_PRICE',
      message: 'Harga grosir harus bilangan bulat Rupiah lebih dari 0.',
    });
  }
  if (!isNonNegativeInteger(draft.reorderPoint)) {
    errors.push({
      field: 'reorderPoint',
      code: 'INVALID_REORDER_POINT',
      message: 'Reorder point harus bilangan bulat 0 atau lebih.',
    });
  }
  if (!isPositiveInteger(draft.targetStock)) {
    errors.push({
      field: 'targetStock',
      code: 'INVALID_TARGET_STOCK',
      message: 'Target stok harus bilangan bulat lebih dari 0.',
    });
  } else if (isNonNegativeInteger(draft.reorderPoint) && draft.targetStock < draft.reorderPoint) {
    errors.push({
      field: 'targetStock',
      code: 'TARGET_BELOW_REORDER',
      message: 'Target stok tidak boleh lebih kecil dari reorder point.',
    });
  }
  if (!state.suppliers.some((s) => s.id === draft.supplierId)) {
    errors.push({ field: 'supplierId', code: 'SUPPLIER_NOT_FOUND', message: 'Pilih supplier yang valid.' });
  }

  const seenUnits = new Set<string>([baseUnit.toLowerCase()]);
  draft.secondaryUnits.forEach((unit, index) => {
    const name = unit.unitName.trim();
    if (name.length === 0) {
      errors.push({
        field: `secondaryUnits[${index}].unitName`,
        code: 'EMPTY_UNIT_NAME',
        message: 'Nama satuan sekunder wajib diisi.',
      });
    } else if (seenUnits.has(name.toLowerCase())) {
      errors.push({
        field: `secondaryUnits[${index}].unitName`,
        code: 'DUPLICATE_UNIT_NAME',
        message: `Satuan "${name}" duplikat atau sama dengan satuan dasar.`,
      });
    } else {
      seenUnits.add(name.toLowerCase());
    }
    if (!Number.isInteger(unit.factorToBase) || unit.factorToBase <= 1) {
      errors.push({
        field: `secondaryUnits[${index}].factorToBase`,
        code: 'INVALID_UNIT_FACTOR',
        message: 'Faktor konversi harus bilangan bulat lebih dari 1.',
      });
    }
  });

  const primary = draft.primaryPurchaseUnit.trim();
  const knownUnits = [baseUnit, ...draft.secondaryUnits.map((u) => u.unitName.trim())];
  if (!knownUnits.includes(primary)) {
    errors.push({
      field: 'primaryPurchaseUnit',
      code: 'UNKNOWN_PURCHASE_UNIT',
      message: 'Satuan beli utama harus salah satu satuan produk ini.',
    });
  }

  return errors;
}

function normalizeProductDraft(draft: ProductDraft): Omit<Product, 'id'> {
  return {
    sku: draft.sku.trim(),
    name: draft.name.trim(),
    category: draft.category.trim(),
    baseUnit: draft.baseUnit.trim(),
    secondaryUnits: draft.secondaryUnits.map((u) => ({
      unitName: u.unitName.trim(),
      factorToBase: u.factorToBase,
    })),
    primaryPurchaseUnit: draft.primaryPurchaseUnit.trim(),
    retailPrice: draft.retailPrice,
    wholesalePrice: draft.wholesalePrice,
    reorderPoint: draft.reorderPoint,
    targetStock: draft.targetStock,
    supplierId: draft.supplierId,
    isActive: draft.isActive,
  };
}

export function addProduct(state: InventoryState, draft: ProductDraft): EngineResult<Product> {
  const errors = validateProductDraft(state, draft, undefined);
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const existingIds = new Set(state.products.map((p) => p.id));
  let seq = state.products.length + 1;
  while (existingIds.has(`prod-${padSeq(seq, 3)}`)) {
    seq += 1;
  }
  const product: Product = { id: `prod-${padSeq(seq, 3)}`, ...normalizeProductDraft(draft) };

  return {
    ok: true,
    nextState: { ...state, products: [...state.products, product] },
    record: product,
  };
}

export function updateProduct(
  state: InventoryState,
  productId: string,
  draft: ProductDraft,
): EngineResult<Product> {
  const existing = state.products.find((p) => p.id === productId);
  if (!existing) {
    return {
      ok: false,
      errors: [{ field: 'productId', code: 'PRODUCT_NOT_FOUND', message: 'Produk tidak ditemukan.' }],
    };
  }

  const errors = validateProductDraft(state, draft, productId);

  if (productHasHistory(state, productId)) {
    if (draft.baseUnit.trim() !== existing.baseUnit) {
      errors.push({
        field: 'baseUnit',
        code: 'BASE_UNIT_LOCKED',
        message: `Satuan dasar tidak dapat diubah dari "${existing.baseUnit}" karena SKU ${existing.sku} sudah punya riwayat batch/transaksi/ledger.`,
      });
    }
    const used = getUsedUnitNames(state, productId);
    for (const conversion of existing.secondaryUnits) {
      if (!used.has(conversion.unitName)) {
        continue;
      }
      const index = draft.secondaryUnits.findIndex((u) => u.unitName.trim() === conversion.unitName);
      if (index === -1) {
        errors.push({
          field: 'secondaryUnits',
          code: 'USED_UNIT_REMOVED',
          message: `Satuan "${conversion.unitName}" sudah dipakai di riwayat transaksi/PO sehingga tidak boleh dihapus atau diganti namanya.`,
        });
      } else if (draft.secondaryUnits[index]?.factorToBase !== conversion.factorToBase) {
        errors.push({
          field: `secondaryUnits[${index}].factorToBase`,
          code: 'USED_UNIT_FACTOR_LOCKED',
          message: `Faktor konversi "${conversion.unitName}" (1 ${conversion.unitName} = ${conversion.factorToBase} ${existing.baseUnit}) tidak dapat diubah karena sudah dipakai di riwayat.`,
        });
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const updated: Product = { id: productId, ...normalizeProductDraft(draft) };
  return {
    ok: true,
    nextState: {
      ...state,
      products: state.products.map((p) => (p.id === productId ? updated : p)),
    },
    record: updated,
  };
}

/**
 * Mengaktifkan atau menonaktifkan SKU (soft-delete aman tanpa menghapus batch/ledger).
 */
export function toggleProductActive(
  state: InventoryState,
  productId: string,
): EngineResult<Product> {
  const existing = state.products.find((p) => p.id === productId);
  if (!existing) {
    return {
      ok: false,
      errors: [{ field: 'productId', code: 'PRODUCT_NOT_FOUND', message: 'Produk tidak ditemukan.' }],
    };
  }
  const updated: Product = { ...existing, isActive: !existing.isActive };
  return {
    ok: true,
    nextState: {
      ...state,
      products: state.products.map((p) => (p.id === productId ? updated : p)),
    },
    record: updated,
  };
}

/**
 * Menambahkan supplier baru secara atomik dengan validasi kode duplikat dan lead time bulat positif.
 */
export function addSupplier(
  state: InventoryState,
  input: AddSupplierInput,
): EngineResult<Supplier> {
  const errors: ValidationError[] = [];
  const code = input.code.trim().toUpperCase();
  const name = input.name.trim();
  const contactName = input.contactName.trim();
  const phone = input.phone.trim();
  const address = input.address.trim();

  if (code.length < 2) {
    errors.push({ field: 'code', code: 'EMPTY_SUPPLIER_CODE', message: 'Kode supplier minimal 2 karakter.' });
  } else if (state.suppliers.some((s) => s.code.toLowerCase() === code.toLowerCase())) {
    errors.push({
      field: 'code',
      code: 'DUPLICATE_SUPPLIER_CODE',
      message: `Kode supplier "${code}" sudah terdaftar.`,
    });
  }

  if (name.length === 0) {
    errors.push({ field: 'name', code: 'EMPTY_SUPPLIER_NAME', message: 'Nama supplier wajib diisi.' });
  }
  if (contactName.length === 0) {
    errors.push({ field: 'contactName', code: 'EMPTY_CONTACT_NAME', message: 'Nama kontak PIC wajib diisi.' });
  }
  if (!Number.isSafeInteger(input.leadTimeDays) || input.leadTimeDays <= 0 || input.leadTimeDays > 60) {
    errors.push({
      field: 'leadTimeDays',
      code: 'INVALID_LEAD_TIME',
      message: 'Lead time pengiriman harus bilangan bulat 1–60 hari.',
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const nextSeq = state.suppliers.length + 1;
  const created: Supplier = {
    id: `sup-custom-${padSeq(nextSeq, 3)}`,
    code,
    name,
    contactName,
    phone: phone || '-',
    address: address || '-',
    leadTimeDays: input.leadTimeDays,
    isDemoData: true,
  };

  return {
    ok: true,
    nextState: {
      ...state,
      suppliers: [...state.suppliers, created],
    },
    record: created,
  };
}
