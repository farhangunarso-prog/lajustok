import { useMemo, useState } from 'react';
import { ReceiptText } from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import type { Transaction } from '../../types/inventory.ts';
import { formatDateTimeID, formatRupiah } from '../../utils/format.ts';
import { getAlreadyReturnedBaseQty } from '../../utils/inventoryEngine.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { ResponsiveTable } from '../ui/ResponsiveTable.tsx';
import type { Column } from '../ui/ResponsiveTable.tsx';
import { ReturnModal } from './ReturnModal.tsx';

const MAX_ROWS = 100;

export function TransactionHistory({ onShowReceipt }: { onShowReceipt: (transactionId: string) => void }) {
  const { state } = useInventory();
  const { permissions } = useRole();
  const [returnId, setReturnId] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      state.transactions
        .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id))
        .slice(0, MAX_ROWS),
    [state.transactions],
  );

  const returnableByTx = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of state.transactions) {
      let remaining = 0;
      for (const item of tx.items) {
        remaining += item.baseQty - getAlreadyReturnedBaseQty(state, tx.id, item.lineId);
      }
      map.set(tx.id, remaining);
    }
    return map;
  }, [state]);

  const returnCountByTx = useMemo(() => {
    const map = new Map<string, number>();
    for (const ret of state.returns) {
      map.set(ret.transactionId, (map.get(ret.transactionId) ?? 0) + 1);
    }
    return map;
  }, [state.returns]);

  const columns: readonly Column<Transaction>[] = [
    { key: 'inv', header: 'No. nota', cardRole: 'title', render: (tx) => <span className="font-semibold text-ink">{tx.invoiceNumber}</span> },
    { key: 'time', header: 'Waktu', render: (tx) => formatDateTimeID(tx.createdAt) },
    { key: 'customer', header: 'Pelanggan', render: (tx) => tx.customerName },
    { key: 'items', header: 'Item', align: 'right', render: (tx) => tx.items.length },
    { key: 'total', header: 'Total', align: 'right', render: (tx) => <span className="font-bold text-ink">{formatRupiah(tx.totalRevenue)}</span> },
    ...(permissions.canViewCogs
      ? ([{ key: 'profit', header: 'Laba kotor', align: 'right', render: (tx: Transaction) => <span className="font-semibold text-mint-ink">{formatRupiah(tx.grossProfit)}</span> }] as const)
      : []),
    {
      key: 'ret',
      header: 'Retur',
      render: (tx) => {
        const count = returnCountByTx.get(tx.id) ?? 0;
        const remaining = returnableByTx.get(tx.id) ?? 0;
        if (count === 0) {
          return <span className="text-ink-secondary">—</span>;
        }
        return <Badge tone={remaining === 0 ? 'neutral' : 'warning'}>{remaining === 0 ? 'Retur penuh' : `${count} retur`}</Badge>;
      },
    },
    {
      key: 'actions',
      header: 'Aksi',
      cardRole: 'actions',
      render: (tx) => (
        <div className="flex flex-wrap gap-1.5">
          <Button compact onClick={() => onShowReceipt(tx.id)} aria-label={`Lihat nota ${tx.invoiceNumber}`}>
            Nota
          </Button>
          <Button
            compact
            disabled={(returnableByTx.get(tx.id) ?? 0) === 0}
            onClick={() => setReturnId(tx.id)}
            aria-label={`Retur ${tx.invoiceNumber}`}
          >
            Retur
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      {rows.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title="Belum ada transaksi"
          description="Transaksi penjualan yang selesai akan muncul di sini, lengkap dengan nota dan opsi retur."
        />
      ) : (
        <ResponsiveTable caption="Riwayat transaksi penjualan" columns={columns} rows={rows} rowKey={(tx) => tx.id} />
      )}
      <ReturnModal transactionId={returnId} onClose={() => setReturnId(null)} />
    </>
  );
}
