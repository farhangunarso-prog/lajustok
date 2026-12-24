import { Suspense, lazy, useMemo, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle,
  ArrowRight,
  Box,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  FileBarChart2,
  FileSpreadsheet,
  Lock,
  Package,
  PackageCheck,
  PackagePlus,
  PlusCircle,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useNav } from '../../state/NavContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import {
  formatDateID,
  formatDateTimeID,
  formatDualUnit,
  formatInteger,
  formatRupiah,
} from '../../utils/format.ts';
import { getExpiredBatches, isBatchSellable } from '../../utils/inventoryEngine.ts';
import {
  buildDailyRevenueSeries,
  computePeriodKpiSummary,
  describeBatch,
  LEDGER_META,
} from '../../utils/presentation.ts';
import {
  formatDaysOfInventory,
  getFefoPromoSuggestions,
  type FefoPromoSuggestion,
} from '../../utils/phase3Helpers.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import {
  CountUpNumber,
  ProgressRing,
  SpotlightCard,
  StaggerContainer,
  StaggerItem,
} from '../ui/MotionPrimitives.tsx';
import { TabPanel, Tabs } from '../ui/Tabs.tsx';
import { InventoryDonutChart } from './InventoryDonutChart.tsx';
import type { CategoryCompositionSlice } from './InventoryDonutChart.tsx';

const TrendChart = lazy(() =>
  import('./TrendChart.tsx').then((m) => ({ default: m.TrendChart })),
);
const DraftPOModal = lazy(() =>
  import('../purchasing/DraftPOModal.tsx').then((m) => ({ default: m.DraftPOModal })),
);
const ExecutiveSummaryModal = lazy(() =>
  import('./ExecutiveSummaryModal.tsx').then((m) => ({ default: m.ExecutiveSummaryModal })),
);
const MarginRescueModal = lazy(() =>
  import('./MarginRescueModal.tsx').then((m) => ({ default: m.MarginRescueModal })),
);

type KpiTheme = 'tangerine' | 'lavender' | 'sky' | 'mint';

const KPI_THEMES: Record<
  KpiTheme,
  { iconBox: string; cornerGlow: string; noteHover: string }
> = {
  tangerine: {
    iconBox: 'bg-accent-soft text-accent-accessible border-[#FED7AA]',
    cornerGlow: 'radial-gradient(85% 75% at 100% 100%, rgba(244, 123, 53, 0.13) 0%, rgba(244, 123, 53, 0) 70%)',
    noteHover: 'group-hover:text-accent-accessible',
  },
  lavender: {
    iconBox: 'bg-lavender-soft text-lavender-ink border-[#DDD6FE]',
    cornerGlow: 'radial-gradient(85% 75% at 100% 100%, rgba(167, 139, 250, 0.16) 0%, rgba(167, 139, 250, 0) 70%)',
    noteHover: 'group-hover:text-lavender-ink',
  },
  sky: {
    iconBox: 'bg-sky-soft text-sky-ink border-[#BFDBFE]',
    cornerGlow: 'radial-gradient(85% 75% at 100% 100%, rgba(96, 165, 250, 0.16) 0%, rgba(96, 165, 250, 0) 70%)',
    noteHover: 'group-hover:text-sky-ink',
  },
  mint: {
    iconBox: 'bg-mint-soft text-mint-ink border-[#B8E5D3]',
    cornerGlow: 'radial-gradient(85% 75% at 100% 100%, rgba(101, 185, 154, 0.17) 0%, rgba(101, 185, 154, 0) 70%)',
    noteHover: 'group-hover:text-mint-ink',
  },
};

interface KpiProps {
  icon: LucideIcon;
  label: string;
  value: number;
  format: (n: number) => string;
  note: string;
  theme: KpiTheme;
  onClick: () => void;
}

function KpiCard({ icon: Icon, label, value, format, note, theme, onClick }: KpiProps) {
  const palette = KPI_THEMES[theme];
  return (
    <SpotlightCard interactive className="h-full overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ background: palette.cornerGlow }}
      />
      <button
        type="button"
        onClick={onClick}
        className="group relative z-10 flex size-full min-h-33 cursor-pointer flex-col justify-between gap-2.5 rounded-2xl p-4 text-left sm:p-5"
      >
        <span className="flex w-full items-center justify-between gap-2">
          <span className="min-w-0 text-xs font-semibold leading-snug text-[#5B5B73]">{label}</span>
          <span
            className={`inline-flex size-9 shrink-0 items-center justify-center rounded-xl border ${palette.iconBox}`}
          >
            <Icon aria-hidden="true" className="size-4.5" />
          </span>
        </span>
        <span className="flex min-w-0 flex-col gap-1.5">
          <span className="wrap-break-word text-xl font-extrabold leading-tight tracking-tight tabular-nums text-ink 2xl:text-2xl">
            <CountUpNumber value={value} format={format} />
          </span>
          <span
            className={`flex items-center gap-1 text-xs font-medium leading-snug text-[#5B5B73] transition-colors ${palette.noteHover}`}
          >
            <span className="min-w-0 wrap-break-word">{note}</span>
            <ArrowRight
              aria-hidden="true"
              className="size-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5"
            />
          </span>
        </span>
      </button>
    </SpotlightCard>
  );
}

