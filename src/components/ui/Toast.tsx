import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CircleAlert, Info, X } from 'lucide-react';
import { AnimatedCheck } from './MotionPrimitives.tsx';

export type ToastKind = 'success' | 'info' | 'error';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ToastApi {
  notify: (kind: ToastKind, message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast harus dipakai di dalam <ToastProvider>.');
  }
  return ctx;
}

const KIND_STYLE: Record<ToastKind, string> = {
  success: 'border-l-mint-strong shadow-[0_14px_32px_-12px_rgb(29_138_101/0.24)]',
  info: 'border-l-sidebar shadow-[0_14px_32px_-12px_rgb(33_29_73/0.22)]',
  error: 'border-l-danger-strong shadow-[0_14px_32px_-12px_rgb(200_50_50/0.24)]',
};

function ToastCard({
  toast,
  onDismiss,
  onPause,
  onResume,
}: {
  toast: ToastItem;
  onDismiss: (id: number) => void;
  onPause: (id: number) => void;
  onResume: (id: number, kind: ToastKind) => void;
}) {
  return (
    <div
      onMouseEnter={() => onPause(toast.id)}
      onMouseLeave={() => onResume(toast.id, toast.kind)}
      className={`animate-toast-in pointer-events-auto flex w-full max-w-87.5 items-center gap-2.5 rounded-xl border border-border border-l-4 bg-white px-3.5 py-2.5 text-xs tabular-nums ${KIND_STYLE[toast.kind]}`}
    >
      {toast.kind === 'success' ? (
        <AnimatedCheck className="size-4 shrink-0 text-mint-strong" />
      ) : toast.kind === 'error' ? (
        <CircleAlert aria-hidden="true" className="size-4 shrink-0 text-danger-strong" />
      ) : (
        <Info aria-hidden="true" className="size-4 shrink-0 text-sidebar" />
      )}
      <p className="min-w-0 flex-1 font-medium leading-snug text-ink">{toast.message}</p>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onDismiss(toast.id);
        }}
        aria-label="Tutup notifikasi"
        className="-mr-1 flex size-9 min-h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#5B5B73] transition-colors hover:bg-surface-subtle hover:text-ink active:scale-95"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}

/**
 * Menggunakan Popover API (`popover="manual"`) di pojok kanan atas (desktop) / atas tengah (mobile)
 * agar selalu tampil di top layer di atas `<dialog>` tanpa pernah menutupi tombol footer modal.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [politeText, setPoliteText] = useState('');
  const [assertiveText, setAssertiveText] = useState('');
  const counter = useRef(0);
  const popoverRef = useRef<HTMLDivElement>(null);
  const promotingRef = useRef(false);
  const timersRef = useRef(new Map<number, number>());

  const clearTimer = useCallback((id: number) => {
    const existing = timersRef.current.get(id);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      timersRef.current.delete(id);
    }
  }, []);

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id);
      setToasts((current) => current.filter((toast) => toast.id !== id));
    },
    [clearTimer],
  );

  const scheduleDismiss = useCallback(
    (id: number, kind: ToastKind) => {
      clearTimer(id);
      const delay = kind === 'error' ? 7000 : 3800;
      const timerId = window.setTimeout(() => dismiss(id), delay);
      timersRef.current.set(id, timerId);
    },
    [clearTimer, dismiss],
  );

  const notify = useCallback(
    (kind: ToastKind, message: string) => {
      counter.current += 1;
      const id = counter.current;
      const suffix = '\u200b'.repeat(id % 2);
      setToasts((current) => {
        const dropped = current.slice(0, Math.max(0, current.length - 2));
        for (const item of dropped) {
          clearTimer(item.id);
        }
        return [...current.slice(-2), { id, kind, message }];
      });
      if (kind === 'error') {
        setAssertiveText(`${message}${suffix}`);
      } else {
        setPoliteText(`${message}${suffix}`);
      }
      scheduleDismiss(id, kind);
    },
    [clearTimer, scheduleDismiss],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timerId of timers.values()) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, []);

  const promotePopover = useCallback(() => {
    const el = popoverRef.current;
    if (!el || typeof el.showPopover !== 'function' || promotingRef.current) {
      return;
    }
    promotingRef.current = true;
    try {
      if (el.matches(':popover-open')) {
        el.hidePopover();
      }
      el.showPopover();
    } catch {
      // Fallback aman ke fixed z-60 bila Popover API tidak tersedia.
    } finally {
      promotingRef.current = false;
    }
  }, []);

  useEffect(() => {
    const el = popoverRef.current;
    if (!el || typeof el.showPopover !== 'function') {
      return undefined;
    }
    if (toasts.length === 0) {
      try {
        if (el.matches(':popover-open')) {
          el.hidePopover();
        }
      } catch {
        // Abaikan bila Popover API tidak didukung.
      }
      return undefined;
    }

    promotePopover();

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (
          mutation.type === 'attributes' &&
          mutation.attributeName === 'open' &&
          mutation.oldValue === null &&
          mutation.target instanceof HTMLDialogElement &&
          mutation.target.open
        ) {
          promotePopover();
          break;
        }
      }
    });
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ['open'],
    });
    return () => observer.disconnect();
  }, [toasts, promotePopover]);

  const api = useMemo<ToastApi>(() => ({ notify }), [notify]);

  return (
    <ToastContext value={api}>
      {children}
      {/* Live-region permanen di luar popover: setiap pesan hanya diumumkan tepat 1 kali. */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {politeText}
      </div>
      <div role="alert" aria-live="assertive" aria-atomic="true" className="sr-only">
        {assertiveText}
      </div>

      <div
        ref={popoverRef}
        popover="manual"
        className="no-print pointer-events-none fixed left-1/2 right-auto top-3 bottom-auto z-60 m-0 flex w-[calc(100%-1.5rem)] max-w-sm -translate-x-1/2 flex-col items-center gap-2 border-0 bg-transparent p-0 sm:left-auto sm:right-4 sm:top-4 sm:w-auto sm:max-w-87.5 sm:translate-x-0 sm:items-end"
      >
        {toasts.map((toast) => (
          <ToastCard
            key={toast.id}
            toast={toast}
            onDismiss={dismiss}
            onPause={clearTimer}
            onResume={scheduleDismiss}
          />
        ))}
      </div>
    </ToastContext>
  );
}
