import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Activity,
  ChevronRight,
  ClipboardList,
  Cloud,
  Database,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  Loader2,
  LogOut,
  Package,
  PackagePlus,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  ShoppingCart,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useMediaQuery } from '../../hooks/useMediaQuery.ts';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useAuth } from '../../state/AuthContext.tsx';
import { useNav } from '../../state/NavContext.tsx';
import { ROLE_MATRIX, useRole } from '../../state/RoleContext.tsx';
import type { DbRole } from '../../services/supabaseClient.ts';
import type { UserRole, ViewId } from '../../types/ui.ts';
import { formatDateID } from '../../utils/format.ts';
import { evaluateJudgeGuideProgress } from '../../utils/phase3Helpers.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { AmbientBackdrop } from '../ui/MotionPrimitives.tsx';
import { useToast } from '../ui/Toast.tsx';

const JudgeGuideDrawer = lazy(() =>
  import('../guide/JudgeGuideDrawer.tsx').then((m) => ({ default: m.JudgeGuideDrawer })),
);
const DataBackupModal = lazy(() =>
  import('../data/DataBackupModal.tsx').then((m) => ({ default: m.DataBackupModal })),
);
const SystemHealthModal = lazy(() =>
  import('../system/SystemHealthModal.tsx').then((m) => ({ default: m.SystemHealthModal })),
);

interface NavItem {
  id: ViewId;
  label: string;
  section: string;
  title: string;
  icon: LucideIcon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', section: 'Ringkasan', title: 'Dashboard Operasional', icon: LayoutDashboard },
  { id: 'katalog', label: 'Katalog', section: 'Persediaan', title: 'Katalog & Multi-Satuan', icon: Package },
  { id: 'stok-masuk', label: 'Stok Masuk', section: 'Persediaan', title: 'Stok Masuk (Pembelian / PO)', icon: PackagePlus },
  { id: 'kasir', label: 'Kasir', section: 'Operasional', title: 'Kasir / Transaksi Penjualan', icon: ShoppingCart },
  { id: 'kartu-stok', label: 'Kartu Stok', section: 'Audit', title: 'Kartu Stok & Batch', icon: ClipboardList },
];

