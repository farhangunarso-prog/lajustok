import { useMemo, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import type { Batch } from '../../types/inventory.ts';
import { formatDateID, formatInteger, formatRupiah } from '../../utils/format.ts';
import { isBatchSellable, reconcileOpnameBatch } from '../../utils/inventoryEngine.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { IntegerField, TextField } from '../ui/Fields.tsx';
import { useToast } from '../ui/Toast.tsx';

interface DraftOpnameRow {
  physical: string;
  reason: string;
}

interface PendingOpnameItem {
  readonly batch: Batch;
  readonly physicalQty: number;
  readonly diff: number;
  readonly reason: string;
  readonly valueImpact: number;
}

export function StockOpnameTab() {
  const { state, productById, run } = useInventory();
  const { permissions } = useRole();
  const { notify } = useToast();
  const [productFilter, setProductFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [drafts, setDrafts] = useState<Record<string, DraftOpnameRow>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, { physical?: string; reason?: string }>>({});
  const [pendingItems, setPendingItems] = useState<readonly PendingOpnameItem[] | null>(null);

  const categories = useMemo(
    () => Array.from(new Set(state.products.map((p) => p.category))).toSorted((a, b) => a.localeCompare(b, 'id-ID')),
    [state.products],
  );

  const activeBatches = useMemo(() => {
    return state.batches
      .filter((batch) => {
        if (!isBatchSellable(batch, state.referenceDate)) {
          return false;
        }
        if (productFilter && batch.productId !== productFilter) {
          return false;
        }
        if (categoryFilter) {
          const product = productById.get(batch.productId);
          if (product?.category !== categoryFilter) {
            return false;
          }
        }
        return true;
      })
      .toSorted((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.id.localeCompare(b.id));
  }, [state.batches, state.referenceDate, productFilter, categoryFilter, productById]);

  function getRow(batch: Batch): DraftOpnameRow {
    return drafts[batch.id] ?? { physical: String(batch.remainingBaseQty), reason: '' };
  }

  function patchRow(batch: Batch, change: Partial<DraftOpnameRow>) {
    setDrafts((current) => ({
      ...current,
      [batch.id]: { ...getRow(batch), ...change },
    }));
  }

  function handlePrepareSubmit() {
    const errors: Record<string, { physical?: string; reason?: string }> = {};
    const changed: PendingOpnameItem[] = [];

    for (const batch of activeBatches) {
      const draft = drafts[batch.id];
      if (!draft) {
        continue;
      }
      if (!/^\d+$/.test(draft.physical)) {
        errors[batch.id] = { physical: 'Hitungan fisik wajib berupa bilangan bulat >= 0.' };
        continue;
      }
      const physicalQty = Number(draft.physical);
      const diff = physicalQty - batch.remainingBaseQty;
      if (diff !== 0 && draft.reason.trim().length === 0) {
        errors[batch.id] = { reason: 'Alasan wajib diisi bila terdapat selisih opname.' };
        continue;
      }
      if (diff !== 0 || draft.reason.trim().length > 0) {
        changed.push({
          batch,
          physicalQty,
          diff,
          reason: draft.reason.trim(),
          valueImpact: diff * batch.unitCost,
        });
      }
    }

    setRowErrors(errors);
    if (Object.keys(errors).length > 0) {
      notify('error', 'Periksa kembali baris opname yang masih memiliki error.');
      return;
    }
    if (changed.length === 0) {
      notify('info', 'Belum ada perubahan hitungan fisik untuk disimpan.');
      return;
    }
    setPendingItems(changed);
  }

  function handleConfirmOpname() {
    if (!pendingItems) {
      return;
    }
    const timestamp = new Date().toISOString();
    const res = run((current) =>
      reconcileOpnameBatch(current, {
        items: pendingItems.map((item) => ({
          batchId: item.batch.id,
          physicalBaseQty: item.physicalQty,
          reason: item.reason,
        })),
        timestamp,
        actorRole: permissions.label,
        actorName: permissions.actorName,
      }),
    );
    if (!res.ok) {
      notify('error', res.errors[0]?.message ?? 'Gagal menyimpan rekonsiliasi stock opname.');
      setPendingItems(null);
      return;
    }

    setPendingItems(null);
    setDrafts({});
    setRowErrors({});
    notify('success', `Stock opname tersimpan untuk ${formatInteger(res.record.length)} batch dan dicatat di kartu stok.`);
  }

  const totalImpact = (pendingItems ?? []).reduce((sum, item) => sum + item.valueImpact, 0);

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:max-w-2xl">
            <label className="flex flex-col gap-1 text-sm font-medium text-ink">
              Filter kategori
              <select
                className="field-input"
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
              >
                <option value="">Semua kategori</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium text-ink">
              Filter produk
              <select
                className="field-input"
                value={productFilter}
                onChange={(event) => setProductFilter(event.target.value)}
              >
                <option value="">Semua produk</option>
                {state.products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.sku} — {product.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <Button variant="primary" onClick={handlePrepareSubmit}>
            <ClipboardCheck aria-hidden="true" className="size-4" />
            Simpan rekonsiliasi opname
          </Button>
        </div>

        <p className="mt-3 border-t border-[#EFEFF6] pt-2.5 text-xs text-[#5B5B73]">
          Masukkan hitungan fisik per batch aktif dalam satuan dasar. Setiap selisih wajib disertai alasan dan dicatat
          sebagai entri <code className="rounded bg-surface-subtle px-1 py-0.5 font-semibold text-sidebar">OPNAME_KOREKSI</code> di kartu stok.
        </p>
      </Card>

      {activeBatches.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="Tidak ada batch aktif pada filter ini"
          description="Ubah filter kategori atau produk untuk memulai stock opname."
          action={
            <Button
              onClick={() => {
                setCategoryFilter('');
                setProductFilter('');
              }}
            >
              Reset filter
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-3">
          {activeBatches.map((batch) => {
            const product = productById.get(batch.productId);
            const row = getRow(batch);
            const hasValidPhysical = /^\d+$/.test(row.physical);
            const diff = hasValidPhysical ? Number(row.physical) - batch.remainingBaseQty : null;
            const err = rowErrors[batch.id];

            return (
              <li
                key={batch.id}
                className="enterprise-card grid gap-3 rounded-2xl p-4 lg:grid-cols-[minmax(0,1fr)_9rem_8.5rem_minmax(0,16rem)] lg:items-start"
              >
                <div>
                  <p className="text-sm font-bold text-ink">{product?.name ?? batch.productId}</p>
                  <p className="text-xs text-[#5B5B73]">
                    {batch.batchCode} · exp {formatDateID(batch.expiryDate)} · Buku:{' '}
                    <strong className="text-ink">
                      {formatInteger(batch.remainingBaseQty)} {product?.baseUnit ?? ''}
                    </strong>{' '}
                    · HPP {formatRupiah(batch.unitCost)}
                  </p>
                </div>

                <IntegerField
                  label={`Fisik (${product?.baseUnit ?? 'unit'})`}
                  value={row.physical}
                  error={err?.physical}
                  onValueChange={(next) => patchRow(batch, { physical: next })}
                />

                <div className="flex flex-col gap-1 lg:pt-6">
                  <span className="text-xs text-[#5B5B73] lg:sr-only">Selisih</span>
                  {diff === null ? (
                    <Badge tone="danger">Invalid</Badge>
                  ) : diff === 0 ? (
                    <Badge tone="neutral">Selisih 0</Badge>
                  ) : diff > 0 ? (
                    <Badge tone="success">+{formatInteger(diff)} ({formatRupiah(diff * batch.unitCost)})</Badge>
                  ) : (
                    <Badge tone="danger">{formatInteger(diff)} ({formatRupiah(diff * batch.unitCost)})</Badge>
                  )}
                </div>

                <TextField
                  label="Alasan selisih"
                  required={diff !== null && diff !== 0}
                  value={row.reason}
                  error={err?.reason}
                  placeholder={diff !== 0 ? 'Wajib diisi untuk selisih ≠ 0' : 'Opsional jika selisih 0'}
                  onChange={(event) => patchRow(batch, { reason: event.target.value })}
                />
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={pendingItems !== null}
        title="Konfirmasi rekonsiliasi stock opname"
        message={
          pendingItems ? (
            <div className="flex flex-col gap-2">
              <p>
                Sebanyak <strong className="text-ink">{formatInteger(pendingItems.length)} batch</strong> akan
                direkonsiliasi dan dicatat sebagai entri permanen{' '}
                <code className="rounded bg-surface-subtle px-1 py-0.5 text-sidebar">OPNAME_KOREKSI</code> di kartu stok.
              </p>
              <p>
                Total dampak nilai persediaan:{' '}
                <strong className={totalImpact < 0 ? 'text-danger-ink' : 'text-mint-ink'}>
                  {totalImpact > 0 ? `+${formatRupiah(totalImpact)}` : formatRupiah(totalImpact)}
                </strong>
              </p>
            </div>
          ) : null
        }
        confirmLabel="Ya, simpan opname"
        onConfirm={handleConfirmOpname}
        onCancel={() => setPendingItems(null)}
      />
    </div>
  );
}
