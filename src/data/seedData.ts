import {
  SCHEMA_VERSION,
  type Batch,
  type InventoryState,
  type Product,
  type Supplier,
} from '../types/inventory.ts';
import { addDaysIso, toLocalIsoDate } from '../utils/format.ts';
import { withDeterministicIds } from '../utils/engine/shared.ts';
import { checkoutCart, receivePO } from '../utils/inventoryEngine.ts';

export const DEMO_SUPPLIERS: readonly Supplier[] = [
  {
    id: 'sup-kopi',
    code: 'SUP-01',
    name: 'PT Nusantara Roastery Sejahtera',
    contactName: 'Budi Santoso (Demo)',
    phone: '0812-0000-1001 (Demo)',
    address: 'Jl. Industri Kopi No. 14, Bandung (Alamat Demo)',
    leadTimeDays: 3,
    isDemoData: true,
  },
  {
    id: 'sup-dairy',
    code: 'SUP-02',
    name: 'CV Prima Dairy Sentosa',
    contactName: 'Rina Marlina (Demo)',
    phone: '0813-0000-2002 (Demo)',
    address: 'Jl. Raya Coldchain Kav. 8, Bekasi (Alamat Demo)',
    leadTimeDays: 2,
    isDemoData: true,
  },
  {
    id: 'sup-sirup',
    code: 'SUP-03',
    name: 'PT Aroma Rasa Boga',
    contactName: 'Hendra Wijaya (Demo)',
    phone: '0815-0000-3003 (Demo)',
    address: 'Kawasan Pergudangan Sentra Blok C2, Tangerang (Alamat Demo)',
    leadTimeDays: 4,
    isDemoData: true,
  },
  {
    id: 'sup-baking',
    code: 'SUP-04',
    name: 'CV Mitra Tepung & Kemasan',
    contactName: 'Siti Rahayu (Demo)',
    phone: '0817-0000-4004 (Demo)',
    address: 'Jl. Gudang Pangan No. 27, Surabaya (Alamat Demo)',
    leadTimeDays: 3,
    isDemoData: true,
  },
];

