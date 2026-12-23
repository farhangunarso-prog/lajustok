import { useMemo } from 'react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import type { Batch } from '../../types/inventory.ts';
import { formatDateID, formatDateTimeID, formatDualUnit, formatInteger, formatRupiah } from '../../utils/format.ts';
import { isBatchSellable } from '../../utils/inventoryEngine.ts';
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
  const { permissions } = useRole();
  const product = productId ? productById.get(productId) : undefined;

  const batches = useMemo(
    () =>
      state.batches
        .filter((batch) => batch.productId === productId && batch.remainingBaseQty > 0)
        .toSorted((a, b) => a.expiryDate.localeCompare(b.expiryDate)),
    [state.batches, productId],
  );

  // Urutan prioritas FEFO hanya untuk batch yang masih layak jual.
  const fefoOrderByBatchId = useMemo(() => {
    const map = new Map<string, number>();
    let rank = 1;
    for (const batch of batches) {
      if (isBatchSellable(batch, state.referenceDate)) {
        map.set(batch.id, rank);
        rank += 1;
      }
    }
    return map;
  }, [batches, state.referenceDate]);

  const summary = useMemo(() => {
    let sellableQty = 0;
    let blockedQty = 0;
    let blockedValue = 0;
    for (const batch of batches) {
      if (isBatchSellable(batch, state.referenceDate)) {
        sellableQty += batch.remainingBaseQty;
      } else {
        blockedQty += batch.remainingBaseQty;
        blockedValue += batch.remainingBaseQty * batch.unitCost;
      }
    }
    return { sellableQty, blockedQty, blockedValue };
  }, [batches, state.referenceDate]);

  const recentLedger = useMemo(
    () =>
      state.ledger
        .filter((entry) => entry.productId === productId)
        .toSorted((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.id.localeCompare(a.id))
        .slice(0, 6),
    [state.ledger, productId],
  );

  const columns: readonly Column<Batch>[] = [
    {
      key: 'code',
      header: 'Batch',
      cardRole: 'title',
      render: (b) => {
        const rank = fefoOrderByBatchId.get(b.id);
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-ink">{b.batchCode}</span>
            {rank === 1 ? (
              <Badge tone="brand">#1 Keluar dulu</Badge>
            ) : rank ? (
              <Badge tone="neutral">#{rank}</Badge>
            ) : null}
          </div>
        );
      },
    },
    { key: 'exp', header: 'Kedaluwarsa', render: (b) => formatDateID(b.expiryDate) },
    {
      key: 'qty',
      header: 'Sisa',
      align: 'right',
      render: (b) => (product ? formatDualUnit(b.remainingBaseQty, product) : b.remainingBaseQty),
    },
    ...(permissions.canViewCogs
      ? [
          {
            key: 'cost',
            header: 'HPP / dasar',
            align: 'right' as const,
            render: (b: Batch) => formatRupiah(b.unitCost),
          },
        ]
      : []),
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
        {product && batches.length > 0 ? (
          <dl className="grid grid-cols-2 gap-2.5 rounded-xl border border-[#DDD6FE] bg-[#F8F5FF] p-3 text-xs">
            <div>
              <dt className="font-medium text-[#5B5B73]">Stok layak jual (FEFO)</dt>
              <dd className="mt-0.5 font-extrabold tabular-nums text-sidebar">
                {formatInteger(summary.sellableQty)} {product.baseUnit}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-[#5B5B73]">
                {summary.blockedQty > 0 ? 'Tertahan / karantina' : 'Status risiko'}
              </dt>
              <dd className={`mt-0.5 font-extrabold tabular-nums ${summary.blockedQty > 0 ? 'text-danger-ink' : 'text-mint-ink'}`}>
                {summary.blockedQty > 0
                  ? `${formatInteger(summary.blockedQty)} ${product.baseUnit}${permissions.canViewCogs ? ` (${formatRupiah(summary.blockedValue)})` : ''}`
                  : 'Aman — 0 karantina'}
              </dd>
            </div>
            <p className="col-span-2 text-[11px] text-[#5B5B73]">
              Batch bertanda <strong className="text-sidebar">#1 Keluar dulu</strong> otomatis dipotong lebih awal saat checkout karena tanggal kedaluwarsanya paling dekat.
            </p>
          </dl>
        ) : null}

        <section>
          <h3 className="mb-2 text-xs font-bold text-[#5B5B73]">
            Batch Aktif &amp; Karantina ({batches.length})
          </h3>
          {batches.length === 0 ? (
            <p className="text-sm text-[#5B5B73]">Tidak ada batch dengan sisa stok untuk SKU ini.</p>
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
          <h3 className="mb-2 text-xs font-bold text-[#5B5B73]">
            Riwayat Mutasi Terakhir (Immutable Ledger)
          </h3>
          {recentLedger.length === 0 ? (
            <p className="text-sm text-[#5B5B73]">Belum ada riwayat mutasi untuk SKU ini.</p>
          ) : (
            <ul className="divide-y divide-[#EFEFF6] rounded-xl border border-border bg-[#FAFAFE] px-3 text-xs">
              {recentLedger.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">
                      {entry.type} · {entry.batchCode}
                    </p>
                    <p className="truncate text-[#5B5B73]">
                      {entry.referenceCode} · {formatDateTimeID(entry.timestamp)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 font-bold tabular-nums ${
                      entry.qtyDeltaBase > 0
                        ? 'text-mint-ink'
                        : entry.qtyDeltaBase < 0
                          ? 'text-danger-ink'
                          : 'text-[#5B5B73]'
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
