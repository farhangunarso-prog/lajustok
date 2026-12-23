import { useMemo, useRef, useState } from 'react';
import { Plus, TriangleAlert } from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import type { Product, ProductDraft } from '../../types/inventory.ts';
import { addProduct, getUsedUnitNames, productHasHistory, updateProduct } from '../../utils/inventoryEngine.ts';
import { Button } from '../ui/Button.tsx';
import { CheckboxField, IntegerField, SelectField, TextField } from '../ui/Fields.tsx';
import { Modal } from '../ui/Modal.tsx';
import { useToast } from '../ui/Toast.tsx';

interface UnitRow {
  key: number;
  unitName: string;
  factor: string;
}

interface FormState {
  sku: string;
  name: string;
  category: string;
  supplierId: string;
  baseUnit: string;
  units: UnitRow[];
  primaryKey: string;
  retailPrice: string;
  wholesalePrice: string;
  reorderPoint: string;
  targetStock: string;
  isActive: boolean;
}

const FORM_ID = 'product-form';
const MAX_SECONDARY_UNITS = 3;

function parseInteger(text: string): number {
  return /^\d+$/.test(text.trim()) ? Number(text) : Number.NaN;
}

function initialForm(product: Product | null, defaultSupplierId: string): FormState {
  if (!product) {
    return {
      sku: '',
      name: '',
      category: '',
      supplierId: defaultSupplierId,
      baseUnit: 'Pcs',
      units: [{ key: 1, unitName: 'Dus', factor: '12' }],
      primaryKey: 'u1',
      retailPrice: '',
      wholesalePrice: '',
      reorderPoint: '10',
      targetStock: '30',
      isActive: true,
    };
  }
  const units = product.secondaryUnits.map((unit, index) => ({
    key: index + 1,
    unitName: unit.unitName,
    factor: String(unit.factorToBase),
  }));
  const primaryIndex = product.secondaryUnits.findIndex((unit) => unit.unitName === product.primaryPurchaseUnit);
  return {
    sku: product.sku,
    name: product.name,
    category: product.category,
    supplierId: product.supplierId,
    baseUnit: product.baseUnit,
    units,
    primaryKey: primaryIndex === -1 ? 'base' : `u${primaryIndex + 1}`,
    retailPrice: String(product.retailPrice),
    wholesalePrice: String(product.wholesalePrice),
    reorderPoint: String(product.reorderPoint),
    targetStock: String(product.targetStock),
    isActive: product.isActive,
  };
}

