import { Suspense, lazy, useMemo, useState } from 'react';
import { Building2, FileSpreadsheet, PackagePlus, Phone, Truck } from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useNav } from '../../state/NavContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import type { PurchaseOrder } from '../../types/inventory.ts';
import { formatDateID, formatDualUnit, formatInteger, formatRupiah, normalizeToIsoDate } from '../../utils/format.ts';
import { receivePO } from '../../utils/inventoryEngine.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { IntegerField, SelectField, TextField, TextAreaField } from '../ui/Fields.tsx';
import { ResponsiveTable } from '../ui/ResponsiveTable.tsx';
import type { Column } from '../ui/ResponsiveTable.tsx';
import { useToast } from '../ui/Toast.tsx';

const DraftPOModal = lazy(() =>
  import('./DraftPOModal.tsx').then((m) => ({ default: m.DraftPOModal })),
);
const AddSupplierModal = lazy(() =>
  import('./AddSupplierModal.tsx').then((m) => ({ default: m.AddSupplierModal })),
);

interface FormState {
  supplierId: string;
  productId: string;
  unitName: string;
  qty: string;
  unitCost: string;
  batchCode: string;
  expiryDate: string;
  notes: string;
}

const ERROR_FIELD_MAP: Record<keyof FormState, string> = {
  supplierId: 'supplierId',
  productId: 'productId',
  unitName: 'unitName',
  qty: 'qty',
  unitCost: 'unitCostBase',
  batchCode: 'batchCode',
  expiryDate: 'expiryDate',
  notes: 'notes',
};

