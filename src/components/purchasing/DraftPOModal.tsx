import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Copy, FileSpreadsheet, Printer, X } from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useNav } from '../../state/NavContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import { formatDateID, formatInteger, formatRupiah } from '../../utils/format.ts';
import { buildDraftPOsBySupplier } from '../../utils/phase3Helpers.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { IntegerField } from '../ui/Fields.tsx';
import { useToast } from '../ui/Toast.tsx';

interface DraftPOModalProps {
  open: boolean;
  onClose: () => void;
}

const PO_PAGE_STYLE_ID = 'lajustok-po-page-style';

export function DraftPOModal({ open, onClose }: DraftPOModalProps) {
  const { state, supplierById } = useInventory();
  const { navigate } = useNav();
  const { permissions } = useRole();
  const { notify } = useToast();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pointerDownOnBackdrop = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = useId();
  const descId = useId();

  const groups = useMemo(() => buildDraftPOsBySupplier(state), [state]);
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, string>>({});

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return undefined;
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();

    // Scoped Escape listener active strictly while this dialog is open & top-layer,
    // ensuring consistent Escape dismissal without double listeners or affecting other modals.
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && dialog.open) {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      if (dialog.open) dialog.close();
      prev?.focus();
    };
  }, [open]);

  // Inject @page A4 khusus saat modal Draft PO terbuka agar hasil cetak/PDF rapi & tidak terpotong.
  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    let styleEl = document.getElementById(PO_PAGE_STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = PO_PAGE_STYLE_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = '@page { size: A4 portrait; margin: 12mm; }';
    return () => {
      styleEl?.remove();
    };
  }, [open]);

  function getQtyText(productId: string, defaultQty: number): string {
    return qtyOverrides[productId] ?? String(defaultQty);
  }

  function parseQty(text: string): number {
    return /^\d+$/.test(text) ? Number(text) : 0;
  }

  function forwardToReceive(params: {
    supplierId: string;
    productId: string;
    unitName: string;
    qty: number;
    unitCostBase: number;
    productName: string;
  }) {
    if (!Number.isInteger(params.qty) || params.qty <= 0) {
      notify('error', `Jumlah order untuk ${params.productName} harus bilangan bulat lebih dari 0.`);
      return;
    }
    onClose();
    navigate('stok-masuk', {
      prefillPo: {
        supplierId: params.supplierId,
        productId: params.productId,
        unitName: params.unitName,
        qty: params.qty,
        unitCostBase: params.unitCostBase,
      },
    });
    notify('info', `Formulir Terima PO diisi otomatis untuk ${params.productName}.`);
  }

  async function copyWhatsAppPO(groupId: string) {
    const group = groups.find((g) => g.supplierId === groupId);
    if (!group) return;
    const lines = group.items.map((item, idx) => {
      const qty = parseQty(getQtyText(item.productId, item.suggestedOrderQty));
      const baseEq = qty * item.purchaseUnitFactor;
      const sub = baseEq * item.estimatedUnitCostBase;
      return `${idx + 1}. ${item.productName} (${item.sku}) — ${formatInteger(qty)} ${item.purchaseUnitName} (${formatInteger(baseEq)} dasar) · Est. ${formatRupiah(sub)}`;
    });
    const total = group.items.reduce((sum, item) => {
      const qty = parseQty(getQtyText(item.productId, item.suggestedOrderQty));
      return sum + qty * item.purchaseUnitFactor * item.estimatedUnitCostBase;
    }, 0);
    const message = [
      `*DRAFT PURCHASE ORDER — LAJUSTOK*`,
      `Tanggal: ${formatDateID(state.referenceDate)}`,
      `Kepada: ${group.supplierName}`,
      ``,
      ...lines,
      ``,
      `*Total Estimasi: ${formatRupiah(total)}*`,
      `Mohon konfirmasi ketersediaan stok & jadwal kirim (est. ${group.leadTimeDays} hari). Terima kasih.`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(message);
      notify('success', `Format PO WhatsApp untuk ${group.supplierName} disalin ke clipboard.`);
    } catch {
      notify('error', 'Gagal menyalin ke clipboard — periksa izin browser.');
    }
  }

  if (!open || typeof document === 'undefined') return null;

  const modalNode = (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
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
      className="animate-dialog-in m-auto w-[calc(100%-1rem)] max-w-4xl overflow-hidden rounded-2xl border border-border bg-white text-ink shadow-[0_24px_64px_-16px_rgb(23_20_50/0.35)] sm:w-[calc(100%-1.5rem)]"
    >
      <div className="flex max-h-[90dvh] flex-col">
        <header className="no-print flex items-start justify-between gap-3 border-b border-border bg-white px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-bold text-ink">
              Draft Purchase Order per Supplier
            </h2>
            <p id={descId} className="mt-0.5 text-xs text-[#5B5B73] sm:text-sm">
              SKU di bawah reorder point dikelompokkan per supplier dalam satuan beli utama.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="-mr-1.5 inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-xl text-[#5B5B73] transition-colors hover:bg-surface-subtle hover:text-ink"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-3.5 py-3.5 sm:px-5 sm:py-4">
          <div className="po-print-area flex flex-col gap-4">
            <div className="no-print rounded-xl border border-[#FED7AA] bg-accent-soft px-3 py-2.5 text-xs text-[#B54708] sm:text-sm">
              <strong>Status Draft:</strong> Dokumen perencanaan ini <strong>belum menambah stok</strong>. Stok bertambah setelah barang diterima melalui <em>Stok Masuk (Terima PO)</em>.
            </div>

            {groups.length === 0 ? (
              <EmptyState
                icon={FileSpreadsheet}
                title="Tidak ada SKU di bawah reorder point"
                description="Semua SKU aktif saat ini memiliki stok layak jual yang cukup."
              />
            ) : (
              groups.map((group, groupIndex) => {
                const supplier = supplierById.get(group.supplierId);
                const totalItems = group.items.reduce(
                  (sum, item) => sum + parseQty(getQtyText(item.productId, item.suggestedOrderQty)),
                  0,
                );
                const groupTotal = group.items.reduce((sum, item) => {
                  const qty = parseQty(getQtyText(item.productId, item.suggestedOrderQty));
                  return sum + qty * item.purchaseUnitFactor * item.estimatedUnitCostBase;
                }, 0);

                return (
                  <section
                    key={group.supplierId}
                    className={`po-supplier-block rounded-2xl border border-border bg-[#FAFAFE] p-3.5 sm:p-4 ${
                      groupIndex > 0 ? 'print:mt-6' : ''
                    }`}
                  >
                    {/* Header Dokumen PO (tampil penuh saat cetak A4) */}
                    <div className="hidden border-b-2 border-[#202033] pb-3 print:mb-4 print:flex print:items-start print:justify-between">
                      <div>
                        <p className="text-lg font-extrabold tracking-tight text-black">LAJUSTOK</p>
                        <p className="text-[11px] text-[#475569]">
                          Sistem Manajemen Inventori &amp; Operasional UKM
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-base font-extrabold tracking-wide text-black">
                          DRAFT PURCHASE ORDER
                        </p>
                        <p className="text-[11px] text-[#475569]">
                          Tanggal: {formatDateID(state.referenceDate)} · Status: DRAFT
                        </p>
                      </div>
                    </div>

                    {/* Info Supplier */}
                    <div className="mb-3 flex flex-col gap-2 border-b border-border pb-2.5 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <p className="hidden text-[10px] font-bold uppercase tracking-wider text-[#475569] print:block">
                          Kepada Supplier
                        </p>
                        <h3 className="text-sm font-bold text-ink">{group.supplierName}</h3>
                        <p className="mt-0.5 text-xs text-[#5B5B73]">
                          Lead time: {formatInteger(group.leadTimeDays)} hari
                          {supplier?.phone ? ` · Telp: ${supplier.phone}` : ''}
                        </p>
                        {supplier?.address ? (
                          <p className="mt-0.5 text-xs text-[#5B5B73]">{supplier.address}</p>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 sm:flex-col sm:items-end sm:text-right">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone="brand">{group.items.length} SKU</Badge>
                          <Button compact className="no-print" onClick={() => copyWhatsAppPO(group.supplierId)}>
                            <Copy aria-hidden="true" className="size-3.5 text-mint-ink" />
                            Salin WA PO
                          </Button>
                        </div>
                        <p className="text-sm font-extrabold tabular-nums text-ink">
                          Est. {formatRupiah(groupTotal)}
                        </p>
                      </div>
                    </div>

                    {/* Tampilan Interaktif Layar (Desktop & Mobile) */}
                    <ul className="no-print divide-y divide-[#EFEFF6]">
                      {group.items.map((item) => {
                        const qtyText = getQtyText(item.productId, item.suggestedOrderQty);
                        const qtyNum = parseQty(qtyText);
                        const baseEquiv = qtyNum * item.purchaseUnitFactor;
                        const estSubtotal = baseEquiv * item.estimatedUnitCostBase;
                        const qtyError =
                          qtyNum <= 0 ? 'Jumlah order harus bilangan bulat > 0.' : undefined;

                        return (
                          <li
                            key={item.productId}
                            className="grid gap-2.5 py-3 sm:grid-cols-[minmax(0,1fr)_9.5rem_auto] sm:items-end sm:gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-ink">{item.productName}</p>
                              <p className="mt-0.5 text-xs text-[#5B5B73]">
                                {item.sku} · Stok {formatInteger(item.availableStock)} / ROP{' '}
                                {formatInteger(item.reorderPoint)} · Target {formatInteger(item.targetStock)}
                              </p>
                              <p className="mt-0.5 text-xs tabular-nums text-[#5B5B73]">
                                Ekuivalen <strong className="text-ink">{formatInteger(baseEquiv)}</strong> dasar · Est.{' '}
                                <strong className="text-ink">{formatRupiah(estSubtotal)}</strong>
                              </p>
                            </div>

                            <div className="grid grid-cols-[1fr_auto] items-end gap-2 sm:contents">
                              <IntegerField
                                label={`Order (${item.purchaseUnitName})`}
                                value={qtyText}
                                error={qtyError}
                                onValueChange={(next) =>
                                  setQtyOverrides((current) => ({ ...current, [item.productId]: next }))
                                }
                              />

                              <Button
                                compact
                                variant="primary"
                                disabled={qtyNum <= 0}
                                onClick={() =>
                                  forwardToReceive({
                                    supplierId: group.supplierId,
                                    productId: item.productId,
                                    unitName: item.purchaseUnitName,
                                    qty: qtyNum,
                                    unitCostBase: item.estimatedUnitCostBase,
                                    productName: item.productName,
                                  })
                                }
                              >
                                Terima PO
                                <ArrowRight aria-hidden="true" className="size-4" />
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>

                    {/* Tabel A4 Terstruktur Khusus Cetak / PDF */}
                    <table className="hidden w-full border-collapse text-xs print:table">
                      <thead>
                        <tr className="border-y border-[#94a3b8] text-left">
                          <th className="w-8 py-2 pr-2 font-bold">No.</th>
                          <th className="w-24 py-2 pr-2 font-bold">Kode</th>
                          <th className="py-2 pr-2 font-bold">Nama Produk</th>
                          <th className="w-20 py-2 pr-2 font-bold">Satuan</th>
                          <th className="w-16 py-2 pr-2 text-right font-bold">Jumlah</th>
                          <th className="w-28 py-2 pr-2 text-right font-bold">Harga Satuan</th>
                          <th className="w-32 py-2 text-right font-bold">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.items.map((item, idx) => {
                          const qtyNum = parseQty(getQtyText(item.productId, item.suggestedOrderQty));
                          const unitPrice = item.purchaseUnitFactor * item.estimatedUnitCostBase;
                          const subtotal = qtyNum * unitPrice;
                          return (
                            <tr key={`print-${item.productId}`} className="border-b border-[#cbd5e1] align-top">
                              <td className="py-2 pr-2 tabular-nums">{idx + 1}</td>
                              <td className="py-2 pr-2 font-mono text-[11px]">{item.sku}</td>
                              <td className="py-2 pr-2">{item.productName}</td>
                              <td className="py-2 pr-2">{item.purchaseUnitName}</td>
                              <td className="py-2 pr-2 text-right tabular-nums">{formatInteger(qtyNum)}</td>
                              <td className="py-2 pr-2 text-right tabular-nums">{formatRupiah(unitPrice)}</td>
                              <td className="py-2 text-right font-semibold tabular-nums">{formatRupiah(subtotal)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>

                    {/* Ringkasan Cetak */}
                    <div className="mt-3 hidden justify-end print:flex">
                      <dl className="w-72 space-y-1 text-xs tabular-nums">
                        <div className="flex justify-between">
                          <dt>Total SKU</dt>
                          <dd className="font-semibold">{formatInteger(group.items.length)}</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt>Total Item Pesanan</dt>
                          <dd className="font-semibold">{formatInteger(totalItems)}</dd>
                        </div>
                        <div className="flex justify-between border-t border-[#94a3b8] pt-1.5 text-sm font-extrabold">
                          <dt>Total Estimasi</dt>
                          <dd>{formatRupiah(groupTotal)}</dd>
                        </div>
                      </dl>
                    </div>

                    {/* Footer & Area Persetujuan Cetak */}
                    <footer className="mt-6 hidden border-t border-[#cbd5e1] pt-3 text-[11px] text-[#475569] print:block">
                      <p>
                        <strong>Catatan:</strong> Dokumen ini merupakan <strong>DRAFT</strong> perencanaan pengadaan dan belum menambah stok sampai barang diterima pada modul Stok Masuk (Terima PO).
                      </p>
                      <div className="mt-5 grid grid-cols-2 gap-8 text-center">
                        <div>
                          <p>Dibuat oleh</p>
                          <div className="mt-10 border-t border-[#94a3b8] pt-1 font-semibold text-black">
                            {permissions.actorName} ({permissions.label})
                          </div>
                        </div>
                        <div>
                          <p>Disetujui oleh</p>
                          <div className="mt-10 border-t border-[#94a3b8] pt-1 font-semibold text-black">
                            ( ________________________ )
                          </div>
                        </div>
                      </div>
                    </footer>
                  </section>
                );
              })
            )}
          </div>
        </div>

        <footer className="no-print flex flex-wrap justify-end gap-2 border-t border-border bg-canvas px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
          <Button onClick={onClose}>Tutup</Button>
          {groups.length > 0 ? (
            <Button variant="primary" onClick={() => window.print()}>
              <Printer aria-hidden="true" className="size-4" />
              Cetak Draft PO
            </Button>
          ) : null}
        </footer>
      </div>
    </dialog>
  );

  return createPortal(modalNode, document.body);
}
