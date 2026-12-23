import { Suspense, lazy, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarClock,
  Check,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  FileBarChart2,
  Layers,
  LayoutDashboard,
  ListChecks,
  Menu,
  Package,
  PackagePlus,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptText,
  Search,
  Settings,
  ShoppingCart,
  Sparkles,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useMediaQuery } from '../../hooks/useMediaQuery.ts';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useNav } from '../../state/NavContext.tsx';
import type { NavParams } from '../../state/NavContext.tsx';
import { ROLE_MATRIX, useRole } from '../../state/RoleContext.tsx';
import type { UserRole, ViewId } from '../../types/ui.ts';
import { formatInteger, formatRupiah } from '../../utils/format.ts';
import { GlobalClock } from './GlobalClock.tsx';
import { evaluateJudgeGuideProgress, getFefoPromoSuggestions } from '../../utils/phase3Helpers.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { Kbd } from '../ui/Kbd.tsx';
import { Modal } from '../ui/Modal.tsx';
import { AmbientBackdrop, LajuStokLogo } from '../ui/MotionPrimitives.tsx';
import { useToast } from '../ui/Toast.tsx';

const JudgeGuideDrawer = lazy(() =>
  import('../guide/JudgeGuideDrawer.tsx').then((m) => ({ default: m.JudgeGuideDrawer })),
);
const SettingsModal = lazy(() =>
  import('../settings/SettingsModal.tsx').then((m) => ({ default: m.SettingsModal })),
);
const ExecutiveSummaryModal = lazy(() =>
  import('../dashboard/ExecutiveSummaryModal.tsx').then((m) => ({ default: m.ExecutiveSummaryModal })),
);
const BiCopilotDrawer = lazy(() =>
  import('../copilot/BiCopilotDrawer.tsx').then((m) => ({ default: m.BiCopilotDrawer })),
);

interface NavItem {
  id: ViewId;
  label: string;
  title: string;
  section: string;
  icon: LucideIcon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', title: 'Dashboard Operasional', section: 'Ringkasan', icon: LayoutDashboard },
  { id: 'kasir', label: 'Kasir', title: 'Kasir / Transaksi Penjualan', section: 'Transaksi', icon: ShoppingCart },
  { id: 'stok-masuk', label: 'Stok Masuk', title: 'Stok Masuk (Pembelian / PO)', section: 'Transaksi', icon: PackagePlus },
  { id: 'katalog', label: 'Katalog', title: 'Katalog & Multi-Satuan', section: 'Produk', icon: Package },
  { id: 'kartu-stok', label: 'Kartu Stok', title: 'Kartu Stok & Batch', section: 'Persediaan', icon: ClipboardList },
];

