import type { ReactNode } from 'react';
import type { Tone } from '../../types/ui.ts';

const TONE_CLASSES: Record<Tone, string> = {
  success: 'bg-mint-soft text-mint-ink ring-[#B8E5D3]',
  warning: 'bg-accent-soft text-[#B54708] ring-[#FED7AA]',
  danger: 'bg-danger-soft text-danger-ink ring-[#FBCACA]',
  neutral: 'bg-[#F2F1F7] text-[#4E4E65] ring-[#DFDDE9]',
  brand: 'bg-lavender-soft text-lavender-ink ring-[#DDD6FE]',
  info: 'bg-sky-soft text-sky-ink ring-[#BFDBFE]',
};

interface BadgeProps {
  tone?: Tone | undefined;
  children: ReactNode;
}

/** Status selalu berupa teks eksplisit (tidak hanya warna) dengan kontras WCAG AA >= 5.7:1. */
export function Badge({ tone = 'neutral', children }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONE_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}
