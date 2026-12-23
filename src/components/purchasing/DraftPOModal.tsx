import { useMemo, useState } from 'react';
import { ArrowRight, Copy, FileSpreadsheet, Printer } from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useNav } from '../../state/NavContext.tsx';
import { formatDateID, formatInteger, formatRupiah } from '../../utils/format.ts';
import { buildDraftPOsBySupplier } from '../../utils/phase3Helpers.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { IntegerField } from '../ui/Fields.tsx';
import { Modal } from '../ui/Modal.tsx';
import { useToast } from '../ui/Toast.tsx';

interface DraftPOModalProps {
  open: boolean;
  onClose: () => void;
}

export function DraftPOModal({ open, onClose }: DraftPOModalProps) {
  const { state, supplierById } = useInventory();
  const { navigate } = useNav();
  const { notify } = useToast();
  const groups = useMemo(() => buildDraftPOsBySupplier(state), [state]);
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, string>>({});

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
    if (!group) {
      return;
    }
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
      `*DRAF PURCHASE ORDER — LAJUSTOK*`,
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

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Draf PO Otomatis per Supplier"
      description="Seluruh SKU di bawah reorder point dikelompokkan per supplier dalam satuan beli utama."
      footer={
        <>
          <Button onClick={onClose}>Tutup</Button>
          {groups.length > 0 ? (
            <Button variant="primary" onClick={() => window.print()}>
              <Printer aria-hidden="true" className="size-4" />
              Cetak Draf PO
            </Button>
          ) : null}
        </>
      }
    >
      <div className="print-area flex flex-col gap-4">
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/12 p-3 text-sm text-amber-200">
          <strong>Catatan status Draf:</strong> Draf PO ini hanya dokumen perencanaan dan{' '}
          <strong>belum menambah stok</strong>. Stok bertambah setelah barang benar-benar diterima melalui
          formulir <em>Stok Masuk (Terima PO)</em>.
        </div>

        <header className="hidden border-b border-white/20 pb-2 print:block">
          <p className="text-base font-bold">LajuStok — Draf Purchase Order (PO)</p>
          <p className="text-xs">
            Tanggal referensi: {formatDateID(state.referenceDate)} · Dokumen Data Demo
          </p>
        </header>

        {groups.length === 0 ? (
          <EmptyState
            icon={FileSpreadsheet}
            title="Tidak ada SKU di bawah reorder point"
            description="Semua SKU aktif saat ini memiliki stok layak jual yang cukup."
          />
        ) : (
          groups.map((group) => {
            const supplier = supplierById.get(group.supplierId);
            const groupTotal = group.items.reduce((sum, item) => {
              const qty = parseQty(getQtyText(item.productId, item.suggestedOrderQty));
              return sum + qty * item.purchaseUnitFactor * item.estimatedUnitCostBase;
            }, 0);

            return (
              <section
                key={group.supplierId}
                className="rounded-2xl border border-white/[0.08] bg-[#131726]/92 p-4"
              >
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2 border-b border-white/[0.08] pb-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">{group.supplierName}</h3>
                    <p className="text-xs text-slate-400">
                      Estimasi lead time: {formatInteger(group.leadTimeDays)} hari
                      {supplier ? ` · ${supplier.phone}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 text-right">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="brand">{group.items.length} SKU</Badge>
                      <Button compact className="no-print" onClick={() => copyWhatsAppPO(group.supplierId)}>
                        <Copy aria-hidden="true" className="size-3.5 text-emerald-300" />
                        Salin WA PO
                      </Button>
                    </div>
                    <p className="text-sm font-semibold text-slate-100">
                      Estimasi {formatRupiah(groupTotal)}
                    </p>
                  </div>
                </div>

                <ul className="divide-y divide-white/[0.07]">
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
                        className="grid gap-3 py-3 md:grid-cols-[1fr_10rem_auto] md:items-end"
                      >
                        <div>
                          <p className="text-sm font-medium text-slate-100">{item.productName}</p>
                          <p className="text-xs text-slate-400">
                            {item.sku} · Stok layak jual {formatInteger(item.availableStock)} / ROP{' '}
                            {formatInteger(item.reorderPoint)} · Target {formatInteger(item.targetStock)}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-400">
                            Ekuivalen: <strong className="text-slate-100">{formatInteger(baseEquiv)}</strong>{' '}
                            satuan dasar · Est. {formatRupiah(estSubtotal)}
                          </p>
                        </div>

                        <div className="no-print">
                          <IntegerField
                            label={`Order (${item.purchaseUnitName})`}
                            value={qtyText}
                            error={qtyError}
                            onValueChange={(next) =>
                              setQtyOverrides((current) => ({ ...current, [item.productId]: next }))
                            }
                          />
                        </div>

                        <div className="hidden text-right text-sm font-medium print:block">
                          {formatInteger(qtyNum)} {item.purchaseUnitName} ({formatInteger(baseEquiv)} dasar)
                        </div>

                        <div className="no-print">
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
              </section>
            );
          })
        )}
      </div>
    </Modal>
  );
}
