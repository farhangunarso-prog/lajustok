export const SCHEMA_VERSION = 1 as const;

export type BatchStatus = 'ACTIVE' | 'DEPLETED' | 'QUARANTINED' | 'WRITTEN_OFF';

export type PriceTier = 'RETAIL' | 'WHOLESALE';

export type PaymentMethod = 'TUNAI' | 'QRIS' | 'TRANSFER';

export type ReturnCondition = 'SELLABLE' | 'DAMAGED';

export type PurchaseOrderStatus = 'DRAFT' | 'RECEIVED';

export type LedgerType =
  | 'PO_MASUK'
  | 'JUAL_KELUAR'
  | 'RETUR_MASUK'
  | 'RETUR_RUSAK'
  | 'OPNAME_KOREKSI'
  | 'WRITE_OFF';

export type ActorRoleLabel = 'Pemilik' | 'Kasir' | 'Gudang';

export interface Supplier {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly contactName: string;
  readonly phone: string;
  readonly address: string;
  readonly leadTimeDays: number;
  readonly isDemoData: true;
}

export interface AddSupplierInput {
  readonly code: string;
  readonly name: string;
  readonly contactName: string;
  readonly phone: string;
  readonly address: string;
  readonly leadTimeDays: number;
}

export interface UnitConversion {
  readonly unitName: string;
  /** Bilangan bulat positif: berapa satuan dasar dalam 1 satuan ini (mis. 1 Dus = 12 Pcs). */
  readonly factorToBase: number;
}

/**
 * Single Source of Truth:
 * Product TIDAK menyimpan `stock` terpisah.
 * Total stok layak jual selalu dihitung dinamis dari batch aktif yang belum kedaluwarsa.
 */
export interface Product {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly category: string;
  readonly baseUnit: string;
  readonly secondaryUnits: readonly UnitConversion[];
  readonly primaryPurchaseUnit: string;
  /** Harga eceran per 1 baseUnit dalam bilangan bulat Rupiah. */
  readonly retailPrice: number;
  /** Harga grosir per 1 baseUnit dalam bilangan bulat Rupiah. */
  readonly wholesalePrice: number;
  /** Ambang batas stok minimum dalam satuan dasar (integer). */
  readonly reorderPoint: number;
  /** Target stok ideal dalam satuan dasar untuk perhitungan saran PO. */
  readonly targetStock: number;
  readonly supplierId: string;
  readonly isActive: boolean;
}

/** Data produk tanpa `id` — dipakai oleh `addProduct` / `updateProduct`. */
export type ProductDraft = Omit<Product, 'id'>;

export interface Batch {
  readonly id: string;
  readonly productId: string;
  readonly batchCode: string;
  /** Format tanggal lokal ISO `YYYY-MM-DD`. */
  readonly expiryDate: string;
  /** Format tanggal/waktu ISO `YYYY-MM-DD` atau ISO-8601. */
  readonly receivedAt: string;
  /** Harga pokok (HPP) per 1 baseUnit dalam bilangan bulat Rupiah. */
  readonly unitCost: number;
  readonly initialBaseQty: number;
  readonly remainingBaseQty: number;
  readonly status: BatchStatus;
  readonly poId?: string;
  readonly notes?: string;
}

export interface CartLine {
  readonly lineId: string;
  readonly productId: string;
  readonly unitName: string;
  /** Kuantitas dalam `unitName` (bilangan bulat > 0). */
  readonly qty: number;
  readonly priceTier: PriceTier;
  /** Diskon baris dalam bilangan bulat Rupiah (>= 0). */
  readonly discountAmount?: number;
}

export interface BatchAllocation {
  readonly batchId: string;
  readonly batchCode: string;
  readonly expiryDate: string;
  readonly allocatedBaseQty: number;
  readonly unitCost: number;
  readonly subtotalCost: number;
}

export interface TransactionItem {
  readonly lineId: string;
  readonly productId: string;
  readonly sku: string;
  readonly productName: string;
  readonly unitName: string;
  readonly unitFactor: number;
  readonly inputQty: number;
  readonly baseQty: number;
  readonly priceTier: PriceTier;
  readonly unitPriceBase: number;
  readonly lineRevenue: number;
  readonly lineDiscount: number;
  readonly allocations: readonly BatchAllocation[];
  readonly lineCogs: number;
}