export const DEMO_PRODUCTS: readonly Product[] = [
  {
    id: 'prod-kop-001',
    sku: 'KOP-ARB-1K',
    name: 'Kopi Arabika Gayo House Blend 1 Kg',
    category: 'Kopi & Teh',
    baseUnit: 'Pcs',
    secondaryUnits: [{ unitName: 'Dus', factorToBase: 12 }],
    primaryPurchaseUnit: 'Dus',
    retailPrice: 135_000,
    wholesalePrice: 125_000,
    reorderPoint: 18,
    targetStock: 48,
    supplierId: 'sup-kopi',
    isActive: true,
  },
  {
    id: 'prod-kop-002',
    sku: 'KOP-ROB-1K',
    name: 'Kopi Robusta Lampung Espresso 1 Kg',
    category: 'Kopi & Teh',
    baseUnit: 'Pcs',
    secondaryUnits: [{ unitName: 'Dus', factorToBase: 12 }],
    primaryPurchaseUnit: 'Dus',
    retailPrice: 92_000,
    wholesalePrice: 85_000,
    reorderPoint: 12,
    targetStock: 36,
    supplierId: 'sup-kopi',
    isActive: true,
  },
  {
    id: 'prod-kop-003',
    sku: 'TEH-MTC-500',
    name: 'Bubuk Matcha Ceremonial Uji 500 g',
    category: 'Kopi & Teh',
    baseUnit: 'Pack',
    secondaryUnits: [{ unitName: 'Box', factorToBase: 10 }],
    primaryPurchaseUnit: 'Box',
    retailPrice: 165_000,
    wholesalePrice: 152_000,
    reorderPoint: 10,
    targetStock: 30,
    supplierId: 'sup-kopi',
    isActive: true,
  },
  {
    id: 'prod-sus-001',
    sku: 'SUS-UHT-1L',
    name: 'Susu UHT Full Cream Barista 1 L',
    category: 'Susu & Dairy',
    baseUnit: 'Pcs',
    secondaryUnits: [{ unitName: 'Dus', factorToBase: 12 }],
    primaryPurchaseUnit: 'Dus',
    retailPrice: 21_500,
    wholesalePrice: 19_500,
    reorderPoint: 24,
    targetStock: 72,
    supplierId: 'sup-dairy',
    isActive: true,
  },
  {
    id: 'prod-sus-002',
    sku: 'SUS-OAT-1L',
    name: 'Susu Oat Barista Blend 1 L',
    category: 'Susu & Dairy',
    baseUnit: 'Pcs',
    secondaryUnits: [{ unitName: 'Dus', factorToBase: 6 }],
    primaryPurchaseUnit: 'Dus',
    retailPrice: 44_000,
    wholesalePrice: 40_000,
    reorderPoint: 12,
    targetStock: 36,
    supplierId: 'sup-dairy',
    isActive: true,
  },
  {
    id: 'prod-crm-001',
    sku: 'CRM-WHP-1L',
    name: 'Whipping Cream Dairy 1 L',
    category: 'Susu & Dairy',
    baseUnit: 'Pcs',
    secondaryUnits: [{ unitName: 'Dus', factorToBase: 12 }],
    primaryPurchaseUnit: 'Dus',
    retailPrice: 68_000,
    wholesalePrice: 63_000,
    reorderPoint: 12,
    targetStock: 36,
    supplierId: 'sup-dairy',
    isActive: true,
  },
  {
    id: 'prod-syr-001',
    sku: 'SYR-HZL-750',
    name: 'Sirup Hazelnut Kafe 750 ml',
    category: 'Sirup & Topping',
    baseUnit: 'Botol',
    secondaryUnits: [{ unitName: 'Dus', factorToBase: 6 }],
    primaryPurchaseUnit: 'Dus',
    retailPrice: 118_000,
    wholesalePrice: 108_000,
    reorderPoint: 12,
    targetStock: 30,
    supplierId: 'sup-sirup',
    isActive: true,
  },
  {
    id: 'prod-syr-002',
    sku: 'SYR-CRM-750',
    name: 'Sirup Salted Caramel 750 ml',
    category: 'Sirup & Topping',
    baseUnit: 'Botol',
    secondaryUnits: [{ unitName: 'Dus', factorToBase: 6 }],
    primaryPurchaseUnit: 'Dus',
    retailPrice: 118_000,
    wholesalePrice: 108_000,
    reorderPoint: 10,
    targetStock: 24,
    supplierId: 'sup-sirup',
    isActive: true,
  },
  {
    id: 'prod-syr-003',
    sku: 'SAU-GUL-1L',
    name: 'Gula Aren Cair Organik 1 L',
    category: 'Sirup & Topping',
    baseUnit: 'Botol',
    secondaryUnits: [{ unitName: 'Dus', factorToBase: 12 }],
    primaryPurchaseUnit: 'Dus',
    retailPrice: 36_000,
    wholesalePrice: 32_000,
    reorderPoint: 18,
    targetStock: 48,
    supplierId: 'sup-sirup',
    isActive: true,
  },
  {
    id: 'prod-tep-001',
    sku: 'TEP-PRG-1K',
    name: 'Tepung Terigu Protein Tinggi 1 Kg',
    category: 'Tepung & Baking',
    baseUnit: 'Kg',
    secondaryUnits: [{ unitName: 'Karung', factorToBase: 25 }],
    primaryPurchaseUnit: 'Karung',
    retailPrice: 16_500,
    wholesalePrice: 14_800,
    reorderPoint: 20,
    targetStock: 75,
    supplierId: 'sup-baking',
    isActive: true,
  },
  {
    id: 'prod-cok-001',
    sku: 'COK-DRK-1K',
    name: 'Cokelat Couverture Dark 58% 1 Kg',
    category: 'Cokelat & Lemak',
    baseUnit: 'Pack',
    secondaryUnits: [{ unitName: 'Box', factorToBase: 10 }],
    primaryPurchaseUnit: 'Box',
    retailPrice: 148_000,
    wholesalePrice: 138_000,
    reorderPoint: 10,
    targetStock: 30,
    supplierId: 'sup-sirup',
    isActive: true,
  },
  {
    id: 'prod-cok-002',
    sku: 'BTR-UNS-2K',
    name: 'Mentega Tawar (Unsalted Butter) 2 Kg',
    category: 'Cokelat & Lemak',
    baseUnit: 'Pcs',
    secondaryUnits: [{ unitName: 'Dus', factorToBase: 10 }],
    primaryPurchaseUnit: 'Dus',
    retailPrice: 245_000,
    wholesalePrice: 230_000,
    reorderPoint: 8,
    targetStock: 20,
    supplierId: 'sup-dairy',
    isActive: true,
  },
  {
    id: 'prod-kms-001',
    sku: 'KMS-CUP-14Z',
    name: 'Gelas Cup PET 14 oz + Lid (Pack 50)',
    category: 'Kemasan',
    baseUnit: 'Pack',
    secondaryUnits: [{ unitName: 'Dus', factorToBase: 20 }],
    primaryPurchaseUnit: 'Dus',
    retailPrice: 38_000,
    wholesalePrice: 34_000,
    reorderPoint: 20,
    targetStock: 60,
    supplierId: 'sup-baking',
    isActive: true,
  },
  {
    id: 'prod-kms-002',
    sku: 'KMS-STR-8M',
    name: 'Sedotan Kertas Kraft 8 mm (Pack 100)',
    category: 'Kemasan',
    baseUnit: 'Pack',
    secondaryUnits: [{ unitName: 'Dus', factorToBase: 24 }],
    primaryPurchaseUnit: 'Dus',
    retailPrice: 24_000,
    wholesalePrice: 21_000,
    reorderPoint: 12,
    targetStock: 36,
    supplierId: 'sup-baking',
    isActive: true,
  },
];

