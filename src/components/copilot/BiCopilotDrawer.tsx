import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  Copy,
  Database,
  PackageSearch,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  queryBiCopilot,
  type BiIntent,
  type BiResponse,
} from '../../services/biCopilotService.ts';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import { buildBiContextSnapshot, type BiPeriodDays } from '../../utils/biAnalytics.ts';
import { formatDateID, formatInteger, formatRupiah } from '../../utils/format.ts';
import { Badge } from '../ui/Badge.tsx';

const HISTORY_STORAGE_KEY = 'lajustok_bi_history_v1';
const MAX_HISTORY_ITEMS = 12;
const PERIOD_OPTIONS: readonly BiPeriodDays[] = [7, 14, 30];

interface PromptGroup {
  readonly id: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly accentClass: string;
  readonly prompts: readonly string[];
}

const PROMPT_GROUPS: readonly PromptGroup[] = [
  {
    id: 'perf',
    label: 'Performa & Laba',
    icon: TrendingUp,
    accentClass: 'text-lavender-ink bg-lavender-soft border-[#DDD6FE]',
    prompts: [
      'Bagaimana performa penjualan bulan ini?',
      'Produk mana yang memiliki margin paling rendah?',
    ],
  },
  {
    id: 'inv',
    label: 'Persediaan & Restock',
    icon: PackageSearch,
    accentClass: 'text-sky-ink bg-sky-soft border-[#BFDBFE]',
    prompts: [
      'Produk apa yang perlu segera direstock?',
      'Apa produk terlaris saat ini?',
    ],
  },
  {
    id: 'exp',
    label: 'FEFO & Kedaluwarsa',
    icon: CalendarClock,
    accentClass: 'text-[#B54708] bg-accent-soft border-[#FED7AA]',
    prompts: [
      'Batch mana yang berisiko kedaluwarsa?',
      'Mengapa laba kotor saya menurun?',
    ],
  },
  {
    id: 'rec',
    label: 'Prioritas Tindakan',
    icon: Sparkles,
    accentClass: 'text-mint-ink bg-mint-soft border-[#B8E5D3]',
    prompts: [
      'Berikan rekomendasi prioritas operasional hari ini',
    ],
  },
];

function getFollowUpPrompts(intent: BiIntent): readonly string[] {
  switch (intent) {
    case 'business':
      return [
        'Produk mana yang memiliki margin paling rendah?',
        'Batch mana yang berisiko kedaluwarsa?',
      ];
    case 'inventory':
      return [
        'Apa produk terlaris saat ini?',
        'Berikan rekomendasi prioritas operasional hari ini',
      ];
    case 'expiry':
      return [
        'Berikan rekomendasi prioritas operasional hari ini',
        'Produk mana yang memiliki margin paling rendah?',
      ];
    case 'sales':
      return [
        'Produk apa yang perlu segera direstock?',
        'Bagaimana performa penjualan bulan ini?',
      ];
    case 'profit':
      return [
        'Batch mana yang berisiko kedaluwarsa?',
        'Bagaimana performa penjualan bulan ini?',
      ];
    default:
      return [
        'Bagaimana performa penjualan bulan ini?',
        'Produk apa yang perlu segera direstock?',
      ];
  }
}

export function historyStorageKeyForRole(role: string): string {
  return `${HISTORY_STORAGE_KEY}_${role}`;
}

export function loadHistoryForRole(role: string): BiResponse[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.sessionStorage.getItem(historyStorageKeyForRole(role));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BiResponse[]).slice(-MAX_HISTORY_ITEMS) : [];
  } catch {
    return [];
  }
}

export function saveHistoryForRole(role: string, items: readonly BiResponse[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.sessionStorage.setItem(
      historyStorageKeyForRole(role),
      JSON.stringify(items.slice(-MAX_HISTORY_ITEMS)),
    );
  } catch {
    // Abaikan kegagalan sessionStorage non-kritis.
  }
}

export function clearHistoryForRole(role: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.sessionStorage.removeItem(historyStorageKeyForRole(role));
  } catch {
    // ignore
  }
}

function formatResponseForCopy(item: BiResponse): string {
  const lines: string[] = [
    `[${item.provider === 'gemini' ? 'Analisis AI' : 'Analisis lokal'}]`,
    `Pertanyaan: ${item.query}`,
    `Periode: ${item.dataPeriod ?? item.periodLabel}`,
    '',
    item.headline,
    item.summary,
  ];
  if (item.metrics.length > 0) {
    lines.push('', 'Metrik Pendukung:');
    for (const m of item.metrics) {
      lines.push(`- ${m.label}: ${m.value}`);
    }
  }
  if (item.items.length > 0) {
    lines.push('', 'Rincian & Rekomendasi:');
    for (const row of item.items) {
      lines.push(`- ${row.title}${row.badge ? ` [${row.badge}]` : ''}: ${row.detail}`);
    }
  }
  lines.push('', `Sumber: ${item.sourceLabel}`);
  return lines.join('\n');
}

