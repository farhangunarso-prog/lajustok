import { useEffect, useId, useRef, useState } from 'react';
import { Check, ClipboardList, Copy, MessageCircle, Printer, X } from 'lucide-react';
import { useInventory } from '../state/InventoryContext.tsx';
import { useNav } from '../state/NavContext.tsx';
import { useRole } from '../state/RoleContext.tsx';
import type { Transaction } from '../types/inventory.ts';
import { formatDateID, formatDateTimeID, formatInteger, formatRupiah } from '../utils/format.ts';
import { Button } from './ui/Button.tsx';
import { useToast } from './ui/Toast.tsx';

export type ReceiptPaperSize = '58mm' | '80mm' | 'A4';

interface ReceiptModalProps {
  readonly transactionId: string | null;
  readonly onClose: () => void;
}

const PAYMENT_LABEL: Record<Transaction['paymentMethod'], string> = {
  TUNAI: 'Tunai',
  QRIS: 'QRIS',
  TRANSFER: 'Transfer',
};

const PAPER_WIDTH_CLASS: Record<ReceiptPaperSize, string> = {
  '58mm': 'max-w-[270px] text-[11px]',
  '80mm': 'max-w-[356px] text-xs',
  A4: 'max-w-[680px] text-sm',
};

function buildReceiptPlainText(tx: Transaction, roleLabel: string, paidAmount: number, whatsapp: boolean): string {
  const b = (text: string) => (whatsapp ? `*${text}*` : text);
  const change = Math.max(0, paidAmount - tx.totalRevenue);
  const lines: string[] = [
    b('LAJUSTOK — Distributor Bahan Kafe & Toko Kue'),
    `No. Nota: ${tx.invoiceNumber}`,
    `Waktu: ${formatDateTimeID(tx.createdAt)}`,
    `Pelanggan: ${tx.customerName}`,
    `Peran: ${roleLabel} (Mode Demo Lokal)`,
    '--------------------------------',
  ];

  for (const item of tx.items) {
    lines.push(`${b(item.productName)}`);
    lines.push(
      `  ${formatInteger(item.inputQty)} ${item.unitName} × ${formatRupiah(item.unitPriceBase)} (${item.priceTier === 'WHOLESALE' ? 'Grosir' : 'Eceran'}) = ${formatRupiah(item.lineRevenue)}`,
    );
    const fefoDetail = item.allocations
      .map((a) => `${a.batchCode} (${formatInteger(a.allocatedBaseQty)}, Exp ${formatDateID(a.expiryDate)})`)
      .join(' + ');
    lines.push(`  FEFO: ${fefoDetail}`);
  }

  lines.push('--------------------------------');
  lines.push(`Subtotal: ${formatRupiah(tx.subtotalRevenue)}`);
  lines.push(`Diskon: -${formatRupiah(tx.totalDiscount)}`);
  lines.push(`${b(`TOTAL: ${formatRupiah(tx.totalRevenue)}`)}`);
  lines.push(`Bayar (${PAYMENT_LABEL[tx.paymentMethod]}): ${formatRupiah(paidAmount)}`);
  lines.push(`Kembalian: ${formatRupiah(change)}`);
  lines.push('');
  lines.push('Terima kasih telah berbelanja di LajuStok.');
  return lines.join('\n');
}

/**
 * Preview Modal Nota Interaktif (58mm / 80mm / A4):
 * Shell gelap LajuStok (#0F1322) + kertas struk putih kontras, scroll aman tanpa terpotong.
 */
