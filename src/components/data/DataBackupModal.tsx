import { useRef, useState } from 'react';
import { Download, FileJson, FileSpreadsheet, TriangleAlert, Upload } from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import type { InventoryState } from '../../types/inventory.ts';
import {
  exportInventorySummaryToCsv,
  exportLedgerToCsv,
  parseAndValidateBackupJson,
  serializeBackupJson,
} from '../../utils/exportUtils.ts';
import { formatDateID, formatInteger } from '../../utils/format.ts';
import { summarizeBackupState } from '../../utils/phase3Helpers.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { Modal } from '../ui/Modal.tsx';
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

interface DataBackupModalProps {
  open: boolean;
  onClose: () => void;
}

export function DataBackupModal({ open, onClose }: DataBackupModalProps) {
  const { state, replaceState } = useInventory();
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | undefined>(undefined);
  const [pendingState, setPendingState] = useState<InventoryState | null>(null);

  function handleExportInventoryCsv() {
    const csv = exportInventorySummaryToCsv(state);
    triggerDownload(`lajustok-inventori-${state.referenceDate}.csv`, csv, 'text/csv;charset=utf-8');
    notify('success', 'Ekspor CSV ringkasan inventori berhasil diunduh.');
  }

  function handleExportLedgerCsv() {
    const csv = exportLedgerToCsv(state);
    triggerDownload(`lajustok-kartu-stok-${state.referenceDate}.csv`, csv, 'text/csv;charset=utf-8');
    notify('success', 'Ekspor CSV kartu stok (ledger) berhasil diunduh.');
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
    notify('success', 'Backup JSON berhasil dipulihkan ke penyimpanan lokal.');
    onClose();
  }

  const pendingSummary = pendingState ? summarizeBackupState(pendingState) : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Data, Ekspor CSV & Backup JSON"
      description="Ekspor data untuk Excel (UTF-8 BOM + proteksi formula injection) atau simpan/pulihkan backup lokal."
      footer={<Button onClick={onClose}>Tutup</Button>}
    >
      <div className="flex flex-col gap-5">
        <section className="rounded-xl border border-white/[0.08] bg-white/[0.04] p-4">
          <h3 className="text-sm font-semibold text-slate-100">Ekspor CSV (Siap Buka di Excel)</h3>
          <p className="mt-1 text-xs text-slate-400">
            Dilengkapi BOM UTF-8 (<code>\uFEFF</code>) dan sanitasi awalan formula berbahaya (<code>=</code>, <code>+</code>, <code>-</code>, <code>@</code>).
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={handleExportInventoryCsv}>
              <FileSpreadsheet aria-hidden="true" className="size-4" />
              Ekspor CSV Inventori ({formatInteger(state.products.length)} SKU)
            </Button>
            <Button onClick={handleExportLedgerCsv}>
              <Download aria-hidden="true" className="size-4" />
              Ekspor CSV Kartu Stok ({formatInteger(state.ledger.length)} mutasi)
            </Button>
          </div>
        </section>

        <section className="rounded-xl border border-white/[0.08] bg-[#131726]/92 p-4">
          <h3 className="text-sm font-semibold text-slate-100">Backup & Restore JSON (schemaVersion: 1)</h3>
          <p className="mt-1 text-xs text-slate-400">
            File backup divalidasi ketat sebelum mengganti state berjalan. File yang rusak atau tidak sesuai skema akan ditolak tanpa merusak data aktif.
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
            <div role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/12 p-3 text-sm text-rose-200">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>{importError}</span>
            </div>
          ) : null}
        </section>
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
