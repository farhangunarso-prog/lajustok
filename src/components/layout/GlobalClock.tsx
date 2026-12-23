import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

const DATE_LONG_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const DATE_SHORT_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const TIME_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

interface ClockParts {
  readonly longDate: string;
  readonly shortDate: string;
  readonly timeLabel: string;
  readonly shortTimeLabel: string;
  readonly isoTime: string;
}

function formatWibClock(now: Date): ClockParts {
  const longDate = DATE_LONG_FORMATTER.format(now);
  const dParts = DATE_SHORT_FORMATTER.formatToParts(now);
  const day = dParts.find((p) => p.type === 'day')?.value ?? '01';
  const month = dParts.find((p) => p.type === 'month')?.value ?? '01';
  const year = dParts.find((p) => p.type === 'year')?.value ?? '2026';

  const tParts = TIME_FORMATTER.formatToParts(now);
  const hour = tParts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = tParts.find((p) => p.type === 'minute')?.value ?? '00';
  const second = tParts.find((p) => p.type === 'second')?.value ?? '00';

  return {
    longDate,
    shortDate: `${day}/${month}/${year}`,
    timeLabel: `${hour}:${minute}:${second}`,
    shortTimeLabel: `${hour}:${minute}`,
    isoTime: now.toISOString(),
  };
}

/**
 * Jam & tanggal real-time operasional (WIB / Asia/Jakarta, format 24 jam).
 * - Desktop (>= xl): `23 Desember 2026 · 20:34:42 WIB`
 * - Tablet (sm–lg):  `23/12/2026 · 20:34 WIB`
 * - Mobile (< sm):   `23/12/2026` / `20:34 WIB`
 * Hanya indikator visual — tidak mengubah referenceDate FEFO atau timestamp transaksi.
 */
export function GlobalClock() {
  const [clock, setClock] = useState<ClockParts>(() => formatWibClock(new Date()));

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(formatWibClock(new Date()));
    }, 1_000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div
      aria-label={`Waktu operasional saat ini: ${clock.longDate}, ${clock.timeLabel} WIB`}
      className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-white px-2 text-ink shadow-[0_1px_2px_rgb(23_20_50/0.04)] sm:h-10 sm:gap-2 sm:px-2.5 xl:px-3"
    >
      <Clock aria-hidden="true" className="hidden size-3.5 shrink-0 text-accent-accessible sm:block" />
      <div className="flex flex-col items-start justify-center leading-tight sm:flex-row sm:items-baseline sm:gap-1.5 sm:leading-none">
        <span className="text-[10px] font-medium tabular-nums text-[#5B5B73] xl:hidden">
          {clock.shortDate}
        </span>
        <span className="hidden text-[11px] font-medium text-[#5B5B73] xl:inline">
          {clock.longDate}
        </span>
        <span aria-hidden="true" className="hidden text-[#D1CFE0] sm:inline">
          ·
        </span>
        <span className="inline-flex items-baseline gap-1">
          <time
            dateTime={clock.isoTime}
            className="font-mono text-[11px] font-bold tabular-nums text-ink sm:text-xs"
          >
            <span className="xl:hidden">{clock.shortTimeLabel}</span>
            <span className="hidden xl:inline">{clock.timeLabel}</span>
          </time>
          <span className="text-[9px] font-bold tracking-wide text-[#5B5B73] sm:text-[10px]">
            WIB
          </span>
        </span>
      </div>
    </div>
  );
}