const ROLE_OPTIONS: readonly { id: UserRole; dbRole: DbRole; label: string }[] = [
  { id: 'ADMIN', dbRole: 'pemilik', label: 'Pemilik' },
  { id: 'KASIR', dbRole: 'kasir', label: 'Kasir' },
  { id: 'GUDANG', dbRole: 'gudang', label: 'Gudang' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { view, navigate } = useNav();
  const { state, session, storageMode, isCloudSyncing, resetDemo } = useInventory();
  const {
    user,
    cloudDemoSwitchEnabled,
    isSwitchingAccount,
    switchCloudDemoAccount,
    signOut,
    openLoginPreview,
    exitLocalSandboxToLogin,
  } = useAuth();
  const { role, isRoleLockedByAuth, permissions, setRole } = useRole();
  const { notify } = useToast();
  const isWideDesktop = useMediaQuery('(min-width: 1280px)');
  const [confirmReset, setConfirmReset] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [manualCollapsed, setManualCollapsed] = useState<boolean | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  const current = NAV_ITEMS.find((item) => item.id === view) ?? NAV_ITEMS[0];
  const progress = useMemo(() => evaluateJudgeGuideProgress(state, session), [state, session]);

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => permissions.allowedViews.includes(item.id)),
    [permissions.allowedViews],
  );

  // Auto-collapse sidebar di Kasir atau Tablet (<1280px) agar ruang panel checkout lega tanpa terpotong.
  const sidebarCollapsed = manualCollapsed ?? (!isWideDesktop || view === 'kasir');

  useEffect(() => {
    // Reset override manual saat masuk/keluar halaman Kasir agar auto-collapse bekerja konsisten.
    setManualCollapsed(null);
  }, [view]);

  useEffect(() => {
    document.title = `${current?.title ?? 'LajuStok'} — LajuStok`;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    mainRef.current?.focus();
  }, [current]);

  function handleReset() {
    resetDemo();
    setConfirmReset(false);
    notify('success', 'Data demo dikembalikan ke kondisi awal.');
  }

  function handleRoleChange(nextRole: UserRole) {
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

  async function handleCloudAccountSwitch(nextRole: UserRole, nextDbRole: DbRole) {
    if (nextRole === role || isSwitchingAccount) {
      return;
    }
    const res = await switchCloudDemoAccount(nextDbRole);
    if (!res.ok) {
      notify('error', res.message ?? 'Gagal mengganti akun Cloud Supabase.');
      return;
    }
    const nextPerm = ROLE_MATRIX[nextRole];
    if (!nextPerm.allowedViews.includes(view)) {
      navigate(nextPerm.defaultView);
    }
    notify('success', `Login JWT berhasil · Akun ${nextPerm.label} aktif (RLS terverifikasi).`);
  }

  const mobileGridCols =
    visibleNavItems.length === 3
      ? 'grid-cols-3'
      : visibleNavItems.length === 4
        ? 'grid-cols-4'
        : 'grid-cols-5';

  return (
    <div
      className={`relative min-h-dvh transition-[grid-template-columns] duration-300 ease-out md:grid ${
        sidebarCollapsed ? 'md:grid-cols-[4.75rem_minmax(0,1fr)]' : 'md:grid-cols-[15.5rem_minmax(0,1fr)]'
      }`}
    >
      <AmbientBackdrop />

      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-xl focus:bg-indigo-600 focus:px-4 focus:py-2 focus:text-white"
      >
        Lewati ke konten utama
      </a>

      <aside className="no-print sticky top-0 hidden h-dvh flex-col border-r border-white/[0.08] bg-[#131726]/82 p-3.5 backdrop-blur-xl md:flex">
        <div className={`mb-5 flex items-center ${sidebarCollapsed ? 'justify-center' : 'justify-between px-1.5'}`}>
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-[0_6px_18px_-4px_rgb(99_102_241/0.65)]">
              <Sparkles aria-hidden="true" className="size-4" />
            </div>
            {!sidebarCollapsed ? (
              <div className="min-w-0">
                <p className="truncate text-base font-bold tracking-tight text-white">LajuStok</p>
                <p className="text-[11px] font-medium text-indigo-300">FEFO Enterprise</p>
              </div>
            ) : null}
          </div>
          {!sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => setManualCollapsed(true)}
              aria-label="Ciutkan sidebar"
              className="inline-flex size-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.07] hover:text-white"
            >
              <PanelLeftClose aria-hidden="true" className="size-4" />
            </button>
          ) : null}
        </div>

        {sidebarCollapsed ? (
          <button
            type="button"
            onClick={() => setManualCollapsed(false)}
            aria-label="Lebarkan sidebar"
            className="mx-auto mb-3 inline-flex size-9 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-white/[0.07] hover:text-white"
          >
            <PanelLeftOpen aria-hidden="true" className="size-4" />
          </button>
        ) : null}

        <nav aria-label="Navigasi utama" className="flex flex-col gap-1">
          {visibleNavItems.map((item) => {
            const active = item.id === view;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                aria-current={active ? 'page' : undefined}
                aria-label={sidebarCollapsed ? item.label : undefined}
                title={sidebarCollapsed ? item.label : undefined}
                className={`relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-150 ${
                  sidebarCollapsed ? 'justify-center px-0' : ''
                } ${
                  active
                    ? 'border border-indigo-400/35 bg-gradient-to-r from-indigo-500/24 via-violet-500/18 to-transparent text-white shadow-[0_0_24px_-8px_rgb(99_102_241/0.6)]'
                    : 'border border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <item.icon
                  aria-hidden="true"
                  className={`relative z-10 size-5 shrink-0 ${active ? 'text-indigo-300' : ''}`}
                />
                {!sidebarCollapsed ? <span className="relative z-10 truncate">{item.label}</span> : null}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-1.5 border-t border-white/[0.08] pt-3">
          {!sidebarCollapsed ? (
            isRoleLockedByAuth && user ? (
              <div className="mb-1 rounded-xl border border-emerald-400/25 bg-emerald-500/[0.07] p-2.5">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-200">
                    <Cloud aria-hidden="true" className="size-3.5 text-emerald-300" />
                    Cloud Sync · Supabase RLS
                  </span>
                  <Badge tone="success">{permissions.label}</Badge>
                </div>
                <p className="mt-1 truncate text-xs font-medium text-white" title={user.email}>
                  {user.email}
                </p>

                {cloudDemoSwitchEnabled ? (
                  <div className="mt-2 border-t border-white/10 pt-2">
                    <p className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-slate-300">
                      <span>Ganti Akun Cloud (JWT)</span>
                      {isSwitchingAccount ? (
                        <Loader2 aria-hidden="true" className="size-3 animate-spin text-emerald-300" />
                      ) : null}
                    </p>
                    <div role="group" aria-label="Ganti akun demo Cloud Supabase" className="grid grid-cols-3 gap-1">
                      {ROLE_OPTIONS.map((opt) => {
                        const active = role === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={isSwitchingAccount}
                            aria-pressed={active}
                            onClick={() => void handleCloudAccountSwitch(opt.id, opt.dbRole)}
                            className={`rounded-lg px-1.5 py-1.5 text-[11px] font-medium transition-colors disabled:opacity-60 ${
                              active
                                ? 'border border-emerald-400/45 bg-emerald-500/25 text-white'
                                : 'border border-transparent bg-white/[0.04] text-slate-200 hover:bg-white/[0.1] hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <div className="mt-2 flex flex-col gap-1">
                  <button
                    type="button"
                    onClick={openLoginPreview}
                    className="flex min-h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-400/25 bg-indigo-500/12 px-2 text-[11px] font-medium text-indigo-100 transition-colors hover:bg-indigo-500/22"
                  >
                    <KeyRound aria-hidden="true" className="size-3" />
                    Login / Daftar Akun Lain
                  </button>
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="flex min-h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.05] px-2 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/[0.1] hover:text-white"
                  >
                    <LogOut aria-hidden="true" className="size-3" />
                    Keluar / Login Manual
                  </button>
                </div>
              </div>
            ) : (
              <div className="mb-1 rounded-xl border border-white/[0.08] bg-white/[0.03] p-2">
                <div className="mb-1.5 flex items-center justify-between gap-1 px-1">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                    <UserCheck aria-hidden="true" className="size-3.5 text-indigo-300" />
                    Sandbox RBAC
                  </p>
                  <button
                    type="button"
                    onClick={exitLocalSandboxToLogin}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-indigo-200 transition-colors hover:bg-indigo-500/20 hover:text-white"
                  >
                    <KeyRound aria-hidden="true" className="size-3" />
                    Login Cloud
                  </button>
                </div>
                <div role="group" aria-label="Pilih peran pengguna" className="grid grid-cols-3 gap-1">
                  {ROLE_OPTIONS.map((opt) => {
                    const active = role === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleRoleChange(opt.id)}
                        className={`rounded-lg px-1.5 py-1.5 text-[11px] font-medium transition-colors ${
                          active
                            ? 'border border-indigo-400/40 bg-indigo-500/30 text-white shadow-xs'
                            : 'border border-transparent text-slate-300 hover:bg-white/[0.05] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )
          ) : null}

          <button
            type="button"
            onClick={() => setHealthOpen(true)}
            aria-label={sidebarCollapsed ? 'System Health dan Audit' : undefined}
            title={sidebarCollapsed ? 'System Health & Audit' : undefined}
            className={`flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium text-slate-300 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white ${
              sidebarCollapsed ? 'justify-center px-0' : ''
            }`}
          >
            <Activity aria-hidden="true" className="size-4 shrink-0 text-emerald-400" />
            {!sidebarCollapsed ? <span className="truncate">System Health</span> : null}
          </button>

          {permissions.canAccessBackup ? (
            <button
              type="button"
              onClick={() => setBackupOpen(true)}
              aria-label={sidebarCollapsed ? 'Data & Backup' : undefined}
              title={sidebarCollapsed ? 'Data & Backup' : undefined}
              className={`flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium text-slate-300 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white ${
                sidebarCollapsed ? 'justify-center px-0' : ''
              }`}
            >
              <Database aria-hidden="true" className="size-4 shrink-0" />
              {!sidebarCollapsed ? <span className="truncate">Data & Backup</span> : null}
            </button>
          ) : null}

          {!sidebarCollapsed ? (
            <p className="px-2 pt-1 text-[11px] leading-relaxed text-slate-300">
              {storageMode === 'supabase'
                ? 'Cloud Produksi: tersinkron ke PostgreSQL dengan proteksi RLS.'
                : 'Mode Sandbox Lokal: tersimpan di browser, siap upgrade ke Cloud RLS.'}
            </p>
          ) : null}
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="no-print sticky top-0 z-30 border-b border-white/[0.08] bg-[#0B0E17]/95">
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 sm:flex-nowrap lg:gap-3 lg:px-6">
            <div className="w-full min-w-0 sm:w-auto sm:flex-1">
              <nav aria-label="Breadcrumb" className="mb-0.5 hidden items-center gap-1 text-[11px] text-slate-300 sm:flex">
                <span>LajuStok</span>
                <ChevronRight aria-hidden="true" className="size-3" />
                <span>{current?.section}</span>
                <ChevronRight aria-hidden="true" className="size-3" />
                <span className="text-indigo-200">{current?.label}</span>
              </nav>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-base font-bold text-white lg:text-lg">{current?.title}</h1>
                <Badge tone={role === 'ADMIN' ? 'brand' : role === 'KASIR' ? 'success' : 'warning'}>
                  {permissions.displayMode}
                </Badge>
                {storageMode === 'supabase' ? (
                  <Badge tone="success">
                    <Cloud aria-hidden="true" className="mr-1 size-3.5" />
                    {isCloudSyncing ? 'Menyinkronkan…' : 'Cloud RLS Aktif'}
                  </Badge>
                ) : (
                  <Badge tone="neutral">
                    <HardDrive aria-hidden="true" className="mr-1 size-3.5" />
                    Mode Sandbox Lokal
                  </Badge>
                )}
              </div>
              <p className="text-xs text-slate-300">
                Tanggal referensi demo: <span className="font-medium text-white">{formatDateID(state.referenceDate)}</span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                compact
                onClick={() => setGuideOpen(true)}
                aria-label={`Panduan Uji 60 Detik, progres ${progress.completedCount} dari ${progress.totalCount}`}
              >
                <ListChecks aria-hidden="true" className="size-4 text-cyan-300" />
                <span className="hidden md:inline">Uji 60 Detik</span>
                <span className="rounded-md bg-indigo-500/25 px-1.5 py-0.5 text-xs font-semibold text-indigo-100 ring-1 ring-indigo-400/35">
                  {progress.completedCount}/{progress.totalCount}
                </span>
              </Button>

              {permissions.canAccessBackup ? (
                <span className="inline-flex md:hidden">
                  <Button compact onClick={() => setBackupOpen(true)} aria-label="Data dan Backup">
                    <Database aria-hidden="true" className="size-4" />
                  </Button>
                </span>
              ) : null}

              {view !== 'kasir' && permissions.allowedViews.includes('kasir') ? (
                <Button variant="primary" compact onClick={() => navigate('kasir')}>
                  <ShoppingCart aria-hidden="true" className="size-4" />
                  <span className="hidden sm:inline">Buka</span> Kasir
                </Button>
              ) : null}

              {permissions.canResetDemo ? (
                <Button compact onClick={() => setConfirmReset(true)}>
                  <RotateCcw aria-hidden="true" className="size-4" />
                  <span className="hidden sm:inline">Reset Demo</span>
                  <span className="sm:hidden">Reset</span>
                </Button>
              ) : null}
            </div>
          </div>

          {/* Bar Akun Terautentikasi / Switcher Peran khusus Mobile (< 768px) */}
          <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] bg-[#0F1322] px-4 py-2 md:hidden">
            {isRoleLockedByAuth && user ? (
              <div className="flex w-full flex-wrap items-center justify-between gap-2">
                {cloudDemoSwitchEnabled ? (
                  <div role="group" aria-label="Ganti akun demo Cloud Supabase" className="grid flex-1 grid-cols-3 gap-1">
                    {ROLE_OPTIONS.map((opt) => {
                      const active = role === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isSwitchingAccount}
                          aria-pressed={active}
                          onClick={() => void handleCloudAccountSwitch(opt.id, opt.dbRole)}
                          className={`min-h-11 rounded-xl px-2 text-xs font-medium transition-colors disabled:opacity-60 ${
                            active
                              ? 'bg-emerald-500/30 text-white ring-1 ring-emerald-400/50'
                              : 'bg-white/[0.05] text-slate-200 hover:bg-white/[0.1]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-emerald-200">{user.email}</p>
                    <p className="text-[11px] text-slate-300">Peran RLS: {permissions.label}</p>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void signOut()}
                  aria-label="Keluar atau Login Manual"
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.06] px-3 text-xs font-medium text-white"
                >
                  <LogOut aria-hidden="true" className="size-3.5" />
                  Keluar
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={exitLocalSandboxToLogin}
                  aria-label="Buka layar Login Cloud Supabase"
                  className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-indigo-400/30 bg-indigo-500/12 px-2.5 text-xs font-semibold text-indigo-100 transition-colors hover:bg-indigo-500/22"
                >
                  <KeyRound aria-hidden="true" className="size-3.5 text-indigo-300" />
                  <span>Cloud</span>
                </button>
                <div role="group" aria-label="Simulasi peran pengguna" className="grid grid-cols-3 gap-1">
                  {ROLE_OPTIONS.map((opt) => {
                    const active = role === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleRoleChange(opt.id)}
                        className={`min-h-11 rounded-xl px-2 text-xs font-medium transition-colors ${
                          active
                            ? 'bg-indigo-500/35 text-white ring-1 ring-indigo-400/50'
                            : 'bg-white/[0.05] text-slate-200 hover:bg-white/[0.1]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </header>

        <main
          id="main"
          ref={mainRef}
          tabIndex={-1}
          className="relative z-0 flex-1 p-4 pb-40 outline-none focus-visible:outline-none lg:p-6 lg:pb-8"
        >
          {children}
        </main>
      </div>

      <nav
        aria-label="Navigasi mobile"
        className={`no-print fixed inset-x-0 bottom-0 z-[60] isolate grid h-16 ${mobileGridCols} border-t border-white/[0.08] bg-[#0e121f] md:hidden`}
      >
        {visibleNavItems.map((item) => {
          const active = item.id === view;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-11 flex-col items-center justify-center gap-0.5 px-0.5 text-[11px] font-medium tracking-tight transition-colors ${
                active ? 'text-indigo-200' : 'text-slate-300 hover:text-white'
              }`}
            >
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-gradient-to-r from-indigo-400 to-cyan-400 shadow-[0_0_10px_rgb(99_102_241/0.8)]"
                />
              ) : null}
              <item.icon aria-hidden="true" className="size-5" />
              {item.label}
            </button>
          );
        })}
      </nav>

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

      {backupOpen && permissions.canAccessBackup ? (
        <Suspense fallback={null}>
          <DataBackupModal open={backupOpen} onClose={() => setBackupOpen(false)} />
        </Suspense>
      ) : null}

      {healthOpen ? (
        <Suspense fallback={null}>
          <SystemHealthModal open={healthOpen} onClose={() => setHealthOpen(false)} />
        </Suspense>
      ) : null}
    </div>
  );
}
