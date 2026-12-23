import { useMemo, useRef, useState } from 'react';
import {
  Clock,
  Cloud,
  Download,
  FileJson,
  FileSpreadsheet,
  HardDrive,
  Layers,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { PRODUCTION_AUTH_IMPLEMENTED } from '../../services/supabaseClient.ts';
import { useAuth } from '../../state/AuthContext.tsx';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import type { InventoryState } from '../../types/inventory.ts';
import {
  exportInventorySummaryToCsv,
  exportLedgerToCsv,
  parseAndValidateBackupJson,
  serializeBackupJson,
} from '../../utils/exportUtils.ts';
import { formatDateID, formatDateTimeID, formatInteger, formatRupiah } from '../../utils/format.ts';
import { summarizeBackupState, verifyLedgerIntegrity } from '../../utils/phase3Helpers.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { Modal } from '../ui/Modal.tsx';
import { AnimatedCheck } from '../ui/MotionPrimitives.tsx';
import { TabPanel, Tabs } from '../ui/Tabs.tsx';
import { useToast } from '../ui/Toast.tsx';

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

interface SettingsModalProps {
  open: boolean;
  initialTab?: 'data' | 'status';
  onClose: () => void;
  onRequestReset: () => void;
}

export function SettingsModal({
  open,
  initialTab = 'data',
  onClose,
  onRequestReset,
}: SettingsModalProps) {
  const { state, metrics, storageMode, productById, replaceState } = useInventory();
  const { supabaseConfigured, user, exitLocalSandboxToLogin } = useAuth();
  const { permissions } = useRole();
  const { notify } = useToast();

  const canAccessDataTab = permissions.canAccessBackup || permissions.canResetDemo;
  const [tab, setTab] = useState<'data' | 'status'>(
    canAccessDataTab ? initialTab : 'status',
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | undefined>(undefined);
  const [pendingState, setPendingState] = useState<InventoryState | null>(null);

  const { integrity, payloadKb, recentAudit } = useMemo(() => {
    const check = verifyLedgerIntegrity(state);
    const bytes = new Blob([JSON.stringify(state)]).size;
    const recent = state.ledger
      .toSorted((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.id.localeCompare(a.id))
      .slice(0, 6);
    return {
      integrity: check,
      payloadKb: Math.max(1, Math.round((bytes / 1024) * 10) / 10),
      recentAudit: recent,
    };
  }, [state]);

  function handleExportInventoryCsv() {
    const csv = exportInventorySummaryToCsv(state);
    triggerDownload(`lajustok-inventori-${state.referenceDate}.csv`, csv, 'text/csv;charset=utf-8');
    notify('success', 'Ekspor CSV ringkasan inventori berhasil diunduh.');
  }

  function handleExportLedgerCsv() {
    const csv = exportLedgerToCsv(state);
    triggerDownload(`lajustok-kartu-stok-${state.referenceDate}.csv`, csv, 'text/csv;charset=utf-8');
    notify('success', 'Ekspor CSV kartu stok berhasil diunduh.');
  }

  function handleDownloadBackupJson() {
    const json = serializeBackupJson(state);
    triggerDownload(`lajustok-backup-v1-${state.referenceDate}.json`, json, 'application/json;charset=utf-8');
    notify('success', 'Backup JSON (schemaVersion: 1) berhasil diunduh.');
  }

  async function handleFileSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseAndValidateBackupJson(text);
      if (!parsed.ok) {
        setImportError(parsed.error);
        notify('error', `Impor dibatalkan: ${parsed.error}`);
        return;
      }
      setImportError(undefined);
      setPendingState(parsed.state);
    } catch {
      const msg = 'Gagal membaca berkas backup dari perangkat.';
      setImportError(msg);
      notify('error', msg);
    }
  }

  function handleConfirmImport() {
    if (!pendingState) {
      return;
    }
    replaceState(pendingState);
    setPendingState(null);
    setImportError(undefined);
    notify('success', 'Backup JSON berhasil dipulihkan.');
    onClose();
  }

  const pendingSummary = pendingState ? summarizeBackupState(pendingState) : null;
  const activeTab = canAccessDataTab ? tab : 'status';
  const tabs = canAccessDataTab
    ? ([
        { id: 'data', label: 'Data & Backup' },
        { id: 'status', label: 'Status Sistem' },
      ] as const)
    : ([{ id: 'status', label: 'Status Sistem' }] as const);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Pengaturan"
      description="Kelola ekspor/backup data, reset demo, serta pantau status koneksi dan integritas sistem."
      footer={<Button onClick={onClose}>Tutup</Button>}
    >
      <div className="flex flex-col gap-4">
        <Tabs
          tabs={tabs}
          value={activeTab}
          onChange={(id) => setTab(id === 'status' ? 'status' : 'data')}
          label="Tab pengaturan"
          idPrefix="settings-modal"
        />

        {activeTab === 'data' && canAccessDataTab ? (
          <TabPanel idPrefix="settings-modal" id="data">
            <div className="flex flex-col gap-4">
              {permissions.canAccessBackup ? (
                <>
                  <section className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
                    <h3 className="text-sm font-semibold text-slate-100">Ekspor CSV (Siap Buka di Excel)</h3>
                    <p className="mt-1 text-xs text-slate-300">
                      Dilengkapi BOM UTF-8 dan sanitasi formula agar aman dibuka di Excel atau Google Sheets.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button onClick={handleExportInventoryCsv}>
                        <FileSpreadsheet aria-hidden="true" className="size-4" />
                        Ekspor Inventori ({formatInteger(state.products.length)} SKU)
                      </Button>
                      <Button onClick={handleExportLedgerCsv}>
                        <Download aria-hidden="true" className="size-4" />
                        Ekspor Kartu Stok ({formatInteger(state.ledger.length)} mutasi)
                      </Button>
                    </div>
                  </section>

                  <section className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
                    <h3 className="text-sm font-semibold text-slate-100">Backup &amp; Pulihkan JSON</h3>
                    <p className="mt-1 text-xs text-slate-300">
                      Berkas backup divalidasi ketat sebelum diterapkan. Berkas yang rusak otomatis ditolak tanpa mengubah data aktif.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button variant="primary" onClick={handleDownloadBackupJson}>
                        <FileJson aria-hidden="true" className="size-4" />
                        Unduh Backup JSON
                      </Button>
                      <Button onClick={() => fileInputRef.current?.click()}>
                        <Upload aria-hidden="true" className="size-4" />
                        Impor Backup JSON
                      </Button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="application/json,.json"
                        className="sr-only"
                        aria-label="Pilih berkas backup JSON"
                        onChange={handleFileSelected}
                      />
                    </div>

                    {importError ? (
                      <div
                        role="alert"
                        className="mt-3 flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/12 p-3 text-sm text-rose-200"
                      >
                        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                        <span>{importError}</span>
                      </div>
                    ) : null}
                  </section>
                </>
              ) : null}

              {permissions.canResetDemo ? (
                <section className="rounded-xl border border-rose-500/25 bg-rose-500/[0.06] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-rose-100">Reset Data Demo</h3>
                      <p className="mt-0.5 text-xs text-slate-300">
                        Kembalikan seluruh stok, transaksi, retur, opname, dan progres uji ke kondisi awal demo.
                      </p>
                    </div>
                    <Button
                      variant="danger"
                      compact
                      onClick={() => {
                        onClose();
                        onRequestReset();
                      }}
                    >
                      <RotateCcw aria-hidden="true" className="size-4" />
                      Reset Demo
                    </Button>
                  </div>
                </section>
              ) : null}
            </div>
          </TabPanel>
        ) : null}

        {activeTab === 'status' ? (
          <TabPanel idPrefix="settings-modal" id="status">
            <div className="flex flex-col gap-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-3.5">
                  <div className="flex items-center gap-2 text-xs font-medium text-emerald-200">
                    {integrity.isConsistent ? (
                      <AnimatedCheck className="size-4 text-emerald-400" />
                    ) : (
                      <ShieldCheck aria-hidden="true" className="size-4 text-rose-400" />
                    )}
                    Integritas Ledger &amp; Batch
                  </div>
                  <p className="mt-1.5 text-base font-bold text-white">
                    {integrity.isConsistent ? '100% Konsisten' : 'Ada Selisih'}
                  </p>
                  <p className="text-xs text-slate-300">
                    {formatInteger(integrity.consistentBatchCount)}/{formatInteger(integrity.totalBatchesChecked)} batch cocok dengan kartu stok
                  </p>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                    {storageMode === 'supabase' ? (
                      <Cloud aria-hidden="true" className="size-4 text-emerald-300" />
                    ) : (
                      <HardDrive aria-hidden="true" className="size-4 text-cyan-300" />
                    )}
                    Mode Penyimpanan
                  </div>
                  <p className="mt-1.5 text-base font-bold text-white">
                    {storageMode === 'supabase' ? 'Supabase PostgreSQL + RLS' : `Mode Sandbox Lokal (${payloadKb} KB)`}
                  </p>
                  <p className="text-xs text-slate-300">
                    {storageMode === 'supabase' && user
                      ? `${user.email} · peran ${user.dbRole}`
                      : `LocalRepository · schema v${state.schemaVersion}`}
                  </p>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                    <Clock aria-hidden="true" className="size-4 text-amber-300" />
                    Tanggal Referensi Demo
                  </div>
                  <p className="mt-1.5 text-base font-bold text-white">
                    {formatDateID(state.referenceDate)}
                  </p>
                  <p className="text-xs text-slate-300">
                    Risiko ≤ 30 hari terpantau: {formatRupiah(metrics.atRiskValue)}
                  </p>
                </div>

                <div className="rounded-xl border border-indigo-400/25 bg-indigo-500/10 p-3.5">
                  <div className="flex items-center gap-2 text-xs font-medium text-indigo-200">
                    <Layers aria-hidden="true" className="size-4 text-indigo-300" />
                    Arsitektur Keamanan
                  </div>
                  <p className="mt-1.5 text-base font-bold text-white">
                    {PRODUCTION_AUTH_IMPLEMENTED ? 'Auth JWT + RLS Siap' : 'Lokal'}
                  </p>
                  <p className="text-xs text-slate-300">
                    {supabaseConfigured ? 'Koneksi Cloud aktif' : 'Fallback lokal otomatis saat offline'}
                  </p>
                </div>
              </div>

              {storageMode === 'local' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-400/25 bg-indigo-500/[0.08] px-4 py-3 text-xs text-slate-200">
                  <span>Ingin mencoba login multi-peran dengan akun Supabase?</span>
                  <Button
                    compact
                    onClick={() => {
                      onClose();
                      exitLocalSandboxToLogin();
                    }}
                  >
                    Buka Layar Login Cloud
                  </Button>
                </div>
              ) : null}

              <section className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
                <h3 className="mb-2 text-sm font-semibold text-white">
                  Audit Log Terbaru ({formatInteger(state.ledger.length)} total)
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
          </TabPanel>
        ) : null}
      </div>

      <ConfirmDialog
        open={pendingState !== null}
        title="Konfirmasi pulihkan backup JSON?"
        message={
          pendingSummary ? (
            <div className="flex flex-col gap-2">
              <p>Berkas backup lolos validasi skema (<code>schemaVersion: 1</code>) dan berisi:</p>
              <ul className="list-disc pl-5 text-sm text-slate-100">
                <li><strong>{formatInteger(pendingSummary.skuCount)}</strong> SKU produk</li>
                <li><strong>{formatInteger(pendingSummary.batchCount)}</strong> batch persediaan</li>
                <li><strong>{formatInteger(pendingSummary.transactionCount)}</strong> transaksi penjualan</li>
                <li><strong>{formatInteger(pendingSummary.ledgerCount)}</strong> entri kartu stok</li>
                <li>Tanggal referensi: <strong>{formatDateID(pendingSummary.referenceDate)}</strong></li>
              </ul>
              <p>Data aktif di browser akan diganti dengan isi backup ini.</p>
            </div>
          ) : null
        }
        confirmLabel="Ya, pulihkan backup"
        onConfirm={handleConfirmImport}
        onCancel={() => setPendingState(null)}
      />
    </Modal>
  );
}
