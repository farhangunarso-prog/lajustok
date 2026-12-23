import { useEffect, useRef, useState } from 'react';
import type { ComponentProps, CSSProperties, ReactNode } from 'react';

export function usePrefersReducedMotion(): boolean {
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
 * Logo vektor LAJUSTOK (kubus persediaan bertumpuk Tangerine-Amber sesuai identitas visual).
 */
export function LajuStokLogo({ className = 'size-9' }: { className?: string | undefined }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="ls-mark-top" x1="6" y1="6" x2="34" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFB85C" />
          <stop offset="100%" stopColor="#F47B35" />
        </linearGradient>
      </defs>
      <path d="M20 5.5L34 13L20 20.5L6 13L20 5.5Z" fill="url(#ls-mark-top)" />
      <path
        d="M7 20.2L20 27.2L33 20.2"
        stroke="#F47B35"
        strokeWidth="3.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7 27L20 34L33 27"
        stroke="#FFB85C"
        strokeWidth="3.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Latar lembut area kerja terang (#F7F7FB) dengan sapuan aksen amat halus tanpa membebani GPU.
 */
export function AmbientBackdrop() {
  return (
    <div aria-hidden="true" className="no-print pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-canvas">
      <div
        className="absolute -right-24 -top-24 size-80 rounded-full opacity-50"
        style={{
          background: 'radial-gradient(circle, rgba(167, 139, 250, 0.14) 0%, rgba(247, 247, 251, 0) 70%)',
        }}
      />
      <div
        className="absolute -bottom-24 left-1/3 size-72 rounded-full opacity-40"
        style={{
          background: 'radial-gradient(circle, rgba(244, 123, 53, 0.08) 0%, rgba(247, 247, 251, 0) 70%)',
        }}
      />
    </div>
  );
}

/**
 * Transisi masuk halaman halus (220ms opacity + translateY 6px), tanpa layout jump atau blank screen.
 */
export function PageTransition({
  children,
  className,
}: {
  children: ReactNode;
  className?: string | undefined;
}) {
  return <div className={`animate-page-enter ${className ?? ''}`}>{children}</div>;
}

/**
 * Wadah blok halaman dengan animasi stagger halus yang tidak menghalangi interaksi.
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
  delayIndex = 0,
}: {
  children: ReactNode;
  className?: string | undefined;
  delayIndex?: number | undefined;
}) {
  const style: CSSProperties | undefined =
    delayIndex > 0 ? { animationDelay: `${Math.min(delayIndex * 45, 220)}ms` } : undefined;
  return (
    <div style={style} className={`animate-stagger-in ${className ?? ''}`}>
      {children}
    </div>
  );
}

/**
 * Kartu permukaan enterprise (#FFFFFF, batas #E8E7F0) dengan elevasi hover halus pada perangkat pointer.
 */
export function SpotlightCard({
  children,
  className,
  interactive = false,
  ...rest
}: ComponentProps<'div'> & { interactive?: boolean | undefined }) {
  return (
    <div
      {...rest}
      className={`enterprise-card rounded-2xl ${interactive ? 'enterprise-card-interactive' : ''} ${className ?? ''}`}
    >
      {children}
    </div>
  );
}

/**
 * Animasi angka count-up halus untuk KPI dan metrik operasional.
 * Bergerak halus dari 0 saat mount pertama (atau dari nilai sebelumnya saat data berubah),
 * langsung menampilkan angka final saat prefers-reduced-motion aktif.
 */
export function CountUpNumber({
  value,
  format,
  durationMs = 680,
  animateOnMount = true,
}: {
  value: number;
  format: (n: number) => string;
  durationMs?: number | undefined;
  animateOnMount?: boolean | undefined;
}) {
  const reduced = usePrefersReducedMotion();
  const [display, setDisplay] = useState(() => (reduced || !animateOnMount ? value : 0));
  const prevRef = useRef(reduced || !animateOnMount ? value : 0);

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
        setDisplay(value);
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
  colorClass = 'stroke-mint-strong',
  trackClass = 'stroke-border',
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
              : { transition: 'stroke-dashoffset 650ms cubic-bezier(0.22, 1, 0.36, 1)' }
          }
          className={colorClass}
        />
      </svg>
      <span className="absolute text-[10px] font-bold tabular-nums text-ink">{clamped}%</span>
    </div>
  );
}

/**
 * Badge status dengan radar pulse ring halus dan kontras teks WCAG AA >= 6:1 pada permukaan terang.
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
      wrap: 'border-[#B8E5D3] bg-mint-soft text-mint-ink',
      dot: 'bg-mint-strong',
      ring: 'bg-mint',
    },
    cyan: {
      wrap: 'border-[#BFDBFE] bg-sky-soft text-sky-ink',
      dot: 'bg-[#3B82F6]',
      ring: 'bg-sky',
    },
    amber: {
      wrap: 'border-[#FED7AA] bg-accent-soft text-[#B54708]',
      dot: 'bg-accent',
      ring: 'bg-accent',
    },
  }[tone];

  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-semibold ${colors.wrap}`}
    >
      <span className="relative flex size-2" aria-hidden="true">
        <span className={`animate-radar absolute inline-flex size-full rounded-full ${colors.ring}`} />
        <span className={`relative inline-flex size-2 rounded-full ${colors.dot}`} />
      </span>
      {label}
    </span>
  );
}

/**
 * Centang SVG ringan tanpa runtime animation library.
 */
export function AnimatedCheck({ className = 'size-5 text-mint-strong' }: { className?: string | undefined }) {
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
      <circle cx="12" cy="12" r="9.5" strokeOpacity={0.3} />
      <path d="m8.2 12.4 2.5 2.5 5.1-5.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
