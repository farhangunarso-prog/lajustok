import { useMemo, useState } from 'react';
import { Package } from 'lucide-react';
import { formatRupiah, formatRupiahCompact } from '../../utils/format.ts';
import { usePrefersReducedMotion } from '../ui/MotionPrimitives.tsx';

export interface CategoryCompositionSlice {
  readonly category: string;
  readonly value: number;
  readonly skuCount: number;
}

const SLICE_COLORS = [
  '#5B21B6', // Deep Indigo-Violet
  '#F47B35', // Tangerine Accent
  '#60A5FA', // Sky Blue
  '#65B99A', // Mint Green
  '#A78BFA', // Soft Lavender
] as const;

/**
 * Grafik Donut SVG interaktif untuk komposisi nilai persediaan per kategori produk.
 * Dihitung 100% dari saldo batch layak jual aktual.
 */
export function InventoryDonutChart({
  slices,
  totalValue,
  showValues = true,
}: {
  slices: readonly CategoryCompositionSlice[];
  totalValue: number;
  showValues?: boolean;
}) {
  const reduced = usePrefersReducedMotion();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const normalized = useMemo(() => {
    if (totalValue <= 0 || slices.length === 0) {
      return [];
    }
    const sorted = [...slices].sort((a, b) => b.value - a.value);
    const top = sorted.slice(0, 4);
    const rest = sorted.slice(4);
    if (rest.length > 0) {
      top.push({
        category: `Lainnya (${rest.length} kat.)`,
        value: rest.reduce((sum, item) => sum + item.value, 0),
        skuCount: rest.reduce((sum, item) => sum + item.skuCount, 0),
      });
    }
    let accPct = 0;
    return top.map((item, idx) => {
      const pct = Math.round((item.value / totalValue) * 100);
      const startPct = accPct;
      accPct += item.value / totalValue;
      return {
        ...item,
        pct,
        ratio: item.value / totalValue,
        startRatio: startPct,
        color: SLICE_COLORS[idx % SLICE_COLORS.length]!,
      };
    });
  }, [slices, totalValue]);

  if (normalized.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-[#FAFAFE] p-6 text-center">
        <Package aria-hidden="true" className="size-6 text-ink-secondary" />
        <p className="text-xs font-medium text-[#5B5B73]">Belum ada persediaan aktif</p>
      </div>
    );
  }

  const size = 142;
  const strokeWidth = 22;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const activeSlice = activeIndex !== null ? normalized[activeIndex] ?? null : null;

  const totalSkuCount = normalized.reduce((sum, s) => sum + s.skuCount, 0);
  const ariaLabel = showValues
    ? `Komposisi nilai persediaan total ${formatRupiah(totalValue)}: ${normalized
        .map((s) => `${s.category} ${s.pct}% (${formatRupiah(s.value)})`)
        .join(', ')}`
    : `Komposisi kategori persediaan (${totalSkuCount} SKU aktif): ${normalized
        .map((s) => `${s.category} ${s.pct}% (${s.skuCount} SKU)`)
        .join(', ')}`;

  return (
    <div className="flex flex-1 flex-col justify-between gap-4">
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center sm:justify-center xl:flex-col">
        <div
          className="relative flex shrink-0 items-center justify-center"
          style={{ width: size, height: size }}
          role="img"
          aria-label={ariaLabel}
          onMouseLeave={() => setActiveIndex(null)}
        >
          <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            className="-rotate-90"
            aria-hidden="true"
          >
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="#EFEFF6"
              strokeWidth={strokeWidth}
            />
            {normalized.map((slice, idx) => {
              const segLen = Math.max(0, slice.ratio * circumference - 2);
              const offset = -slice.startRatio * circumference;
              const isFocused = activeIndex === idx;
              const isDimmed = activeIndex !== null && !isFocused;
              return (
                <circle
                  key={slice.category}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth={isFocused ? strokeWidth + 3 : strokeWidth}
                  strokeDasharray={`${segLen} ${circumference}`}
                  strokeDashoffset={offset}
                  opacity={isDimmed ? 0.45 : 1}
                  onMouseEnter={() => setActiveIndex(idx)}
                  style={
                    reduced
                      ? undefined
                      : {
                          transition:
                            'stroke-width 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease, stroke-dashoffset 650ms cubic-bezier(0.22, 1, 0.36, 1)',
                        }
                  }
                  className="cursor-pointer"
                />
              );
            })}
          </svg>

          {/* Center Value */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
            <p className="text-sm font-extrabold tracking-tight tabular-nums text-ink">
              {showValues
                ? activeSlice
                  ? formatRupiahCompact(activeSlice.value)
                  : formatRupiahCompact(totalValue)
                : `${activeSlice ? activeSlice.skuCount : totalSkuCount} SKU`}
            </p>
            <p className="mt-0.5 max-w-23 truncate text-[11px] font-medium text-[#5B5B73]">
              {activeSlice ? activeSlice.category : showValues ? 'Total Stok' : 'SKU Aktif'}
            </p>
          </div>
        </div>

        {/* Legend List */}
        <ul className="flex w-full flex-col gap-2">
          {normalized.map((slice, idx) => {
            const isFocused = activeIndex === idx;
            return (
              <li
                key={slice.category}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseLeave={() => setActiveIndex(null)}
                className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition-colors ${
                  isFocused ? 'bg-[#F4F3F9]' : ''
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: slice.color }}
                  />
                  <span className="truncate font-medium text-ink">{slice.category}</span>
                </span>
                <span className="shrink-0 font-bold tabular-nums text-ink">{slice.pct}%</span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