function ProductFormBody({ product, onDone }: { product: Product | null; onDone: () => void }) {
  const { state, run } = useInventory();
  const { notify } = useToast();
  const history = product ? productHasHistory(state, product.id) : false;
  const usedUnits = useMemo(
    () => (product ? getUsedUnitNames(state, product.id) : new Set<string>()),
    [state, product],
  );
  const [form, setForm] = useState<FormState>(() => initialForm(product, state.suppliers[0]?.id ?? ''));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string[]>([]);
  const summaryRef = useRef<HTMLDivElement>(null);
  const nextKey = useRef(100);

  function patch(change: Partial<FormState>) {
    setForm((current) => ({ ...current, ...change }));
  }

  function patchUnit(key: number, change: Partial<UnitRow>) {
    setForm((current) => ({
      ...current,
      units: current.units.map((unit) => (unit.key === key ? { ...unit, ...change } : unit)),
    }));
  }

  function addUnit() {
    nextKey.current += 1;
    const key = nextKey.current;
    setForm((current) => ({ ...current, units: [...current.units, { key, unitName: '', factor: '' }] }));
  }

  function removeUnit(key: number) {
    setForm((current) => ({
      ...current,
      units: current.units.filter((unit) => unit.key !== key),
      primaryKey: current.primaryKey === `u${key}` ? 'base' : current.primaryKey,
    }));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const primaryName =
      form.primaryKey === 'base'
        ? form.baseUnit
        : (form.units.find((unit) => `u${unit.key}` === form.primaryKey)?.unitName ?? '');
    const draft: ProductDraft = {
      sku: form.sku,
      name: form.name,
      category: form.category,
      baseUnit: form.baseUnit,
      secondaryUnits: form.units.map((unit) => ({
        unitName: unit.unitName,
        factorToBase: parseInteger(unit.factor),
      })),
      primaryPurchaseUnit: primaryName,
      retailPrice: parseInteger(form.retailPrice),
      wholesalePrice: parseInteger(form.wholesalePrice),
      reorderPoint: parseInteger(form.reorderPoint),
      targetStock: parseInteger(form.targetStock),
      supplierId: form.supplierId,
      isActive: form.isActive,
    };
    const result = product ? run((s) => updateProduct(s, product.id, draft)) : run((s) => addProduct(s, draft));
    if (result.ok) {
      notify('success', `${result.record.name} (${result.record.sku}) berhasil disimpan.`);
      onDone();
      return;
    }
    const byField: Record<string, string> = {};
    for (const error of result.errors) {
      byField[error.field] ??= error.message;
    }
    setErrors(byField);
    setSummary(result.errors.map((error) => error.message));
    requestAnimationFrame(() => summaryRef.current?.focus());
  }

  const unitErr = (index: number, field: 'unitName' | 'factorToBase') =>
    errors[`secondaryUnits[${index}].${field}`];
  const primaryOptions = [
    { value: 'base', label: form.baseUnit.trim() || '(satuan dasar)' },
    ...form.units.map((unit) => ({ value: `u${unit.key}`, label: unit.unitName.trim() || '(satuan sekunder)' })),
  ];

  return (
    <form id={FORM_ID} noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      {summary.length > 0 ? (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="alert"
          className="rounded-xl border border-[#FBCACA] bg-danger-soft p-3 text-sm text-danger-ink"
        >
          <p className="flex items-center gap-2 font-bold">
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-danger" />
            Data belum dapat disimpan ({summary.length} masalah)
          </p>
          <ul className="mt-1 list-disc pl-5">
            {summary.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {history ? (
        <p className="rounded-xl border border-[#FED7AA] bg-accent-soft p-3 text-sm text-[#B54708]">
          SKU ini sudah punya riwayat batch/transaksi. Satuan dasar dan satuan yang pernah dipakai dikunci agar
          riwayat tetap utuh.
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Kode SKU" required value={form.sku} error={errors.sku} onChange={(e) => patch({ sku: e.target.value })} />
        <TextField label="Nama produk" required value={form.name} error={errors.name} onChange={(e) => patch({ name: e.target.value })} />
        <TextField label="Kategori" required value={form.category} error={errors.category} onChange={(e) => patch({ category: e.target.value })} />
        <SelectField label="Supplier" required value={form.supplierId} error={errors.supplierId} onChange={(e) => patch({ supplierId: e.target.value })}>
          {state.suppliers.map((supplier) => (
            <option key={supplier.id} value={supplier.id}>
              {supplier.name}
            </option>
          ))}
        </SelectField>
      </div>

      <fieldset className="flex flex-col gap-3 rounded-xl border border-border bg-[#FAFAFE] p-3.5">
        <legend className="px-1.5 text-sm font-bold text-ink">Satuan &amp; konversi</legend>
        <TextField
          label="Satuan dasar (terkecil)"
          required
          value={form.baseUnit}
          disabled={history}
          hint={history ? 'Terkunci karena SKU sudah punya riwayat.' : 'Semua stok disimpan dalam satuan ini (bilangan bulat).'}
          error={errors.baseUnit}
          onChange={(e) => patch({ baseUnit: e.target.value })}
        />
        {errors.secondaryUnits ? <p className="text-sm font-medium text-danger-ink">{errors.secondaryUnits}</p> : null}
        {form.units.map((unit, index) => {
          const used = usedUnits.has(unit.unitName);
          return (
            <div key={unit.key} className="grid grid-cols-[1fr_1fr_auto] items-start gap-2">
              <TextField
                label={`Satuan sekunder ${index + 1}`}
                value={unit.unitName}
                disabled={used}
                error={unitErr(index, 'unitName')}
                onChange={(e) => patchUnit(unit.key, { unitName: e.target.value })}
              />
              <IntegerField
                label={`Isi per ${unit.unitName.trim() || 'satuan'} (${form.baseUnit.trim() || 'dasar'})`}
                value={unit.factor}
                disabled={used}
                error={unitErr(index, 'factorToBase')}
                hint={used ? 'Terkunci: sudah dipakai di riwayat.' : 'Bilangan bulat > 1'}
                onValueChange={(next) => patchUnit(unit.key, { factor: next })}
              />
              <div className="pt-7">
                <Button
                  compact
                  variant="ghost"
                  disabled={used}
                  aria-label={`Hapus satuan sekunder ${index + 1}`}
                  onClick={() => removeUnit(unit.key)}
                >
                  Hapus
                </Button>
              </div>
            </div>
          );
        })}
        {form.units.length < MAX_SECONDARY_UNITS ? (
          <div>
            <Button compact onClick={addUnit}>
              <Plus aria-hidden="true" className="size-4" />
              Tambah satuan sekunder
            </Button>
          </div>
        ) : null}
        <SelectField
          label="Satuan beli utama (untuk saran PO)"
          required
          value={form.primaryKey}
          error={errors.primaryPurchaseUnit}
          onChange={(e) => patch({ primaryKey: e.target.value })}
        >
          {primaryOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </SelectField>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <IntegerField label="Harga eceran per satuan dasar (Rp)" required value={form.retailPrice} error={errors.retailPrice} onValueChange={(next) => patch({ retailPrice: next })} />
        <IntegerField label="Harga grosir per satuan dasar (Rp)" required value={form.wholesalePrice} error={errors.wholesalePrice} onValueChange={(next) => patch({ wholesalePrice: next })} />
        <IntegerField label="Reorder point (satuan dasar)" required value={form.reorderPoint} error={errors.reorderPoint} onValueChange={(next) => patch({ reorderPoint: next })} />
        <IntegerField label="Target stok (satuan dasar)" required value={form.targetStock} error={errors.targetStock} onValueChange={(next) => patch({ targetStock: next })} />
      </div>

      {product ? <CheckboxField label="Produk aktif (tampil di kasir)" checked={form.isActive} onChange={(next) => patch({ isActive: next })} /> : null}
    </form>
  );
}

interface ProductFormModalProps {
  open: boolean;
  product: Product | null;
  onClose: () => void;
}

export function ProductFormModal({ open, product, onClose }: ProductFormModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={product ? `Ubah SKU ${product.sku}` : 'Tambah SKU baru'}
      description="Stok tidak diisi di sini: stok berasal dari batch (Stok Masuk)."
      footer={
        <>
          <Button onClick={onClose}>Batal</Button>
          <Button variant="primary" type="submit" form={FORM_ID}>
            Simpan produk
          </Button>
        </>
      }
    >
      <ProductFormBody product={product} onDone={onClose} />
    </Modal>
  );
}
