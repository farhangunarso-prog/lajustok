import { useMemo } from 'react';
import { ArrowRight, CheckCircle2, Circle, Clock, RotateCcw, ShieldCheck } from 'lucide-react';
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

interface GuideStep {
  readonly id: string;
  readonly done: boolean;
  readonly title: string;
  readonly estimate: string;
  readonly goal: string;
  readonly steps: readonly string[];
  readonly expected: readonly string[];
  readonly businessImpact: string;
  readonly actions: readonly {
    readonly label: string;
    readonly onClick: () => void;
  }[];
}

export function JudgeGuideDrawer({ open, onClose, onRequestReset }: JudgeGuideDrawerProps) {
  const { state, session, productById } = useInventory();
  const { navigate } = useNav();

  const progress = useMemo(() => evaluateJudgeGuideProgress(state, session), [state, session]);
  const demoProduct = productById.get(DEMO_SPLIT_BATCH_PRODUCT_ID);
  const demoSkuLabel = demoProduct
    ? `${demoProduct.name} (${demoProduct.sku})`
    : 'Kopi Arabika Gayo House Blend 1 Kg';

  const percent = Math.round((progress.completedCount / progress.totalCount) * 100);
  const allDone = progress.completedCount === progress.totalCount;

  const scenarios: readonly GuideStep[] = [
    {
      id: 'fefo',
      done: progress.splitBatchFefoDone,
      title: '1. Split-Batch FEFO di Kasir',
      estimate: '~20 dtk',
      goal: 'Membuktikan sistem mengalokasikan stok berdasarkan prioritas kedaluwarsa dan menghitung HPP per batch aktual.',
      steps: [
        'Buka Kasir.',
        `Tambahkan ${demoSkuLabel} sebanyak 1 Dus (12 Pcs).`,
        'Selesaikan checkout.',
      ],
      expected: [
        'Batch A terpotong 8 Pcs dan Batch B terpotong 4 Pcs.',
        'HPP dihitung sesuai biaya tiap batch yang digunakan.',
      ],
      businessImpact: 'Mengurangi risiko produk kedaluwarsa dan menjaga akurasi biaya persediaan.',
      actions: [
        {
          label: 'Buka Kasir (SKU Demo)',
          onClick: () => {
            onClose();
            navigate('kasir', { cashierTab: 'jual', cashierQuery: demoProduct?.sku ?? '' });
          },
        },
      ],
    },
    {
      id: 'oversell',
      done: progress.oversellingBlockedDone,
      title: '2. Blokir Overselling Akumulatif',
      estimate: '~15 dtk',
      goal: 'Membuktikan sistem mencegah penjualan melebihi stok layak jual.',
      steps: [
        'Buka Kasir.',
        'Masukkan kuantitas melebihi stok layak jual (kombinasi Dus & Pcs bila perlu).',
        'Coba selesaikan pembayaran.',
      ],
      expected: [
        'Transaksi ditolak dengan pesan kesalahan yang jelas.',
        'Stok tidak berubah akibat transaksi yang ditolak.',
      ],
      businessImpact: 'Mencegah penjualan melebihi persediaan aktual dan kesalahan operasional.',
      actions: [
        {
          label: 'Uji di Kasir',
          onClick: () => {
            onClose();
            navigate('kasir', { cashierTab: 'jual' });
          },
        },
      ],
    },
    {
      id: 'return-opname',
      done: progress.returnOrOpnameDone,
      title: '3. Retur dan Rekonsiliasi Opname',
      estimate: '~25 dtk',
      goal: 'Membuktikan setiap perubahan persediaan tercatat dan dapat ditelusuri.',
      steps: [
        'Buka Riwayat & Retur untuk melakukan retur sebagian disertai alasan, atau',
        'Buka Kartu Stok → Stock Opname untuk melakukan penyesuaian stok fisik.',
      ],
      expected: [
        'Perubahan stok dan riwayat penyesuaian tercatat permanen.',
        'Saldo batch dan ledger tetap konsisten.',
      ],
      businessImpact: 'Meningkatkan akuntabilitas, transparansi, dan kemudahan audit persediaan.',
      actions: [
        {
          label: 'Riwayat & Retur',
          onClick: () => {
            onClose();
            navigate('kasir', { cashierTab: 'riwayat' });
          },
        },
        {
          label: 'Stock Opname',
          onClick: () => {
            onClose();
            navigate('kartu-stok', { stockCardTab: 'opname' });
          },
        },
      ],
    },
  ];

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Panduan Uji Juri (60 Detik)"
      description="Status diverifikasi otomatis dari transaksi dan ledger aktual — bukan checkbox manual."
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
      <div className="flex flex-col gap-3.5">
        {/* Ringkasan Panduan */}
        <section
          aria-label="Ringkasan progres pengujian"
          className="rounded-2xl border border-border bg-[#FAFAFE] p-3.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <ProgressRing
                percent={percent}
                size={46}
                colorClass={allDone ? 'stroke-mint-strong' : 'stroke-accent-accessible'}
                label={`Progres pengujian ${progress.completedCount} dari ${progress.totalCount} (${percent}%)`}
              />
              <div className="min-w-0">
                <p className="text-sm font-bold text-ink">
                  {progress.completedCount}/{progress.totalCount} skenario selesai · {percent}%
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5B5B73]">
                  <span className="inline-flex items-center gap-1">
                    <Clock aria-hidden="true" className="size-3.5 text-accent-accessible" />
                    Estimasi total ~60 detik
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck aria-hidden="true" className="size-3.5 text-lavender-ink" />
                    Verifikasi otomatis ledger
                  </span>
                </p>
              </div>
            </div>
            <Badge tone={allDone ? 'success' : 'brand'}>
              {allDone ? 'Lengkap' : `${percent}%`}
            </Badge>
          </div>
        </section>

        {/* Ringkasan Akhir — hanya tampil saat 3/3 benar-benar selesai */}
        {allDone ? (
          <section
            aria-label="Ringkasan akhir demonstrasi"
            className="flex items-start gap-3 rounded-2xl border border-[#B8E5D3] bg-mint-soft p-3.5 text-xs text-mint-ink"
          >
            <AnimatedCheck className="mt-0.5 size-5 shrink-0 text-mint-strong" />
            <div className="min-w-0 flex-1">
              <p className="font-bold text-[#0F513B]">Seluruh Pengujian Inti Berhasil</p>
              <p className="mt-1 leading-snug">
                Berhasil: <strong className="tabular-nums text-[#0F513B]">{progress.completedCount}</strong> ·
                Gagal: <strong className="tabular-nums text-[#0F513B]">0</strong> · Status:{' '}
                <strong className="text-[#0F513B]">Terverifikasi dari transaksi &amp; ledger aktual</strong>
              </p>
            </div>
          </section>
        ) : null}

        {/* Daftar 3 Skenario */}
        <ol className="flex flex-col gap-3">
          {scenarios.map((scenario, idx) => (
            <li
              key={scenario.id}
              style={idx > 0 ? { animationDelay: `${Math.min(idx * 45, 180)}ms` } : undefined}
              className={`animate-stagger-in rounded-2xl border p-3.5 transition-colors ${
                scenario.done ? 'border-[#B8E5D3] bg-[#F2FBF7]' : 'border-border bg-white'
              }`}
            >
                <div className="flex items-start gap-2.5">
                  {scenario.done ? (
                    <AnimatedCheck className="mt-0.5 size-5 shrink-0 text-mint-strong" />
                  ) : (
                    <Circle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[#CBC9DC]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold leading-snug text-ink">{scenario.title}</h3>
                        <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#5B5B73]">
                          <Clock aria-hidden="true" className="size-3" />
                          Estimasi {scenario.estimate}
                        </p>
                      </div>
                      <Badge tone={scenario.done ? 'success' : 'neutral'}>
                        {scenario.done ? 'Berhasil' : 'Belum diuji'}
                      </Badge>
                    </div>

                    <p className="mt-2 text-xs leading-snug text-[#5B5B73]">
                      <strong className="text-ink">Tujuan:</strong> {scenario.goal}
                    </p>

                    <div className="mt-2">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-sidebar">Langkah</p>
                      <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-xs leading-snug text-ink">
                        {scenario.steps.map((stepText) => (
                          <li key={stepText}>{stepText}</li>
                        ))}
                      </ol>
                    </div>

                    <div className="mt-2 rounded-xl border border-[#EFEFF6] bg-[#F8F7FC] px-2.5 py-2">
                      <p className="flex items-center gap-1 text-[11px] font-bold text-ink">
                        <CheckCircle2 aria-hidden="true" className="size-3.5 text-mint-strong" />
                        Hasil yang diharapkan
                      </p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs leading-snug text-[#5B5B73]">
                        {scenario.expected.map((expText) => (
                          <li key={expText}>{expText}</li>
                        ))}
                      </ul>
                    </div>

                    <p className="mt-2 text-[11px] leading-snug text-[#5B5B73]">
                      <strong className="text-ink">Manfaat bisnis:</strong> {scenario.businessImpact}
                    </p>

                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {scenario.actions.map((action) => (
                        <Button key={action.label} compact onClick={action.onClick}>
                          {action.label}
                          <ArrowRight aria-hidden="true" className="size-3.5" />
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
            </li>
          ))}
        </ol>

        <p className="rounded-xl border border-[#EFEFF6] bg-canvas px-3 py-2.5 text-[11px] leading-snug text-[#5B5B73]">
          Status hanya berubah berdasarkan transaksi dan catatan ledger aktual, bukan klik navigasi.
          Gunakan <strong className="text-ink">Reset Demo</strong> kapan saja untuk kembali ke data awal.
        </p>
      </div>
    </Drawer>
  );
}