export interface Transaction {
  readonly id: string;
  readonly invoiceNumber: string;
  readonly createdAt: string;
  readonly businessDate: string;
  readonly customerName: string;
  readonly paymentMethod: PaymentMethod;
  readonly items: readonly TransactionItem[];
  readonly subtotalRevenue: number;
  readonly totalDiscount: number;
  readonly totalRevenue: number;
  readonly cashReceived?: number;
  readonly totalCogs: number;
  readonly grossProfit: number;
  readonly actorRole?: ActorRoleLabel;
  readonly actorName?: string;
  readonly notes?: string;
}

export interface ReturnRecord {
  readonly id: string;
  readonly returnNumber: string;
  readonly transactionId: string;
  readonly invoiceNumber: string;
  readonly lineId: string;
  readonly productId: string;
  readonly createdAt: string;
  readonly businessDate: string;
  readonly baseQty: number;
  readonly condition: ReturnCondition;
  readonly reason: string;
  readonly restoredAllocations: readonly BatchAllocation[];
  readonly refundAmount: number;
  readonly cogsReversed: number;
}

export interface PurchaseOrderItem {
  readonly productId: string;
  readonly sku: string;
  readonly productName: string;
  readonly unitName: string;
  readonly unitFactor: number;
  readonly orderQty: number;
  readonly baseQty: number;
  readonly unitCostBase: number;
  readonly batchCode: string;
  readonly expiryDate: string;
}

export interface PurchaseOrder {
  readonly id: string;
  readonly poNumber: string;
  readonly supplierId: string;
  readonly createdAt: string;
  readonly businessDate: string;
  readonly status: PurchaseOrderStatus;
  readonly items: readonly PurchaseOrderItem[];
  readonly totalCost: number;
  readonly notes?: string;
}

export interface OpnameRecord {
  readonly id: string;
  readonly opnameNumber: string;
  readonly createdAt: string;
  readonly businessDate: string;
  readonly productId: string;
  readonly batchId: string;
  readonly batchCode: string;
  readonly systemBaseQty: number;
  readonly physicalBaseQty: number;
  readonly diffBaseQty: number;
  readonly reason: string;
}

export interface WriteOffRecord {
  readonly id: string;
  readonly writeOffNumber: string;
  readonly createdAt: string;
  readonly businessDate: string;
  readonly productId: string;
  readonly batchId: string;
  readonly batchCode: string;
  readonly writtenOffBaseQty: number;
  readonly unitCostBase: number;
  readonly lossValue: number;
  readonly reason: string;
}

export interface LedgerEntry {
  readonly id: string;
  readonly timestamp: string;
  readonly businessDate: string;
  readonly type: LedgerType;
  readonly productId: string;
  readonly batchId: string;
  readonly batchCode: string;
  /** Positif = tambah stok layak jual, Negatif = kurang, 0 = pencatatan retur rusak / opname nol. */
  readonly qtyDeltaBase: number;
  readonly balanceAfterBatchBase: number;
  readonly unitCostBase: number;
  readonly referenceId: string;
  readonly referenceCode: string;
  readonly note: string;
  readonly actorRole?: ActorRoleLabel;
  readonly actorName?: string;
}

export interface InventoryState {
  readonly schemaVersion: typeof SCHEMA_VERSION;
  readonly referenceDate: string;
  readonly suppliers: readonly Supplier[];
  readonly products: readonly Product[];
  readonly batches: readonly Batch[];
  readonly transactions: readonly Transaction[];
  readonly returns: readonly ReturnRecord[];
  readonly purchaseOrders: readonly PurchaseOrder[];
  readonly opnames: readonly OpnameRecord[];
  readonly writeOffs: readonly WriteOffRecord[];
  readonly ledger: readonly LedgerEntry[];
}

export interface ValidationError {
  readonly field: string;
  readonly code: string;
  readonly message: string;
}

export type EngineResult<T> =
  | {
      readonly ok: true;
      readonly nextState: InventoryState;
      readonly record: T;
    }
  | {
      readonly ok: false;
      readonly errors: readonly ValidationError[];
    };