function metricBorderClass(tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'brand'): string {
  switch (tone) {
    case 'success':
      return 'border-l-2 border-l-mint-strong';
    case 'warning':
      return 'border-l-2 border-l-accent';
    case 'danger':
      return 'border-l-2 border-l-danger';
    case 'brand':
      return 'border-l-2 border-l-sidebar';
    default:
      return 'border-l-2 border-l-[#C5C1DE]';
  }
}

interface BiCopilotDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function BiCopilotDrawer({ open, onClose }: BiCopilotDrawerProps) {
  const { state } = useInventory();
  const { role, permissions } = useRole();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const [periodDays, setPeriodDays] = useState<BiPeriodDays>(30);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingQuery, setPendingQuery] = useState<string | null>(null);
  const [failedQuery, setFailedQuery] = useState<{ text: string; error: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [history, setHistory] = useState<BiResponse[]>(() => loadHistoryForRole(role));
  const historyRoleRef = useRef<string>(role);
  const inFlightRef = useRef(false);

  // Snapshot ringan untuk strip konteks real-time di bawah header (read-only, tanpa call API).
  const liveSnapshot = useMemo(
    () => (open ? buildBiContextSnapshot(state, periodDays) : null),
    [open, state, periodDays],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Isolasi riwayat chat per role: saat peran berganti, langsung muat histori milik role aktif.
  useEffect(() => {
    if (historyRoleRef.current !== role) {
      historyRoleRef.current = role;
      setHistory(loadHistoryForRole(role));
      setPendingQuery(null);
      setFailedQuery(null);
    }
  }, [role]);

  useEffect(() => {
    if (historyRoleRef.current !== role) return;
    saveHistoryForRole(role, history);
  }, [role, history]);

  useEffect(() => {
    if (open && (history.length > 0 || loading || pendingQuery || failedQuery)) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [open, history.length, loading, pendingQuery, failedQuery]);

  async function submitQuery(text: string) {
    const trimmed = text.trim();
    if (!trimmed || inFlightRef.current) {
      return;
    }
    inFlightRef.current = true;
    setQuery('');
    setFailedQuery(null);
    setPendingQuery(trimmed);
    setLoading(true);
    try {
      const lastValidIntent =
        lastResponse &&
        lastResponse.intent !== 'greeting' &&
        lastResponse.intent !== 'insufficient'
          ? lastResponse.intent
          : undefined;
      const response = await queryBiCopilot(state, trimmed, periodDays, {
        canViewFinancials: permissions.canViewFinancials,
        canViewCogs: permissions.canViewCogs,
        ...(lastValidIntent ? { previousIntent: lastValidIntent } : {}),
      });
      setHistory((prev) => [...prev.slice(-(MAX_HISTORY_ITEMS - 1)), response]);
      setPendingQuery(null);
    } catch {
      setPendingQuery(null);
      setFailedQuery({
        text: trimmed,
        error: 'Gagal memproses pertanyaan. Silakan coba kembali.',
      });
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }

  function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitQuery(query);
  }

  async function handleCopyResponse(item: BiResponse) {
    try {
      await navigator.clipboard.writeText(formatResponseForCopy(item));
      setCopiedId(item.id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === item.id ? null : cur));
      }, 1800);
    } catch {
      // Abaikan bila clipboard dibatasi browser
    }
  }

  function handleClearHistory() {
    setHistory([]);
    setPendingQuery(null);
    setFailedQuery(null);
    clearHistoryForRole(role);
  }

  const lastResponse = history.at(-1);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="animate-drawer-right fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-dvh w-[min(25.5rem,100vw)] overflow-hidden rounded-none border-0 bg-canvas p-0 text-ink shadow-2xl sm:rounded-l-3xl"
    >
      {open ? (
        <div className="flex h-full flex-col">
          {/* Header Midnight Indigo — Terstruktur & Minimalis */}
          <header className="shrink-0 bg-sidebar px-4 py-3.5 text-white sm:px-6 sm:py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden="true"
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-white shadow-sm"
                >
                  <Sparkles className="size-5" />
                </span>
                <div className="min-w-0">
                  <h2 id={titleId} className="truncate text-base font-extrabold tracking-tight text-white">
                    BI Copilot LAJUSTOK
                  </h2>
                  <p className="mt-0.5 truncate text-xs text-[#C5C1DE]">
                    Asisten analisis bisnis berbasis data aktual persediaan &amp; transaksi
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {history.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleClearHistory}
                    aria-label="Bersihkan riwayat analisis"
                    title="Bersihkan riwayat sesi"
                    className="inline-flex size-10 cursor-pointer items-center justify-center rounded-xl text-[#C5C1DE] transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup BI Copilot"
                  className="inline-flex size-10 cursor-pointer items-center justify-center rounded-xl text-[#D6D3EB] transition-colors hover:bg-white/10 hover:text-white"
                >
                  <X aria-hidden="true" className="size-5" />
                </button>
              </div>
            </div>

            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
              <div
                role="group"
                aria-label="Periode analisis BI Copilot"
                className="inline-flex rounded-xl border border-white/15 bg-sidebar-deep/80 p-0.5"
              >
                {PERIOD_OPTIONS.map((d) => {
                  const active = periodDays === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPeriodDays(d)}
                      className={`min-h-8 cursor-pointer rounded-lg px-3 text-xs font-bold transition-colors ${
                        active ? 'bg-accent text-white shadow-xs' : 'text-[#D6D3EB] hover:text-white'
                      }`}
                    >
                      {d} hari
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 text-[11px] text-[#D6D3EB]">
                <span className="inline-flex items-center gap-1 rounded-lg bg-white/8 px-2 py-1 font-medium">
                  <ShieldCheck aria-hidden="true" className="size-3.5 text-mint" />
                  Read-only · {permissions.label}
                </span>
                {liveSnapshot ? (
                  <span className="hidden text-[#B9B4D6] sm:inline">
                    Ref {formatDateID(liveSnapshot.referenceDate)}
                  </span>
                ) : null}
              </div>
            </div>
          </header>

          {/* Strip Konteks Bisnis Real-Time */}
          {liveSnapshot ? (
            <div className="shrink-0 border-b border-border bg-white px-4 py-2.5 sm:px-6">
              <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                {permissions.canViewFinancials ? (
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-secondary">
                      Omzet {periodDays} hr
                    </p>
                    <p className="wrap-break-word text-[13px] font-extrabold tabular-nums text-ink">
                      {formatRupiah(liveSnapshot.business.revenue)}
                    </p>
                  </div>
                ) : (
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-secondary">
                      SKU Aktif
                    </p>
                    <p className="wrap-break-word text-[13px] font-extrabold tabular-nums text-ink">
                      {formatInteger(liveSnapshot.inventory.totalActiveSku)} SKU
                    </p>
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-secondary">
                    Stok Menipis
                  </p>
                  <p
                    className={`wrap-break-word text-[13px] font-extrabold tabular-nums ${
                      liveSnapshot.inventory.lowStockItems.length > 0 ? 'text-danger-ink' : 'text-mint-ink'
                    }`}
                  >
                    {formatInteger(liveSnapshot.inventory.lowStockItems.length)} SKU
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-secondary">
                    Exp ≤ 30 Hari
                  </p>
                  <p
                    className={`wrap-break-word text-[13px] font-extrabold tabular-nums ${
                      liveSnapshot.expiry.expiringSoonBatches.length > 0 ? 'text-[#B54708]' : 'text-mint-ink'
                    }`}
                  >
                    {formatInteger(liveSnapshot.expiry.expiringSoonBatches.length)} batch
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-secondary">
                    Karantina
                  </p>
                  <p
                    className={`wrap-break-word text-[13px] font-extrabold tabular-nums ${
                      liveSnapshot.expiry.expiredBatches.length > 0 ? 'text-danger-ink' : 'text-mint-ink'
                    }`}
                  >
                    {formatInteger(liveSnapshot.expiry.expiredBatches.length)} batch
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          {/* Workspace Utama */}
          <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
            {history.length === 0 && !loading && !pendingQuery && !failedQuery ? (
              <section className="flex flex-col gap-5">
                <div className="rounded-2xl border border-border bg-white p-4 sm:p-5">
                  <div className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#DDD6FE] bg-lavender-soft text-lavender-ink"
                    >
                      <Database className="size-4.5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-extrabold text-ink">
                        Workspace Analisis Operasional
                      </h3>
                      <p className="mt-1 text-xs/relaxed text-[#5B5B73]">
                        Pilih topik bisnis di bawah atau ketik pertanyaan untuk menghasilkan laporan
                        terstruktur lengkap dengan metrik pendukung, konteks periode, dan
                        rekomendasi tindakan read-only.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {PROMPT_GROUPS.map((group) => {
                    const GroupIcon = group.icon;
                    return (
                      <section
                        key={group.id}
                        className="flex flex-col gap-2.5 rounded-2xl border border-border bg-white p-3.5"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className={`flex size-7 shrink-0 items-center justify-center rounded-lg border ${group.accentClass}`}
                          >
                            <GroupIcon className="size-3.5" />
                          </span>
                          <h4 className="text-xs font-extrabold text-ink">{group.label}</h4>
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {group.prompts.map((prompt) => (
                            <button
                              key={prompt}
                              type="button"
                              onClick={() => void submitQuery(prompt)}
                              className="group flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-[#EFEFF6] bg-[#FAFAFE] px-3 py-2 text-left text-xs font-semibold text-ink transition-colors hover:border-accent-accessible hover:bg-[#FFFBF8]"
                            >
                              <span className="min-w-0 leading-snug">{prompt}</span>
                              <ArrowUpRight
                                aria-hidden="true"
                                className="size-3.5 shrink-0 text-ink-secondary transition-colors group-hover:text-accent-accessible"
                              />
                            </button>
                          ))}
                        </div>
                      </section>
                    );
                  })}
                </div>
              </section>
            ) : (
              <div className="flex flex-col gap-5">
                {history.map((item) => {
                  const isGemini = item.provider === 'gemini';
                  const isCopied = copiedId === item.id;
                  return (
                    <article key={item.id} className="flex flex-col gap-2.5">
                      {/* Query Bar */}
                      <div className="ml-auto flex max-w-[92%] items-center gap-2 rounded-2xl rounded-br-sm bg-sidebar px-3.5 py-2.5 text-xs font-semibold text-white">
                        <span>{item.query}</span>
                      </div>

                      {/* Structured Analysis Report */}
                      <div className="overflow-hidden rounded-2xl border border-border bg-white shadow-[0_8px_24px_-16px_rgb(23_20_50/0.16)]">
                        {/* Report Meta Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEFF6] bg-[#FAFAFE] px-4 py-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone={isGemini ? 'success' : 'brand'}>
                              {isGemini ? 'Analisis AI' : 'Analisis lokal'}
                            </Badge>
                            <span className="text-[11px] font-medium text-[#5B5B73]">
                              {item.dataPeriod ?? item.periodLabel}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCopyResponse(item)}
                            aria-label="Salin laporan analisis"
                            className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-[11px] font-semibold text-[#5B5B73] transition-colors hover:border-sidebar hover:text-ink"
                          >
                            {isCopied ? (
                              <>
                                <Check aria-hidden="true" className="size-3.5 text-mint-strong" />
                                Tersalin
                              </>
                            ) : (
                              <>
                                <Copy aria-hidden="true" className="size-3.5" />
                                Salin
                              </>
                            )}
                          </button>
                        </div>

                        <div className="p-4 sm:p-5">
                          <h3 className="text-[15px]/snug font-extrabold text-ink">
                            {item.headline}
                          </h3>
                          <p className="mt-1.5 text-[13px]/relaxed text-[#4B4B63]">
                            {item.summary}
                          </p>

                          {/* KPI Supporting Strip */}
                          {item.metrics.length > 0 ? (
                            <dl className="mt-4 grid grid-cols-2 gap-2.5">
                              {item.metrics.map((m) => (
                                <div
                                  key={m.label}
                                  className={`min-w-0 rounded-xl border border-[#EFEFF6] bg-[#FAFAFE] px-3 py-2.5 ${metricBorderClass(m.tone)}`}
                                >
                                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-ink-secondary">
                                    {m.label}
                                  </dt>
                                  <dd className="mt-1 wrap-break-word text-sm font-extrabold tabular-nums text-ink">
                                    {m.value}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          ) : null}

                          {/* Detailed Findings / Recommendations */}
                          {item.items.length > 0 ? (
                            <ol className="mt-4 flex flex-col gap-2">
                              {item.items.map((row, idx) => (
                                <li
                                  key={`${item.id}-row-${idx}`}
                                  className="flex items-start gap-3 rounded-xl border border-[#EFEFF6] bg-white px-3 py-2.5"
                                >
                                  <span
                                    aria-hidden="true"
                                    className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md bg-surface-subtle text-[10px] font-extrabold tabular-nums text-sidebar"
                                  >
                                    {idx + 1}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                                      <span className="text-xs font-bold text-ink">{row.title}</span>
                                      {row.badge ? (
                                        <Badge tone={row.tone ?? 'neutral'}>{row.badge}</Badge>
                                      ) : null}
                                    </div>
                                    <p className="mt-0.5 text-xs/relaxed text-[#5B5B73]">
                                      {row.detail}
                                    </p>
                                  </div>
                                </li>
                              ))}
                            </ol>
                          ) : null}

                          {/* Provenance Footer */}
                          <footer className="mt-4 flex flex-col gap-0.5 border-t border-[#EFEFF6] pt-2.5 text-[11px] text-ink-secondary">
                            <p className="font-semibold text-[#5B5B73]">{item.sourceLabel}</p>
                            {item.notes.map((n, i) => (
                              <p key={i}>{n}</p>
                            ))}
                          </footer>
                        </div>
                      </div>
                    </article>
                  );
                })}

                {pendingQuery ? (
                  <article aria-label="Pesan sedang diproses" className="flex flex-col gap-2.5">
                    <div className="ml-auto flex max-w-[92%] items-center gap-2 rounded-2xl rounded-br-sm bg-sidebar px-3.5 py-2.5 text-xs font-semibold text-white">
                      <span>{pendingQuery}</span>
                    </div>
                  </article>
                ) : null}

                {loading ? (
                  <div
                    role="status"
                    aria-label="Menyusun analisis bisnis"
                    className="rounded-2xl border border-border bg-white p-5"
                  >
                    <p className="mb-3 flex items-center gap-2 text-xs font-semibold text-sidebar">
                      <Sparkles aria-hidden="true" className="size-4 animate-pulse text-accent-accessible" />
                      Menyusun analisis periode {periodDays} hari…
                    </p>
                    <div className="h-3.5 w-2/3 animate-pulse rounded bg-surface-subtle" />
                    <div className="mt-2.5 h-3 w-full animate-pulse rounded bg-surface-subtle" />
                    <div className="mt-1.5 h-3 w-4/5 animate-pulse rounded bg-surface-subtle" />
                  </div>
                ) : null}

                {failedQuery && !loading ? (
                  <article className="flex flex-col gap-2.5">
                    <div className="ml-auto flex max-w-[92%] items-center gap-2 rounded-2xl rounded-br-sm bg-sidebar px-3.5 py-2.5 text-xs font-semibold text-white">
                      <span>{failedQuery.text}</span>
                    </div>
                    <div
                      role="alert"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-danger-ink"
                    >
                      <span>{failedQuery.error}</span>
                      <button
                        type="button"
                        onClick={() => void submitQuery(failedQuery.text)}
                        className="cursor-pointer rounded-lg border border-danger/30 bg-white px-2.5 py-1 text-xs font-bold text-danger-ink transition-colors hover:bg-danger-soft"
                      >
                        Coba lagi
                      </button>
                    </div>
                  </article>
                ) : null}

                {/* Contextual Follow-Up Questions */}
                {!loading && lastResponse ? (
                  <div className="flex flex-col gap-2 pt-1">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-ink-secondary">
                      Pertanyaan Lanjutan
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {getFollowUpPrompts(lastResponse.intent).map((prompt) => (
                        <button
                          key={`followup-${prompt}`}
                          type="button"
                          onClick={() => void submitQuery(prompt)}
                          className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border border-border bg-white px-3 text-xs font-semibold text-[#4B4B63] transition-colors hover:border-accent-accessible hover:text-ink"
                        >
                          {prompt}
                          <ArrowUpRight aria-hidden="true" className="size-3.5 text-accent-accessible" />
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div ref={endRef} />
              </div>
            )}
          </div>

          {/* Sticky Composer Bar */}
          <form
            onSubmit={handleFormSubmit}
            className="shrink-0 border-t border-border bg-white px-4 py-3 sm:px-6 sm:py-3.5"
          >
            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tanya omzet, margin, restock, batch kedaluwarsa…"
                aria-label="Pertanyaan bisnis untuk BI Copilot"
                className="field-input flex-1"
              />
              <button
                type="submit"
                disabled={loading || query.trim().length === 0}
                aria-label="Kirim pertanyaan"
                className="cta-tangerine inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send aria-hidden="true" className="size-4" />
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-ink-secondary">
              Berbasis data aktual LAJUSTOK · read-only (tidak mengubah stok, harga, atau transaksi).
            </p>
          </form>
        </div>
      ) : null}
    </dialog>
  );
}
