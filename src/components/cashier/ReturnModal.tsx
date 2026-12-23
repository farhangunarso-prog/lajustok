import { useState } from 'react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import type { ReturnCondition } from '../../types/inventory.ts';
import { formatInteger, formatRupiah } from '../../utils/format.ts';
import { getAlreadyReturnedBaseQty, processReturn } from '../../utils/inventoryEngine.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { IntegerField, SelectField, TextAreaField } from '../ui/Fields.tsx';
import { Modal } from '../ui/Modal.tsx';
import { useToast } from '../ui/Toast.tsx';

const FORM_ID = 'return-form';

function ReturnForm({ transactionId, onDone }: { transactionId: string; onDone: () => void }) {
  const { state, productById, run } = useInventory();
  const { permissions } = useRole();
  const { notify } = useToast();
  const tx = state.transactions.find((item) => item.id === transactionId);

  const lines = (tx?.items ?? []).map((item) => {
    const returned = getAlreadyReturnedBaseQty(state, transactionId, item.lineId);
    return { item, returned, remaining: item.baseQty - returned };
  });
  const returnable = lines.filter((line) => line.remaining > 0);

  const [lineId, setLineId] = useState(returnable[0]?.item.lineId ?? '');
  const [qty, setQty] = useState('');
  const [condition, setCondition] = useState<ReturnCondition>('SELLABLE');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);

  const selected = lines.find((line) => line.item.lineId === lineId);
  const selectedProduct = selected ? productById.get(selected.item.productId) : undefined;

  function buildInput() {
    return {
      transactionId,
      lineId,
      returnBaseQty: /^\d+$/.test(qty) ? Number(qty) : Number.NaN,
      condition,
      reason,
      timestamp: new Date().toISOString(),
      actorRole: permissions.label,
      actorName: permissions.actorName,
    };
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const check = processReturn(state, buildInput());
    if (!check.ok) {
      const byField: Record<string, string> = {};
      for (const error of check.errors) {
        byField[error.field] ??= error.message;
      }
      setErrors(byField);
      return;
    }
    setErrors({});
    setConfirming(true);
  }

  function handleConfirm() {
    const result = run((current) => processReturn(current, buildInput()));
    setConfirming(false);
    if (result.ok) {
      notify(
        'success',
        `Retur ${result.record.returnNumber} tersimpan (${result.record.condition === 'SELLABLE' ? 'layak jual, stok batch asal bertambah' : 'rusak, stok layak jual tidak bertambah'}). Refund ${formatRupiah(result.record.refundAmount)}.`,
      );
      onDone();
    } else {
      notify('error', result.errors[0]?.message ?? 'Retur gagal diproses.');
    }
  }

  if (!tx) {
    return <p className="text-sm text-[#5B5B73]">Transaksi tidak ditemukan.</p>;
  }

  return (
    <>
      <ul className="mb-4 divide-y divide-[#EFEFF6] rounded-xl border border-border bg-[#FAFAFE] text-sm">
        {lines.map((line) => (
          <li key={line.item.lineId} className="flex flex-wrap justify-between gap-2 px-3 py-2.5">
            <span className="font-semibold text-ink">{line.item.productName}</span>
            <span className="text-[#5B5B73]">
              Terjual {formatInteger(line.item.baseQty)} · diretur {formatInteger(line.returned)} · sisa{' '}
              <strong className="text-ink">{formatInteger(line.remaining)}</strong>
            </span>
          </li>
        ))}
      </ul>

      {returnable.length === 0 ? (
        <p className="rounded-xl border border-border bg-[#F4F3F9] p-3 text-sm text-[#5B5B73]">
          Seluruh item transaksi ini sudah diretur penuh.
        </p>
      ) : (
        <form id={FORM_ID} noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
          <SelectField
            label="Item yang diretur"
            required
            value={lineId}
            error={errors.lineId}
            onChange={(event) => {
              setLineId(event.target.value);
              setErrors({});
            }}
          >
            {returnable.map((line) => (
              <option key={line.item.lineId} value={line.item.lineId}>
                {line.item.productName} (maks. {formatInteger(line.remaining)})
              </option>
            ))}
          </SelectField>
          <IntegerField
            label={`Jumlah retur (${selectedProduct?.baseUnit ?? 'satuan dasar'})`}
            required
            value={qty}
            error={errors.returnBaseQty}
            hint={selected ? `Maksimal ${formatInteger(selected.remaining)} ${selectedProduct?.baseUnit ?? ''}` : undefined}
            onValueChange={setQty}
          />
          <fieldset className="flex flex-col gap-1.5 rounded-xl border border-border bg-[#FAFAFE] p-3">
            <legend className="px-1 text-sm font-bold text-ink">Kondisi barang</legend>
            <label className="flex min-h-11 items-start gap-2.5 text-sm text-ink">
              <input
                type="radio"
                name="return-condition"
                checked={condition === 'SELLABLE'}
                onChange={() => setCondition('SELLABLE')}
                className="mt-1 size-5 accent-accent-accessible"
              />
              <span>
                <strong>Layak jual</strong> — kembali ke batch asal dan menambah stok layak jual
              </span>
            </label>
            <label className="flex min-h-11 items-start gap-2.5 text-sm text-ink">
              <input
                type="radio"
                name="return-condition"
                checked={condition === 'DAMAGED'}
                onChange={() => setCondition('DAMAGED')}
                className="mt-1 size-5 accent-accent-accessible"
              />
              <span>
                <strong>Rusak</strong> — dicatat sebagai retur rusak, stok layak jual tidak bertambah
              </span>
            </label>
          </fieldset>
          <TextAreaField
            label="Alasan retur"
            required
            value={reason}
            error={errors.reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </form>
      )}

      <ConfirmDialog
        open={confirming}
        title="Konfirmasi retur"
        message={`Retur ${qty} ${selectedProduct?.baseUnit ?? 'unit'} ${selected?.item.productName ?? ''} sebagai barang ${condition === 'SELLABLE' ? 'layak jual (stok batch asal bertambah)' : 'rusak (stok layak jual tidak bertambah)'}. Entri kompensasi akan dicatat di kartu stok dan tidak dapat dihapus.`}
        confirmLabel="Proses retur"
        onConfirm={handleConfirm}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

interface ReturnModalProps {
  transactionId: string | null;
  onClose: () => void;
}

export function ReturnModal({ transactionId, onClose }: ReturnModalProps) {
  const { state } = useInventory();
  const tx = state.transactions.find((item) => item.id === transactionId);
  return (
    <Modal
      open={transactionId !== null}
      onClose={onClose}
      size="lg"
      title={tx ? `Retur ${tx.invoiceNumber}` : 'Retur transaksi'}
      description="Retur sebagian diperbolehkan. Jumlah tidak boleh melebihi qty terjual dikurangi qty yang sudah diretur."
      footer={
        <>
          <Button onClick={onClose}>Batal</Button>
          <Button variant="primary" type="submit" form={FORM_ID}>
            Lanjut ke konfirmasi
          </Button>
        </>
      }
    >
      {transactionId ? <ReturnForm transactionId={transactionId} onDone={onClose} /> : null}
    </Modal>
  );
}
