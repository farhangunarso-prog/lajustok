import { useMemo } from 'react';
import { useInventory } from '../../state/InventoryContext.tsx';
import type { Batch } from '../../types/inventory.ts';
import { formatDateID, formatDateTimeID, formatDualUnit, formatRupiah } from '../../utils/format.ts';
import { describeBatch } from '../../utils/presentation.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Drawer } from '../ui/Modal.tsx';
import { ResponsiveTable } from '../ui/ResponsiveTable.tsx';
import type { Column } from '../ui/ResponsiveTable.tsx';

interface BatchDetailModalProps {
  productId: string | null;
  onClose: () => void;
}

/** Slide-Over Detail Drawer di sisi kanan: menampilkan rincian batch FEFO + mutasi ledger terakhir SKU. */
export function BatchDetailModal({ productId, onClose }: BatchDetailModalProps) {
  const { state, productById } = useInventory();
  const product = productId ? productById.get(productId) : undefined;

  const batches = useMemo(
    () =>
      state.batches
        .filter((batch) => batch.productId === productId && batch.remainingBaseQty > 0)
        .toSorted((a, b) => a.expiryDate.localeCompare(b.expiryDate)),
    [state.batches, productId],
  );

  const recentLedger = useMemo(
    () =>
      state.ledger
        .filter((entry) => entry.productId === productId)
        .toSorted((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.id.localeCompare(a.id))
        .slice(0, 6),
    [state.ledger, productId],
  );

  const columns: readonly Column<Batch>[] = [
    { key: 'code', header: 'Batch', cardRole: 'title', render: (b) => <span className="font-medium">{b.batchCode}</span> },
    { key: 'exp', header: 'Kedaluwarsa', render: (b) => formatDateID(b.expiryDate) },
    {
      key: 'qty',
      header: 'Sisa',
      align: 'right',
      render: (b) => (product ? formatDualUnit(b.remainingBaseQty, product) : b.remainingBaseQty),
    },
    { key: 'cost', header: 'HPP / dasar', align: 'right', render: (b) => formatRupiah(b.unitCost) },
    {
      key: 'status',
      header: 'Status',
      render: (b) => {
        const label = describeBatch(b, state.referenceDate);
        return <Badge tone={label.tone}>{label.text}</Badge>;
      },
    },
  ];

  return (
    <Drawer
      open={productId !== null}
      onClose={onClose}
      title={product ? `Detail SKU — ${product.sku}` : 'Rincian batch'}
      description={product ? `${product.name} · Urutan FEFO otomatis` : undefined}
      footer={<Button onClick={onClose}>Tutup</Button>}
    >
      <div className="flex flex-col gap-5">
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Batch Aktif & Karantina ({batches.length})
          </h3>
          {batches.length === 0 ? (
            <p className="text-sm text-slate-400">Tidak ada batch dengan sisa stok untuk SKU ini.</p>
          ) : (
            <ResponsiveTable
              caption="Batch aktif dan karantina"
              columns={columns}
              rows={batches}
              rowKey={(b) => b.id}
              maxHeightClass="max-h-[38dvh]"
            />
          )}
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Riwayat Mutasi Terakhir (Immutable Ledger)
          </h3>
          {recentLedger.length === 0 ? (
            <p className="text-sm text-slate-400">Belum ada riwayat mutasi untuk SKU ini.</p>
          ) : (
            <ul className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 text-xs">
              {recentLedger.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-200">
                      {entry.type} · {entry.batchCode}
                    </p>
                    <p className="truncate text-slate-400">
                      {entry.referenceCode} · {formatDateTimeID(entry.timestamp)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 font-semibold tabular-nums ${
                      entry.qtyDeltaBase > 0
                        ? 'text-emerald-300'
                        : entry.qtyDeltaBase < 0
                          ? 'text-rose-300'
                          : 'text-slate-400'
                    }`}
                  >
                    {entry.qtyDeltaBase > 0 ? `+${entry.qtyDeltaBase}` : entry.qtyDeltaBase}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Drawer>
  );
}
