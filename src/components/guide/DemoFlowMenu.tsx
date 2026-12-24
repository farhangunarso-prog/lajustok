import { useEffect, useId, useRef, useState } from 'react';
import {
  BarChart3,
  Compass,
  LayoutDashboard,
  Lock,
  PackagePlus,
  ShoppingCart,
  Sparkles,
  X,
} from 'lucide-react';
import type { ViewId } from '../../types/ui.ts';
import { Button } from '../ui/Button.tsx';

export interface DemoFlowStep {
  readonly stepNumber: number;
  readonly id: 'overview' | 'procurement' | 'sales' | 'analytics';
  readonly title: string;
  readonly description: string;
  readonly actionLabel: string;
  readonly targetView?: ViewId;
  readonly restrictedHint?: string;
}

export const DEMO_FLOW_STEPS: readonly DemoFlowStep[] = [
  {
    stepNumber: 1,
    id: 'overview',
    title: 'Pantau Kondisi Bisnis',
    description: 'Baca KPI → cek tren penjualan → tinjau stok kritis dan kedaluwarsa.',
    actionLabel: 'Buka Dashboard',
    targetView: 'dashboard',
  },
  {
    stepNumber: 2,
    id: 'procurement',
    title: 'Kelola Pengadaan & Persediaan',
    description: 'Pilih supplier → buat PO → terima barang → stok diperbarui.',
    actionLabel: 'Buka Stok',
    targetView: 'stok-masuk',
    restrictedHint: 'Khusus Pemilik & Gudang',
  },
  {
    stepNumber: 3,
    id: 'sales',
    title: 'Proses Penjualan',
    description: 'Pilih produk → tentukan jumlah → proses FEFO → checkout dan cetak struk.',
    actionLabel: 'Buka POS',
    targetView: 'kasir',
    restrictedHint: 'Khusus Pemilik & Kasir',
  },
  {
    stepNumber: 4,
    id: 'analytics',
    title: 'Analisis Performa Bisnis',
    description: 'Pilih periode → ajukan pertanyaan → tinjau analisis penjualan, stok, dan laba sesuai hak akses.',
    actionLabel: 'Buka BI Copilot',
  },
];

function stepIcon(id: DemoFlowStep['id']) {
  switch (id) {
    case 'overview':
      return LayoutDashboard;
    case 'procurement':
      return PackagePlus;
    case 'sales':
      return ShoppingCart;
    case 'analytics':
      return Sparkles;
  }
}

export function isDemoStepAllowed(
  step: DemoFlowStep,
  allowedViews: readonly ViewId[],
): boolean {
  return step.targetView ? allowedViews.includes(step.targetView) : true;
}

interface DemoFlowMenuProps {
  currentView: ViewId;
  allowedViews: readonly ViewId[];
  onNavigate: (view: ViewId) => void;
  onOpenCopilot: () => void;
}

export function DemoFlowMenu({
  currentView,
  allowedViews,
  onNavigate,
  onOpenCopilot,
}: DemoFlowMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    function onPointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  function handleStepClick(step: DemoFlowStep) {
    if (!isDemoStepAllowed(step, allowedViews)) return;
    setOpen(false);
    if (step.targetView) {
      onNavigate(step.targetView);
    } else {
      onOpenCopilot();
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <Button
        ref={triggerRef}
        compact
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Alur Demo"
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls={open ? `${titleId}-panel` : undefined}
        className="gap-1.5 px-2 sm:gap-2 sm:px-3"
      >
        <Compass aria-hidden="true" className="size-4 text-accent" />
        <span className="hidden sm:inline">Alur Demo</span>
      </Button>

      {open ? (
        <div
          id={`${titleId}-panel`}
          role="region"
          aria-labelledby={titleId}
          className="fixed inset-x-3 top-[68px] z-50 rounded-2xl border border-border bg-white p-3.5 shadow-[0_20px_48px_-12px_rgb(33_29_73/0.24)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[348px]"
        >
          <div className="mb-3 flex items-start justify-between gap-2 border-b border-[#EFEFF6] pb-2.5">
            <div className="flex items-center gap-2">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <BarChart3 aria-hidden="true" className="size-4" />
              </span>
              <div>
                <h3 id={titleId} className="text-sm font-bold text-ink">
                  Alur Demo Interaktif
                </h3>
                <p className="text-[11px] font-medium text-[#5B5B73]">
                  4 tahapan panduan presentasi LAJUSTOK
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
              aria-label="Tutup Alur Demo"
              className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-[#5B5B73] transition-colors hover:bg-[#F3F2F9] hover:text-ink"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>

          <ol className="flex flex-col gap-2">
            {DEMO_FLOW_STEPS.map((step) => {
              const allowed = isDemoStepAllowed(step, allowedViews);
              const isActive = step.targetView === currentView;
              const Icon = stepIcon(step.id);
              return (
                <li
                  key={step.id}
                  className={`rounded-xl border p-2.5 transition-colors ${
                    isActive
                      ? 'border-accent/40 bg-accent-soft/45'
                      : allowed
                        ? 'border-[#EFEFF6] bg-[#FAFAFE] hover:border-[#DDD6FE]'
                        : 'border-[#EFEFF6] bg-[#F6F6FA] opacity-75'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                        isActive
                          ? 'bg-accent text-white'
                          : 'bg-sidebar text-white'
                      }`}
                    >
                      {step.stepNumber}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <Icon aria-hidden="true" className="size-3.5 shrink-0 text-sidebar" />
                        <p className="text-xs font-bold text-ink">{step.title}</p>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-snug text-[#5B5B73]">
                        {step.description}
                      </p>
                      <div className="mt-2">
                        {allowed ? (
                          <button
                            type="button"
                            onClick={() => handleStepClick(step)}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#DCD9EC] bg-white px-2.5 py-1.5 text-[11px] font-bold text-sidebar transition-colors hover:border-sidebar/40 hover:bg-[#F3F2FA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          >
                            {step.actionLabel}
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-[#EAE9F2] px-2 py-1 text-[11px] font-semibold text-[#5B5B73]">
                            <Lock aria-hidden="true" className="size-3" />
                            {step.restrictedHint ?? 'Dibatasi oleh peran aktif'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}
    </div>
  );
}
