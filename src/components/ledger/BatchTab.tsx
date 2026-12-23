import { useMemo, useState } from 'react';
import { Inbox } from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import type { Batch } from '../../types/inventory.ts';
import { formatDateID, formatDualUnit, formatRupiah, formatInteger } from '../../utils/format.ts';
import { isBatchExpired, writeOffBatch } from '../../utils/inventoryEngine.ts';
import { describeBatch } from '../../utils/presentation.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { TextAreaField } from '../ui/Fields.tsx';
import { Modal } from '../ui/Modal.tsx';
import { ResponsiveTable } from '../ui/ResponsiveTable.tsx';
import type { Column } from '../ui/ResponsiveTable.tsx';
import { useToast } from '../ui/Toast.tsx';

const FORM_ID = 'writeoff-form';

function WriteOffForm({ batch, onDone }: { batch: Batch; onDone: () => void }) {
  const { state, productById, run } = useInventory();
  const { permissions } = useRole();
  const { notify } = useToast();
  const product = productById.get(batch.productId);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [confirming, setConfirming] = useState(false);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const check = writeOffBatch(state, { batchId: batch.id, reason, timestamp: new Date().toISOString() });
    if (!check.ok) {
      setError(check.errors[0]?.message);
      return;
    }
    setError(undefined);
    setConfirming(true);
  }

  function handleConfirm() {
    const result = run((current) =>
      writeOffBatch(current, {
        batchId: batch.id,
        reason,
        timestamp: new Date().toISOString(),
        actorRole: permissions.label,
        actorName: permissions.actorName,
      }),
    );
    setConfirming(false);
    if (result.ok) {
      notify(
        'success',
        `Write-off ${result.record.writeOffNumber}: ${formatInteger(result.record.writtenOffBaseQty)} unit, kerugian ${formatRupiah(result.record.lossValue)}.`,
      );
      onDone();
    } else {
      notify('error', result.errors[0]?.message ?? 'Write-off gagal.');
    }
  }

  return (
    <>
      <p className="mb-4 rounded-xl border border-[#FBCACA] bg-danger-soft p-3 text-sm text-danger-ink">
        Batch <strong>{batch.batchCode}</strong> · {product?.name ?? batch.productId} · sisa{' '}
        {product ? formatDualUnit(batch.remainingBaseQty, product) : batch.remainingBaseQty} · nilai{' '}
        <strong>{formatRupiah(batch.remainingBaseQty * batch.unitCost)}</strong>
      </p>
      <form id={FORM_ID} noValidate onSubmit={handleSubmit}>
        <TextAreaField
          label="Alasan write-off / karantina"
          required
          value={reason}
          error={error}
          hint="Contoh: kedaluwarsa, kemasan rusak, terkontaminasi."
          onChange={(event) => setReason(event.target.value)}
        />
      </form>
      <ConfirmDialog
        open={confirming}
        title="Konfirmasi write-off"
        tone="danger"
        message={`Seluruh sisa batch ${batch.batchCode} akan dinolkan dan dicatat sebagai kerugian ${formatRupiah(batch.remainingBaseQty * batch.unitCost)}. Entri WRITE_OFF bersifat permanen di kartu stok.`}
        confirmLabel="Ya, write-off batch"
        onConfirm={handleConfirm}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

type BatchFilter = 'aktif' | 'karantina' | 'habis' | 'writeoff' | 'semua';

export function BatchTab() {
  const { state, productById } = useInventory();
  const [productId, setProductId] = useState('');
  const [status, setStatus] = useState<BatchFilter>('aktif');
  const [target, setTarget] = useState<Batch | null>(null);

  const rows = useMemo(() => {
    return state.batches
      .filter((batch) => {
        if (productId && batch.productId !== productId) {
          return false;
        }
        const expired = isBatchExpired(batch, state.referenceDate);
        switch (status) {
          case 'aktif':
            return batch.remainingBaseQty > 0 && !expired;
          case 'karantina':
            return expired;
          case 'habis':
            return batch.status === 'DEPLETED' || (batch.remainingBaseQty === 0 && batch.status !== 'WRITTEN_OFF');
          case 'writeoff':
            return batch.status === 'WRITTEN_OFF';
          default:
            return true;
        }
      })
      .toSorted((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.id.localeCompare(b.id));
  }, [state.batches, state.referenceDate, productId, status]);

  const columns: readonly Column<Batch>[] = [
    {
      key: 'product',
      header: 'Produk · batch',
      cardRole: 'title',
      render: (batch) => (
        <span>
          <span className="font-semibold text-ink">
            {productById.get(batch.productId)?.name ?? batch.productId}
          </span>
          <span className="block font-mono text-xs font-medium text-[#5B5B73]">{batch.batchCode}</span>
        </span>
      ),
    },
    { key: 'exp', header: 'Kedaluwarsa', render: (batch) => formatDateID(batch.expiryDate) },
    {
      key: 'qty',
      header: 'Sisa',
      align: 'right',
      render: (batch) => {
        const product = productById.get(batch.productId);
        return <span className="font-semibold text-ink">{product ? formatDualUnit(batch.remainingBaseQty, product) : batch.remainingBaseQty}</span>;
      },
    },
    { key: 'cost', header: 'HPP / satuan dasar', align: 'right', render: (batch) => formatRupiah(batch.unitCost) },
    {
      key: 'value',
      header: 'Nilai persediaan',
      align: 'right',
      render: (batch) => <span className="font-bold text-ink">{formatRupiah(batch.remainingBaseQty * batch.unitCost)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (batch) => {
        const label = describeBatch(batch, state.referenceDate);
        return <Badge tone={label.tone}>{label.text}</Badge>;
      },
    },
    {
      key: 'actions',
      header: 'Aksi',
      cardRole: 'actions',
      render: (batch) =>
        batch.remainingBaseQty > 0 ? (
          <Button compact onClick={() => setTarget(batch)} aria-label={`Write-off batch ${batch.batchCode}`}>
            Write-off
          </Button>
        ) : (
          <span className="text-xs text-ink-secondary">—</span>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Produk
            <select className="field-input" value={productId} onChange={(event) => setProductId(event.target.value)}>
              <option value="">Semua produk</option>
              {state.products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.sku} — {product.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Status batch
            <select
              className="field-input"
              value={status}
              onChange={(event) => setStatus(event.target.value as BatchFilter)}
            >
              <option value="aktif">Aktif (layak jual)</option>
              <option value="karantina">Karantina (kedaluwarsa)</option>
              <option value="habis">Habis</option>
              <option value="writeoff">Sudah di-write-off</option>
              <option value="semua">Semua</option>
            </select>
          </label>
        </div>
        <p role="status" className="mt-3 border-t border-[#EFEFF6] pt-2.5 text-xs font-medium text-[#5B5B73]">
          <strong className="text-ink">{rows.length}</strong> batch ditampilkan · Urutan otomatis memakai{' '}
          <strong className="text-ink">FEFO (First Expired, First Out)</strong>: jika ada dua batch, batch yang
          kedaluwarsanya lebih dahulu dijual lebih dahulu.
        </p>
      </Card>

      {rows.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title="Tidak ada batch pada filter ini"
          description="Ubah filter produk atau status untuk melihat batch lainnya."
          action={
            <Button
              onClick={() => {
                setProductId('');
                setStatus('semua');
              }}
            >
              Tampilkan semua batch
            </Button>
          }
        />
      ) : (
        <ResponsiveTable caption="Daftar batch" columns={columns} rows={rows} rowKey={(batch) => batch.id} />
      )}

      <Modal
        open={target !== null}
        onClose={() => setTarget(null)}
        title="Write-off / karantina batch"
        description="Aksi ini menolkan sisa batch dan mencatat entri WRITE_OFF di kartu stok."
        footer={
          <>
            <Button onClick={() => setTarget(null)}>Batal</Button>
            <Button variant="danger" type="submit" form={FORM_ID}>
              Lanjut ke konfirmasi
            </Button>
          </>
        }
      >
        {target ? <WriteOffForm batch={target} onDone={() => setTarget(null)} /> : null}
      </Modal>
    </div>
  );
}
