import type { ReactNode } from 'react';

export function Kbd({
  children,
  tone = 'light',
}: {
  children: ReactNode;
  tone?: 'light' | 'on-primary' | undefined;
}) {
  const styles =
    tone === 'on-primary'
      ? 'border-white/30 bg-white/15 text-white'
      : 'border-[#DCD9EA] bg-[#F4F3F9] text-[#5B5B73] shadow-[0_1px_0_#D8D6E6]';
  return (
    <kbd
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-md border px-1.5 py-0.5 font-sans text-[11px] font-semibold leading-none ${styles}`}
    >
      {children}
    </kbd>
  );
}
