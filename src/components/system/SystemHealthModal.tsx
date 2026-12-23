import { useMemo } from 'react';
import { Clock, Cloud, HardDrive, Layers, ShieldCheck } from 'lucide-react';
import { PRODUCTION_AUTH_IMPLEMENTED } from '../../services/supabaseClient.ts';
import { useAuth } from '../../state/AuthContext.tsx';
import { useInventory } from '../../state/InventoryContext.tsx';
import { formatDateTimeID, formatInteger, formatRupiah } from '../../utils/format.ts';
import { verifyLedgerIntegrity } from '../../utils/phase3Helpers.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Modal } from '../ui/Modal.tsx';
import { AnimatedCheck } from '../ui/MotionPrimitives.tsx';

interface SystemHealthModalProps {
  open: boolean;
  onClose: () => void;
}

export function SystemHealthModal({ open, onClose }: SystemHealthModalProps) {
  const { state, metrics, storageMode, productById } = useInventory();
  const { supabaseConfigured, user, exitLocalSandboxToLogin } = useAuth();

  const { integrity, payloadKb, recentAudit } = useMemo(() => {
    const check = verifyLedgerIntegrity(state);
    const bytes = new Blob([JSON.stringify(state)]).size;
    const recent = state.ledger
      .toSorted((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.id.localeCompare(a.id))
      .slice(0, 8);
    return {
      integrity: check,
      payloadKb: Math.max(1, Math.round((bytes / 1024) * 10) / 10),
      recentAudit: recent,
    };
  }, [state]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Laporan Dampak, System Health & Audit Log"
      description="Metrik efisiensi operasional, verifikasi integritas ledger real-time, dan status arsitektur Dual-Mode."
      footer={
        <>
          {storageMode === 'local' ? (
            <Button
              onClick={() => {
                onClose();
                exitLocalSandboxToLogin();
              }}
            >
              Buka Layar Login Cloud
            </Button>
          ) : null}
          <Button variant="primary" onClick={onClose}>
            Tutup
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-3.5">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-200">
              {integrity.isConsistent ? (
                <AnimatedCheck className="size-4 text-emerald-400" />
              ) : (
                <ShieldCheck aria-hidden="true" className="size-4 text-rose-400" />
              )}
              Akurasi FEFO
            </div>
            <p className="mt-1.5 text-base font-bold text-white">
              {integrity.isConsistent ? '100% Konsisten' : 'Ada Selisih'}
            </p>
            <p className="text-xs text-slate-300">
              {formatInteger(integrity.consistentBatchCount)}/{formatInteger(integrity.totalBatchesChecked)} batch cocok
            </p>
          </div>

          <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3.5">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-200">
              <Clock aria-hidden="true" className="size-4 text-amber-300" />
              Efisiensi Operasional
            </div>
            <p className="mt-1.5 text-base font-bold text-white">~45 mnt/hari</p>
            <p className="text-xs text-slate-300">
              Potensi waste terpantau: {formatRupiah(metrics.atRiskValue)}
            </p>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
              {storageMode === 'supabase' ? (
                <Cloud aria-hidden="true" className="size-4 text-emerald-300" />
              ) : (
                <HardDrive aria-hidden="true" className="size-4 text-cyan-300" />
              )}
              Repository Aktif
            </div>
            <p className="mt-1.5 text-base font-bold text-white">
              {storageMode === 'supabase' ? 'Supabase RLS' : `Sandbox (${payloadKb} KB)`}
            </p>
            <p className="text-xs text-slate-300">
              {storageMode === 'supabase' && user
                ? `${user.email} · ${user.dbRole}`
                : `LocalRepository · schema v${state.schemaVersion}`}
            </p>
          </div>

          <div className="rounded-xl border border-indigo-400/25 bg-indigo-500/10 p-3.5">
            <div className="flex items-center gap-2 text-xs font-medium text-indigo-200">
              <Layers aria-hidden="true" className="size-4 text-indigo-300" />
              Production Auth &amp; QA
            </div>
            <p className="mt-1.5 text-base font-bold text-white">
              {PRODUCTION_AUTH_IMPLEMENTED ? 'Auth + RLS Aktif' : 'Nonaktif'}
            </p>
            <p className="text-xs text-slate-300">
              {supabaseConfigured ? 'Env Cloud terdeteksi' : 'Dual-Mode siap Cloud'} · 96 Vitest + 18 E2E + 10 RLS
            </p>
          </div>
        </div>

        <section className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
          <h3 className="mb-2 text-sm font-semibold text-white">
            Aktivitas Audit Log Terbaru ({state.ledger.length} total)
          </h3>
          <ul className="divide-y divide-white/[0.06] text-xs">
            {recentAudit.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-200">
                    {productById.get(entry.productId)?.name ?? entry.productId} ({entry.batchCode})
                  </p>
                  <p className="truncate text-slate-300">
                    {entry.referenceCode} · {entry.actorRole ?? 'Gudang'} · {formatDateTimeID(entry.timestamp)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={entry.qtyDeltaBase > 0 ? 'success' : entry.qtyDeltaBase < 0 ? 'brand' : 'neutral'}>
                    {entry.type}
                  </Badge>
                  <span className="font-semibold tabular-nums text-slate-100">
                    {entry.qtyDeltaBase > 0 ? `+${entry.qtyDeltaBase}` : entry.qtyDeltaBase}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Modal>
  );
}
