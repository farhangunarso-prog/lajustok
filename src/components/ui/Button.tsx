import type { ComponentProps } from 'react';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

const VARIANT_CLASSES: Record<Variant, string> = {
  primary: 'cta-tangerine border border-accent-hover/20 text-white',
  secondary:
    'border border-[#D8D6E6] bg-white text-ink shadow-[0_1px_2px_rgb(23_20_50/0.04)] hover:border-[#BDBAD2] hover:bg-surface-hover',
  danger:
    'border border-[#B02525]/20 bg-danger-strong text-white shadow-[0_4px_12px_-4px_rgb(200_50_50/0.4)] hover:bg-[#B02525]',
  ghost:
    'border border-transparent bg-transparent text-[#5B5B73] hover:bg-surface-subtle hover:text-ink',
};

interface ButtonProps extends ComponentProps<'button'> {
  variant?: Variant | undefined;
  /** Ukuran lebih ringkas pada desktop; area sentuh tetap >= 44px pada layar mobile/sentuh. */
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
    'inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl text-sm font-semibold',
    'transition-[transform,background-color,border-color,color,box-shadow] duration-150 ease-out active:scale-[0.97]',
    'disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100',
    size,
    VARIANT_CLASSES[variant],
    className ?? '',
  ].join(' ');
  return <button type={type} className={classes} {...rest} />;
}
