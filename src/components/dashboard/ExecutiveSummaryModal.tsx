import { useEffect, useId, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { formatDateID, formatInteger, formatRupiah } from '../../utils/format.ts';
import { isBatchSellable } from '../../utils/inventoryEngine.ts';
import { getFefoPromoSuggestions, verifyLedgerIntegrity } from '../../utils/phase3Helpers.ts';
import { computePeriodKpiSummary } from '../../utils/presentation.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';

interface ExecutiveSummaryModalProps {
  open: boolean;
  onClose: () => void;
}

const EXEC_PAGE_STYLE_ID = 'lajustok-exec-page-style';

/**
 * One-Click Executive Summary siap cetak / simpan PDF A4 rapi.
 * Di-portal ke document.body agar #root dapat disembunyikan penuh saat @media print.
 */
export function ExecutiveSummaryModal({ open, onClose }: ExecutiveSummaryModalProps) {
  const { state, metrics } = useInventory();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pointerDownOnBackdrop = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return undefined;
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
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

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    let styleEl = document.getElementById(EXEC_PAGE_STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = EXEC_PAGE_STYLE_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = '@page { size: A4 portrait; margin: 12mm; }';
    return () => {
      styleEl?.remove();
    };
  }, [open]);

  const summary = useMemo(() => {
    const period30 = computePeriodKpiSummary(state, 30);
    const grossMarginPct =
      period30.totalRevenue > 0 ? Math.round((period30.grossProfit / period30.totalRevenue) * 1000) / 10 : 0;
    const activeProducts = state.products.filter((p) => p.isActive).length;
    const stockHealthPct =
      activeProducts > 0
        ? Math.round(((activeProducts - metrics.lowStockProductCount) / activeProducts) * 100)
        : 100;
    const sellableBatchCount = state.batches.filter((b) => isBatchSellable(b, state.referenceDate)).length;
    const promo = getFefoPromoSuggestions(state);
    const integrity = verifyLedgerIntegrity(state);

    const topMovers = state.products
      .map((product) => ({
        product,
        sold30d: metrics.byProduct.get(product.id)?.soldBaseQty30d ?? 0,
        available: metrics.byProduct.get(product.id)?.availableStock ?? 0,
      }))
      .filter((row) => row.sold30d > 0)
      .toSorted((a, b) => b.sold30d - a.sold30d)
      .slice(0, 5);

    return {
      periodRevenue: period30.totalRevenue,
      periodGrossProfit: period30.grossProfit,
      grossMarginPct,
      activeProducts,
      stockHealthPct,
      sellableBatchCount,
      promo,
      integrity,
      topMovers,
    };
  }, [state, metrics]);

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
        <header className="no-print flex items-start justify-between gap-3 border-b border-border bg-white px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-bold text-ink">
              Ringkasan Eksekutif &amp; Dampak Efisiensi
            </h2>
            <p id={descId} className="mt-0.5 text-sm text-[#5B5B73]">
              Laporan ringkas siap cetak / simpan sebagai PDF untuk manajemen dan evaluasi bisnis.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="-mr-2 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-[#5B5B73] transition-colors hover:bg-surface-subtle hover:text-ink"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          <article className="exec-summary-print-area flex flex-col gap-4 text-sm text-ink">
            <header className="flex flex-wrap items-start justify-between gap-2 border-b-2 border-[#211D49] pb-3">
              <div>
                <p className="text-lg font-extrabold text-sidebar">LAJUSTOK — Executive Summary Report</p>
                <p className="text-xs text-[#5B5B73]">
                  Periode 30 hari berakhir {formatDateID(state.referenceDate)} · Data Simulasi Operasional UKM
                </p>
              </div>
              <Badge tone={summary.integrity.isConsistent ? 'success' : 'danger'}>
                Audit Ledger: {summary.integrity.isConsistent ? '100% Konsisten' : 'Perlu Cek'}
              </Badge>
            </header>

            <section className="exec-kpi-grid grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="exec-no-break min-w-0 rounded-xl border border-[#FED7AA] bg-[#FFF8F3] p-3">
                <p className="text-xs font-medium text-[#5B5B73]">Omzet Bersih</p>
                <p className="mt-1 wrap-break-word text-base font-extrabold tabular-nums text-ink sm:text-lg">
                  {formatRupiah(summary.periodRevenue)}
                </p>
              </div>
              <div className="exec-no-break min-w-0 rounded-xl border border-[#DDD6FE] bg-[#FAF8FF] p-3">
                <p className="text-xs font-medium text-[#5B5B73]">Laba Kotor · Margin</p>
                <p className="mt-1 wrap-break-word text-base font-extrabold tabular-nums text-ink sm:text-lg">
                  {formatRupiah(summary.periodGrossProfit)}
                </p>
                <p className="text-xs font-semibold text-mint-ink">{summary.grossMarginPct}% margin HPP batch</p>
              </div>
              <div className="exec-no-break min-w-0 rounded-xl border border-[#B8E5D3] bg-[#F2FBF7] p-3">
                <p className="text-xs font-medium text-[#5B5B73]">Kesehatan Stok</p>
                <p className="mt-1 text-base font-extrabold tabular-nums text-ink sm:text-lg">{summary.stockHealthPct}%</p>
                <p className="text-xs text-[#5B5B73]">{formatInteger(metrics.lowStockProductCount)} SKU di bawah ROP</p>
              </div>
              <div className="exec-no-break min-w-0 rounded-xl border border-[#BFDBFE] bg-[#F4F8FF] p-3">
                <p className="text-xs font-medium text-[#5B5B73]">Nilai Terpantau FEFO</p>
                <p className="mt-1 wrap-break-word text-base font-extrabold tabular-nums text-ink sm:text-lg">
                  {formatRupiah(summary.promo.totalAtRiskValue)}
                </p>
                <p className="text-xs font-semibold text-[#B54708]">{formatInteger(summary.promo.suggestions.length)} batch ≤ 30 hari</p>
              </div>
            </section>

            <section className="exec-two-col grid gap-4 md:grid-cols-2">
              <div className="exec-no-break rounded-xl border border-border bg-[#FAFAFE] p-4">
                <h3 className="mb-2 text-sm font-bold text-ink">Top 5 SKU Bergerak Cepat (30 Hari)</h3>
                <ul className="divide-y divide-[#EFEFF6] text-xs">
                  {summary.topMovers.map((row) => (
                    <li key={row.product.id} className="exec-no-break flex items-center justify-between gap-2 py-2">
                      <span className="truncate font-semibold text-ink">{row.product.name}</span>
                      <span className="shrink-0 tabular-nums text-[#5B5B73]">
                        Terjual <strong className="text-ink">{formatInteger(row.sold30d)}</strong> {row.product.baseUnit} · Sisa{' '}
                        {formatInteger(row.available)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="exec-no-break rounded-xl border border-border bg-[#FAFAFE] p-4">
                <h3 className="mb-2 text-sm font-bold text-ink">Ringkasan Rekomendasi Restock</h3>
                {metrics.suggestedOrdersBySupplier.length === 0 ? (
                  <p className="text-xs text-[#5B5B73]">Seluruh SKU berada di atas reorder point.</p>
                ) : (
                  <ul className="divide-y divide-[#EFEFF6] text-xs">
                    {metrics.suggestedOrdersBySupplier.map((group) => (
                      <li key={group.supplierId} className="exec-no-break flex items-center justify-between gap-2 py-2">
                        <div>
                          <p className="font-semibold text-ink">{group.supplierName}</p>
                          <p className="text-[#5B5B73]">
                            {group.items.length} SKU · lead time {group.leadTimeDays} hari
                          </p>
                        </div>
                        <span className="shrink-0 text-right font-bold tabular-nums text-ink">
                          {formatRupiah(group.totalEstimatedCost)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <footer className="exec-no-break border-t border-border pt-2.5 text-xs text-[#5B5B73]">
              Dihasilkan otomatis dari {formatInteger(state.transactions.length)} transaksi,{' '}
              {formatInteger(summary.sellableBatchCount)} batch aktif, dan {formatInteger(state.ledger.length)} entri immutable ledger.
            </footer>
          </article>
        </div>

        <footer className="no-print flex flex-wrap justify-end gap-2 border-t border-border bg-canvas px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
          <Button onClick={onClose}>Tutup</Button>
          <Button variant="primary" onClick={() => window.print()}>
            <Printer aria-hidden="true" className="size-4" />
            Cetak / Simpan PDF
          </Button>
        </footer>
      </div>
    </dialog>
  );

  return createPortal(modalNode, document.body);
}
