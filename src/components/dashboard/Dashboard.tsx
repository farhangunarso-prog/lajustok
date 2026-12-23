import { Suspense, lazy, useMemo, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowRight,
  CalendarClock,
  ClipboardList,
  FileBarChart2,
  FileSpreadsheet,
  Lock,
  PackageCheck,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useNav } from '../../state/NavContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import { addDaysIso, formatDateID, formatDateTimeID, formatDualUnit, formatInteger, formatRupiah } from '../../utils/format.ts';
import { getExpiredBatches, isBatchSellable } from '../../utils/inventoryEngine.ts';
import { buildDailyRevenueSeries, describeBatch, LEDGER_META } from '../../utils/presentation.ts';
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
  LivePulseBadge,
  ProgressRing,
  SpotlightCard,
  StaggerContainer,
  StaggerItem,
} from '../ui/MotionPrimitives.tsx';
import { TabPanel, Tabs } from '../ui/Tabs.tsx';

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

interface KpiProps {
  icon: LucideIcon;
  label: string;
  value: number;
  format: (n: number) => string;
  note: string;
  delta?: { text: string; tone: 'up' | 'down' | 'flat' } | undefined;
  accentClass: string;
  onClick: () => void;
}

function KpiCard({ icon: Icon, label, value, format, note, delta, accentClass, onClick }: KpiProps) {
  const deltaClass =
    delta?.tone === 'up'
      ? 'border-emerald-400/35 bg-emerald-500/18 text-emerald-200'
      : delta?.tone === 'down'
        ? 'border-rose-400/35 bg-rose-500/18 text-rose-200'
        : 'border-white/12 bg-white/[0.06] text-slate-200';

  return (
    <SpotlightCard interactive className="h-full">
      <button
        type="button"
        onClick={onClick}
        className="group flex h-full min-h-32 w-full flex-col items-start gap-2 rounded-2xl p-4 text-left"
      >
        <span className="flex w-full items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-300">
          {label}
          <span className={`inline-flex size-8 items-center justify-center rounded-xl border ${accentClass}`}>
            <Icon aria-hidden="true" className="size-4" />
          </span>
        </span>
        <span className="text-2xl font-bold tracking-tight text-white">
          <CountUpNumber value={value} format={format} />
        </span>
        {delta ? (
          <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${deltaClass}`}>
            {delta.text}
          </span>
        ) : null}
        <span className="mt-auto flex items-center gap-1 text-xs text-slate-300 transition-colors group-hover:text-indigo-200">
          {note}
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
          />
        </span>
      </button>
    </SpotlightCard>
  );
}

const CHART_RANGES = [7, 14, 30] as const;

export function Dashboard() {
  const { state, metrics, productById } = useInventory();
  const { navigate } = useNav();
  const { role, permissions } = useRole();
  const [draftPoOpen, setDraftPoOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [rescueTarget, setRescueTarget] = useState<FefoPromoSuggestion | null>(null);
  const [chartDays, setChartDays] = useState<7 | 14 | 30>(30);
  const [priorityTab, setPriorityTab] = useState<'expiry' | 'restock'>('expiry');

  const series = useMemo(() => buildDailyRevenueSeries(state, chartDays), [state, chartDays]);
  const periodComparison = useMemo(() => {
    const window28 = buildDailyRevenueSeries(state, 28);
    const prev14 = window28.slice(0, 14);
    const curr14 = window28.slice(14);
    const prevRev = prev14.reduce((s, p) => s + p.revenue, 0);
    const currRev = curr14.reduce((s, p) => s + p.revenue, 0);
    const prevProf = prev14.reduce((s, p) => s + p.grossProfit, 0);
    const currProf = curr14.reduce((s, p) => s + p.grossProfit, 0);

    const makeDelta = (curr: number, prev: number): { text: string; tone: 'up' | 'down' | 'flat' } => {
      if (prev <= 0) {
        return curr > 0
          ? { text: 'Baru aktif 14 hr terakhir', tone: 'up' }
          : { text: 'Stabil vs 14 hr lalu', tone: 'flat' };
      }
      const pct = ((curr - prev) / prev) * 100;
      const rounded = Math.abs(pct).toFixed(1).replace('.', ',');
      if (pct > 0.5) return { text: `+${rounded}% vs 14 hr lalu`, tone: 'up' };
      if (pct < -0.5) return { text: `-${rounded}% vs 14 hr lalu`, tone: 'down' };
      return { text: 'Stabil vs 14 hr lalu', tone: 'flat' };
    };

    return {
      revenue: makeDelta(currRev, prevRev),
      profit: makeDelta(currProf, prevProf),
    };
  }, [state]);
  const periodInsights = useMemo(() => {
    const startDate = addDaysIso(state.referenceDate, -(chartDays - 1));
    const totalRev = series.reduce((sum, p) => sum + p.revenue, 0);
    const totalProfit = series.reduce((sum, p) => sum + p.grossProfit, 0);
    const txInPeriod = state.transactions.filter(
      (tx) => tx.businessDate >= startDate && tx.businessDate <= state.referenceDate,
    );
    const txCount = txInPeriod.length;
    const avgTx = txCount > 0 ? Math.round(totalRev / txCount) : 0;
    const marginPct = totalRev > 0 ? (totalProfit / totalRev) * 100 : 0;

    const paymentCounts = new Map<'TUNAI' | 'QRIS' | 'TRANSFER', number>();
    const skuAgg = new Map<string, { productId: string; name: string; baseUnit: string; qtyBase: number; revenue: number }>();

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

    let dominantPayment: string = '—';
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
        sharePct: Math.max(6, Math.round((sku.revenue / Math.max(topMaxRevenue, 1)) * 100)),
      })),
    };
  }, [state.transactions, state.referenceDate, chartDays, series, productById]);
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
  const sellableBatchCount = useMemo(
    () => state.batches.filter((b) => isBatchSellable(b, state.referenceDate)).length,
    [state.batches, state.referenceDate],
  );
  const recentLedger = useMemo(
    () =>
      state.ledger
        .toSorted((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.id.localeCompare(a.id))
        .slice(0, 6),
    [state.ledger],
  );
  const safeBatchPct =
    sellableBatchCount > 0
      ? Math.round(((sellableBatchCount - metrics.expiringSoonBatchCount) / sellableBatchCount) * 100)
      : 100;

  const priorityTabs = [
    { id: 'expiry', label: `Hampir Kedaluwarsa (${promo.suggestions.length})` },
    { id: 'restock', label: `Di Bawah ROP (${restockItems.length})` },
  ] as const;

  return (
    <StaggerContainer key={role} className="flex flex-col gap-5">
      {/* Strip telemetri & kesehatan stok ringkas */}
      <StaggerItem>
        <SpotlightCard className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <LivePulseBadge label="FEFO Engine Aktif" tone="emerald" />
                <Badge tone="brand">
                  {formatInteger(state.products.length)} SKU · {formatInteger(sellableBatchCount)} Batch Aktif
                </Badge>
              </div>
              <p className="text-sm text-slate-300">
                Single source of truth berbasis batch dengan perlindungan anti-overselling dan ledger permanen.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2.5">
                <ProgressRing
                  percent={stockHealthPct}
                  size={46}
                  colorClass="stroke-emerald-400"
                  label={`Kesehatan stok ${stockHealthPct}%`}
                />
                <div className="text-xs">
                  <p className="font-semibold text-slate-100">Kesehatan Stok</p>
                  <p className="text-slate-300">SKU di atas ROP</p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <ProgressRing
                  percent={safeBatchPct}
                  size={46}
                  colorClass="stroke-cyan-400"
                  label={`Batch aman di atas 30 hari ${safeBatchPct}%`}
                />
                <div className="text-xs">
                  <p className="font-semibold text-slate-100">Batch Aman</p>
                  <p className="text-slate-300">&gt; 30 hari exp</p>
                </div>
              </div>
              {permissions.canViewCogs ? (
                <Button compact onClick={() => setSummaryOpen(true)}>
                  <FileBarChart2 aria-hidden="true" className="size-4 text-indigo-300" />
                  Ringkasan Eksekutif
                </Button>
              ) : null}
            </div>
          </div>
        </SpotlightCard>
      </StaggerItem>

      {/* 4-column Bento Grid KPI adaptif sesuai RBAC */}
      <StaggerItem>
        <section aria-label="Indikator utama" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {permissions.canViewFinancials ? (
            <KpiCard
              icon={Wallet}
              label="Omzet Bersih"
              value={metrics.totalRevenue}
              format={formatRupiah}
              delta={periodComparison.revenue}
              note="Lihat riwayat transaksi"
              accentClass="border-indigo-400/25 bg-indigo-500/15 text-indigo-300"
              onClick={() => navigate('kasir', { cashierTab: 'riwayat' })}
            />
          ) : (
            <KpiCard
              icon={ShieldCheck}
              label="Kesehatan Stok"
              value={stockHealthPct}
              format={(n) => `${formatInteger(n)}%`}
              note="SKU aktif di atas ROP"
              accentClass="border-emerald-400/25 bg-emerald-500/15 text-emerald-300"
              onClick={() => navigate('katalog')}
            />
          )}

          {permissions.canViewCogs ? (
            <KpiCard
              icon={TrendingUp}
              label="Laba Kotor (HPP Batch)"
              value={metrics.grossProfit}
              format={formatRupiah}
              delta={periodComparison.profit}
              note="Rincian per transaksi"
              accentClass="border-emerald-400/25 bg-emerald-500/15 text-emerald-300"
              onClick={() => navigate('kasir', { cashierTab: 'riwayat' })}
            />
          ) : permissions.canViewFinancials ? (
            <SpotlightCard className="flex h-full min-h-32 flex-col items-start justify-between rounded-2xl p-4">
              <span className="flex w-full items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-400">
                Laba Kotor (HPP Batch)
                <span className="inline-flex size-8 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-400">
                  <Lock aria-hidden="true" className="size-4" />
                </span>
              </span>
              <span className="text-sm font-semibold text-slate-300">Terkunci · Khusus Pemilik</span>
              <span className="text-xs text-slate-400">Data HPP & margin disembunyikan di Mode Kasir</span>
            </SpotlightCard>
          ) : (
            <KpiCard
              icon={PackageCheck}
              label="Batch Aman (> 30 Hari)"
              value={safeBatchPct}
              format={(n) => `${formatInteger(n)}%`}
              note={`${formatInteger(sellableBatchCount)} batch layak jual`}
              accentClass="border-cyan-400/25 bg-cyan-500/15 text-cyan-300"
              onClick={() => navigate('kartu-stok', { stockCardTab: 'batch' })}
            />
          )}

          <KpiCard
            icon={PackageCheck}
            label="SKU Perlu Restock"
            value={metrics.lowStockProductCount}
            format={(n) => `${formatInteger(n)} SKU`}
            note="Lihat di katalog"
            accentClass="border-cyan-400/25 bg-cyan-500/15 text-cyan-300"
            onClick={() => navigate('katalog', { catalogFilter: 'restock' })}
          />
          <KpiCard
            icon={CalendarClock}
            label="Risiko ≤ 30 Hari"
            value={metrics.atRiskValue}
            format={formatRupiah}
            note={`${formatInteger(metrics.expiringSoonBatchCount)} batch hampir kedaluwarsa`}
            accentClass="border-amber-400/25 bg-amber-500/15 text-amber-300"
            onClick={() => navigate('katalog', { catalogFilter: 'hampir-exp' })}
          />
        </section>
      </StaggerItem>

      {/* Above-the-fold 2 kolom operasional: Grafik Omzet vs Laba + Prioritas Tindakan Hari Ini */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <StaggerItem className="h-full">
          <SpotlightCard className="flex h-full flex-col gap-4 p-4 md:p-5">
            {permissions.canViewFinancials ? (
              <>
                <div className="flex flex-1 flex-col">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 id="trend-title" className="text-base font-semibold text-white">
                      {permissions.canViewCogs ? 'Tren Omzet vs Laba Kotor' : 'Tren Omzet Penjualan'}
                    </h2>
                    <div
                      role="group"
                      aria-label="Rentang waktu grafik"
                      className="inline-flex gap-1 rounded-xl border border-white/[0.08] bg-white/[0.03] p-0.5"
                    >
                      {CHART_RANGES.map((days) => (
                        <button
                          key={days}
                          type="button"
                          aria-pressed={chartDays === days}
                          onClick={() => setChartDays(days)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                            chartDays === days
                              ? 'bg-indigo-500/30 text-white ring-1 ring-indigo-400/40'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          {days} Hari
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex min-h-[260px] flex-1 flex-col">
                    <Suspense
                      fallback={<div className="skeleton-shimmer min-h-[260px] w-full flex-1 rounded-xl" aria-hidden="true" />}
                    >
                      <TrendChart points={series} showProfit={permissions.canViewCogs} />
                    </Suspense>
                  </div>
                </div>

                {/* Blok pelengkap bawah grafik: 3 Mini-Metrik + Top 3 Kontributor Omzet */}
                <div className="flex flex-col gap-4 border-t border-white/10 pt-4">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
                      <p className="text-[11px] font-medium text-slate-300">Margin Kotor</p>
                      {permissions.canViewCogs ? (
                        <p className="mt-0.5 text-base font-bold tabular-nums text-emerald-300">
                          {periodInsights.marginPct.toFixed(1).replace('.', ',')}%
                        </p>
                      ) : (
                        <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-slate-300">
                          <Lock aria-hidden="true" className="size-3" />
                          Terkunci
                        </p>
                      )}
                    </div>
                    <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
                      <p className="text-[11px] font-medium text-slate-300">Rata-rata Transaksi</p>
                      <p className="mt-0.5 text-base font-bold tabular-nums text-white">
                        {formatRupiah(periodInsights.avgTx)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
                      <p className="text-[11px] font-medium text-slate-300">Transaksi ({chartDays} Hr)</p>
                      <p className="mt-0.5 text-base font-bold tabular-nums text-indigo-200">
                        {formatInteger(periodInsights.txCount)}{' '}
                        <span className="text-xs font-medium text-slate-300">
                          · {periodInsights.dominantPayment}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                        Kontributor Omzet Teratas (Top 3 SKU)
                      </h3>
                      <span className="text-[11px] text-slate-300">{chartDays} hari terakhir</span>
                    </div>
                    {periodInsights.topSkus.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-white/10 px-3 py-2 text-xs text-slate-300">
                        Belum ada transaksi penjualan tercatat pada periode {chartDays} hari ini.
                      </p>
                    ) : (
                      <ul className="flex flex-col gap-2">
                        {periodInsights.topSkus.map((sku, idx) => (
                          <li key={sku.productId} className="flex flex-col gap-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="min-w-0 truncate font-medium text-slate-100">
                                <span className="mr-1.5 text-indigo-300">#{idx + 1}</span>
                                {sku.name}
                              </span>
                              <span className="shrink-0 tabular-nums text-slate-200">
                                <span className="mr-2 text-slate-300">
                                  {formatInteger(sku.qtyBase)} {sku.baseUnit}
                                </span>
                                <strong className="font-semibold text-white">{formatRupiah(sku.revenue)}</strong>
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]" aria-hidden="true">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-cyan-400"
                                style={{ width: `${sku.sharePct}%` }}
                              />
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="flex h-full min-h-56 flex-col items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#0B0E17]/60 p-6 text-center">
                <span className="inline-flex size-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-300">
                  <Lock aria-hidden="true" className="size-5" />
                </span>
                <h2 className="text-sm font-semibold text-white">Grafik Finansial Terkunci (Mode Gudang)</h2>
                <p className="max-w-sm text-xs text-slate-300">
                  Data omzet dan laba kotor hanya ditampilkan untuk peran Pemilik/Kasir. Fokus Mode Gudang diarahkan pada kesehatan batch, ROP, dan Kartu Stok.
                </p>
              </div>
            )}
          </SpotlightCard>
        </StaggerItem>

        <StaggerItem className="h-full">
          <SpotlightCard className="flex h-full flex-col gap-3 p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-white">Prioritas Tindakan Hari Ini</h2>
              {permissions.allowedViews.includes('stok-masuk') ? (
                <Button variant="primary" compact onClick={() => setDraftPoOpen(true)}>
                  <FileSpreadsheet aria-hidden="true" className="size-4" />
                  Buat Draf PO (1-klik)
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
                <div className="flex flex-1 flex-col gap-2">
                {promo.suggestions.length === 0 ? (
                  <EmptyState
                    icon={CalendarClock}
                    title="Tidak ada batch aktif ≤ 30 hari"
                    description="Semua batch aktif masih memiliki masa simpan lebih dari 30 hari."
                  />
                ) : (
                  <ul className="divide-y divide-white/[0.06]">
                    {promo.suggestions.map((item) => (
                      <li key={item.batch.id} className="flex flex-col gap-2 py-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-100">{item.product.name}</p>
                            <p className="text-xs text-slate-400">
                              {item.batch.batchCode} · exp {formatDateID(item.batch.expiryDate)} ·{' '}
                              {formatDualUnit(item.batch.remainingBaseQty, item.product)} ·{' '}
                              <strong className="text-slate-100">{formatRupiah(item.atRiskValue)}</strong>
                            </p>
                          </div>
                          <Badge tone={item.tone}>{item.daysLeft} hari lagi</Badge>
                        </div>
                        {permissions.allowedViews.includes('kasir') ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <Button compact onClick={() => setRescueTarget(item)}>
                              <SlidersHorizontal aria-hidden="true" className="size-3.5 text-cyan-300" />
                              Simulasi Promo
                            </Button>
                            <Button
                              compact
                              onClick={() => navigate('kasir', { cashierTab: 'jual', cashierQuery: item.product.sku })}
                            >
                              <ShoppingCart aria-hidden="true" className="size-3.5" />
                              Jual di Kasir
                            </Button>
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}

                {expired.length > 0 ? (
                  <div className="mt-auto rounded-xl border border-rose-500/35 bg-rose-500/12 p-3 text-xs text-rose-200">
                    <p className="font-semibold">
                      {formatInteger(expired.length)} batch sudah kedaluwarsa (karantina — blokir jual):
                    </p>
                    <ul className="mt-1 list-disc pl-4 text-rose-200/90">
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
                          Buka karantina & write-off
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                </div>
              </TabPanel>
            ) : (
              <TabPanel idPrefix="dashboard-priority" id="restock">
                <div className="flex flex-1 flex-col gap-2">
                {restockItems.length === 0 ? (
                  <EmptyState
                    icon={PackageCheck}
                    title="Semua stok aman"
                    description="Belum ada SKU di bawah reorder point."
                  />
                ) : (
                  <ul className="divide-y divide-white/[0.06]">
                    {restockItems.map(({ item, group, daysOfInventory }) => (
                      <li key={item.productId} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-100">{item.productName}</p>
                          <p className="text-xs text-slate-400">
                            Stok {formatInteger(item.availableStock)} / ROP {formatInteger(item.reorderPoint)} · Est. sisa:{' '}
                            <strong className="text-slate-200">{formatDaysOfInventory(daysOfInventory)}</strong> ·{' '}
                            {group.supplierName}
                          </p>
                        </div>
                        <Badge tone="warning">
                          Saran: {formatInteger(item.suggestedOrderQty)} {item.purchaseUnitName}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
                {permissions.allowedViews.includes('stok-masuk') ? (
                  <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    <Button compact onClick={() => navigate('stok-masuk')}>
                      Terima stok masuk
                    </Button>
                  </div>
                ) : null}
                </div>
              </TabPanel>
            )}
          </SpotlightCard>
        </StaggerItem>
      </div>

      {/* Aktivitas Inventori Terbaru langsung dari Immutable Ledger */}
      <StaggerItem>
        <SpotlightCard className="p-4 md:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">Aktivitas Inventori Terbaru</h2>
              <p className="text-xs text-slate-400">
                6 mutasi terakhir dari Kartu Stok permanen lengkap dengan batch dan peran aktor.
              </p>
            </div>
            {permissions.allowedViews.includes('kartu-stok') ? (
              <Button compact onClick={() => navigate('kartu-stok', { stockCardTab: 'ledger' })}>
                <ClipboardList aria-hidden="true" className="size-4 text-indigo-300" />
                Lihat Semua di Kartu Stok
              </Button>
            ) : null}
          </div>

          {recentLedger.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="Belum ada aktivitas inventori"
              description="Mutasi stok masuk, penjualan, retur, dan opname akan muncul otomatis di sini."
            />
          ) : (
            <ul className="divide-y divide-white/[0.06]">
              {recentLedger.map((entry) => {
                const product = productById.get(entry.productId);
                const meta = LEDGER_META[entry.type];
                const actorRole = entry.actorRole ?? (entry.type === 'JUAL_KELUAR' ? 'Kasir' : 'Gudang');
                return (
                  <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                      <span className="truncate font-medium text-slate-100">
                        {product?.name ?? entry.productId}
                      </span>
                      <span className="text-xs text-slate-400">
                        Batch {entry.batchCode} · Ref {entry.referenceId}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 text-xs tabular-nums">
                      <Badge
                        tone={
                          actorRole === 'Pemilik' ? 'brand' : actorRole === 'Kasir' ? 'success' : 'warning'
                        }
                      >
                        {actorRole}
                      </Badge>
                      <span
                        className={`font-semibold ${
                          entry.qtyDeltaBase > 0
                            ? 'text-emerald-400'
                            : entry.qtyDeltaBase < 0
                              ? 'text-rose-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {entry.qtyDeltaBase > 0 ? `+${formatInteger(entry.qtyDeltaBase)}` : formatInteger(entry.qtyDeltaBase)}{' '}
                        {product?.baseUnit ?? ''}
                      </span>
                      <span className="hidden text-slate-400 sm:inline">{formatDateTimeID(entry.timestamp)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SpotlightCard>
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
