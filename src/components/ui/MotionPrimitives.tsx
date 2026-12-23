import { useEffect, useRef, useState } from 'react';
import type { ComponentProps, PointerEvent, ReactNode } from 'react';

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

/**
 * Ambient aurora mesh gradient + dot-grid texture di belakang workspace.
 * Murni GPU-accelerated CSS transforms, tidak menghalangi interaksi.
 */
export function AmbientBackdrop() {
  return (
    <div aria-hidden="true" className="no-print pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-canvas">
      <div className="ambient-aurora animate-aurora absolute -inset-x-24 -top-32 h-[65vh]" />
      <div className="ambient-dot-grid absolute inset-0 opacity-80" />
    </div>
  );
}

/**
 * Pembungkus layout bagian halaman yang langsung tampil (opacity: 1) sejak frame pertama
 * agar tidak menunda Largest Contentful Paint (LCP).
 */
export function StaggerContainer({
  children,
  className,
}: {
  children: ReactNode;
  className?: string | undefined;
}) {
  return <div className={className}>{children}</div>;
}

export function StaggerItem({
  children,
  className,
}: {
  children: ReactNode;
  className?: string | undefined;
}) {
  return <div className={className}>{children}</div>;
}

/**
 * Kartu taktil dengan radial spotlight mengikuti posisi kursor tanpa re-render React.
 */
export function SpotlightCard({
  children,
  className,
  interactive = false,
  ...rest
}: ComponentProps<'div'> & { interactive?: boolean | undefined }) {
  const ref = useRef<HTMLDivElement>(null);

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const el = ref.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      el.style.setProperty('--spot-x', `${event.clientX - rect.left}px`);
      el.style.setProperty('--spot-y', `${event.clientY - rect.top}px`);
    }
    rest.onPointerMove?.(event);
  }

  return (
    <div
      ref={ref}
      {...rest}
      onPointerMove={handlePointerMove}
      className={`spotlight-card rounded-2xl ${interactive ? 'hover:-translate-y-0.5' : ''} ${className ?? ''}`}
    >
      {children}
    </div>
  );
}

/**
 * Animasi angka count-up halus untuk pembaruan KPI/metrik.
 * Nilai awal langsung dirender pada frame pertama agar tidak menunda LCP.
 */
export function CountUpNumber({
  value,
  format,
  durationMs = 500,
}: {
  value: number;
  format: (n: number) => string;
  durationMs?: number | undefined;
}) {
  const reduced = usePrefersReducedMotion();
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    if (reduced) {
      setDisplay(value);
      prevRef.current = value;
      return undefined;
    }
    const startValue = prevRef.current;
    const diff = value - startValue;
    if (diff === 0) {
      setDisplay(value);
      return undefined;
    }
    const startTime = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      const next = Math.round(startValue + diff * eased);
      setDisplay(next);
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        prevRef.current = value;
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [value, durationMs, reduced]);

  return <span className="tabular-nums">{format(display)}</span>;
}

/**
 * Circular SVG progress ring ringan (CSS transition) dengan dimensi eksplisit (CLS = 0).
 */
export function ProgressRing({
  percent,
  size = 44,
  strokeWidth = 4,
  colorClass = 'stroke-indigo-400',
  trackClass = 'stroke-white/10',
  label,
}: {
  percent: number;
  size?: number | undefined;
  strokeWidth?: number | undefined;
  colorClass?: string | undefined;
  trackClass?: string | undefined;
  label?: string | undefined;
}) {
  const reduced = usePrefersReducedMotion();
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label ?? `${clamped}%`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className={trackClass}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={targetOffset}
          style={
            reduced
              ? undefined
              : { transition: 'stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)' }
          }
          className={colorClass}
        />
      </svg>
      <span className="absolute text-[10px] font-bold tabular-nums text-slate-100">{clamped}%</span>
    </div>
  );
}

/**
 * Badge status dengan radar pulse ring halus dan kontras teks WCAG AA >= 4.5:1.
 */
export function LivePulseBadge({
  label,
  tone = 'emerald',
}: {
  label: string;
  tone?: 'emerald' | 'cyan' | 'amber' | undefined;
}) {
  const colors = {
    emerald: {
      wrap: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
      dot: 'bg-emerald-400',
      ring: 'bg-emerald-400',
    },
    cyan: {
      wrap: 'border-cyan-400/35 bg-cyan-500/15 text-cyan-100',
      dot: 'bg-cyan-400',
      ring: 'bg-cyan-400',
    },
    amber: {
      wrap: 'border-amber-400/35 bg-amber-500/15 text-amber-100',
      dot: 'bg-amber-400',
      ring: 'bg-amber-400',
    },
  }[tone];

  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium ${colors.wrap}`}
    >
      <span className="relative flex size-2" aria-hidden="true">
        <span className={`animate-radar absolute inline-flex h-full w-full rounded-full ${colors.ring}`} />
        <span className={`relative inline-flex size-2 rounded-full ${colors.dot}`} />
      </span>
      {label}
    </span>
  );
}

/**
 * Centang SVG ringan tanpa runtime animation library.
 */
export function AnimatedCheck({ className = 'size-5 text-emerald-400' }: { className?: string | undefined }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.5" strokeOpacity={0.35} />
      <path d="m8.2 12.4 2.5 2.5 5.1-5.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