function parseIntegerInput(raw: string): number {
  const trimmed = raw.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

export function StockIn() {
  const { state, metrics, productById, supplierById, run } = useInventory();
  const { params } = useNav();
  const { permissions } = useRole();
  const { notify } = useToast();
  const [draftPoOpen, setDraftPoOpen] = useState(false);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);

  const [form, setForm] = useState<FormState>(() => {
    const prefill = params.prefillPo;
    if (prefill) {
      return {
        supplierId: prefill.supplierId,
        productId: prefill.productId,
        unitName: prefill.unitName,
        qty: String(prefill.qty),
        unitCost: String(prefill.unitCostBase),
        batchCode: '',
        expiryDate: '',
        notes: 'Diisi dari Draf PO otomatis',
      };
    }
    return {
      supplierId: state.suppliers[0]?.id ?? '',
      productId: '',
      unitName: '',
      qty: '',
      unitCost: '',
      batchCode: '',
      expiryDate: '',
      notes: '',
    };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const supplierProducts = useMemo(
    () => state.products.filter((product) => product.supplierId === form.supplierId && product.isActive),
    [state.products, form.supplierId],
  );
  const product = productById.get(form.productId);
  const unitOptions = product ? [product.baseUnit, ...product.secondaryUnits.map((unit) => unit.unitName)] : [];
  const factor =
    product && form.unitName
      ? form.unitName === product.baseUnit
        ? 1
        : (product.secondaryUnits.find((unit) => unit.unitName === form.unitName)?.factorToBase ?? 0)
      : 0;
  const parsedQty = parseIntegerInput(form.qty);
  const parsedCost = parseIntegerInput(form.unitCost);
  const qtyNumber = Number.isInteger(parsedQty) ? parsedQty : 0;
  const costNumber = Number.isInteger(parsedCost) ? parsedCost : 0;
  const baseQtyPreview = qtyNumber * factor;

  function patch(change: Partial<FormState>) {
    setForm((current) => ({ ...current, ...change }));
    const keysToClear = Object.keys(change).map((k) => ERROR_FIELD_MAP[k as keyof FormState]);
    if (keysToClear.length > 0) {
      setErrors((current) => {
        let changed = false;
        const next = { ...current };
        for (const errorKey of keysToClear) {
          if (errorKey in next) {
            delete next[errorKey];
            changed = true;
          }
        }
        return changed ? next : current;
      });
    }
  }

  function selectProduct(productId: string) {
    const selected = productById.get(productId);
    const lastBatch = state.batches.findLast((batch) => batch.productId === productId);
    patch({
      productId,
      unitName: selected?.primaryPurchaseUnit ?? '',
      unitCost: lastBatch ? String(lastBatch.unitCost) : '',
    });
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedExpiry = normalizeToIsoDate(form.expiryDate) ?? form.expiryDate;
    const result = run((current) =>
      receivePO(current, {
        supplierId: form.supplierId,
        productId: form.productId,
        unitName: form.unitName,
        qty: parseIntegerInput(form.qty),
        unitCostBase: parseIntegerInput(form.unitCost),
        batchCode: form.batchCode.trim(),
        expiryDate: normalizedExpiry,
        timestamp: new Date().toISOString(),
        actorRole: permissions.label,
        actorName: permissions.actorName,
        ...(form.notes.trim() ? { notes: form.notes } : {}),
      }),
    );
    if (result.ok) {
      setErrors({});
      patch({ qty: '', batchCode: '', expiryDate: '', notes: '' });
      notify(
        'success',
        `Stok masuk ${result.record.purchaseOrder.poNumber}: ${result.record.batch.batchCode} (+${formatInteger(result.record.batch.initialBaseQty)} ${product?.baseUnit ?? ''}).`,
      );
      return;
    }
    const byField: Record<string, string> = {};
    for (const error of result.errors) {
      byField[error.field] ??= error.message;
    }
    setErrors(byField);
    notify('error', `Stok masuk belum disimpan: ${result.errors[0]?.message ?? 'data tidak valid.'}`);
  }

  const history = useMemo(() => state.purchaseOrders.toReversed().slice(0, 50), [state.purchaseOrders]);

  const columns: readonly Column<PurchaseOrder>[] = [
    {
      key: 'po',
      header: 'No. PO',
      cardRole: 'title',
      render: (po) => <span className="whitespace-nowrap font-semibold text-ink">{po.poNumber}</span>,
    },
    {
      key: 'date',
      header: 'Tanggal',
      render: (po) => <span className="whitespace-nowrap">{formatDateID(po.businessDate)}</span>,
    },
    { key: 'supplier', header: 'Supplier', render: (po) => supplierById.get(po.supplierId)?.name ?? po.supplierId },
    {
      key: 'item',
      header: 'Produk · Batch',
      render: (po) => {
        const item = po.items[0];
        return item ? (
          <span className="block min-w-36">
            <span className="font-medium text-ink">{item.productName}</span>
            <span className="block text-xs text-[#5B5B73]">
              {item.batchCode} · exp {formatDateID(item.expiryDate)}
            </span>
          </span>
        ) : (
          '-'
        );
      },
    },
    {
      key: 'qty',
      header: 'Qty',
      align: 'right',
      render: (po) => {
        const item = po.items[0];
        const p = item ? productById.get(item.productId) : undefined;
        return item && p ? <span className="whitespace-nowrap">{formatDualUnit(item.baseQty, p)}</span> : '-';
      },
    },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      render: (po) => <span className="whitespace-nowrap font-bold text-ink">{formatRupiah(po.totalCost)}</span>,
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      {/* Baris Alur Penerimaan & Aksi Cepat PO */}
      <div className="enterprise-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-xs text-[#5B5B73]">
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <li className="font-semibold text-ink">1. Pilih Pemasok &amp; Produk</li>
          <li aria-hidden="true" className="text-[#A4A1BC]">→</li>
          <li className="font-semibold text-ink">2. Isi Jumlah, Satuan &amp; Kedaluwarsa</li>
          <li aria-hidden="true" className="text-[#A4A1BC]">→</li>
          <li className="font-semibold text-ink">3. Simpan Batch ke Kartu Stok</li>
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <Button compact onClick={() => setSupplierModalOpen(true)}>
            <Building2 aria-hidden="true" className="size-4 text-sky-ink" />
            Tambah Supplier
          </Button>
          <Button compact onClick={() => setDraftPoOpen(true)}>
            <FileSpreadsheet aria-hidden="true" className="size-4 text-lavender-ink" />
            Draf PO ({formatInteger(metrics.lowStockProductCount)} menipis)
          </Button>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,29rem)_minmax(0,1fr)]">
        <Card aria-labelledby="po-form-title" className="self-start">
          <h2 id="po-form-title" className="mb-3.5 text-base font-bold text-ink">
            Terima Barang (PO)
          </h2>
          <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
            <SelectField
              label="Supplier"
              required
              value={form.supplierId}
              error={errors.supplierId}
              onChange={(event) => patch({ supplierId: event.target.value, productId: '', unitName: '', unitCost: '' })}
            >
              {state.suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name} (lead time {supplier.leadTimeDays} hari)
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Produk"
              required
              value={form.productId}
              error={errors.productId}
              title={product ? `${product.sku} — ${product.name}` : undefined}
              hint={
                product
                  ? `${product.name}${factor > 1 ? ` · 1 ${form.unitName} = ${formatInteger(factor)} ${product.baseUnit}` : ''}`
                  : undefined
              }
              onChange={(event) => selectProduct(event.target.value)}
            >
              <option value="">Pilih produk…</option>
              {supplierProducts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sku} — {item.name}
                </option>
              ))}
            </SelectField>
            <div className="grid grid-cols-2 gap-3">
              <IntegerField
                label="Jumlah"
                required
                value={form.qty}
                error={errors.qty}
                onValueChange={(next) => patch({ qty: next })}
              />
              <SelectField
                label="Satuan beli"
                required
                value={form.unitName}
                error={errors.unitName}
                disabled={!product}
                onChange={(event) => patch({ unitName: event.target.value })}
              >
                {unitOptions.length === 0 ? <option value="">—</option> : null}
                {unitOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </SelectField>
            </div>
            <p
              role="status"
              className="rounded-xl border border-[#BFDBFE] bg-sky-soft px-3 py-2 text-sm font-medium text-sky-ink"
            >
              {product && qtyNumber > 0 && factor > 0
                ? `Konversi: ${formatInteger(qtyNumber)} ${form.unitName} = ${formatInteger(baseQtyPreview)} ${product.baseUnit}`
                : 'Pratinjau konversi satuan dasar muncul setelah produk, jumlah, dan satuan diisi.'}
            </p>
            <IntegerField
              label={`Harga beli per ${product?.baseUnit ?? 'satuan dasar'} (Rp)`}
              required
              value={form.unitCost}
              error={errors.unitCostBase}
              hint={
                baseQtyPreview > 0 && costNumber > 0
                  ? `Total pembelian ${formatRupiah(baseQtyPreview * costNumber)}`
                  : 'HPP batch ini dipakai untuk menghitung laba kotor.'
              }
              onValueChange={(next) => patch({ unitCost: next })}
            />
            <TextField
              label="Kode batch"
              required
              value={form.batchCode}
              error={errors.batchCode}
              placeholder="Contoh: KOP-C03"
              onChange={(event) => patch({ batchCode: event.target.value })}
            />
            <TextField
              label="Tanggal kedaluwarsa"
              required
              type="date"
              min={state.referenceDate}
              value={form.expiryDate}
              error={errors.expiryDate}
              onChange={(event) => patch({ expiryDate: event.target.value })}
            />
            <TextAreaField
              label="Catatan (opsional)"
              value={form.notes}
              onChange={(event) => patch({ notes: event.target.value })}
            />
            <Button variant="primary" type="submit">
              <PackagePlus aria-hidden="true" className="size-4" />
              Simpan stok masuk
            </Button>
          </form>
        </Card>

        <div className="flex min-w-0 flex-col gap-5">
          {/* Daftar Pemasok Aktif nyata */}
          <Card aria-labelledby="suppliers-list-title">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id="suppliers-list-title" className="text-base font-bold text-ink">
                Direktori Pemasok Aktif ({formatInteger(state.suppliers.length)})
              </h2>
              <Badge tone="info">Terhubung ke Draf PO</Badge>
            </div>
            <ul className="grid gap-2.5 sm:grid-cols-2">
              {state.suppliers.map((sup) => {
                const selected = sup.id === form.supplierId;
                return (
                  <li key={sup.id}>
                    <button
                      type="button"
                      onClick={() => patch({ supplierId: sup.id, productId: '', unitName: '', unitCost: '' })}
                      className={`flex w-full cursor-pointer flex-col gap-1 rounded-xl border p-3 text-left transition-colors ${
                        selected
                          ? 'border-accent-accessible bg-[#FFF8F3]'
                          : 'border-[#EFEFF6] bg-[#FAFAFE] hover:border-[#D8D6E6] hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-ink">{sup.name}</span>
                        <Badge tone={selected ? 'warning' : 'neutral'}>{sup.code}</Badge>
                      </div>
                      <p className="flex items-center gap-3 text-[11px] text-[#5B5B73]">
                        <span className="inline-flex items-center gap-1">
                          <Truck aria-hidden="true" className="size-3" />
                          Lead time {sup.leadTimeDays} hr
                        </span>
                        <span className="inline-flex min-w-0 items-center gap-1 truncate">
                          <Phone aria-hidden="true" className="size-3 shrink-0" />
                          <span className="truncate">{sup.contactName}</span>
                        </span>
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </div>

      <section aria-labelledby="po-history-title" className="min-w-0">
        <h2 id="po-history-title" className="mb-3 text-base font-bold text-ink">
          Riwayat Stok Masuk
        </h2>
        {history.length === 0 ? (
          <EmptyState
            icon={PackagePlus}
            title="Belum ada stok masuk"
            description="Isi formulir di atas untuk mencatat penerimaan barang pertama."
          />
        ) : (
          <ResponsiveTable
            caption="Riwayat penerimaan PO"
            columns={columns}
            rows={history}
            rowKey={(po) => po.id}
          />
        )}
      </section>

      {draftPoOpen ? (
        <Suspense fallback={null}>
          <DraftPOModal open={draftPoOpen} onClose={() => setDraftPoOpen(false)} />
        </Suspense>
      ) : null}

      {supplierModalOpen ? (
        <Suspense fallback={null}>
          <AddSupplierModal
            open={supplierModalOpen}
            onClose={() => setSupplierModalOpen(false)}
            onCreated={(supplierId) => patch({ supplierId, productId: '', unitName: '', unitCost: '' })}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
