import type { ComponentProps } from 'react';

export function Card({ className, ...rest }: ComponentProps<'section'>) {
  return (
    <section
      className={`enterprise-card rounded-2xl p-4 md:p-5 ${className ?? ''}`}
      {...rest}
    />
  );
}
