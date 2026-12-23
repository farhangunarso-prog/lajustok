import type { ComponentProps } from 'react';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

const VARIANT_CLASSES: Record<Variant, string> = {
  primary: 'cta-shimmer border border-indigo-400/30 text-white',
  secondary:
    'border border-white/12 bg-white/[0.04] text-slate-100 hover:border-indigo-400/45 hover:bg-white/[0.08]',
  danger:
    'border border-rose-500/40 bg-rose-600 text-white shadow-[0_6px_18px_-6px_rgb(244_63_94/0.55)] hover:bg-rose-500',
  ghost:
    'border border-transparent bg-transparent text-slate-300 hover:bg-white/[0.07] hover:text-white',
};

interface ButtonProps extends ComponentProps<'button'> {
  variant?: Variant | undefined;
  /** Ukuran lebih kecil pada desktop; area sentuh tetap 44px di layar sentuh/mobile. */
  compact?: boolean | undefined;
}

export function Button({
  variant = 'secondary',
  compact = false,
  type = 'button',
  className,
  ...rest
}: ButtonProps) {
  const size = compact ? 'min-h-11 px-3 lg:min-h-9' : 'min-h-11 px-4';
  const classes = [
    'inline-flex items-center justify-center gap-2 rounded-xl text-sm font-medium',
    'transition-all duration-150 ease-out active:scale-[0.97]',
    'disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100',
    size,
    VARIANT_CLASSES[variant],
    className ?? '',
  ].join(' ');
  return <button type={type} className={classes} {...rest} />;
}
