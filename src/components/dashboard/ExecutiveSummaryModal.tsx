import { useMemo } from 'react';
import { Printer } from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { formatDateID, formatInteger, formatRupiah } from '../../utils/format.ts';
import { isBatchSellable } from '../../utils/inventoryEngine.ts';
import { getFefoPromoSuggestions, verifyLedgerIntegrity } from '../../utils/phase3Helpers.ts';
import { computePeriodKpiSummary } from '../../utils/presentation.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Modal } from '../ui/Modal.tsx';

interface ExecutiveSummaryModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * One-Click Executive Summary siap cetak / simpan PDF untuk manajemen & presentasi juri.
 */
export function ExecutiveSummaryModal({ open, onClose }: ExecutiveSummaryModalProps) {
  const { state, metrics } = useInventory();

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

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Ringkasan Eksekutif & Dampak Efisiensi"
      description="Laporan ringkas siap cetak / simpan sebagai PDF untuk manajemen dan evaluasi bisnis."
      footer={
        <>
          <Button onClick={onClose}>Tutup</Button>
          <Button variant="primary" onClick={() => window.print()}>
            <Printer aria-hidden="true" className="size-4" />
            Cetak / Simpan PDF
          </Button>
        </>
      }
    >
      <article className="print-area flex flex-col gap-5 text-sm text-ink">
        <header className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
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

        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0 rounded-xl border border-[#FED7AA] bg-[#FFF8F3] p-3">
            <p className="text-xs font-medium text-[#5B5B73]">Omzet Bersih</p>
            <p className="mt-1 wrap-break-word text-base font-extrabold tabular-nums text-ink sm:text-lg">
              {formatRupiah(summary.periodRevenue)}
            </p>
          </div>
          <div className="min-w-0 rounded-xl border border-[#DDD6FE] bg-[#FAF8FF] p-3">
            <p className="text-xs font-medium text-[#5B5B73]">Laba Kotor · Margin</p>
            <p className="mt-1 wrap-break-word text-base font-extrabold tabular-nums text-ink sm:text-lg">
              {formatRupiah(summary.periodGrossProfit)}
            </p>
            <p className="text-xs font-semibold text-mint-ink">{summary.grossMarginPct}% margin HPP batch</p>
          </div>
          <div className="min-w-0 rounded-xl border border-[#B8E5D3] bg-[#F2FBF7] p-3">
            <p className="text-xs font-medium text-[#5B5B73]">Kesehatan Stok</p>
            <p className="mt-1 text-base font-extrabold tabular-nums text-ink sm:text-lg">{summary.stockHealthPct}%</p>
            <p className="text-xs text-[#5B5B73]">{formatInteger(metrics.lowStockProductCount)} SKU di bawah ROP</p>
          </div>
          <div className="min-w-0 rounded-xl border border-[#BFDBFE] bg-[#F4F8FF] p-3">
            <p className="text-xs font-medium text-[#5B5B73]">Nilai Terpantau FEFO</p>
            <p className="mt-1 wrap-break-word text-base font-extrabold tabular-nums text-ink sm:text-lg">
              {formatRupiah(summary.promo.totalAtRiskValue)}
            </p>
            <p className="text-xs font-semibold text-[#B54708]">{formatInteger(summary.promo.suggestions.length)} batch ≤ 30 hari</p>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-border bg-[#FAFAFE] p-4">
            <h3 className="mb-2 text-sm font-bold text-ink">Top 5 SKU Bergerak Cepat (30 Hari)</h3>
            <ul className="divide-y divide-[#EFEFF6] text-xs">
              {summary.topMovers.map((row) => (
                <li key={row.product.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="truncate font-semibold text-ink">{row.product.name}</span>
                  <span className="shrink-0 tabular-nums text-[#5B5B73]">
                    Terjual <strong className="text-ink">{formatInteger(row.sold30d)}</strong> {row.product.baseUnit} · Sisa{' '}
                    {formatInteger(row.available)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-border bg-[#FAFAFE] p-4">
            <h3 className="mb-2 text-sm font-bold text-ink">Ringkasan Rekomendasi Restock</h3>
            {metrics.suggestedOrdersBySupplier.length === 0 ? (
              <p className="text-xs text-[#5B5B73]">Seluruh SKU berada di atas reorder point.</p>
            ) : (
              <ul className="divide-y divide-[#EFEFF6] text-xs">
                {metrics.suggestedOrdersBySupplier.map((group) => (
                  <li key={group.supplierId} className="flex items-center justify-between gap-2 py-2">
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

        <p className="text-xs text-[#5B5B73]">
          Dihasilkan otomatis dari {formatInteger(state.transactions.length)} transaksi,{' '}
          {formatInteger(summary.sellableBatchCount)} batch aktif, dan {formatInteger(state.ledger.length)} entri immutable ledger.
        </p>
      </article>
    </Modal>
  );
}
