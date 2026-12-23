import type { ComponentProps } from 'react';

export function Card({ className, ...rest }: ComponentProps<'section'>) {
  return (
    <section
      className={`rounded-2xl border border-white/[0.08] bg-[#131726]/88 p-4 shadow-[0_12px_36px_-18px_rgb(0_0_0/0.65)] backdrop-blur-sm md:p-5 ${className ?? ''}`}
      {...rest}
    />
  );
}