interface SeedBatchSpec {
  readonly supplierId: string;
  readonly productId: string;
  readonly unitName: string;
  readonly qty: number;
  readonly unitCostBase: number;
  readonly batchCode: string;
  readonly receivedOffsetDays: number;
  readonly expiryOffsetDays: number;
  readonly notes?: string;
}

/**
 * Membangun state demo deterministik relatif terhadap `referenceDate`.
 * Seluruh stok awal dan transaksi 30 hari dijalankan melalui `inventoryEngine`
 * sehingga saldo batch 100% konsisten dengan immutable stock ledger.
 */
export function createSeedState(referenceDate: string = toLocalIsoDate()): InventoryState {
  return withDeterministicIds(() => {
  let state: InventoryState = {
    schemaVersion: SCHEMA_VERSION,
    referenceDate,
    suppliers: DEMO_SUPPLIERS,
    products: DEMO_PRODUCTS,
    batches: [],
    transactions: [],
    returns: [],
    purchaseOrders: [],
    opnames: [],
    writeOffs: [],
    ledger: [],
  };

  const initialBatches: readonly SeedBatchSpec[] = [
    // Showcase 1: Kopi Arabika Gayo siap split-batch FEFO (Batch A sisa 8 Pcs exp +18d, Batch B sisa 24 Pcs exp +90d)
    {
      supplierId: 'sup-kopi',
      productId: 'prod-kop-001',
      unitName: 'Pcs',
      qty: 20,
      unitCostBase: 92_000,
      batchCode: 'KOP-A01',
      receivedOffsetDays: -42,
      expiryOffsetDays: 18,
      notes: 'Batch awal roast batch Q4',
    },
    {
      supplierId: 'sup-kopi',
      productId: 'prod-kop-001',
      unitName: 'Dus',
      qty: 2,
      unitCostBase: 98_000,
      batchCode: 'KOP-B02',
      receivedOffsetDays: -12,
      expiryOffsetDays: 90,
      notes: 'Batch baru harga biji naik',
    },
    // Kopi Robusta
    {
      supplierId: 'sup-kopi',
      productId: 'prod-kop-002',
      unitName: 'Dus',
      qty: 3,
      unitCostBase: 64_000,
      batchCode: 'ROB-A01',
      receivedOffsetDays: -30,
      expiryOffsetDays: 120,
    },
    // Matcha
    {
      supplierId: 'sup-kopi',
      productId: 'prod-kop-003',
      unitName: 'Box',
      qty: 2,
      unitCostBase: 118_000,
      batchCode: 'MTC-A01',
      receivedOffsetDays: -28,
      expiryOffsetDays: 110,
    },
    // Susu UHT (Batch A expiring soon +12d, Batch B +75d)
    {
      supplierId: 'sup-dairy',
      productId: 'prod-sus-001',
      unitName: 'Dus',
      qty: 3,
      unitCostBase: 16_500,
      batchCode: 'UHT-A01',
      receivedOffsetDays: -35,
      expiryOffsetDays: 12,
    },
    {
      supplierId: 'sup-dairy',
      productId: 'prod-sus-001',
      unitName: 'Dus',
      qty: 3,
      unitCostBase: 17_200,
      batchCode: 'UHT-B02',
      receivedOffsetDays: -10,
      expiryOffsetDays: 75,
    },
    // Susu Oat
    {
      supplierId: 'sup-dairy',
      productId: 'prod-sus-002',
      unitName: 'Dus',
      qty: 5,
      unitCostBase: 31_000,
      batchCode: 'OAT-A01',
      receivedOffsetDays: -25,
      expiryOffsetDays: 85,
    },
    // Showcase 2 & 3: Whipping Cream — 1 batch SUDAH KEDALUWARSA (-4d, karantina) + 1 batch hampir exp (+9d) & di bawah ROP
    {
      supplierId: 'sup-dairy',
      productId: 'prod-crm-001',
      unitName: 'Pcs',
      qty: 5,
      unitCostBase: 52_000,
      batchCode: 'CRM-EXP01',
      receivedOffsetDays: -60,
      expiryOffsetDays: -4,
      notes: 'Batch lama melewati batas kedaluwarsa — perlu karantina/write-off',
    },
    {
      supplierId: 'sup-dairy',
      productId: 'prod-crm-001',
      unitName: 'Dus',
      qty: 1,
      unitCostBase: 54_000,
      batchCode: 'CRM-A02',
      receivedOffsetDays: -20,
      expiryOffsetDays: 9,
    },
    // Showcase 4: Sirup Hazelnut di bawah reorderPoint (< 12 Botol)
    {
      supplierId: 'sup-sirup',
      productId: 'prod-syr-001',
      unitName: 'Dus',
      qty: 2,
      unitCostBase: 82_000,
      batchCode: 'HZL-A01',
      receivedOffsetDays: -32,
      expiryOffsetDays: 140,
    },
    // Sirup Caramel
    {
      supplierId: 'sup-sirup',
      productId: 'prod-syr-002',
      unitName: 'Dus',
      qty: 3,
      unitCostBase: 82_000,
      batchCode: 'CRM-SYR01',
      receivedOffsetDays: -26,
      expiryOffsetDays: 150,
    },
    // Gula Aren Cair (expiring soon +24d)
    {
      supplierId: 'sup-sirup',
      productId: 'prod-syr-003',
      unitName: 'Dus',
      qty: 4,
      unitCostBase: 24_000,
      batchCode: 'ARN-A01',
      receivedOffsetDays: -24,
      expiryOffsetDays: 24,
    },
    // Showcase 5: Tepung Terigu di bawah reorderPoint (< 20 Kg)
    {
      supplierId: 'sup-baking',
      productId: 'prod-tep-001',
      unitName: 'Karung',
      qty: 1,
      unitCostBase: 11_800,
      batchCode: 'TEP-A01',
      receivedOffsetDays: -34,
      expiryOffsetDays: 95,
    },
    // Cokelat Couverture
    {
      supplierId: 'sup-sirup',
      productId: 'prod-cok-001',
      unitName: 'Box',
      qty: 2,
      unitCostBase: 108_000,
      batchCode: 'COK-A01',
      receivedOffsetDays: -22,
      expiryOffsetDays: 160,
    },
    // Mentega Tawar
    {
      supplierId: 'sup-dairy',
      productId: 'prod-cok-002',
      unitName: 'Dus',
      qty: 2,
      unitCostBase: 192_000,
      batchCode: 'BTR-A01',
      receivedOffsetDays: -18,
      expiryOffsetDays: 65,
    },
    // Gelas Cup PET
    {
      supplierId: 'sup-baking',
      productId: 'prod-kms-001',
      unitName: 'Dus',
      qty: 3,
      unitCostBase: 26_000,
      batchCode: 'CUP-A01',
      receivedOffsetDays: -30,
      expiryOffsetDays: 365,
    },
    // Sedotan Kertas (0 penjualan dalam 30 hari → menguji daysOfInventory === null)
    {
      supplierId: 'sup-baking',
      productId: 'prod-kms-002',
      unitName: 'Dus',
      qty: 1,
      unitCostBase: 16_000,
      batchCode: 'STR-A01',
      receivedOffsetDays: -28,
      expiryOffsetDays: 365,
    },
  ];

  // Terima seluruh PO awal pada tanggal historis penerimaan
  for (const spec of initialBatches) {
    const receivedDate = addDaysIso(referenceDate, spec.receivedOffsetDays);
    const expiryDate = addDaysIso(referenceDate, spec.expiryOffsetDays);
    const res = receivePO(state, {
      supplierId: spec.supplierId,
      productId: spec.productId,
      unitName: spec.unitName,
      qty: spec.qty,
      unitCostBase: spec.unitCostBase,
      batchCode: spec.batchCode,
      expiryDate,
      businessDate: receivedDate,
      timestamp: `${receivedDate}T08:30:00+07:00`,
      ...(spec.notes ? { notes: spec.notes } : {}),
    });
    if (!res.ok) {
      throw new Error(`Gagal inisialisasi seed batch ${spec.batchCode}: ${res.errors[0]?.message ?? 'unknown'}`);
    }
    state = res.nextState;
  }

  // Tandai batch yang sudah kedaluwarsa pada `referenceDate` dengan status QUARANTINED
  const reconciledBatches: Batch[] = state.batches.map((batch) =>
    batch.expiryDate < referenceDate && batch.remainingBaseQty > 0
      ? { ...batch, status: 'QUARANTINED' }
      : batch,
  );
  state = { ...state, batches: reconciledBatches };

  // Riwayat transaksi 30 hari terakhir (dieksekusi lewat checkoutCart agar ledger & HPP akurat)
  const historicalSales: readonly {
    readonly offsetDays: number;
    readonly customerName: string;
    readonly paymentMethod: 'TUNAI' | 'QRIS' | 'TRANSFER';
    readonly lines: readonly {
      readonly productId: string;
      readonly unitName: string;
      readonly qty: number;
      readonly priceTier: 'RETAIL' | 'WHOLESALE';
    }[];
  }[] = [
    {
      offsetDays: -27,
      customerName: 'Kopi Senja Kemang',
      paymentMethod: 'TRANSFER',
      lines: [
        { productId: 'prod-kop-001', unitName: 'Pcs', qty: 6, priceTier: 'WHOLESALE' },
        { productId: 'prod-sus-001', unitName: 'Dus', qty: 1, priceTier: 'WHOLESALE' },
        { productId: 'prod-syr-003', unitName: 'Botol', qty: 8, priceTier: 'WHOLESALE' },
      ],
    },
    {
      offsetDays: -23,
      customerName: 'Toko Kue Melati',
      paymentMethod: 'TRANSFER',
      lines: [
        { productId: 'prod-tep-001', unitName: 'Kg', qty: 10, priceTier: 'WHOLESALE' },
        { productId: 'prod-cok-001', unitName: 'Pack', qty: 4, priceTier: 'WHOLESALE' },
        { productId: 'prod-cok-002', unitName: 'Pcs', qty: 4, priceTier: 'WHOLESALE' },
      ],
    },
    {
      offsetDays: -19,
      customerName: 'Kedai Ruang Teduh',
      paymentMethod: 'QRIS',
      lines: [
        { productId: 'prod-kop-002', unitName: 'Pcs', qty: 8, priceTier: 'WHOLESALE' },
        { productId: 'prod-sus-002', unitName: 'Dus', qty: 1, priceTier: 'WHOLESALE' },
        { productId: 'prod-syr-001', unitName: 'Botol', qty: 4, priceTier: 'RETAIL' },
      ],
    },
    {
      offsetDays: -15,
      customerName: 'Pastry Atelier Bandung',
      paymentMethod: 'TRANSFER',
      lines: [
        { productId: 'prod-crm-001', unitName: 'Pcs', qty: 6, priceTier: 'WHOLESALE' },
        { productId: 'prod-tep-001', unitName: 'Kg', qty: 7, priceTier: 'RETAIL' },
        { productId: 'prod-kop-003', unitName: 'Pack', qty: 3, priceTier: 'WHOLESALE' },
      ],
    },
    {
      offsetDays: -11,
      customerName: 'Kopi Sudut Kota',
      paymentMethod: 'TUNAI',
      lines: [
        { productId: 'prod-kop-001', unitName: 'Pcs', qty: 6, priceTier: 'RETAIL' },
        { productId: 'prod-sus-001', unitName: 'Pcs', qty: 10, priceTier: 'RETAIL' },
        { productId: 'prod-kms-001', unitName: 'Pack', qty: 12, priceTier: 'WHOLESALE' },
      ],
    },
    {
      offsetDays: -8,
      customerName: 'Kafe Langit Biru',
      paymentMethod: 'QRIS',
      lines: [
        { productId: 'prod-syr-001', unitName: 'Botol', qty: 3, priceTier: 'RETAIL' },
        { productId: 'prod-syr-002', unitName: 'Botol', qty: 4, priceTier: 'RETAIL' },
        { productId: 'prod-syr-003', unitName: 'Botol', qty: 6, priceTier: 'WHOLESALE' },
      ],
    },
    {
      offsetDays: -4,
      customerName: 'Bakery Harum Manis',
      paymentMethod: 'TRANSFER',
      lines: [
        { productId: 'prod-cok-001', unitName: 'Pack', qty: 3, priceTier: 'WHOLESALE' },
        { productId: 'prod-cok-002', unitName: 'Pcs', qty: 3, priceTier: 'WHOLESALE' },
        { productId: 'prod-kms-001', unitName: 'Pack', qty: 10, priceTier: 'WHOLESALE' },
      ],
    },
    {
      offsetDays: -1,
      customerName: 'Kopi Pagi Nusantara',
      paymentMethod: 'QRIS',
      lines: [
        { productId: 'prod-kop-002', unitName: 'Pcs', qty: 5, priceTier: 'RETAIL' },
        { productId: 'prod-sus-002', unitName: 'Pcs', qty: 4, priceTier: 'RETAIL' },
        { productId: 'prod-kop-003', unitName: 'Pack', qty: 2, priceTier: 'RETAIL' },
      ],
    },
  ];

  for (let i = 0; i < historicalSales.length; i += 1) {
    const sale = historicalSales[i];
    if (!sale) {
      continue;
    }
    const saleDate = addDaysIso(referenceDate, sale.offsetDays);
    const res = checkoutCart(state, {
      customerName: sale.customerName,
      paymentMethod: sale.paymentMethod,
      businessDate: saleDate,
      timestamp: `${saleDate}T14:${String(10 + i * 5).padStart(2, '0')}:00+07:00`,
      lines: sale.lines.map((line, idx) => ({
        lineId: `seed-line-${i + 1}-${idx + 1}`,
        productId: line.productId,
        unitName: line.unitName,
        qty: line.qty,
        priceTier: line.priceTier,
      })),
    });
    if (!res.ok) {
      throw new Error(
        `Gagal inisialisasi transaksi historis ke-${i + 1}: ${res.errors[0]?.message ?? 'unknown'}`,
      );
    }
    state = res.nextState;
  }

  return state;
  });
}

/** SKU unggulan untuk demo split-batch FEFO (Batch A sisa 8 Pcs, Batch B sisa 24 Pcs). */
export const DEMO_SPLIT_BATCH_PRODUCT_ID = 'prod-kop-001';