export function ReceiptModal({ transactionId, onClose }: ReceiptModalProps) {
  const { state } = useInventory();
  const { navigate } = useNav();
  const { permissions } = useRole();
  const { notify } = useToast();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pointerDownOnBackdrop = useRef(false);
  const titleId = useId();

  const [paperSize, setPaperSize] = useState<ReceiptPaperSize>('80mm');
  const [copied, setCopied] = useState(false);

  const tx = state.transactions.find((item) => item.id === transactionId);
  const returns = state.returns.filter((item) => item.transactionId === transactionId);
  const open = tx !== undefined;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) {
      return undefined;
    }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) {
      dialog.showModal();
    }
    return () => {
      if (dialog.open) {
        dialog.close();
      }
      previous?.focus();
    };
  }, [open]);

  const roleLabel = tx?.actorRole ?? permissions.label;
  const paidAmount = tx ? (tx.cashReceived ?? tx.totalRevenue) : 0;
  const changeAmount = tx ? Math.max(0, paidAmount - tx.totalRevenue) : 0;

  async function handleCopyText() {
    if (!tx) {
      return;
    }
    const text = buildReceiptPlainText(tx, roleLabel, paidAmount, false);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      notify('success', 'Teks nota berhasil disalin ke clipboard.');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      notify('error', 'Gagal menyalin teks nota — periksa izin clipboard browser.');
    }
  }

  function handleOpenWhatsApp() {
    if (!tx) {
      return;
    }
    const text = buildReceiptPlainText(tx, roleLabel, paidAmount, true);
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  function handleViewInLedger() {
    if (!tx) {
      return;
    }
    onClose();
    navigate('kartu-stok', { stockCardTab: 'ledger', ledgerRefQuery: tx.invoiceNumber });
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        pointerDownOnBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && pointerDownOnBackdrop.current) {
          onClose();
        }
        pointerDownOnBackdrop.current = false;
      }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-3xl overflow-hidden rounded-2xl border border-white/10 bg-[#0F1322] text-slate-100 shadow-[0_28px_70px_-16px_rgb(0_0_0/0.85)] animate-dialog-in"
    >
      {tx ? (
        <div className="flex max-h-[92dvh] flex-col">
          {/* Header & Toolbar ukuran kertas (print:hidden) */}
          <header className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#131726]/90 px-4 py-3 md:px-5">
            <div>
              <h2 id={titleId} className="text-base font-semibold text-white">
                Nota Transaksi
              </h2>
              <p className="text-xs text-slate-400">
                {tx.invoiceNumber} · Pratinjau cetak interaktif
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div
                role="group"
                aria-label="Pilih ukuran kertas nota"
                className="inline-flex rounded-xl border border-white/10 bg-[#0B0E17] p-0.5"
              >
                {(['58mm', '80mm', 'A4'] as const).map((size) => (
                  <button
                    key={size}
                    type="button"
                    aria-pressed={paperSize === size}
                    onClick={() => setPaperSize(size)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      paperSize === size
                        ? 'bg-indigo-500 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {size}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup pratinjau nota"
                className="inline-flex size-10 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            </div>
          </header>

          {/* Kontainer scroll aman tanpa items-center agar atas & bawah struk tidak pernah terpotong */}
          <div className="flex-1 overflow-y-auto bg-[#0B0E17]/75 px-4 py-6">
            <article
              className={`print-area mx-auto w-full bg-white text-slate-900 shadow-2xl transition-all duration-200 ${
                PAPER_WIDTH_CLASS[paperSize]
              } ${
                paperSize === 'A4'
                  ? 'rounded-xl border border-slate-200 p-6 md:p-8'
                  : 'rounded-sm border-y-4 border-dashed border-slate-300 p-4'
              }`}
            >
              {/* Header Kertas Struk */}
              <header
                className={`border-b border-dashed border-slate-300 pb-3 ${
                  paperSize === 'A4' ? 'flex flex-wrap items-start justify-between gap-3 text-left' : 'text-center'
                }`}
              >
                <div>
                  <p className={`${paperSize === 'A4' ? 'text-lg' : 'text-sm'} font-bold tracking-tight text-slate-950`}>
                    LajuStok
                  </p>
                  <p className="text-[11px] text-slate-600">Distributor Bahan Baku Kafe & Toko Kue</p>
                </div>
                <span className="mt-1 inline-block rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                  Mode Demo Lokal
                </span>
              </header>

              {/* Metadata Transaksi */}
              <dl className="my-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-b border-dashed border-slate-300 pb-3 text-[11px]">
                <dt className="text-slate-600">No. Nota</dt>
                <dd className="text-right font-semibold tabular-nums text-slate-950">{tx.invoiceNumber}</dd>
                <dt className="text-slate-600">Waktu</dt>
                <dd className="text-right tabular-nums text-slate-800">{formatDateTimeID(tx.createdAt)}</dd>
                <dt className="text-slate-600">Pelanggan</dt>
                <dd className="text-right font-medium text-slate-900">{tx.customerName}</dd>
                <dt className="text-slate-600">Peran Aktif</dt>
                <dd className="text-right font-medium text-slate-900">{roleLabel}</dd>
              </dl>

              {/* Daftar Item + Alokasi Batch FEFO */}
              <ul className="divide-y divide-dashed divide-slate-300 border-b border-dashed border-slate-300">
                {tx.items.map((item) => (
                  <li key={item.lineId} className="py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-slate-950">{item.productName}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-slate-950">
                        {formatRupiah(item.lineRevenue)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] tabular-nums text-slate-600">
                      {formatInteger(item.inputQty)} {item.unitName}
                      {item.unitFactor > 1 ? ` (${formatInteger(item.baseQty)} dasar)` : ''} ×{' '}
                      {formatRupiah(item.unitPriceBase)} · {item.priceTier === 'WHOLESALE' ? 'Grosir' : 'Eceran'}
                    </p>
                    <p className="mt-1 rounded bg-slate-100 px-2 py-1 text-[10px] tabular-nums text-slate-700">
                      Batch FEFO:{' '}
                      {item.allocations
                        .map(
                          (allocation) =>
                            `${allocation.batchCode} (${formatInteger(allocation.allocatedBaseQty)}) · Exp ${formatDateID(allocation.expiryDate)}`,
                        )
                        .join(' + ')}
                    </p>
                  </li>
                ))}
              </ul>

              {/* Ringkasan Pembayaran */}
              <dl className="mt-3 flex flex-col gap-1 tabular-nums">
                <div className="flex justify-between text-slate-700">
                  <dt>Subtotal</dt>
                  <dd>{formatRupiah(tx.subtotalRevenue)}</dd>
                </div>
                <div className="flex justify-between text-slate-700">
                  <dt>Diskon</dt>
                  <dd>-{formatRupiah(tx.totalDiscount)}</dd>
                </div>
                <div className="mt-1 flex justify-between border-t border-slate-300 pt-1.5 text-sm font-bold text-slate-950">
                  <dt>Total</dt>
                  <dd>{formatRupiah(tx.totalRevenue)}</dd>
                </div>
                <div className="flex justify-between text-[11px] text-slate-700">
                  <dt>Metode Bayar ({PAYMENT_LABEL[tx.paymentMethod]})</dt>
                  <dd>{formatRupiah(paidAmount)}</dd>
                </div>
                <div className="flex justify-between text-[11px] text-slate-700">
                  <dt>Kembalian</dt>
                  <dd>{formatRupiah(changeAmount)}</dd>
                </div>
              </dl>

              {returns.length > 0 ? (
                <div className="mt-3 border-t border-dashed border-slate-300 pt-2 text-[11px] text-slate-700">
                  <p className="font-semibold text-slate-900">Retur Tercatat</p>
                  <ul>
                    {returns.map((item) => (
                      <li key={item.id}>
                        {item.returnNumber}: {formatInteger(item.baseQty)} unit ·{' '}
                        {item.condition === 'SELLABLE' ? 'layak jual' : 'rusak'} · refund{' '}
                        {formatRupiah(item.refundAmount)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <footer className="mt-4 border-t border-dashed border-slate-300 pt-3 text-center">
                <p className="text-[11px] text-slate-600">
                  Terima kasih. Stok tercatat otomatis pada ledger FEFO permanen.
                </p>
                {permissions.allowedViews.includes('kartu-stok') ? (
                  <button
                    type="button"
                    onClick={handleViewInLedger}
                    className="no-print mt-2 inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-100"
                  >
                    <ClipboardList aria-hidden="true" className="size-3.5" />
                    Lihat di Kartu Stok
                  </button>
                ) : null}
              </footer>
            </article>
          </div>

          {/* Footer Aksi Modal (print:hidden) */}
          <footer className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#131726]/95 px-4 py-3 md:px-5">
            <Button onClick={onClose}>Tutup</Button>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={handleCopyText}>
                {copied ? (
                  <Check aria-hidden="true" className="size-4 text-emerald-400" />
                ) : (
                  <Copy aria-hidden="true" className="size-4" />
                )}
                {copied ? 'Tersalin!' : 'Salin Teks'}
              </Button>
              <Button onClick={handleOpenWhatsApp}>
                <MessageCircle aria-hidden="true" className="size-4 text-emerald-400" />
                Kirim WhatsApp
              </Button>
              <Button variant="primary" onClick={() => window.print()}>
                <Printer aria-hidden="true" className="size-4" />
                Cetak / Simpan PDF
              </Button>
            </div>
          </footer>
        </div>
      ) : null}
    </dialog>
  );
}
