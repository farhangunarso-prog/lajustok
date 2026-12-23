import type { ReactNode } from 'react';
import type { Tone } from '../../types/ui.ts';

const TONE_CLASSES: Record<Tone, string> = {
  success: 'bg-emerald-500/18 text-emerald-200 ring-emerald-400/35',
  warning: 'bg-amber-500/18 text-amber-100 ring-amber-400/35',
  danger: 'bg-rose-500/18 text-rose-100 ring-rose-400/35',
  neutral: 'bg-slate-400/16 text-slate-100 ring-slate-300/25',
  brand: 'bg-indigo-500/22 text-indigo-100 ring-indigo-400/40',
};

interface BadgeProps {
  tone?: Tone | undefined;
  children: ReactNode;
}

/** Status selalu berupa teks (tidak hanya warna) dengan rasio kontras WCAG AA >= 4.5:1. */
export function Badge({ tone = 'neutral', children }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONE_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}