export interface ReceivePOInput {
  readonly supplierId: string;
  readonly productId: string;
  readonly unitName: string;
  readonly qty: number;
  readonly unitCostBase: number;
  readonly batchCode: string;
  readonly expiryDate: string;
  readonly notes?: string;
  readonly businessDate?: string;
  readonly timestamp?: string;
  readonly actorRole?: ActorRoleLabel;
  readonly actorName?: string;
}

export interface CheckoutCartInput {
  readonly lines: readonly CartLine[];
  readonly customerName: string;
  readonly paymentMethod: PaymentMethod;
  /** Diskon tambahan tingkat transaksi dalam bilangan bulat Rupiah (>= 0). */
  readonly transactionDiscount?: number;
  readonly cashReceived?: number;
  readonly notes?: string;
  readonly businessDate?: string;
  readonly timestamp?: string;
  readonly actorRole?: ActorRoleLabel;
  readonly actorName?: string;
}

export interface ProcessReturnInput {
  readonly transactionId: string;
  readonly lineId: string;
  readonly returnBaseQty: number;
  readonly condition: ReturnCondition;
  readonly reason: string;
  readonly businessDate?: string;
  readonly timestamp?: string;
  readonly actorRole?: ActorRoleLabel;
  readonly actorName?: string;
}

export interface ReconcileOpnameInput {
  readonly batchId: string;
  readonly physicalBaseQty: number;
  readonly reason: string;
  readonly businessDate?: string;
  readonly timestamp?: string;
  readonly actorRole?: ActorRoleLabel;
  readonly actorName?: string;
}

export interface ReconcileOpnameBatchItem {
  readonly batchId: string;
  readonly physicalBaseQty: number;
  readonly reason: string;
}

export interface ReconcileOpnameBatchInput {
  readonly items: readonly ReconcileOpnameBatchItem[];
  readonly businessDate?: string;
  readonly timestamp?: string;
  readonly actorRole?: ActorRoleLabel;
  readonly actorName?: string;
}

export interface WriteOffBatchInput {
  readonly batchId: string;
  readonly reason: string;
  readonly businessDate?: string;
  readonly timestamp?: string;
  readonly actorRole?: ActorRoleLabel;
  readonly actorName?: string;
}

export interface ProductMetrics {
  readonly productId: string;
  readonly availableStock: number;
  readonly quarantinedStock: number;
  readonly expiringSoonStock: number;
  readonly atRiskValue: number;
  readonly soldBaseQty30d: number;
  readonly avgDailyOut: number;
  /** `null` jika `avgDailyOut === 0` (mencegah Infinity / NaN). */
  readonly daysOfInventory: number | null;
  readonly isBelowReorderPoint: boolean;
}

export interface SuggestedOrderItem {
  readonly productId: string;
  readonly sku: string;
  readonly productName: string;
  readonly availableStock: number;
  readonly reorderPoint: number;
  readonly targetStock: number;
  readonly deficitBaseQty: number;
  readonly purchaseUnitName: string;
  readonly purchaseUnitFactor: number;
  readonly suggestedOrderQty: number;
  readonly suggestedBaseQty: number;
  readonly estimatedUnitCostBase: number;
  readonly estimatedSubtotal: number;
}

export interface SuggestedOrderGroup {
  readonly supplierId: string;
  readonly supplierName: string;
  readonly leadTimeDays: number;
  readonly items: readonly SuggestedOrderItem[];
  readonly totalEstimatedCost: number;
}

export interface DashboardMetrics {
  readonly totalRevenue: number;
  readonly cashReceived?: number;
  readonly totalCogs: number;
  readonly grossProfit: number;
  readonly totalAvailableUnits: number;
  /** Nilai persediaan layak jual (basis HPP batch ACTIVE & belum kedaluwarsa). */
  readonly totalInventoryValue: number;
  readonly atRiskValue: number;
  readonly expiringSoonBatchCount: number;
  readonly expiredBatchCount: number;
  readonly lowStockProductCount: number;
  readonly byProduct: ReadonlyMap<string, ProductMetrics>;
  readonly suggestedOrdersBySupplier: readonly SuggestedOrderGroup[];
}
