import { useMemo } from 'react';
import { Printer } from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { formatDateID, formatInteger, formatRupiah } from '../../utils/format.ts';
import { isBatchSellable } from '../../utils/inventoryEngine.ts';
import { getFefoPromoSuggestions, verifyLedgerIntegrity } from '../../utils/phase3Helpers.ts';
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
    const grossMarginPct =
      metrics.totalRevenue > 0 ? Math.round((metrics.grossProfit / metrics.totalRevenue) * 1000) / 10 : 0;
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
      <article className="print-area flex flex-col gap-5 text-sm text-slate-100">
        <header className="flex flex-wrap items-start justify-between gap-2 border-b border-white/[0.1] pb-3">
          <div>
            <p className="text-lg font-bold text-white">LajuStok — Executive Summary Report</p>
            <p className="text-xs text-slate-400">
              Periode 30 hari berakhir {formatDateID(state.referenceDate)} · Data Simulasi Operasional UKM
            </p>
          </div>
          <Badge tone={summary.integrity.isConsistent ? 'success' : 'danger'}>
            Audit Ledger: {summary.integrity.isConsistent ? '100% Konsisten' : 'Perlu Cek'}
          </Badge>
        </header>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
            <p className="text-xs text-slate-400">Omzet Bersih</p>
            <p className="mt-1 text-lg font-bold">{formatRupiah(metrics.totalRevenue)}</p>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
            <p className="text-xs text-slate-400">Laba Kotor · Margin</p>
            <p className="mt-1 text-lg font-bold">{formatRupiah(metrics.grossProfit)}</p>
            <p className="text-xs text-emerald-300">{summary.grossMarginPct}% margin HPP batch</p>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
            <p className="text-xs text-slate-400">Kesehatan Stok</p>
            <p className="mt-1 text-lg font-bold">{summary.stockHealthPct}%</p>
            <p className="text-xs text-slate-400">{formatInteger(metrics.lowStockProductCount)} SKU di bawah ROP</p>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
            <p className="text-xs text-slate-400">Nilai Terpantau FEFO</p>
            <p className="mt-1 text-lg font-bold">{formatRupiah(summary.promo.totalAtRiskValue)}</p>
            <p className="text-xs text-amber-200">{formatInteger(summary.promo.suggestions.length)} batch ≤ 30 hari</p>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
            <h3 className="mb-2 text-sm font-semibold text-white">Top 5 SKU Bergerak Cepat (30 Hari)</h3>
            <ul className="divide-y divide-white/[0.06] text-xs">
              {summary.topMovers.map((row) => (
                <li key={row.product.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="truncate font-medium text-slate-200">{row.product.name}</span>
                  <span className="shrink-0 tabular-nums text-slate-300">
                    Terjual <strong>{formatInteger(row.sold30d)}</strong> {row.product.baseUnit} · Sisa{' '}
                    {formatInteger(row.available)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
            <h3 className="mb-2 text-sm font-semibold text-white">Ringkasan Rekomendasi Restock</h3>
            {metrics.suggestedOrdersBySupplier.length === 0 ? (
              <p className="text-xs text-slate-400">Seluruh SKU berada di atas reorder point.</p>
            ) : (
              <ul className="divide-y divide-white/[0.06] text-xs">
                {metrics.suggestedOrdersBySupplier.map((group) => (
                  <li key={group.supplierId} className="flex items-center justify-between gap-2 py-2">
                    <div>
                      <p className="font-medium text-slate-200">{group.supplierName}</p>
                      <p className="text-slate-400">
                        {group.items.length} SKU · lead time {group.leadTimeDays} hari
                      </p>
                    </div>
                    <span className="font-semibold tabular-nums text-slate-100">
                      {formatRupiah(group.totalEstimatedCost)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <p className="text-xs text-slate-400">
          Dihasilkan otomatis dari {formatInteger(state.transactions.length)} transaksi,{' '}
          {formatInteger(summary.sellableBatchCount)} batch aktif, dan {formatInteger(state.ledger.length)} entri immutable ledger.
        </p>
      </article>
    </Modal>
  );
}
