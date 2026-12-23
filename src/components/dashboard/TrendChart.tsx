import { useState } from 'react';
import { formatDateID, formatRupiah, formatRupiahCompact } from '../../utils/format.ts';
import type { DailyPoint } from '../../utils/presentation.ts';

/** Menghasilkan batas atas sumbu Y yang habis dibagi 3 agar 4 label grid selalu bulat rapi. */
function niceMaxDiv3(value: number): number {
  if (value <= 0) {
    return 150_000;
  }
  const rawStep = value / 3;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const niceStep =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  return Math.round(niceStep * magnitude * 3);
}

/**
 * Grafik batang responsif berbasis layout Flex (`flex-1`) sehingga area plot
 * mengisi ruang vertikal secara proporsional tanpa merenggangkan teks sumbu.
 */
export function TrendChart({
  points,
  showProfit = true,
}: {
  points: readonly DailyPoint[];
  showProfit?: boolean;
}) {
  const [hovered, setHovered] = useState<DailyPoint | null>(null);

  const totalRev = points.reduce((sum, point) => sum + point.revenue, 0);
  const totalProfit = points.reduce((sum, point) => sum + point.grossProfit, 0);
  const txCount = points.reduce((sum, point) => sum + point.transactionCount, 0);
  const best = points.reduce<DailyPoint | null>(
    (top, point) => (top === null || point.revenue > top.revenue ? point : top),
    null,
  );
  const maxValue = niceMaxDiv3(best?.revenue ?? 0);
  const yTicks = [1, 2 / 3, 1 / 3, 0] as const;
  const tickStep = points.length <= 7 ? 1 : points.length <= 14 ? 3 : 7;

  const summary =
    best && best.revenue > 0
      ? showProfit
        ? `Omzet ${points.length} hari: ${formatRupiah(totalRev)} · Laba kotor: ${formatRupiah(totalProfit)} (${txCount} transaksi). Puncak ${formatDateID(best.date)} sebesar ${formatRupiah(best.revenue)}.`
        : `Omzet ${points.length} hari: ${formatRupiah(totalRev)} (${txCount} transaksi). Puncak ${formatDateID(best.date)} sebesar ${formatRupiah(best.revenue)}.`
      : 'Belum ada penjualan pada periode ini.';

  return (
    <figure className="flex flex-1 flex-col">
      <div className="mb-2.5 flex min-h-7 flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3 text-slate-200">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-xs bg-gradient-to-t from-indigo-500 to-cyan-400" aria-hidden="true" />
            Omzet
          </span>
          {showProfit ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-emerald-400" aria-hidden="true" />
              Laba Kotor
            </span>
          ) : null}
        </div>
        {hovered ? (
          <div className="rounded-lg border border-indigo-400/35 bg-[#1a1f35]/95 px-2.5 py-1 text-xs tabular-nums text-slate-100 shadow-lg">
            <span className="font-semibold text-indigo-200">{formatDateID(hovered.date)}</span>
            <span className="mx-1.5 text-slate-400">·</span>
            <span>Omzet {formatRupiah(hovered.revenue)}</span>
            {showProfit ? (
              <>
                <span className="mx-1.5 text-slate-400">·</span>
                <span className="text-emerald-300">
                  Laba {formatRupiah(hovered.grossProfit)}{' '}
                  <span className="text-slate-300">(dihitung dari HPP batch)</span>
                </span>
              </>
            ) : null}
          </div>
        ) : (
          <span className="text-slate-300">Arahkan kursor ke batang untuk detail harian</span>
        )}
      </div>

      {/* Area plot fleksibel mengisi seluruh ruang vertikal yang tersedia */}
      <div
        role="img"
        aria-label={`Grafik batang omzet${showProfit ? ' versus laba kotor' : ''} ${points.length} hari terakhir. ${summary}`}
        className="flex flex-1 flex-col"
        onMouseLeave={() => setHovered(null)}
      >
        <div className="relative flex min-h-[240px] flex-1 gap-2">
          {/* Label sumbu Y (4 tingkatan nilai merata) */}
          <div
            aria-hidden="true"
            className="flex w-13 shrink-0 flex-col justify-between pb-0.5 text-right text-[11px] tabular-nums text-slate-300"
          >
            {yTicks.map((ratio) => (
              <span key={ratio} className="leading-none">
                {formatRupiahCompact(maxValue * ratio)}
              </span>
            ))}
          </div>

          {/* Grid horizontal + kolom batang (absolute inset-0 memberi tinggi pasti bagi % tinggi batang) */}
          <div className="relative flex-1">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col justify-between">
              {yTicks.map((ratio) => (
                <div
                  key={ratio}
                  className={
                    ratio === 0
                      ? 'w-full border-b border-white/20'
                      : 'w-full border-t border-dashed border-white/[0.09]'
                  }
                />
              ))}
            </div>

            <div className="absolute inset-0 z-10 flex items-end gap-[2px] pt-1">
              {points.map((point) => {
                const revPct = Math.min(100, (point.revenue / maxValue) * 100);
                const profPct = Math.min(100, Math.max(0, (point.grossProfit / maxValue) * 100));
                const isHovered = hovered?.date === point.date;

                return (
                  <div
                    key={point.date}
                    onMouseEnter={() => setHovered(point)}
                    title={
                      showProfit
                        ? `${formatDateID(point.date)} — Omzet: ${formatRupiah(point.revenue)}, Laba Kotor (dihitung dari HPP batch): ${formatRupiah(point.grossProfit)}`
                        : `${formatDateID(point.date)} — Omzet: ${formatRupiah(point.revenue)}`
                    }
                    className={`flex h-full min-w-0 flex-1 items-end justify-center gap-[1px] rounded-t px-[1px] transition-colors ${
                      isHovered ? 'bg-indigo-400/12' : ''
                    }`}
                  >
                    {revPct > 0 ? (
                      <span
                        className="w-full max-w-[14px] rounded-t-xs bg-gradient-to-t from-indigo-500/80 via-indigo-400 to-cyan-400 transition-[height] duration-200"
                        style={{ height: `${Math.max(revPct, 2)}%` }}
                      />
                    ) : null}
                    {showProfit && profPct > 0 ? (
                      <span
                        className="w-3/4 max-w-[10px] rounded-t-xs bg-emerald-400/90 transition-[height] duration-200"
                        style={{ height: `${Math.max(profPct, 2)}%` }}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Sumbu X tepat di bawah baseline batang */}
        <div aria-hidden="true" className="mt-1.5 flex gap-2">
          <div className="w-13 shrink-0" />
          <div className="flex flex-1 items-center gap-[2px]">
            {points.map((point, index) => {
              const showLabel =
                (index % tickStep === 0 && points.length - 1 - index >= Math.min(3, tickStep)) ||
                index === points.length - 1;
              const isHovered = hovered?.date === point.date;
              return (
                <div key={point.date} className="min-w-0 flex-1 text-center">
                  {showLabel ? (
                    <span
                      className={`block whitespace-nowrap text-[11px] tabular-nums ${
                        index === points.length - 1 ? 'text-right' : 'text-center'
                      } ${isHovered ? 'font-semibold text-white' : 'text-slate-300'}`}
                    >
                      {point.date.slice(8)}/{point.date.slice(5, 7)}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <figcaption className="mt-2 text-xs text-slate-300">{summary}</figcaption>
    </figure>
  );
}