const CHART_RANGES = [7, 14, 30] as const;

interface UnifiedActivityRow {
  readonly id: string;
  readonly code: string;
  readonly kind: 'Penjualan' | 'Pembelian';
  readonly summary: string;
  readonly total: number;
  readonly timestamp: string;
  readonly targetView: 'kasir' | 'stok-masuk';
}

export function Dashboard() {
  const { state, metrics, productById } = useInventory();
  const { navigate } = useNav();
  const { role, permissions } = useRole();
  const [draftPoOpen, setDraftPoOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [rescueTarget, setRescueTarget] = useState<FefoPromoSuggestion | null>(null);
  const [chartDays, setChartDays] = useState<7 | 14 | 30>(30);
  const [priorityTab, setPriorityTab] = useState<'expiry' | 'restock'>('expiry');
  const [activityTab, setActivityTab] = useState<'transaksi' | 'ledger'>('transaksi');

  const series = useMemo(() => buildDailyRevenueSeries(state, chartDays), [state, chartDays]);
  const periodKpi = useMemo(() => computePeriodKpiSummary(state, chartDays), [state, chartDays]);

  const periodInsights = useMemo(() => {
    const startDate = periodKpi.startDate;
    const totalRev = periodKpi.totalRevenue;
    const totalProfit = periodKpi.grossProfit;
    const txInPeriod = state.transactions.filter(
      (tx) => tx.businessDate >= startDate && tx.businessDate <= state.referenceDate,
    );
    const txCount = periodKpi.transactionCount;
    const avgTx = txCount > 0 ? Math.round(totalRev / txCount) : 0;
    const marginPct = periodKpi.marginPct;

    const paymentCounts = new Map<'TUNAI' | 'QRIS' | 'TRANSFER', number>();
    const skuAgg = new Map<
      string,
      { productId: string; name: string; baseUnit: string; qtyBase: number; revenue: number }
    >();

    for (const tx of txInPeriod) {
      paymentCounts.set(tx.paymentMethod, (paymentCounts.get(tx.paymentMethod) ?? 0) + 1);
      for (const item of tx.items) {
        const netRev = item.lineRevenue - item.lineDiscount;
        const prev = skuAgg.get(item.productId);
        if (prev) {
          prev.qtyBase += item.baseQty;
          prev.revenue += netRev;
        } else {
          const prod = productById.get(item.productId);
          skuAgg.set(item.productId, {
            productId: item.productId,
            name: prod?.name ?? item.productName,
            baseUnit: prod?.baseUnit ?? 'unit',
            qtyBase: item.baseQty,
            revenue: netRev,
          });
        }
      }
    }

    let dominantPayment = '—';
    let bestPayCount = 0;
    for (const [method, count] of paymentCounts.entries()) {
      if (count > bestPayCount) {
        bestPayCount = count;
        dominantPayment = method === 'TUNAI' ? 'Tunai' : method === 'QRIS' ? 'QRIS' : 'Transfer';
      }
    }

    const topSkus = Array.from(skuAgg.values())
      .toSorted((a, b) => b.revenue - a.revenue || b.qtyBase - a.qtyBase)
      .slice(0, 3);
    const topMaxRevenue = topSkus[0]?.revenue ?? 1;

    return {
      totalRev,
      totalProfit,
      marginPct,
      avgTx,
      txCount,
      dominantPayment,
      topSkus: topSkus.map((sku) => ({
        ...sku,
        sharePct: Math.max(8, Math.round((sku.revenue / Math.max(topMaxRevenue, 1)) * 100)),
      })),
    };
  }, [state.transactions, state.referenceDate, periodKpi, productById]);

  const expired = useMemo(() => getExpiredBatches(state), [state]);
  const promo = useMemo(() => getFefoPromoSuggestions(state), [state]);

  const restockItems = useMemo(
    () =>
      metrics.suggestedOrdersBySupplier.flatMap((group) =>
        group.items.map((item) => ({
          item,
          group,
          daysOfInventory: metrics.byProduct.get(item.productId)?.daysOfInventory ?? null,
        })),
      ),
    [metrics],
  );

  const activeProducts = useMemo(() => state.products.filter((p) => p.isActive).length, [state.products]);
  const stockHealthPct =
    activeProducts > 0
      ? Math.round(((activeProducts - metrics.lowStockProductCount) / activeProducts) * 100)
      : 100;

  const { sellableBatchCount, categoryComposition } = useMemo(() => {
    let count = 0;
    const catMap = new Map<string, { value: number; skus: Set<string> }>();
    for (const batch of state.batches) {
      if (isBatchSellable(batch, state.referenceDate)) {
        count += 1;
        const batchVal = batch.remainingBaseQty * batch.unitCost;
        const prod = productById.get(batch.productId);
        const cat = prod?.category ?? 'Lainnya';
        const entry = catMap.get(cat) ?? { value: 0, skus: new Set<string>() };
        entry.value += batchVal;
        entry.skus.add(batch.productId);
        catMap.set(cat, entry);
      }
    }
    const slices: CategoryCompositionSlice[] = Array.from(catMap.entries()).map(([category, info]) => ({
      category,
      value: info.value,
      skuCount: info.skus.size,
    }));
    return { sellableBatchCount: count, categoryComposition: slices };
  }, [state.batches, state.referenceDate, productById]);
  // Single source of truth: selalu selaras dengan computeMetrics() & BI Copilot
  const totalStockValue = metrics.totalInventoryValue;

  const recentLedger = useMemo(
    () =>
      state.ledger
        .toSorted((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.id.localeCompare(a.id))
        .slice(0, 6),
    [state.ledger],
  );

  const recentTransactions = useMemo<UnifiedActivityRow[]>(() => {
    const items: UnifiedActivityRow[] = [];
    if (permissions.allowedViews.includes('kasir')) {
      for (const tx of state.transactions) {
        const first = tx.items[0];
        const extra = tx.items.length > 1 ? ` +${tx.items.length - 1} item` : '';
        items.push({
          id: `tx-${tx.id}`,
          code: tx.invoiceNumber,
          kind: 'Penjualan',
          summary: first
            ? `${first.productName} (${formatInteger(first.inputQty)} ${first.unitName})${extra}`
            : tx.customerName,
          total: tx.totalRevenue,
          timestamp: tx.createdAt,
          targetView: 'kasir',
        });
      }
    }
    if (permissions.allowedViews.includes('stok-masuk')) {
      for (const po of state.purchaseOrders) {
        const first = po.items[0];
        items.push({
          id: `po-${po.id}`,
          code: po.poNumber,
          kind: 'Pembelian',
          summary: first
            ? `${first.productName} (${formatInteger(first.orderQty)} ${first.unitName})`
            : 'Penerimaan PO',
          total: po.totalCost,
          timestamp: po.createdAt,
          targetView: 'stok-masuk',
        });
      }
    }
    return items
      .toSorted((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .slice(0, 6);
  }, [state.transactions, state.purchaseOrders, permissions.allowedViews]);

  const safeBatchPct =
    sellableBatchCount > 0
      ? Math.round(((sellableBatchCount - metrics.expiringSoonBatchCount) / sellableBatchCount) * 100)
      : 100;

  const priorityTabs = [
    { id: 'expiry', label: `Hampir Kedaluwarsa (${promo.suggestions.length})` },
    { id: 'restock', label: `Stok Menipis (${restockItems.length})` },
  ] as const;

  const activityTabs = [
    { id: 'transaksi', label: 'Transaksi Terbaru' },
    { id: 'ledger', label: 'Mutasi Ledger' },
  ] as const;

  return (
    <StaggerContainer key={role} className="flex flex-col gap-5">
      {/* Greeting & Operational Health Hero Strip */}
      <StaggerItem delayIndex={0}>
        <SpotlightCard className="overflow-hidden px-5 py-4 sm:px-6 sm:py-5">
          {/* Aksen arsitektur geometris lembut di sisi kanan banner */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 hidden w-72 opacity-80 lg:block"
            style={{
              background:
                'linear-gradient(125deg, transparent 18%, rgba(167,139,250,0.09) 55%, rgba(244,123,53,0.12) 100%)',
            }}
          />
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
                Selamat Datang, {permissions.label}
              </h2>
              <p className="mt-0.5 text-sm text-[#5B5B73]">
                Pantau penjualan, pembelian, dan{' '}
                <strong className="font-semibold text-ink">{formatInteger(sellableBatchCount)}</strong> batch
                persediaan aktif lintas{' '}
                <strong className="font-semibold text-ink">{formatInteger(state.products.length)}</strong> SKU
                secara real-time.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2.5">
                <ProgressRing
                  percent={stockHealthPct}
                  size={44}
                  colorClass="stroke-mint-strong"
                  label={`Kesehatan stok ${stockHealthPct}%`}
                />
                <div className="text-xs">
                  <p className="font-bold text-ink">Stok Aman</p>
                  <p className="text-[#5B5B73]">Di atas batas ROP</p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <ProgressRing
                  percent={safeBatchPct}
                  size={44}
                  colorClass="stroke-[#3B82F6]"
                  label={`Batch aman di atas 30 hari ${safeBatchPct}%`}
                />
                <div className="text-xs">
                  <p className="font-bold text-ink">Masa Simpan</p>
                  <p className="text-[#5B5B73]">&gt; 30 hari exp</p>
                </div>
              </div>
              {permissions.canViewCogs ? (
                <Button compact onClick={() => setSummaryOpen(true)} className="w-full sm:w-auto">
                  <FileBarChart2 aria-hidden="true" className="size-4 text-lavender-ink" />
                  Ringkasan Eksekutif
                </Button>
              ) : null}
            </div>
          </div>
        </SpotlightCard>
      </StaggerItem>

      {/* 4-Column Semantic KPI Grid */}
      <StaggerItem delayIndex={1}>
        <section aria-label="Indikator utama" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {permissions.canViewFinancials ? (
            <KpiCard
              icon={ShoppingCart}
              label={`Total Penjualan (${chartDays} hr)`}
              value={periodKpi.totalRevenue}
              format={formatRupiah}
              note={`${formatInteger(periodKpi.transactionCount)} transaksi · Riwayat`}
              theme="tangerine"
              onClick={() => navigate('kasir', { cashierTab: 'riwayat' })}
            />
          ) : (
            <KpiCard
              icon={ShieldCheck}
              label="Kesehatan Stok"
              value={stockHealthPct}
              format={(n) => `${formatInteger(n)}%`}
              note="SKU aktif di atas batas ROP"
              theme="mint"
              onClick={() => navigate('katalog')}
            />
          )}

          {permissions.canViewCogs ? (
            <KpiCard
              icon={TrendingUp}
              label={`Laba Kotor (${chartDays} hr)`}
              value={periodKpi.grossProfit}
              format={formatRupiah}
              note={`Margin ${periodKpi.marginPct.toFixed(1).replace('.', ',')}% (${chartDays} hr) · Rincian`}
              theme="lavender"
              onClick={() => navigate('kasir', { cashierTab: 'riwayat' })}
            />
          ) : permissions.canViewFinancials ? (
            <SpotlightCard className="flex h-full min-h-33 flex-col justify-between gap-2.5 rounded-2xl p-4 sm:p-5">
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5B5B73]">Laba Kotor</span>
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-[#F4F3F9] text-[#5B5B73]">
                  <Lock aria-hidden="true" className="size-4.5" />
                </span>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-bold leading-snug text-ink">Terkunci · Khusus Pemilik</span>
                <span className="text-xs leading-snug text-[#5B5B73]">Data margin disembunyikan di Mode Kasir</span>
              </div>
            </SpotlightCard>
          ) : (
            <KpiCard
              icon={PackageCheck}
              label="Batch Aman"
              value={safeBatchPct}
              format={(n) => `${formatInteger(n)}%`}
              note={`${formatInteger(sellableBatchCount)} batch layak jual`}
              theme="sky"
              onClick={() => navigate('kartu-stok', { stockCardTab: 'batch' })}
            />
          )}

          {permissions.canViewCogs ? (
            <KpiCard
              icon={Box}
              label="Nilai Persediaan"
              value={totalStockValue}
              format={formatRupiah}
              note={`Risiko ≤ 30 hr: ${formatRupiah(metrics.atRiskValue)}`}
              theme="sky"
              onClick={() => navigate('katalog', { catalogFilter: 'hampir-exp' })}
            />
          ) : (
            <KpiCard
              icon={CalendarClock}
              label="Batch Perhatian (≤ 30 hr)"
              value={metrics.expiringSoonBatchCount}
              format={(n) => `${formatInteger(n)} batch`}
              note={
                metrics.expiredBatchCount > 0
                  ? `${formatInteger(metrics.expiredBatchCount)} batch kedaluwarsa perlu dicek`
                  : 'Tidak ada batch kedaluwarsa'
              }
              theme="sky"
              onClick={() => navigate('katalog', { catalogFilter: 'hampir-exp' })}
            />
          )}

          <KpiCard
            icon={Package}
            label="Total Produk Aktif"
            value={activeProducts}
            format={(n) => `${formatInteger(n)} SKU`}
            note={
              metrics.lowStockProductCount > 0
                ? `${formatInteger(metrics.lowStockProductCount)} SKU perlu restock`
                : 'Semua SKU aman di atas ROP'
            }
            theme="mint"
            onClick={() =>
              navigate('katalog', {
                catalogFilter: metrics.lowStockProductCount > 0 ? 'restock' : 'semua',
              })
            }
          />
        </section>
      </StaggerItem>

      {/* Baris Analitik & Aksi Cepat (3 kolom pada desktop xl) */}
      <StaggerItem delayIndex={2}>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Grafik Tren Omzet vs Laba */}
          <SpotlightCard className="flex flex-col gap-4 p-4 sm:p-5 lg:col-span-12 xl:col-span-6">
            {permissions.canViewFinancials ? (
              <>
                <div className="flex flex-1 flex-col">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 id="trend-title" className="text-base font-bold text-ink">
                      {permissions.canViewCogs ? 'Tren Penjualan & Laba Kotor' : 'Tren Penjualan Harian'}
                    </h2>
                    <div
                      role="group"
                      aria-label="Rentang waktu grafik"
                      className="inline-flex gap-1 rounded-xl border border-border bg-surface-subtle p-0.5"
                    >
                      {CHART_RANGES.map((days) => (
                        <button
                          key={days}
                          type="button"
                          aria-pressed={chartDays === days}
                          onClick={() => setChartDays(days)}
                          className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                            chartDays === days
                              ? 'bg-white text-sidebar shadow-xs ring-1 ring-[#E8E7F0]'
                              : 'text-[#5B5B73] hover:text-ink'
                          }`}
                        >
                          {days} Hari
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex min-h-51.25 flex-1 flex-col">
                    <Suspense
                      fallback={
                        <div className="skeleton-shimmer min-h-51.25 w-full flex-1 rounded-xl" aria-hidden="true" />
                      }
                    >
                      <TrendChart points={series} showProfit={permissions.canViewCogs} />
                    </Suspense>
                  </div>
                </div>

                {/* 3 Mini-Metrik Ringkas sejajar */}
                <div className="grid grid-cols-1 gap-2 border-t border-[#EFEFF6] pt-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-[#EFEFF6] bg-[#FAFAFE] px-3 py-2">
                    <p className="text-[11px] font-semibold text-[#5B5B73]">Margin Kotor</p>
                    {permissions.canViewCogs ? (
                      <p className="mt-0.5 text-sm font-extrabold tabular-nums text-mint-ink">
                        {periodInsights.marginPct.toFixed(1).replace('.', ',')}%
                      </p>
                    ) : (
                      <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-[#5B5B73]">
                        <Lock aria-hidden="true" className="size-3" />
                        Terkunci
                      </p>
                    )}
                  </div>
                  <div className="rounded-xl border border-[#EFEFF6] bg-[#FAFAFE] px-3 py-2">
                    <p className="text-[11px] font-semibold text-[#5B5B73]">Rata-rata Transaksi</p>
                    <p className="mt-0.5 text-sm font-extrabold tabular-nums text-ink">
                      {formatRupiah(periodInsights.avgTx)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#EFEFF6] bg-[#FAFAFE] px-3 py-2">
                    <p className="text-[11px] font-semibold text-[#5B5B73]">Transaksi ({chartDays} Hr)</p>
                    <p className="mt-0.5 text-sm font-extrabold tabular-nums text-sidebar">
                      {formatInteger(periodInsights.txCount)}{' '}
                      <span className="text-xs font-medium text-[#5B5B73]">
                        · {periodInsights.dominantPayment}
                      </span>
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex h-full min-h-60 flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-[#D8D6E6] bg-[#FAFAFE] p-6 text-center">
                <span className="inline-flex size-11 items-center justify-center rounded-xl border border-border bg-white text-[#5B5B73] shadow-xs">
                  <Lock aria-hidden="true" className="size-5" />
                </span>
                <h2 className="text-sm font-bold text-ink">Grafik Finansial Terkunci (Mode Gudang)</h2>
                <p className="max-w-sm text-xs/relaxed text-[#5B5B73]">
                  Data omzet dan laba kotor hanya ditampilkan untuk peran Pemilik/Kasir. Fokus Mode Gudang diarahkan
                  pada kesehatan batch, ROP, dan Kartu Stok.
                </p>
              </div>
            )}
          </SpotlightCard>

          {/* Komposisi Persediaan (Live Donut Chart) */}
          <SpotlightCard className="flex flex-col gap-3 p-4 sm:p-5 lg:col-span-6 xl:col-span-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-ink">Komposisi Persediaan</h2>
              <Badge tone="brand">{formatInteger(categoryComposition.length)} kat.</Badge>
            </div>
            <InventoryDonutChart
              slices={categoryComposition}
              totalValue={totalStockValue}
              showValues={permissions.canViewCogs}
            />
          </SpotlightCard>

          {/* Aksi Cepat (2x2 Soft Tinted Grid proporsional + Top Kontributor) */}
          <SpotlightCard className="flex flex-col justify-between gap-3.5 p-4 sm:p-5 lg:col-span-6 xl:col-span-3">
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Zap aria-hidden="true" className="size-4.5 text-accent" />
                <h2 className="text-base font-bold text-ink">Aksi Cepat</h2>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {permissions.allowedViews.includes('katalog') ? (
                  <button
                    type="button"
                    onClick={() => navigate('katalog')}
                    className="flex h-22.5 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-[#E5DCFE] bg-[#F5F1FF] p-2.5 text-center transition-[transform,background-color,border-color] duration-150 hover:border-[#C4B5FD] hover:bg-[#EDE6FF] active:scale-[0.97]"
                  >
                    <PlusCircle aria-hidden="true" className="size-5.5 text-lavender-ink" />
                    <span className="text-xs/tight font-bold text-ink">Katalog Produk</span>
                  </button>
                ) : null}

                {permissions.allowedViews.includes('kasir') ? (
                  <button
                    type="button"
                    onClick={() => navigate('kasir', { cashierTab: 'jual' })}
                    className="flex h-22.5 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-[#FED7AA] bg-[#FFF4EC] p-2.5 text-center transition-[transform,background-color,border-color] duration-150 hover:border-[#FDBA74] hover:bg-[#FFE8D6] active:scale-[0.97]"
                  >
                    <ShoppingCart aria-hidden="true" className="size-5.5 text-accent-accessible" />
                    <span className="text-xs/tight font-bold text-ink">Buat Penjualan</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('kartu-stok', { stockCardTab: 'opname' })}
                    className="flex h-22.5 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-[#FED7AA] bg-[#FFF4EC] p-2.5 text-center transition-[transform,background-color,border-color] duration-150 hover:border-[#FDBA74] hover:bg-[#FFE8D6] active:scale-[0.97]"
                  >
                    <ClipboardCheck aria-hidden="true" className="size-5.5 text-accent-accessible" />
                    <span className="text-xs/tight font-bold text-ink">Stock Opname</span>
                  </button>
                )}

                {permissions.allowedViews.includes('stok-masuk') ? (
                  <button
                    type="button"
                    onClick={() => navigate('stok-masuk')}
                    className="flex h-22.5 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-[#BFDBFE] bg-[#EDF5FF] p-2.5 text-center transition-[transform,background-color,border-color] duration-150 hover:border-[#93C5FD] hover:bg-[#E0EEFF] active:scale-[0.97]"
                  >
                    <PackagePlus aria-hidden="true" className="size-5.5 text-sky-ink" />
                    <span className="text-xs/tight font-bold text-ink">Buat Pembelian</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('kasir', { cashierTab: 'riwayat' })}
                    className="flex h-22.5 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-[#BFDBFE] bg-[#EDF5FF] p-2.5 text-center transition-[transform,background-color,border-color] duration-150 hover:border-[#93C5FD] hover:bg-[#E0EEFF] active:scale-[0.97]"
                  >
                    <Wallet aria-hidden="true" className="size-5.5 text-sky-ink" />
                    <span className="text-xs/tight font-bold text-ink">Riwayat &amp; Retur</span>
                  </button>
                )}

                {permissions.allowedViews.includes('stok-masuk') ? (
                  <button
                    type="button"
                    onClick={() => setDraftPoOpen(true)}
                    className="flex h-22.5 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-[#B8E5D3] bg-[#EAF8F2] p-2.5 text-center transition-[transform,background-color,border-color] duration-150 hover:border-[#86D5B7] hover:bg-[#DCF4EA] active:scale-[0.97]"
                  >
                    <FileSpreadsheet aria-hidden="true" className="size-5.5 text-mint-ink" />
                    <span className="text-xs/tight font-bold text-ink">Buat Draf PO</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('katalog', { catalogFilter: 'hampir-exp' })}
                    className="flex h-22.5 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-[#B8E5D3] bg-[#EAF8F2] p-2.5 text-center transition-[transform,background-color,border-color] duration-150 hover:border-[#86D5B7] hover:bg-[#DCF4EA] active:scale-[0.97]"
                  >
                    <CalendarClock aria-hidden="true" className="size-5.5 text-mint-ink" />
                    <span className="text-xs/tight font-bold text-ink">Cek Batch Exp</span>
                  </button>
                )}
              </div>
            </div>

            {permissions.canViewFinancials && periodInsights.topSkus.length > 0 ? (
              <div className="border-t border-[#EFEFF6] pt-3">
                <p className="mb-2 text-[11px] font-bold text-[#5B5B73]">Top SKU ({chartDays} Hr)</p>
                <ul className="flex flex-col gap-1.5">
                  {periodInsights.topSkus.map((sku, idx) => (
                    <li key={sku.productId} className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="min-w-0 truncate font-semibold text-ink">
                          <span className="mr-1 text-accent-accessible">#{idx + 1}</span>
                          {sku.name}
                        </span>
                        <strong className="shrink-0 tabular-nums text-ink">{formatRupiah(sku.revenue)}</strong>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-[#EFEFF6]" aria-hidden="true">
                        <div
                          className="h-full rounded-full bg-linear-to-r from-[#211D49] to-[#F47B35]"
                          style={{ width: `${sku.sharePct}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="rounded-xl border border-[#EFEFF6] bg-[#FAFAFE] px-3 py-2 text-[11px] leading-snug text-[#5B5B73]">
                Seluruh aksi memakai metode <strong className="text-ink">FEFO (First Expired, First Out)</strong> — barang dengan tanggal kedaluwarsa paling dekat dikeluarkan lebih dulu — dan tercatat di kartu stok permanen.
              </p>
            )}
          </SpotlightCard>
        </div>
      </StaggerItem>

      {/* Baris Operasional Bawah: Transaksi/Ledger Terbaru + Stok Perlu Perhatian */}
      <StaggerItem delayIndex={3}>
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          {/* Kiri: Transaksi Terbaru & Aktivitas Ledger */}
          <SpotlightCard className="flex flex-col gap-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-ink">Transaksi &amp; Aktivitas Terbaru</h2>
              {activityTab === 'transaksi' ? (
                permissions.allowedViews.includes('kasir') ? (
                  <Button compact variant="ghost" onClick={() => navigate('kasir', { cashierTab: 'riwayat' })}>
                    Lihat Semua
                    <ArrowRight aria-hidden="true" className="size-3.5" />
                  </Button>
                ) : null
              ) : permissions.allowedViews.includes('kartu-stok') ? (
                <Button compact variant="ghost" onClick={() => navigate('kartu-stok', { stockCardTab: 'ledger' })}>
                  <ClipboardList aria-hidden="true" className="size-3.5 text-lavender-ink" />
                  Kartu Stok
                </Button>
              ) : null}
            </div>

            <Tabs
              tabs={activityTabs}
              value={activityTab}
              onChange={(id) => setActivityTab(id === 'ledger' ? 'ledger' : 'transaksi')}
              label="Aktivitas operasional terbaru"
              idPrefix="dashboard-activity"
            />

            {activityTab === 'transaksi' ? (
              <TabPanel idPrefix="dashboard-activity" id="transaksi">
                {recentTransactions.length === 0 ? (
                  <EmptyState
                    icon={ShoppingBag}
                    title="Belum ada transaksi tercatat"
                    description="Transaksi penjualan dan pembelian terbaru akan tampil otomatis di sini."
                  />
                ) : (
                  <>
                    <div className="hidden overflow-x-auto rounded-xl border border-[#EFEFF6] sm:block">
                      <table className="w-full border-collapse text-sm">
                        <caption className="sr-only">Daftar transaksi penjualan dan pembelian terbaru</caption>
                        <thead className="bg-[#F4F3F9] text-xs font-semibold text-[#5B5B73]">
                          <tr>
                            <th scope="col" className="px-3 py-2.5 text-left">
                              No. Transaksi
                            </th>
                            <th scope="col" className="px-3 py-2.5 text-left">
                              Jenis
                            </th>
                            <th scope="col" className="px-3 py-2.5 text-left">
                              Produk / Keterangan
                            </th>
                            <th scope="col" className="px-3 py-2.5 text-right">
                              Total
                            </th>
                            <th scope="col" className="px-3 py-2.5 text-right">
                              Waktu
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFEFF6]">
                          {recentTransactions.map((row) => (
                            <tr key={row.id} className="transition-colors hover:bg-surface-hover">
                              <td className="whitespace-nowrap px-3 py-2.5 font-semibold tabular-nums text-ink">
                                <span className="inline-flex items-center gap-1.5">
                                  {row.kind === 'Penjualan' ? (
                                    <ShoppingCart aria-hidden="true" className="size-3.5 text-accent-accessible" />
                                  ) : (
                                    <ShoppingBag aria-hidden="true" className="size-3.5 text-sky-ink" />
                                  )}
                                  <span className="font-mono text-xs">{row.code}</span>
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5">
                                <Badge tone={row.kind === 'Penjualan' ? 'success' : 'info'}>{row.kind}</Badge>
                              </td>
                              <td className="max-w-56 truncate px-3 py-2.5 text-ink">{row.summary}</td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold tabular-nums text-ink">
                                {formatRupiah(row.total)}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-right text-xs tabular-nums text-[#5B5B73]">
                                {formatDateTimeID(row.timestamp)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <ul className="flex flex-col gap-2 sm:hidden" aria-label="Daftar transaksi terbaru">
                      {recentTransactions.map((row) => (
                        <li
                          key={row.id}
                          className="flex flex-col gap-1.5 rounded-xl border border-[#EFEFF6] bg-[#FAFAFE] p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-bold tabular-nums text-ink">{row.code}</span>
                            <Badge tone={row.kind === 'Penjualan' ? 'success' : 'info'}>{row.kind}</Badge>
                          </div>
                          <p className="truncate font-medium text-ink">{row.summary}</p>
                          <div className="flex items-center justify-between gap-2 text-[#5B5B73]">
                            <span className="tabular-nums">{formatDateTimeID(row.timestamp)}</span>
                            <strong className="font-bold tabular-nums text-ink">
                              {formatRupiah(row.total)}
                            </strong>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </TabPanel>
            ) : (
              <TabPanel idPrefix="dashboard-activity" id="ledger">
                {recentLedger.length === 0 ? (
                  <EmptyState
                    icon={ClipboardList}
                    title="Belum ada aktivitas inventori"
                    description="Mutasi stok masuk, penjualan, retur, dan opname akan muncul otomatis di sini."
                  />
                ) : (
                  <ul className="divide-y divide-[#EFEFF6]">
                    {recentLedger.map((entry) => {
                      const product = productById.get(entry.productId);
                      const meta = LEDGER_META[entry.type];
                      const actorRole = entry.actorRole ?? (entry.type === 'JUAL_KELUAR' ? 'Kasir' : 'Gudang');
                      return (
                        <li
                          key={entry.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                        >
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <Badge tone={meta.tone}>{meta.label}</Badge>
                            <span className="truncate font-semibold text-ink">
                              {product?.name ?? entry.productId}
                            </span>
                            <span className="text-xs text-[#5B5B73]">
                              Batch {entry.batchCode} · {entry.referenceCode}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-xs tabular-nums">
                            <Badge
                              tone={
                                actorRole === 'Pemilik' ? 'brand' : actorRole === 'Kasir' ? 'success' : 'warning'
                              }
                            >
                              {actorRole}
                            </Badge>
                            <span
                              className={`font-bold ${
                                entry.qtyDeltaBase > 0
                                  ? 'text-mint-ink'
                                  : entry.qtyDeltaBase < 0
                                    ? 'text-danger-ink'
                                    : 'text-[#5B5B73]'
                              }`}
                            >
                              {entry.qtyDeltaBase > 0
                                ? `+${formatInteger(entry.qtyDeltaBase)}`
                                : formatInteger(entry.qtyDeltaBase)}{' '}
                              {product?.baseUnit ?? ''}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </TabPanel>
            )}
          </SpotlightCard>

          {/* Kanan: Stok Perlu Perhatian & Prioritas FEFO */}
          <SpotlightCard className="flex flex-col gap-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle aria-hidden="true" className="size-4.5 text-accent" />
                <h2 className="text-base font-bold text-ink">Stok Perlu Perhatian</h2>
              </div>
              {permissions.allowedViews.includes('katalog') ? (
                <Button
                  compact
                  variant="ghost"
                  onClick={() =>
                    navigate('katalog', {
                      catalogFilter: priorityTab === 'restock' ? 'restock' : 'hampir-exp',
                    })
                  }
                >
                  Lihat Semua
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </Button>
              ) : null}
            </div>

            <Tabs
              tabs={priorityTabs}
              value={priorityTab}
              onChange={(id) => setPriorityTab(id === 'restock' ? 'restock' : 'expiry')}
              label="Prioritas tindakan harian"
              idPrefix="dashboard-priority"
            />

            {priorityTab === 'expiry' ? (
              <TabPanel idPrefix="dashboard-priority" id="expiry">
                <div className="flex flex-1 flex-col gap-2.5">
                  <p className="text-xs leading-snug text-[#5B5B73]">
                    <strong className="text-ink">FEFO (First Expired, First Out):</strong> mendahulukan barang yang tanggal kedaluwarsanya paling dekat agar tidak terbuang.
                  </p>
                  {promo.suggestions.length === 0 ? (
                    <EmptyState
                      icon={CalendarClock}
                      title="Tidak ada batch aktif ≤ 30 hari"
                      description="Semua batch aktif masih memiliki masa simpan lebih dari 30 hari."
                    />
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {promo.suggestions.map((item) => (
                        <li
                          key={item.batch.id}
                          className="flex flex-col gap-2 rounded-xl border border-[#EFEFF6] bg-[#FAFAFE] p-3 transition-colors hover:border-[#E2DFF0]"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-ink">{item.product.name}</p>
                              <p className="text-xs text-[#5B5B73]">
                                {item.batch.batchCode} · exp {formatDateID(item.batch.expiryDate)} ·{' '}
                                {formatDualUnit(item.batch.remainingBaseQty, item.product)}
                                {permissions.canViewCogs ? (
                                  <>
                                    {' '}· <strong className="text-ink">{formatRupiah(item.atRiskValue)}</strong>
                                  </>
                                ) : null}
                              </p>
                            </div>
                            <Badge tone={item.tone}>{item.daysLeft} hari lagi</Badge>
                          </div>
                          {permissions.allowedViews.includes('kasir') ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <Button
                                compact
                                onClick={() =>
                                  navigate('kasir', { cashierTab: 'jual', cashierQuery: item.product.sku })
                                }
                              >
                                <ShoppingCart aria-hidden="true" className="size-3.5 text-accent-accessible" />
                                Jual di Kasir
                              </Button>
                              <Button variant="ghost" compact onClick={() => setRescueTarget(item)}>
                                <SlidersHorizontal aria-hidden="true" className="size-3.5 text-lavender-ink" />
                                Simulasi Promo
                              </Button>
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}

                  {expired.length > 0 ? (
                    <div className="mt-auto rounded-xl border border-[#FBCACA] bg-danger-soft p-3 text-xs text-danger-ink">
                      <p className="font-bold">
                        {formatInteger(expired.length)} batch sudah kedaluwarsa (karantina — blokir jual):
                      </p>
                      <ul className="mt-1 list-disc pl-4">
                        {expired.map((batch) => {
                          const p = productById.get(batch.productId);
                          const lbl = describeBatch(batch, state.referenceDate);
                          return (
                            <li key={batch.id}>
                              {p?.name ?? batch.productId} ({batch.batchCode}) — {lbl.text}
                            </li>
                          );
                        })}
                      </ul>
                      {permissions.allowedViews.includes('kartu-stok') ? (
                        <div className="mt-2">
                          <Button compact onClick={() => navigate('kartu-stok', { stockCardTab: 'batch' })}>
                            Buka karantina &amp; write-off
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </TabPanel>
            ) : (
              <TabPanel idPrefix="dashboard-priority" id="restock">
                <div className="flex flex-1 flex-col gap-2.5">
                  {restockItems.length === 0 ? (
                    <EmptyState
                      icon={PackageCheck}
                      title="Semua stok aman"
                      description="Belum ada SKU di bawah reorder point."
                    />
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {restockItems.map(({ item, group, daysOfInventory }) => (
                        <li
                          key={item.productId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFEFF6] bg-[#FAFAFE] p-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-ink">{item.productName}</p>
                            <p className="text-xs text-[#5B5B73]">
                              Stok {formatInteger(item.availableStock)} / ROP {formatInteger(item.reorderPoint)} · Est.{' '}
                              <strong className="text-ink">{formatDaysOfInventory(daysOfInventory)}</strong> ·{' '}
                              {group.supplierName}
                            </p>
                          </div>
                          <Badge tone="danger">
                            Order {formatInteger(item.suggestedOrderQty)} {item.purchaseUnitName}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                  {permissions.allowedViews.includes('stok-masuk') ? (
                    <div className="mt-auto flex flex-wrap gap-2 pt-1">
                      <Button compact onClick={() => navigate('stok-masuk')}>
                        Terima stok masuk
                      </Button>
                    </div>
                  ) : null}
                </div>
              </TabPanel>
            )}
          </SpotlightCard>
        </div>
      </StaggerItem>

      {draftPoOpen ? (
        <Suspense fallback={null}>
          <DraftPOModal open={draftPoOpen} onClose={() => setDraftPoOpen(false)} />
        </Suspense>
      ) : null}

      {summaryOpen ? (
        <Suspense fallback={null}>
          <ExecutiveSummaryModal open={summaryOpen} onClose={() => setSummaryOpen(false)} />
        </Suspense>
      ) : null}

      {rescueTarget ? (
        <Suspense fallback={null}>
          <MarginRescueModal
            key={rescueTarget.batch.id}
            suggestion={rescueTarget}
            onClose={() => setRescueTarget(null)}
          />
        </Suspense>
      ) : null}
    </StaggerContainer>
  );
}