const ROLE_OPTIONS: readonly { id: UserRole; label: string; subtitle: string; initial: string }[] = [
  { id: 'ADMIN', label: 'Pemilik', subtitle: 'Akses Penuh & Finansial', initial: 'PM' },
  { id: 'KASIR', label: 'Kasir', subtitle: 'Operasional POS & Retur', initial: 'KS' },
  { id: 'GUDANG', label: 'Gudang', subtitle: 'Stok, Batch & Opname', initial: 'GD' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { view, params, navigate } = useNav();
  const { state, metrics, session, storageMode, isCloudSyncing, resetDemo } = useInventory();
  const { role, permissions, setRole } = useRole();
  const { notify } = useToast();
  const isWideDesktop = useMediaQuery('(min-width: 1280px)');

  const [confirmReset, setConfirmReset] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [manualCollapsed, setManualCollapsed] = useState<boolean | null>(null);
  const [openGroups, setOpenGroups] = useState<{ transaksi: boolean; persediaan: boolean }>({
    transaksi: true,
    persediaan: true,
  });

  const mainRef = useRef<HTMLElement>(null);
  const desktopProfileRef = useRef<HTMLDivElement>(null);
  const mobileProfileRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const mobileDrawerRef = useRef<HTMLDialogElement>(null);
  const quickSearchInputRef = useRef<HTMLInputElement>(null);
  const firstRender = useRef(true);
  const mobileDrawerTitleId = useId();

  const current = NAV_ITEMS.find((item) => item.id === view) ?? NAV_ITEMS[0];
  const currentRoleOption = ROLE_OPTIONS.find((opt) => opt.id === role) ?? ROLE_OPTIONS[0];
  const progress = useMemo(() => evaluateJudgeGuideProgress(state, session), [state, session]);
  const promoAlerts = useMemo(() => getFefoPromoSuggestions(state), [state]);
  const alertTotalCount = metrics.lowStockProductCount + promoAlerts.suggestions.length;

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => permissions.allowedViews.includes(item.id)),
    [permissions.allowedViews],
  );

  const can = (target: ViewId) => permissions.allowedViews.includes(target);
  const hasTransaksiGroup = can('kasir') || can('stok-masuk');
  const hasPersediaanGroup = can('kartu-stok') || can('katalog');

  // Desktop >= 1280px terbuka stabil; Tablet 768–1279px memulai pada icon-rail ringkas.
  const sidebarCollapsed = manualCollapsed ?? !isWideDesktop;

  useEffect(() => {
    document.title = `${current?.title ?? 'LAJUSTOK'} — LAJUSTOK`;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    mainRef.current?.focus();
  }, [current]);

  // Sinkronkan native <dialog> untuk Mobile Navigation Drawer
  useEffect(() => {
    const dialog = mobileDrawerRef.current;
    if (!dialog || !mobileDrawerOpen) {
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
  }, [mobileDrawerOpen]);

  // Pintasan global Ctrl+K untuk Quick Search (non-aktif saat di Kasir agar shortcut POS tetap milik Kasir).
  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      if (view === 'kasir' || document.querySelector('dialog[open]')) {
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setQuickSearchOpen(true);
      }
    }
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [view]);

  useEffect(() => {
    if (quickSearchOpen) {
      requestAnimationFrame(() => quickSearchInputRef.current?.focus());
    } else {
      setQuickQuery('');
    }
  }, [quickSearchOpen]);

  // Tutup popover profil & notifikasi saat klik luar atau Escape.
  useEffect(() => {
    if (!profileMenuOpen && !notifOpen) {
      return undefined;
    }
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (profileMenuOpen) {
        const inDesktop = desktopProfileRef.current?.contains(target) ?? false;
        const inMobile = mobileProfileRef.current?.contains(target) ?? false;
        if (!inDesktop && !inMobile) {
          setProfileMenuOpen(false);
        }
      }
      if (notifOpen && !(notifRef.current?.contains(target) ?? false)) {
        setNotifOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setProfileMenuOpen(false);
        setNotifOpen(false);
      }
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileMenuOpen, notifOpen]);

  function go(target: ViewId, nextParams?: NavParams) {
    setMobileDrawerOpen(false);
    setNotifOpen(false);
    setQuickSearchOpen(false);
    navigate(target, nextParams);
  }

  function handleReset() {
    resetDemo();
    setConfirmReset(false);
    notify('success', 'Data demo dikembalikan ke kondisi awal.');
  }

  function handleRoleChange(nextRole: UserRole) {
    setProfileMenuOpen(false);
    if (nextRole === role) {
      return;
    }
    const nextPerm = ROLE_MATRIX[nextRole];
    setRole(nextRole);
    if (!nextPerm.allowedViews.includes(view)) {
      navigate(nextPerm.defaultView);
    }
    notify('info', nextPerm.switchToast);
  }

  const quickSearchMatches = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    const products = state.products
      .filter(
        (p) =>
          p.isActive &&
          (q === '' || `${p.sku} ${p.name} ${p.category}`.toLowerCase().includes(q)),
      )
      .slice(0, 5);
    const transactions = can('kasir')
      ? state.transactions
          .filter(
            (tx) =>
              q !== '' &&
              `${tx.invoiceNumber} ${tx.customerName}`.toLowerCase().includes(q),
          )
          .slice(0, 3)
      : [];
    return { products, transactions };
  }, [quickQuery, state.products, state.transactions, permissions.allowedViews]);

  function renderProfilePopover() {
    return (
      <div
        role="dialog"
        aria-label="Menu akun dan peran"
        className="animate-popover-in absolute right-0 top-full z-50 mt-2 w-64 origin-top-right rounded-2xl border border-border bg-white p-2 text-ink shadow-[0_20px_48px_-14px_rgb(23_20_50/0.24)]"
      >
        <div className="mb-1.5 border-b border-[#EFEFF6] px-2.5 pb-2 pt-1">
          <p className="text-xs font-bold text-ink">{permissions.label}</p>
          <p className="mt-0.5 text-[11px] text-[#5B5B73]">Mode Sandbox Lokal (Demo)</p>
        </div>

        <div>
          <p className="px-2.5 py-1 text-[11px] font-semibold text-[#5B5B73]">
            Ganti Peran Demo
          </p>
          <div role="group" aria-label="Ganti peran demo" className="flex flex-col gap-0.5">
            {ROLE_OPTIONS.map((opt) => {
              const active = role === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleRoleChange(opt.id)}
                  className={`flex min-h-9 w-full cursor-pointer items-center justify-between rounded-xl px-2.5 text-left text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-accent-soft text-[#B54708]'
                      : 'text-ink hover:bg-surface-subtle'
                  }`}
                >
                  <span>{opt.label}</span>
                  {active ? <Check aria-hidden="true" className="size-3.5 text-accent-accessible" /> : null}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  function renderExpandedNavList(isMobileDrawer: boolean) {
    const isDashboardActive = view === 'dashboard';
    const isKatalogMainActive = view === 'katalog' && params.catalogFilter !== 'restock';
    const isKasirJualActive = view === 'kasir' && params.cashierTab !== 'riwayat';
    const isKasirRiwayatActive = view === 'kasir' && params.cashierTab === 'riwayat';
    const isStokMasukActive = view === 'stok-masuk';
    const isLedgerActive =
      view === 'kartu-stok' && (!params.stockCardTab || params.stockCardTab === 'ledger');
    const isBatchActive = view === 'kartu-stok' && params.stockCardTab === 'batch';
    const isOpnameActive = view === 'kartu-stok' && params.stockCardTab === 'opname';
    const isStokKritisActive = view === 'katalog' && params.catalogFilter === 'restock';

    const topItemClass = (active: boolean) =>
      `group relative flex min-h-9.5 w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-[13px] font-medium transition-[background-color,color,box-shadow] duration-150 ${
        active
          ? 'sidebar-nav-active font-semibold text-white'
          : 'text-[#D6D3EB] hover:bg-white/8 hover:text-white'
      }`;

    const subItemClass = (active: boolean) =>
      `group relative flex min-h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-lg pl-7 pr-2.5 text-[12.5px] font-medium transition-[background-color,color] duration-150 ${
        active
          ? 'bg-white/12 font-semibold text-white'
          : 'text-[#C5C1DE] hover:bg-white/6 hover:text-white'
      }`;

    return (
      <div className="flex flex-col gap-0.5">
        {can('dashboard') ? (
          <button
            type="button"
            onClick={() => go('dashboard')}
            aria-current={isDashboardActive ? 'page' : undefined}
            className={topItemClass(isDashboardActive)}
          >
            <LayoutDashboard aria-hidden="true" className="size-4.5 shrink-0" />
            <span className="truncate">Dashboard</span>
          </button>
        ) : null}

        {can('katalog') ? (
          <button
            type="button"
            onClick={() => go('katalog', { catalogFilter: 'semua' })}
            aria-current={isKatalogMainActive ? 'page' : undefined}
            className={topItemClass(isKatalogMainActive)}
          >
            <Package aria-hidden="true" className="size-4.5 shrink-0" />
            <span className="truncate">Katalog Produk</span>
          </button>
        ) : null}

        {hasTransaksiGroup ? (
          <div className="mt-0.5 flex flex-col">
            <button
              type="button"
              onClick={() =>
                setOpenGroups((prev) => ({ ...prev, transaksi: !prev.transaksi }))
              }
              aria-expanded={openGroups.transaksi}
              className="flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 text-[13px] font-medium text-[#D6D3EB] transition-colors hover:bg-white/[0.07] hover:text-white"
            >
              <span className="flex items-center gap-2.5">
                <ReceiptText aria-hidden="true" className="size-4 shrink-0 text-accent" />
                <span>Transaksi</span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className={`size-4 text-[#B8B4D4] transition-transform duration-200 ${
                  openGroups.transaksi ? 'rotate-180' : ''
                }`}
              />
            </button>
            <div className="sidebar-accordion" data-open={openGroups.transaksi}>
              <div className="flex flex-col gap-0.5 pt-0.5">
                {can('kasir') ? (
                  <button
                    type="button"
                    onClick={() => go('kasir', { cashierTab: 'jual' })}
                    aria-current={isKasirJualActive ? 'page' : undefined}
                    className={subItemClass(isKasirJualActive)}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <span
                        aria-hidden="true"
                        className={`size-1.5 rounded-full transition-colors ${
                          isKasirJualActive ? 'bg-accent' : 'bg-white/35'
                        }`}
                      />
                      <span className="truncate">Kasir &amp; Penjualan</span>
                    </span>
                  </button>
                ) : null}
                {can('kasir') ? (
                  <button
                    type="button"
                    onClick={() => go('kasir', { cashierTab: 'riwayat' })}
                    aria-current={isKasirRiwayatActive ? 'page' : undefined}
                    className={subItemClass(isKasirRiwayatActive)}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <span
                        aria-hidden="true"
                        className={`size-1.5 rounded-full transition-colors ${
                          isKasirRiwayatActive ? 'bg-accent' : 'bg-white/35'
                        }`}
                      />
                      <span className="truncate">Riwayat &amp; Retur</span>
                    </span>
                  </button>
                ) : null}
                {can('stok-masuk') ? (
                  <button
                    type="button"
                    onClick={() => go('stok-masuk')}
                    aria-current={isStokMasukActive ? 'page' : undefined}
                    className={subItemClass(isStokMasukActive)}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <span
                        aria-hidden="true"
                        className={`size-1.5 rounded-full transition-colors ${
                          isStokMasukActive ? 'bg-accent' : 'bg-white/35'
                        }`}
                      />
                      <span className="truncate">Stok Masuk (PO)</span>
                    </span>
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {hasPersediaanGroup ? (
          <div className="mt-0.5 flex flex-col">
            <button
              type="button"
              onClick={() =>
                setOpenGroups((prev) => ({ ...prev, persediaan: !prev.persediaan }))
              }
              aria-expanded={openGroups.persediaan}
              className="flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 text-[13px] font-medium text-[#D6D3EB] transition-colors hover:bg-white/[0.07] hover:text-white"
            >
              <span className="flex items-center gap-2.5">
                <Layers aria-hidden="true" className="size-4 shrink-0 text-lavender" />
                <span>Persediaan</span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className={`size-4 text-[#B8B4D4] transition-transform duration-200 ${
                  openGroups.persediaan ? 'rotate-180' : ''
                }`}
              />
            </button>
            <div className="sidebar-accordion" data-open={openGroups.persediaan}>
              <div className="flex flex-col gap-0.5 pt-0.5">
                {can('kartu-stok') ? (
                  <>
                    <button
                      type="button"
                      onClick={() => go('kartu-stok', { stockCardTab: 'ledger' })}
                      aria-current={isLedgerActive ? 'page' : undefined}
                      className={subItemClass(isLedgerActive)}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <span
                          aria-hidden="true"
                          className={`size-1.5 rounded-full transition-colors ${
                            isLedgerActive ? 'bg-accent' : 'bg-white/35'
                          }`}
                        />
                        <span className="truncate">Kartu Stok</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => go('kartu-stok', { stockCardTab: 'batch' })}
                      aria-current={isBatchActive ? 'page' : undefined}
                      className={subItemClass(isBatchActive)}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <span
                          aria-hidden="true"
                          className={`size-1.5 rounded-full transition-colors ${
                            isBatchActive ? 'bg-accent' : 'bg-white/35'
                          }`}
                        />
                        <span className="truncate">Batch &amp; Kedaluwarsa</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => go('kartu-stok', { stockCardTab: 'opname' })}
                      aria-current={isOpnameActive ? 'page' : undefined}
                      className={subItemClass(isOpnameActive)}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <span
                          aria-hidden="true"
                          className={`size-1.5 rounded-full transition-colors ${
                            isOpnameActive ? 'bg-accent' : 'bg-white/35'
                          }`}
                        />
                        <span className="truncate">Stock Opname</span>
                      </span>
                    </button>
                  </>
                ) : null}
                {can('katalog') ? (
                  <button
                    type="button"
                    onClick={() => go('katalog', { catalogFilter: 'restock' })}
                    aria-current={isStokKritisActive ? 'page' : undefined}
                    className={subItemClass(isStokKritisActive)}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <span
                        aria-hidden="true"
                        className={`size-1.5 rounded-full transition-colors ${
                          isStokKritisActive ? 'bg-accent' : 'bg-white/35'
                        }`}
                      />
                      <span className="truncate">Stok Kritis</span>
                    </span>
                    {metrics.lowStockProductCount > 0 ? (
                      <span className="rounded-full bg-danger/25 px-1.5 py-0.5 text-[10px] font-bold text-[#FFD5D5]">
                        {formatInteger(metrics.lowStockProductCount)}
                      </span>
                    ) : null}
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {permissions.canViewCogs ? (
          <button
            type="button"
            onClick={() => {
              setMobileDrawerOpen(false);
              setSummaryOpen(true);
            }}
            className="mt-0.5 flex min-h-9.5 w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-[13px] font-medium text-[#D6D3EB] transition-colors hover:bg-white/8 hover:text-white"
          >
            <FileBarChart2 aria-hidden="true" className="size-4 shrink-0 text-mint" />
            <span className="truncate">Laporan Eksekutif</span>
          </button>
        ) : null}

        {isMobileDrawer ? (
          <button
            type="button"
            onClick={() => {
              setMobileDrawerOpen(false);
              setSettingsOpen(true);
            }}
            className="mt-1 flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-sm font-medium text-[#D6D3EB] transition-colors hover:bg-white/8 hover:text-white"
          >
            <Settings aria-hidden="true" className="size-4.5 shrink-0" />
            <span className="truncate">Pengaturan Sistem</span>
          </button>
        ) : null}
      </div>
    );
  }

  const mobileGridCols =
    visibleNavItems.length === 3
      ? 'grid-cols-3'
      : visibleNavItems.length === 4
        ? 'grid-cols-4'
        : 'grid-cols-5';

  const statusText =
    storageMode === 'supabase'
      ? isCloudSyncing
        ? 'Sinkron…'
        : 'Online'
      : 'Lokal';

  return (
    <div
      className={`relative min-h-dvh transition-[grid-template-columns] duration-250 ease-out md:grid ${
        sidebarCollapsed ? 'md:grid-cols-[4.75rem_minmax(0,1fr)]' : 'md:grid-cols-[16rem_minmax(0,1fr)]'
      }`}
    >
      <AmbientBackdrop />

      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-200 focus:rounded-xl focus:bg-sidebar focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Lewati ke konten utama
      </a>

      {/* Sidebar Midnight Indigo (Desktop & Tablet >= 768px) */}
      <aside className="no-print sticky top-0 hidden h-dvh flex-col overflow-hidden bg-sidebar text-white shadow-[4px_0_24px_-12px_rgb(23_20_50/0.35)] md:flex">
        {/* Aksen gelombang lembut di sudut bawah sidebar */}
        <div aria-hidden="true" className="sidebar-ambient-wave pointer-events-none absolute inset-x-0 bottom-0 h-44" />

        {/* Header Brand */}
        <div
          className={`relative z-10 flex items-center border-b border-white/8 bg-sidebar-deep/65 px-3 py-3 ${
            sidebarCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          <div className="flex items-center gap-2.5 overflow-hidden">
            <LajuStokLogo className="size-9 shrink-0" />
            {!sidebarCollapsed ? (
              <div className="min-w-0">
                <p className="truncate text-base font-extrabold tracking-tight text-white">LAJUSTOK</p>
                <p className="truncate text-[11px] font-medium text-[#C5C1DE]">
                  Inventori &amp; Operasional UKM
                </p>
              </div>
            ) : null}
          </div>
          {!sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => setManualCollapsed(true)}
              aria-label="Ciutkan sidebar"
              title="Ciutkan sidebar"
              className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#C5C1DE] transition-colors hover:bg-white/10 hover:text-white"
            >
              <PanelLeftClose aria-hidden="true" className="size-4" />
            </button>
          ) : null}
        </div>

        {sidebarCollapsed ? (
          <div className="relative z-10 flex justify-center pt-3">
            <button
              type="button"
              onClick={() => setManualCollapsed(false)}
              aria-label="Lebarkan sidebar"
              title="Lebarkan sidebar"
              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl text-[#C5C1DE] transition-colors hover:bg-white/10 hover:text-white"
            >
              <PanelLeftOpen aria-hidden="true" className="size-4" />
            </button>
          </div>
        ) : null}

        {/* Navigasi Utama */}
        <nav
          aria-label="Navigasi utama"
          className="relative z-10 flex-1 overflow-y-auto px-2.5 py-2.5"
        >
          {sidebarCollapsed ? (
            <div className="flex flex-col items-center gap-1.5">
              {visibleNavItems.map((item) => {
                const active = item.id === view;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => go(item.id)}
                    aria-current={active ? 'page' : undefined}
                    aria-label={item.label}
                    title={item.label}
                    className={`flex size-11 cursor-pointer items-center justify-center rounded-xl transition-[background-color,color,box-shadow] duration-150 ${
                      active
                        ? 'sidebar-nav-active text-white'
                        : 'text-[#C5C1DE] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <item.icon aria-hidden="true" className="size-5" />
                  </button>
                );
              })}
            </div>
          ) : (
            renderExpandedNavList(false)
          )}
        </nav>

        {/* Footer Sidebar: Pengaturan & Status Koneksi */}
        <div className="relative z-10 mt-auto flex flex-col gap-1.5 border-t border-white/8 bg-sidebar-deep/75 p-2.5">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label={sidebarCollapsed ? 'Pengaturan' : undefined}
            title={sidebarCollapsed ? 'Pengaturan' : undefined}
            className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-[13px] font-medium text-[#D6D3EB] transition-colors hover:bg-white/10 hover:text-white ${
              sidebarCollapsed ? 'justify-center px-0' : ''
            }`}
          >
            <Settings aria-hidden="true" className="size-4 shrink-0" />
            {!sidebarCollapsed ? <span className="truncate">Pengaturan</span> : null}
          </button>

          {!sidebarCollapsed ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/4 px-2.5 py-1.5 text-[11px] text-[#D6D3EB]">
              <span className="flex items-center gap-2 truncate">
                <span
                  aria-hidden="true"
                  className={`size-2 shrink-0 rounded-full ${
                    storageMode === 'supabase' ? 'bg-mint' : 'bg-sky'
                  }`}
                />
                <span className="truncate">
                  {storageMode === 'supabase' ? 'Cloud Supabase' : 'Mode Sandbox Lokal'}
                </span>
              </span>
              <span className="shrink-0 font-semibold text-white">{statusText}</span>
            </div>
          ) : null}
        </div>
      </aside>

      {/* Kolom Workspace Utama */}
      <div className="flex min-w-0 flex-col">
        <header className="no-print sticky top-0 z-30 border-b border-border bg-canvas/92 backdrop-blur-md">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-4 lg:flex-nowrap lg:gap-3 lg:px-6">
            {/* Baris 1 Mobile/Tablet / Kiri Desktop: Hamburger + Judul + Profil Mobile */}
            <div className="flex w-full min-w-0 items-center justify-between gap-2 lg:w-auto lg:flex-1">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(true)}
                  aria-label="Buka menu navigasi"
                  className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-white text-sidebar shadow-[0_1px_2px_rgb(23_20_50/0.05)] transition-colors hover:bg-surface-subtle md:hidden"
                >
                  <Menu aria-hidden="true" className="size-5" />
                </button>

                <div className="min-w-0 flex-1 sm:min-w-44">
                  <p className="hidden truncate text-[11px] font-semibold text-[#5B5B73] sm:block">
                    LAJUSTOK <span aria-hidden="true" className="mx-1 text-[#A4A1BC]">/</span> {current?.section}
                  </p>
                  <h1 className="truncate text-base font-bold tracking-tight text-ink lg:text-lg">
                    {current?.title}
                  </h1>
                </div>
              </div>

              {/* Profil Ringkas khusus Mobile (< 640px) pada Baris 1 agar bebas clipping hingga 320px */}
              <div ref={mobileProfileRef} className="relative shrink-0 md:hidden">
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen((open) => !open);
                    setNotifOpen(false);
                  }}
                  aria-expanded={profileMenuOpen}
                  aria-haspopup="dialog"
                  aria-label={`Menu profil ${permissions.label} (${statusText})`}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-white px-2.5 text-xs font-bold text-ink shadow-[0_1px_2px_rgb(23_20_50/0.04)] transition-colors hover:bg-surface-subtle"
                >
                  <span
                    aria-hidden="true"
                    className={`size-2 shrink-0 rounded-full ${
                      storageMode === 'supabase' ? 'bg-mint-strong' : 'bg-sky'
                    }`}
                  />
                  <span className="max-w-18 truncate">{permissions.label}</span>
                  <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-[#5B5B73]" />
                </button>
                {profileMenuOpen ? renderProfilePopover() : null}
              </div>
            </div>

            {/* Tengah: Quick Search Trigger (Wide Desktop >= 2xl, agar heading tidak terjepit di 1280px/1440px) */}
            {view !== 'kasir' ? (
              <button
                type="button"
                onClick={() => setQuickSearchOpen(true)}
                aria-label="Cari produk, SKU, atau menu (Ctrl+K)"
                className="hidden h-10 w-64 cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-white px-3 text-left text-xs text-[#5B5B73] shadow-[0_1px_2px_rgb(23_20_50/0.04)] transition-[border-color,box-shadow] duration-150 hover:border-[#CBC8DD] 2xl:flex"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Search aria-hidden="true" className="size-4 shrink-0 text-ink-secondary" />
                  <span className="truncate">Cari produk, transaksi, atau menu…</span>
                </span>
                <Kbd>Ctrl K</Kbd>
              </button>
            ) : null}

            {/* Baris 2 Mobile/Tablet / Kanan Desktop: Clock, Search, Notifikasi, Panduan Uji, CTA Kasir, Pengaturan (mobile), Profil (desktop) */}
            <div className="flex w-full shrink-0 items-center justify-between gap-1.5 sm:justify-end sm:gap-2 lg:w-auto">
              <div className="flex items-center gap-1 sm:gap-2">
                <GlobalClock />
                {view !== 'kasir' ? (
                  <button
                    type="button"
                    onClick={() => setQuickSearchOpen(true)}
                    aria-label="Pencarian cepat"
                    title="Pencarian cepat (Ctrl+K)"
                    className="inline-flex h-11 w-9 cursor-pointer items-center justify-center rounded-xl border border-border bg-white text-ink shadow-[0_1px_2px_rgb(23_20_50/0.04)] transition-colors hover:bg-surface-subtle sm:size-10 2xl:hidden"
                  >
                    <Search aria-hidden="true" className="size-4.5" />
                  </button>
                ) : null}

                {/* Notification Bell */}
                <div ref={notifRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen((open) => !open);
                      setProfileMenuOpen(false);
                    }}
                    aria-expanded={notifOpen}
                    aria-haspopup="dialog"
                    aria-label={`Notifikasi operasional, ${alertTotalCount} peringatan`}
                    className="relative inline-flex h-11 w-9 cursor-pointer items-center justify-center rounded-xl border border-border bg-white text-ink shadow-[0_1px_2px_rgb(23_20_50/0.04)] transition-colors hover:bg-surface-subtle sm:size-10"
                  >
                    <Bell aria-hidden="true" className="size-4.5" />
                    {alertTotalCount > 0 ? (
                      <span
                        aria-hidden="true"
                        className="absolute right-1.5 top-2 size-2 rounded-full bg-accent ring-2 ring-white sm:top-1.5"
                      />
                    ) : null}
                  </button>

                  {notifOpen ? (
                    <div
                      role="dialog"
                      aria-label="Peringatan persediaan dan FEFO"
                      className="animate-popover-in fixed inset-x-3 top-28 z-50 w-auto max-h-[calc(100dvh-8.5rem)] origin-top overflow-y-auto rounded-2xl border border-border bg-white p-3 text-ink shadow-[0_20px_48px_-14px_rgb(23_20_50/0.24)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 sm:max-h-[70dvh] sm:origin-top-right"
                    >
                      <div className="mb-2 flex items-center justify-between border-b border-[#EFEFF6] pb-2">
                        <p className="text-xs font-bold text-ink">Peringatan Operasional</p>
                        <Badge tone={alertTotalCount > 0 ? 'warning' : 'success'}>
                          {formatInteger(alertTotalCount)} item
                        </Badge>
                      </div>
                      {alertTotalCount === 0 ? (
                        <p className="py-4 text-center text-xs text-[#5B5B73]">
                          Seluruh stok aman dan tidak ada batch mendekati kedaluwarsa.
                        </p>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {promoAlerts.suggestions.slice(0, 3).map((item) => (
                            <button
                              key={item.batch.id}
                              type="button"
                              onClick={() =>
                                can('kasir')
                                  ? go('kasir', { cashierTab: 'jual', cashierQuery: item.product.sku })
                                  : go('kartu-stok', { stockCardTab: 'batch' })
                              }
                              className="flex w-full cursor-pointer items-start justify-between gap-2 rounded-xl border border-[#EFEFF6] bg-[#FAFAFE] p-2.5 text-left transition-colors hover:border-[#FED7AA] hover:bg-[#FFF8F3]"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-ink">{item.product.name}</p>
                                <p className="text-[11px] text-[#5B5B73]">
                                  Batch {item.batch.batchCode} · {formatRupiah(item.atRiskValue)}
                                </p>
                              </div>
                              <Badge tone={item.tone}>{item.daysLeft} hr</Badge>
                            </button>
                          ))}
                          {metrics.lowStockProductCount > 0 && can('katalog') ? (
                            <button
                              type="button"
                              onClick={() => go('katalog', { catalogFilter: 'restock' })}
                              className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-[#FBCACA] bg-danger-soft px-3 py-2 text-xs font-semibold text-danger-ink transition-colors hover:bg-[#FDE2E2]"
                            >
                              <span className="flex items-center gap-1.5">
                                <AlertTriangle aria-hidden="true" className="size-3.5" />
                                {formatInteger(metrics.lowStockProductCount)} SKU di bawah batas ROP
                              </span>
                              <ArrowRight aria-hidden="true" className="size-3.5" />
                            </button>
                          ) : null}
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>

                <Button
                  compact
                  onClick={() => setGuideOpen(true)}
                  aria-label={`Panduan Uji 60 Detik, progres ${progress.completedCount} dari ${progress.totalCount}`}
                  className="gap-1.5 px-2 sm:gap-2 sm:px-3"
                >
                  <ListChecks aria-hidden="true" className="size-4 text-lavender-ink" />
                  <span className="hidden lg:inline">Panduan Uji 60 Detik</span>
                  <span className="rounded-md bg-lavender-soft px-1.5 py-0.5 text-xs font-bold text-lavender-ink ring-1 ring-[#DDD6FE]">
                    {progress.completedCount}/{progress.totalCount}
                  </span>
                </Button>
              </div>

              <div className="flex items-center gap-1 sm:gap-2">
                {view !== 'kasir' && can('kasir') ? (
                  <Button
                    variant="primary"
                    compact
                    onClick={() => go('kasir')}
                    aria-label="Buka Kasir"
                    className="gap-0 px-2.5 min-[400px]:gap-1.5 sm:gap-2 sm:px-3"
                  >
                    <ShoppingCart aria-hidden="true" className="size-4" />
                    <span className="sr-only min-[400px]:not-sr-only">
                      <span className="hidden sm:inline">Buka </span>Kasir
                    </span>
                  </Button>
                ) : null}

                {/* Tombol Pengaturan khusus Mobile (< 768px) */}
                <div className="md:hidden">
                  <Button compact onClick={() => setSettingsOpen(true)} aria-label="Pengaturan" className="px-2.5 sm:px-3">
                    <Settings aria-hidden="true" className="size-4" />
                  </Button>
                </div>

                {/* Profil Desktop (>= 768px) di Top Header sesuai referensi visual */}
                <div ref={desktopProfileRef} className="relative hidden md:block">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen((open) => !open);
                      setNotifOpen(false);
                    }}
                    aria-expanded={profileMenuOpen}
                    aria-haspopup="dialog"
                    aria-label={`Profil aktif: ${permissions.label}, status ${statusText}`}
                    className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-white px-2.5 py-1.5 text-left shadow-[0_1px_2px_rgb(23_20_50/0.04)] transition-colors hover:border-[#D1CFE0] hover:bg-[#FAF9FE]"
                  >
                    <span
                      aria-hidden="true"
                      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar text-xs font-bold text-white"
                    >
                      {currentRoleOption?.initial ?? 'PM'}
                    </span>
                    <div className="hidden min-w-0 leading-tight lg:block">
                      <p className="truncate text-xs font-bold text-ink">{permissions.label}</p>
                      <p className="mt-0.5 flex items-center gap-1 whitespace-nowrap text-[11px] text-[#5B5B73]">
                        <span
                          aria-hidden="true"
                          className={`size-1.5 rounded-full ${
                            storageMode === 'supabase' ? 'bg-mint-strong' : 'bg-sky'
                          }`}
                        />
                        <span>{statusText}</span>
                      </p>
                    </div>
                    <ChevronDown
                      aria-hidden="true"
                      className={`size-4 shrink-0 text-[#5B5B73] transition-transform duration-150 ${
                        profileMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {profileMenuOpen ? renderProfilePopover() : null}
                </div>
              </div>
            </div>
          </div>
        </header>

        <main
          id="main"
          ref={mainRef}
          tabIndex={-1}
          className="relative z-0 flex-1 px-3.5 pb-40 pt-4 outline-none focus-visible:outline-none sm:px-4 sm:pb-40 sm:pt-5 lg:p-6 lg:pb-10"
        >
          {children}
        </main>
      </div>

      {/* Bottom Navigation Bar Mobile (< 768px, >= 44px touch target) */}
      <nav
        aria-label="Navigasi mobile"
        className={`no-print fixed inset-x-0 bottom-0 z-60 isolate grid h-16 ${mobileGridCols} border-t border-border bg-white/95 shadow-[0_-6px_24px_-12px_rgb(23_20_50/0.16)] backdrop-blur-md md:hidden`}
      >
        {visibleNavItems.map((item) => {
          const active = item.id === view;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => go(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-12 cursor-pointer flex-col items-center justify-center gap-0.5 px-0.5 text-[11px] font-semibold tracking-tight transition-colors ${
                active ? 'text-accent-accessible' : 'text-[#5B5B73] hover:text-ink'
              }`}
            >
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-accent"
                />
              ) : null}
              <item.icon aria-hidden="true" className="size-5" />
              <span className="max-w-full truncate px-1">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Navigation Drawer Midnight Indigo (< 768px) */}
      <dialog
        ref={mobileDrawerRef}
        aria-labelledby={mobileDrawerTitleId}
        onCancel={(event) => {
          event.preventDefault();
          setMobileDrawerOpen(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            setMobileDrawerOpen(false);
          }
        }}
        className="animate-drawer-left fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-dvh w-[min(18.5rem,86vw)] overflow-hidden rounded-r-3xl border-0 bg-sidebar p-0 text-white shadow-2xl"
      >
        {mobileDrawerOpen ? (
          <div className="relative flex h-full flex-col">
            <div aria-hidden="true" className="sidebar-ambient-wave pointer-events-none absolute inset-x-0 bottom-0 h-40" />
            <header className="relative z-10 flex items-center justify-between gap-2 border-b border-white/10 bg-sidebar-deep/80 px-4 py-4">
              <div className="flex items-center gap-2.5">
                <LajuStokLogo className="size-8 shrink-0" />
                <div>
                  <h2 id={mobileDrawerTitleId} className="text-sm font-extrabold tracking-tight text-white">
                    LAJUSTOK
                  </h2>
                  <p className="text-[11px] text-[#C5C1DE]">Menu Operasional</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Tutup menu navigasi"
                className="inline-flex size-11 cursor-pointer items-center justify-center rounded-xl text-[#D6D3EB] transition-colors hover:bg-white/10 hover:text-white"
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            </header>
            <nav aria-label="Menu navigasi drawer" className="relative z-10 flex-1 overflow-y-auto p-3">
              {renderExpandedNavList(true)}
            </nav>
            <footer className="relative z-10 border-t border-white/10 bg-sidebar-deep/80 px-4 py-3 text-xs text-[#C5C1DE]">
              Peran aktif: <strong className="text-white">{permissions.label}</strong> · {statusText}
            </footer>
          </div>
        ) : null}
      </dialog>

      {/* Quick Search Modal (Ctrl+K di luar Kasir) */}
      <Modal
        open={quickSearchOpen}
        onClose={() => setQuickSearchOpen(false)}
        size="md"
        title="Pencarian Cepat LAJUSTOK"
        description="Lompat cepat ke produk, transaksi penjualan, atau modul operasional."
      >
        <div className="flex flex-col gap-4">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-secondary"
            />
            <input
              ref={quickSearchInputRef}
              type="search"
              value={quickQuery}
              onChange={(event) => setQuickQuery(event.target.value)}
              placeholder="Ketik SKU, nama produk, atau nomor nota INV-…"
              aria-label="Kata kunci pencarian cepat"
              className="field-input pl-9"
            />
          </div>

          <div className="flex flex-col gap-3">
            <div>
              <p className="mb-1.5 text-xs font-semibold text-[#5B5B73]">Produk Aktif</p>
              {quickSearchMatches.products.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border p-3 text-xs text-[#5B5B73]">
                  Tidak ada produk yang cocok.
                </p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {quickSearchMatches.products.map((product) => {
                    const available = metrics.byProduct.get(product.id)?.availableStock ?? 0;
                    return (
                      <li key={product.id}>
                        <button
                          type="button"
                          onClick={() =>
                            can('kasir')
                              ? go('kasir', { cashierTab: 'jual', cashierQuery: product.sku })
                              : go('katalog')
                          }
                          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-transparent px-3 py-2 text-left text-sm transition-colors hover:border-border hover:bg-surface-hover"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-ink">{product.name}</p>
                            <p className="text-xs text-[#5B5B73]">
                              {product.sku} · {product.category}
                            </p>
                          </div>
                          <span className="shrink-0 text-xs font-semibold tabular-nums text-sidebar">
                            {formatInteger(available)} {product.baseUnit}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {quickSearchMatches.transactions.length > 0 ? (
              <div>
                <p className="mb-1.5 text-xs font-semibold text-[#5B5B73]">Transaksi Penjualan</p>
                <ul className="flex flex-col gap-1">
                  {quickSearchMatches.transactions.map((tx) => (
                    <li key={tx.id}>
                      <button
                        type="button"
                        onClick={() => go('kasir', { cashierTab: 'riwayat' })}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-transparent px-3 py-2 text-left text-sm transition-colors hover:border-border hover:bg-surface-hover"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-ink">{tx.invoiceNumber}</p>
                          <p className="text-xs text-[#5B5B73]">{tx.customerName}</p>
                        </div>
                        <span className="shrink-0 text-xs font-bold tabular-nums text-mint-ink">
                          {formatRupiah(tx.totalRevenue)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="border-t border-[#EFEFF6] pt-3">
              <p className="mb-1.5 text-xs font-semibold text-[#5B5B73]">Pintasan Modul</p>
              <div className="flex flex-wrap gap-1.5">
                {visibleNavItems.map((item) => (
                  <Button key={item.id} compact onClick={() => go(item.id)}>
                    <item.icon aria-hidden="true" className="size-3.5 text-lavender-ink" />
                    {item.label}
                  </Button>
                ))}
                {can('kartu-stok') ? (
                  <Button compact onClick={() => go('kartu-stok', { stockCardTab: 'opname' })}>
                    <ClipboardCheck aria-hidden="true" className="size-3.5 text-accent-accessible" />
                    Stock Opname
                  </Button>
                ) : null}
                {can('kartu-stok') ? (
                  <Button compact onClick={() => go('kartu-stok', { stockCardTab: 'batch' })}>
                    <CalendarClock aria-hidden="true" className="size-3.5 text-sky-ink" />
                    Batch &amp; Exp
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmReset}
        title="Reset data demo?"
        message="Seluruh perubahan (transaksi, retur, stok masuk, opname, produk baru, dan progres Uji 60 Detik) akan dihapus dan data kembali ke seed awal. Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Ya, reset demo"
        tone="danger"
        onConfirm={handleReset}
        onCancel={() => setConfirmReset(false)}
      />

      {guideOpen ? (
        <Suspense fallback={null}>
          <JudgeGuideDrawer
            open={guideOpen}
            onClose={() => setGuideOpen(false)}
            onRequestReset={() => setConfirmReset(true)}
          />
        </Suspense>
      ) : null}

      {settingsOpen ? (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            onRequestReset={() => setConfirmReset(true)}
          />
        </Suspense>
      ) : null}

      {summaryOpen ? (
        <Suspense fallback={null}>
          <ExecutiveSummaryModal open={summaryOpen} onClose={() => setSummaryOpen(false)} />
        </Suspense>
      ) : null}

      {/* Floating BI Copilot Assistant — tersedia di seluruh halaman */}
      <button
        type="button"
        onClick={() => setCopilotOpen((prev) => !prev)}
        aria-label={copilotOpen ? 'Tutup BI Copilot' : 'Buka BI Copilot'}
        aria-expanded={copilotOpen}
        aria-haspopup="dialog"
        title="Tanya BI Copilot"
        className={`no-print fixed z-40 inline-flex size-12 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-sidebar text-accent shadow-[0_12px_32px_-8px_rgb(23_20_50/0.45)] ring-2 ring-accent/25 transition-[transform,background-color,box-shadow] duration-150 hover:scale-105 hover:bg-[#2B265C] hover:shadow-[0_16px_36px_-8px_rgb(23_20_50/0.55)] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:size-14.5 ${
          view === 'kasir'
            ? 'left-4 bottom-[calc(9.25rem+env(safe-area-inset-bottom))] md:left-6 md:bottom-[calc(5.25rem+env(safe-area-inset-bottom))] lg:left-auto lg:right-6 lg:bottom-6'
            : 'right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:right-6 md:bottom-6'
        }`}
      >
        {copilotOpen ? (
          <X aria-hidden="true" className="size-6 text-white" />
        ) : (
          <Sparkles aria-hidden="true" className="size-6 text-accent" />
        )}
      </button>

      {copilotOpen ? (
        <Suspense fallback={null}>
          <BiCopilotDrawer open={copilotOpen} onClose={() => setCopilotOpen(false)} />
        </Suspense>
      ) : null}
    </div>
  );
}
