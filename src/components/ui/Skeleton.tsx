/** Placeholder shimmer terang berdimensi stabil saat modul lazy-loaded dimuat (CLS = 0). */
export function PageSkeleton({ label = 'Memuat modul…' }: { label?: string | undefined }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <p role="status" className="sr-only">
        {label}
      </p>
      <div aria-hidden="true" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((slot) => (
          <div
            key={slot}
            className="min-h-28 rounded-2xl border border-border bg-white p-4 shadow-[0_1px_2px_rgb(23_20_50/0.04)]"
          >
            <div className="skeleton-shimmer h-4 w-28 rounded-md" />
            <div className="skeleton-shimmer mt-3 h-7 w-36 rounded-md" />
            <div className="skeleton-shimmer mt-3 h-3 w-24 rounded-md" />
          </div>
        ))}
      </div>
      <div
        aria-hidden="true"
        className="min-h-72 rounded-2xl border border-border bg-white p-5 shadow-[0_1px_2px_rgb(23_20_50/0.04)]"
      >
        <div className="skeleton-shimmer h-5 w-48 rounded-md" />
        <div className="mt-4 flex flex-col gap-3">
          <div className="skeleton-shimmer h-10 w-full rounded-xl" />
          <div className="skeleton-shimmer h-10 w-full rounded-xl" />
          <div className="skeleton-shimmer h-10 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function ChartSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-hidden="true"
      className="skeleton-shimmer h-52 w-full rounded-xl"
    />
  );
}
