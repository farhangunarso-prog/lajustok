import { useMemo } from 'react';
import { ArrowRight, Circle, RotateCcw } from 'lucide-react';
import { DEMO_SPLIT_BATCH_PRODUCT_ID } from '../../data/seedData.ts';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useNav } from '../../state/NavContext.tsx';
import { evaluateJudgeGuideProgress } from '../../utils/phase3Helpers.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Drawer } from '../ui/Modal.tsx';
import { AnimatedCheck, ProgressRing } from '../ui/MotionPrimitives.tsx';

interface JudgeGuideDrawerProps {
  open: boolean;
  onClose: () => void;
  onRequestReset: () => void;
}

export function JudgeGuideDrawer({ open, onClose, onRequestReset }: JudgeGuideDrawerProps) {
  const { state, session, storageMode, productById } = useInventory();
  const { navigate } = useNav();

  const progress = useMemo(() => evaluateJudgeGuideProgress(state, session), [state, session]);
  const demoProduct = productById.get(DEMO_SPLIT_BATCH_PRODUCT_ID);
  const demoSkuLabel = demoProduct ? `${demoProduct.name} (${demoProduct.sku})` : 'SKU demo split-batch';

  const steps = [
    {
      id: 'fefo',
      done: progress.splitBatchFefoDone,
      title: '1. Uji Split-Batch FEFO di Kasir',
      detail: `Tambahkan ${demoSkuLabel} sebanyak 1 Dus (12 Pcs), lalu selesaikan checkout. Sistem otomatis memotong Batch A (sisa 8 Pcs) + Batch B (4 Pcs) dan menghitung HPP per batch.`,
      actionLabel: 'Buka Kasir (SKU Demo)',
      onAction: () => {
        onClose();
        navigate('kasir', { cashierTab: 'jual', cashierQuery: demoProduct?.sku ?? '' });
      },
    },
    {
      id: 'oversell',
      done: progress.oversellingBlockedDone,
      title: '2. Uji Blokir Overselling Akumulatif',
      detail:
        'Di Kasir, masukkan kuantitas melebihi stok layak jual (misalnya gabungan satuan Dus + Pcs untuk SKU yang sama) lalu klik Bayar / Ctrl+Enter. Sistem menolak atomik dengan pesan error inline.',
      actionLabel: 'Uji di Kasir',
      onAction: () => {
        onClose();
        navigate('kasir', { cashierTab: 'jual' });
      },
    },
    {
      id: 'return-opname',
      done: progress.returnOrOpnameDone,
      title: '3. Uji Retur atau Rekonsiliasi Opname',
      detail:
        'Proses retur sebagian (layak jual / rusak) di tab Riwayat & Retur, atau sesuaikan hitungan fisik di Kartu Stok → Stock Opname. Entri kompensasi tercatat permanen di immutable ledger.',
      actionLabel: 'Buka Stock Opname',
      onAction: () => {
        onClose();
        navigate('kartu-stok', { stockCardTab: 'opname' });
      },
    },
  ] as const;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Panduan Uji Juri (60 Detik)"
      description="Status centang terdeteksi otomatis dari transaksi & ledger aktual — bukan checkbox manual."
      footer={
        <>
          <Button
            onClick={() => {
              onClose();
              onRequestReset();
            }}
          >
            <RotateCcw aria-hidden="true" className="size-4" />
            Reset Demo
          </Button>
          <Button variant="primary" onClick={onClose}>
            Tutup
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.04] px-4 py-3">
          <div className="flex items-center gap-3">
            <ProgressRing
              percent={(progress.completedCount / progress.totalCount) * 100}
              size={44}
              colorClass={progress.completedCount === progress.totalCount ? 'stroke-emerald-400' : 'stroke-indigo-400'}
              label={`Progres pengujian ${progress.completedCount} dari ${progress.totalCount}`}
            />
            <div>
              <p className="text-sm font-semibold text-slate-100">Progres pengujian nyata</p>
              <p className="text-xs text-slate-400">Terdeteksi otomatis dari ledger</p>
            </div>
          </div>
          <Badge tone={progress.completedCount === progress.totalCount ? 'success' : 'brand'}>
            {progress.completedCount}/{progress.totalCount} selesai
          </Badge>
        </div>

        {progress.completedCount === progress.totalCount ? (
          <div className="flex items-start gap-3 rounded-2xl border border-emerald-400/40 bg-emerald-500/14 p-3.5 text-xs text-emerald-100">
            <AnimatedCheck className="mt-0.5 size-5 shrink-0 text-emerald-300" />
            <div>
              <p className="font-semibold text-white">Seluruh 3 Skenario Inti Terverifikasi (3/3)!</p>
              <p className="mt-0.5 text-emerald-100/90">
                Split-batch FEFO, blokir anti-overselling, dan audit trail immutable ledger telah terbukti berjalan penuh secara real-time.
              </p>
            </div>
          </div>
        ) : null}

        <ol className="flex flex-col gap-3">
          {steps.map((step) => (
            <li
              key={step.id}
              className={`rounded-2xl border p-4 transition-colors ${
                step.done ? 'border-emerald-400/35 bg-emerald-500/10' : 'border-white/[0.08] bg-white/[0.03]'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {step.done ? (
                  <AnimatedCheck className="mt-0.5 size-5 shrink-0 text-emerald-400" />
                ) : (
                  <Circle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-slate-500" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-100">{step.title}</h3>
                    <Badge tone={step.done ? 'success' : 'neutral'}>
                      {step.done ? 'Terverifikasi' : 'Belum diuji'}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{step.detail}</p>
                  <div className="mt-2.5">
                    <Button compact onClick={step.onAction}>
                      {step.actionLabel}
                      <ArrowRight aria-hidden="true" className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ol>

        <p className="rounded-lg bg-white/[0.06] p-3 text-xs text-slate-300">
          {storageMode === 'supabase'
            ? 'Sesi aktif tersinkron ke Supabase PostgreSQL dengan proteksi Row Level Security (RLS) dan RPC FEFO atomik.'
            : 'Saat ini berjalan pada Mode Sandbox Lokal (tersimpan di browser sebagai fallback otomatis).'}
          {' '}Gunakan <strong>Reset Demo</strong> di bawah ini atau lewat menu <strong>Pengaturan → Data &amp; Backup</strong> kapan saja untuk kembali ke data awal.
        </p>
      </div>
    </Drawer>
  );
}
