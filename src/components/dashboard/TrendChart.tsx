import { useId, useState } from 'react';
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

interface PlotPoint {
  x: number;
  y: number;
}

/** Menghasilkan kurva kubik Catmull-Rom halus yang tetap terkunci pada sumbu dasar (tanpa overshoot negatif). */
function buildSmoothPath(pts: readonly PlotPoint[], baselineY: number): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0]!.x.toFixed(2)} ${pts[0]!.y.toFixed(2)}`;
  const clampY = (y: number) => Math.max(8, Math.min(baselineY, y));
  let d = `M ${pts[0]!.x.toFixed(2)} ${pts[0]!.y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

/**
 * Grafik tren kurva & area SVG interaktif (Tangerine untuk Omzet, Indigo-Lavender untuk Laba Kotor).
 * Ringan tanpa library eksternal, dilengkapi animasi stroke-draw dan alternatif tekstual WCAG.
 */
export function TrendChart({
  points,
  showProfit = true,
}: {
  points: readonly DailyPoint[];
  showProfit?: boolean;
}) {
  const uid = useId();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const totalRev = points.reduce((sum, point) => sum + point.revenue, 0);
  const totalProfit = points.reduce((sum, point) => sum + point.grossProfit, 0);
  const txCount = points.reduce((sum, point) => sum + point.transactionCount, 0);
  const best = points.reduce<DailyPoint | null>(
    (top, point) => (top === null || point.revenue > top.revenue ? point : top),
    null,
  );

  const maxValue = niceMaxDiv3(best?.revenue ?? 0);
  const yTicks = [1, 2 / 3, 1 / 3, 0] as const;
  const tickStep = points.length <= 7 ? 1 : points.length <= 14 ? 3 : 6;

  // Koordinat internal viewBox yang bersih & proporsional
  const vbWidth = 600;
  const vbHeight = 220;
  const padTop = 14;
  const padBottom = 10;
  const padX = 10;
  const plotW = vbWidth - padX * 2;
  const plotH = vbHeight - padTop - padBottom;
  const baselineY = padTop + plotH;

  const toX = (index: number) =>
    points.length <= 1 ? padX + plotW / 2 : padX + (index / (points.length - 1)) * plotW;
  const toY = (val: number) =>
    baselineY - Math.min(1, Math.max(0, val / maxValue)) * plotH;

  const revCoords: PlotPoint[] = points.map((p, idx) => ({ x: toX(idx), y: toY(p.revenue) }));
  const profCoords: PlotPoint[] = points.map((p, idx) => ({ x: toX(idx), y: toY(p.grossProfit) }));

  const revLine = buildSmoothPath(revCoords, baselineY);
  const revArea =
    revCoords.length > 0
      ? `${revLine} L ${revCoords[revCoords.length - 1]!.x.toFixed(2)} ${baselineY} L ${revCoords[0]!.x.toFixed(2)} ${baselineY} Z`
      : '';

  const profLine = showProfit ? buildSmoothPath(profCoords, baselineY) : '';
  const profArea =
    showProfit && profCoords.length > 0
      ? `${profLine} L ${profCoords[profCoords.length - 1]!.x.toFixed(2)} ${baselineY} L ${profCoords[0]!.x.toFixed(2)} ${baselineY} Z`
      : '';

  const hovered = hoveredIdx !== null ? points[hoveredIdx] ?? null : null;
  const hoveredRevPt = hoveredIdx !== null ? revCoords[hoveredIdx] ?? null : null;
  const hoveredProfPt = hoveredIdx !== null && showProfit ? profCoords[hoveredIdx] ?? null : null;

  const summary =
    best && best.revenue > 0
      ? showProfit
        ? `Omzet ${points.length} hari: ${formatRupiah(totalRev)} · Laba kotor: ${formatRupiah(totalProfit)} (${txCount} transaksi). Puncak ${formatDateID(best.date)} sebesar ${formatRupiah(best.revenue)}.`
        : `Omzet ${points.length} hari: ${formatRupiah(totalRev)} (${txCount} transaksi). Puncak ${formatDateID(best.date)} sebesar ${formatRupiah(best.revenue)}.`
      : 'Belum ada penjualan pada periode ini.';

  const revGradId = `${uid}-rev-grad`;
  const profGradId = `${uid}-prof-grad`;

  return (
    <figure className="flex flex-1 flex-col">
      {/* Legend & Tooltip Bar */}
      <div className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4 text-ink">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <span className="size-2.5 rounded-full bg-accent" aria-hidden="true" />
            Penjualan (Omzet)
          </span>
          {showProfit ? (
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <span className="size-2.5 rounded-full bg-lavender-strong" aria-hidden="true" />
              Laba Kotor (HPP)
            </span>
          ) : null}
        </div>

        {hovered ? (
          <div className="animate-popover-in rounded-xl border border-border bg-sidebar px-3 py-1 text-xs tabular-nums text-white shadow-md">
            <span className="font-semibold text-[#FFB885]">{formatDateID(hovered.date)}</span>
            <span className="mx-1.5 text-white/40">·</span>
            <span>Omzet {formatRupiah(hovered.revenue)}</span>
            {showProfit ? (
              <>
                <span className="mx-1.5 text-white/40">·</span>
                <span className="text-[#C4B5FD]">Laba {formatRupiah(hovered.grossProfit)}</span>
              </>
            ) : null}
          </div>
        ) : (
          <span className="text-[#5B5B73]">Arahkan kursor pada grafik untuk rincian harian</span>
        )}
      </div>

      {/* Plot Area */}
      <div
        role="img"
        aria-label={`Grafik tren omzet${showProfit ? ' versus laba kotor' : ''} ${points.length} hari terakhir. ${summary}`}
        className="flex flex-1 flex-col"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <div className="relative flex min-h-47.5 flex-1 gap-2">
          {/* Y-Axis */}
          <div
            aria-hidden="true"
            className="flex w-13 shrink-0 flex-col justify-between py-2 text-right text-[11px] font-medium tabular-nums text-[#5B5B73]"
          >
            {yTicks.map((ratio) => (
              <span key={ratio} className="leading-none">
                {formatRupiahCompact(maxValue * ratio)}
              </span>
            ))}
          </div>

          {/* SVG Chart + Interactive Columns */}
          <div className="relative flex-1 overflow-hidden">
            <svg
              key={`${points.length}-${maxValue}`}
              viewBox={`0 0 ${vbWidth} ${vbHeight}`}
              preserveAspectRatio="none"
              className="size-full overflow-visible"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={revGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#F47B35" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#F47B35" stopOpacity="0.01" />
                </linearGradient>
                <linearGradient id={profGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#7C5DFA" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="#A78BFA" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Grid horizontal */}
              {yTicks.map((ratio) => {
                const y = padTop + (1 - ratio) * plotH;
                return (
                  <line
                    key={ratio}
                    x1={padX}
                    x2={vbWidth - padX}
                    y1={y}
                    y2={y}
                    stroke={ratio === 0 ? '#D8D6E6' : '#ECEBF4'}
                    strokeWidth={ratio === 0 ? 1.25 : 1}
                    strokeDasharray={ratio === 0 ? undefined : '4 4'}
                  />
                );
              })}

              {/* Area & Line: Laba Kotor */}
              {showProfit && profArea ? (
                <path d={profArea} fill={`url(#${profGradId})`} className="chart-area-reveal" />
              ) : null}
              {showProfit && profLine ? (
                <path
                  d={profLine}
                  fill="none"
                  stroke="#7C5DFA"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  pathLength={1}
                  className="chart-path-draw"
                />
              ) : null}

              {/* Area & Line: Omzet */}
              {revArea ? <path d={revArea} fill={`url(#${revGradId})`} className="chart-area-reveal" /> : null}
              {revLine ? (
                <path
                  d={revLine}
                  fill="none"
                  stroke="#F47B35"
                  strokeWidth="2.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  pathLength={1}
                  className="chart-path-draw"
                />
              ) : null}

              {/* Crosshair vertikal saat hover */}
              {hoveredRevPt ? (
                <line
                  x1={hoveredRevPt.x}
                  x2={hoveredRevPt.x}
                  y1={padTop}
                  y2={baselineY}
                  stroke="#211D49"
                  strokeOpacity="0.22"
                  strokeWidth="1.25"
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
            </svg>

            {/* Titik indikator hover non-terdistorsi (HTML overlay agar lingkaran sempurna) */}
            {hoveredRevPt ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute size-3 -translate-1/2 rounded-full border-2 border-white bg-accent shadow-md transition-[left,top] duration-100"
                style={{
                  left: `${(hoveredRevPt.x / vbWidth) * 100}%`,
                  top: `${(hoveredRevPt.y / vbHeight) * 100}%`,
                }}
              />
            ) : null}
            {hoveredProfPt ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute size-2.5 -translate-1/2 rounded-full border-2 border-white bg-lavender-strong shadow-md transition-[left,top] duration-100"
                style={{
                  left: `${(hoveredProfPt.x / vbWidth) * 100}%`,
                  top: `${(hoveredProfPt.y / vbHeight) * 100}%`,
                }}
              />
            ) : null}

            {/* Zona hover interaktif per hari */}
            <div className="absolute inset-0 z-10 flex">
              {points.map((point, index) => (
                <div
                  key={point.date}
                  onMouseEnter={() => setHoveredIdx(index)}
                  title={
                    showProfit
                      ? `${formatDateID(point.date)} — Omzet: ${formatRupiah(point.revenue)}, Laba Kotor: ${formatRupiah(point.grossProfit)}`
                      : `${formatDateID(point.date)} — Omzet: ${formatRupiah(point.revenue)}`
                  }
                  className="h-full min-w-0 flex-1 cursor-crosshair"
                />
              ))}
            </div>

            {totalRev === 0 && txCount === 0 ? (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-3">
                <p className="rounded-xl border border-dashed border-[#D8D6E6] bg-white/95 px-3.5 py-2 text-center text-xs font-medium text-[#5B5B73] shadow-xs">
                  Belum ada penjualan pada periode {points.length} hari ini.
                </p>
              </div>
            ) : null}
          </div>
        </div>

        {/* Sumbu X sejajar presisi dengan koordinat titik grafik tanpa overflow tepi kanan */}
        <div aria-hidden="true" className="mt-1.5 flex gap-2">
          <div className="w-13 shrink-0" />
          <div className="relative h-4 flex-1">
            {points.map((point, index) => {
              const isLast = index === points.length - 1;
              const isFirst = index === 0;
              const showLabel =
                (index % tickStep === 0 &&
                  points.length - 1 - index >= Math.max(tickStep, 4)) ||
                isLast;
              if (!showLabel) {
                return null;
              }
              const pct = points.length <= 1 ? 50 : (index / (points.length - 1)) * 100;
              const alignClass = isFirst ? 'translate-x-0' : isLast ? '-translate-x-full' : '-translate-x-1/2';
              const isHovered = hoveredIdx === index;
              return (
                <span
                  key={point.date}
                  style={{ left: `${pct}%` }}
                  className={`absolute top-0 whitespace-nowrap text-[11px] tabular-nums ${alignClass} ${
                    isHovered ? 'font-bold text-sidebar' : 'text-[#5B5B73]'
                  }`}
                >
                  {point.date.slice(8)}/{point.date.slice(5, 7)}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      <figcaption className="mt-2.5 text-xs text-[#5B5B73]">{summary}</figcaption>
    </figure>
  );
}
