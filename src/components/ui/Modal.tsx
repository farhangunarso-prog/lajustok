import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';

type Variant = 'center' | 'sheet' | 'drawer' | 'drawer-left';
type Size = 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<Size, string> = {
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string | undefined;
  children: ReactNode;
  footer?: ReactNode | undefined;
  variant?: Variant | undefined;
  size?: Size | undefined;
}

/**
 * Modal/Drawer berbasis elemen <dialog> native: focus trap, Esc, dan inert latar disediakan browser.
 * Fokus dikembalikan ke pemicu saat ditutup; light-dismiss aman terhadap drag seleksi teks.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  variant = 'center',
  size = 'md',
}: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const pointerDownOnBackdrop = useRef(false);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) {
      return undefined;
    }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) {
      dialog.showModal();
    }
    return () => {
      if (dialog.open) {
        dialog.close();
      }
      previous?.focus();
    };
  }, [open]);

  const placement =
    variant === 'sheet'
      ? 'fixed inset-x-0 bottom-0 top-auto m-0 w-full max-w-none rounded-t-3xl animate-sheet-in'
      : variant === 'drawer'
        ? 'fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-full max-w-md rounded-l-3xl animate-drawer-right'
        : variant === 'drawer-left'
          ? 'fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-dvh w-[min(20rem,88vw)] rounded-r-3xl animate-drawer-left'
          : `m-auto w-[calc(100%-1.5rem)] ${SIZE_CLASSES[size]} rounded-2xl animate-dialog-in`;

  const heightClass = variant === 'drawer' || variant === 'drawer-left' ? 'h-full' : 'max-h-[90dvh]';

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        pointerDownOnBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && pointerDownOnBackdrop.current) {
          onClose();
        }
        pointerDownOnBackdrop.current = false;
      }}
      className={`overflow-hidden border border-border bg-white text-ink shadow-[0_24px_64px_-16px_rgb(23_20_50/0.35)] ${placement}`}
    >
      {open ? (
        <div className={`flex ${heightClass} flex-col`}>
          <header className="no-print flex items-start justify-between gap-3 border-b border-border bg-white px-4 py-3.5 md:px-5">
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-bold text-ink">
                {title}
              </h2>
              {description ? (
                <p id={descId} className="mt-0.5 text-sm text-[#5B5B73]">
                  {description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup dialog"
              className="-mr-2 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-[#5B5B73] transition-colors hover:bg-surface-subtle hover:text-ink"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </header>
          <div className="flex-1 overflow-y-auto px-4 py-4 md:px-5">{children}</div>
          {footer ? (
            <footer className="no-print flex flex-wrap justify-end gap-2 border-t border-border bg-canvas px-4 py-3 md:px-5">
              {footer}
            </footer>
          ) : null}
        </div>
      ) : null}
    </dialog>
  );
}

export function BottomSheet(props: Omit<ModalProps, 'variant' | 'size'>) {
  return <Modal {...props} variant="sheet" />;
}

export function Drawer(props: Omit<ModalProps, 'variant' | 'size'>) {
  return <Modal {...props} variant="drawer" />;
}
