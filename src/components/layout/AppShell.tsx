import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Check,
  ChevronDown,
  ClipboardList,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  Loader2,
  LogOut,
  Package,
  PackagePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShoppingCart,
  Sparkles,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useMediaQuery } from '../../hooks/useMediaQuery.ts';
import { useAuth } from '../../state/AuthContext.tsx';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useNav } from '../../state/NavContext.tsx';
import { ROLE_MATRIX, useRole } from '../../state/RoleContext.tsx';
import type { DbRole } from '../../services/supabaseClient.ts';
import type { UserRole, ViewId } from '../../types/ui.ts';
import { evaluateJudgeGuideProgress } from '../../utils/phase3Helpers.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { AmbientBackdrop } from '../ui/MotionPrimitives.tsx';
import { useToast } from '../ui/Toast.tsx';

const JudgeGuideDrawer = lazy(() =>
  import('../guide/JudgeGuideDrawer.tsx').then((m) => ({ default: m.JudgeGuideDrawer })),
);
const SettingsModal = lazy(() =>
  import('../settings/SettingsModal.tsx').then((m) => ({ default: m.SettingsModal })),
);

interface NavItem {
  id: ViewId;
  label: string;
  title: string;
  icon: LucideIcon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', title: 'Dashboard Operasional', icon: LayoutDashboard },
  { id: 'kasir', label: 'Kasir', title: 'Kasir / Transaksi Penjualan', icon: ShoppingCart },
  { id: 'stok-masuk', label: 'Stok Masuk', title: 'Stok Masuk (Pembelian / PO)', icon: PackagePlus },
  { id: 'katalog', label: 'Katalog', title: 'Katalog & Multi-Satuan', icon: Package },
  { id: 'kartu-stok', label: 'Kartu Stok', title: 'Kartu Stok & Batch', icon: ClipboardList },
];

const ROLE_OPTIONS: readonly { id: UserRole; dbRole: DbRole; label: string; initial: string }[] = [
  { id: 'ADMIN', dbRole: 'pemilik', label: 'Pemilik', initial: 'P' },
  { id: 'KASIR', dbRole: 'kasir', label: 'Kasir', initial: 'K' },
  { id: 'GUDANG', dbRole: 'gudang', label: 'Gudang', initial: 'G' },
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [manualCollapsed, setManualCollapsed] = useState<boolean | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const sidebarProfileRef = useRef<HTMLDivElement>(null);
  const mobileProfileRef = useRef<HTMLDivElement>(null);
  const firstRender = useRef(true);

  const current = NAV_ITEMS.find((item) => item.id === view) ?? NAV_ITEMS[0];
  const currentRoleOption = ROLE_OPTIONS.find((opt) => opt.id === role) ?? ROLE_OPTIONS[0];
  const progress = useMemo(() => evaluateJudgeGuideProgress(state, session), [state, session]);

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => permissions.allowedViews.includes(item.id)),
    [permissions.allowedViews],
  );

  // Pada layar desktop lebar (>= 1280px), sidebar tetap stabil terbuka termasuk saat membuka Kasir.
  // Pengguna tetap bisa ciutkan/lebarkan secara manual lewat tombol toggle.
  const sidebarCollapsed = manualCollapsed ?? !isWideDesktop;

  useEffect(() => {
    document.title = `${current?.title ?? 'LajuStok'} — LajuStok`;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    mainRef.current?.focus();
  }, [current]);

  // Tutup popover profil saat klik di luar atau tekan Escape.
  useEffect(() => {
    if (!profileMenuOpen) {
      return;
    }
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      const inSidebar = sidebarProfileRef.current?.contains(target) ?? false;
      const inMobile = mobileProfileRef.current?.contains(target) ?? false;
      if (!inSidebar && !inMobile) {
        setProfileMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileMenuOpen]);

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

  async function handleCloudAccountSwitch(nextRole: UserRole, nextDbRole: DbRole) {
    setProfileMenuOpen(false);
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
    notify('success', `Beralih ke akun ${nextPerm.label}.`);
  }

  function renderProfilePopover(placement: 'sidebar' | 'mobile') {
    const canSwitchRole = !isRoleLockedByAuth || cloudDemoSwitchEnabled;
    const positionClass =
      placement === 'sidebar'
        ? sidebarCollapsed
          ? 'bottom-0 left-full ml-2 w-60'
          : 'bottom-full left-0 mb-2 w-full min-w-[14rem]'
        : 'right-0 top-full mt-2 w-60';

    return (
      <div
        role="dialog"
        aria-label="Menu akun dan peran"
        className={`absolute z-50 rounded-2xl border border-white/[0.12] bg-[#131726] p-2 shadow-2xl ${positionClass}`}
      >
        {isRoleLockedByAuth && user ? (
          <div className="mb-1.5 border-b border-white/[0.08] px-2.5 pb-2 pt-1">
            <p className="truncate text-xs font-semibold text-white" title={user.email}>
              {user.email}
            </p>
            <p className="mt-0.5 text-[11px] text-emerald-300">
              Online · Supabase RLS ({permissions.label})
            </p>
          </div>
        ) : (
          <div className="mb-1.5 border-b border-white/[0.08] px-2.5 pb-2 pt-1">
            <p className="text-xs font-semibold text-white">{permissions.label}</p>
            <p className="mt-0.5 text-[11px] text-slate-300">Mode Sandbox Lokal</p>
          </div>
        )}

        {canSwitchRole ? (
          <div className="mb-1.5">
            <p className="px-2.5 py-1 text-[11px] font-medium text-slate-400">
              Ganti Peran Demo
            </p>
            <div role="group" aria-label="Ganti peran demo" className="flex flex-col gap-0.5">
              {ROLE_OPTIONS.map((opt) => {
                const active = role === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isSwitchingAccount}
                    aria-pressed={active}
                    onClick={() => {
                      if (isRoleLockedByAuth && cloudDemoSwitchEnabled) {
                        void handleCloudAccountSwitch(opt.id, opt.dbRole);
                      } else {
                        handleRoleChange(opt.id);
                      }
                    }}
                    className={`flex min-h-9 w-full items-center justify-between rounded-xl px-2.5 text-left text-xs font-medium transition-colors disabled:opacity-60 ${
                      active
                        ? 'bg-indigo-500/24 text-white'
                        : 'text-slate-200 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {active ? <Check aria-hidden="true" className="size-3.5 text-indigo-300" /> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="flex flex-col gap-0.5 border-t border-white/[0.08] pt-1.5">
          <button
            type="button"
            onClick={() => {
              setProfileMenuOpen(false);
              if (isRoleLockedByAuth) {
                openLoginPreview();
              } else {
                exitLocalSandboxToLogin();
              }
            }}
            className="flex min-h-9 w-full items-center gap-2 rounded-xl px-2.5 text-left text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <KeyRound aria-hidden="true" className="size-3.5 text-indigo-300" />
            Login / Daftar Akun Lain
          </button>

          {isRoleLockedByAuth && user ? (
            <button
              type="button"
              onClick={() => {
                setProfileMenuOpen(false);
                void signOut();
              }}
              className="flex min-h-9 w-full items-center gap-2 rounded-xl px-2.5 text-left text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/15 hover:text-white"
            >
              <LogOut aria-hidden="true" className="size-3.5" />
              Keluar
            </button>
          ) : null}
        </div>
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

      <aside className="no-print sticky top-0 hidden h-dvh flex-col border-r border-white/[0.08] bg-[#131726]/86 p-3.5 backdrop-blur-xl md:flex">
        <div className={`mb-5 flex items-center ${sidebarCollapsed ? 'justify-center' : 'justify-between px-1.5'}`}>
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-[0_6px_18px_-4px_rgb(99_102_241/0.65)]">
              <Sparkles aria-hidden="true" className="size-4" />
            </div>
            {!sidebarCollapsed ? (
              <div className="min-w-0">
                <p className="truncate text-base font-bold tracking-tight text-white">LajuStok</p>
                <p className="truncate text-[11px] font-medium text-indigo-300">Kasir &amp; Stok FEFO</p>
              </div>
            ) : null}
          </div>
          {!sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => setManualCollapsed(true)}
              aria-label="Ciutkan sidebar"
              title="Ciutkan sidebar"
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
            title="Lebarkan sidebar"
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

        <div className="mt-auto flex flex-col gap-2 border-t border-white/[0.08] pt-3">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label={sidebarCollapsed ? 'Pengaturan' : undefined}
            title={sidebarCollapsed ? 'Pengaturan' : undefined}
            className={`flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium text-slate-300 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white ${
              sidebarCollapsed ? 'justify-center px-0' : ''
            }`}
          >
            <Settings aria-hidden="true" className="size-4 shrink-0 text-slate-300" />
            {!sidebarCollapsed ? <span className="truncate">Pengaturan</span> : null}
          </button>

          {/* Kartu Profil Ringkas + Popover Akun & Peran */}
          <div ref={sidebarProfileRef} className="relative">
            <button
              type="button"
              onClick={() => setProfileMenuOpen((open) => !open)}
              aria-expanded={profileMenuOpen}
              aria-haspopup="dialog"
              aria-label={`Profil aktif: ${permissions.label}, status ${statusText}`}
              title={sidebarCollapsed ? `${permissions.label} · ${statusText}` : undefined}
              className={`flex min-h-12 w-full items-center gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.03] transition-colors hover:border-white/[0.16] hover:bg-white/[0.06] ${
                sidebarCollapsed ? 'justify-center p-1.5' : 'px-2.5 py-2'
              }`}
            >
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/25 text-xs font-bold text-indigo-100 ring-1 ring-indigo-400/35"
              >
                {isSwitchingAccount ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  currentRoleOption?.initial ?? 'P'
                )}
              </span>
              {!sidebarCollapsed ? (
                <>
                  <div className="min-w-0 flex-1 text-left">
                    <p className="truncate text-xs font-semibold leading-tight text-white">
                      {permissions.label}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap text-[11px] leading-tight text-slate-300">
                      <span
                        aria-hidden="true"
                        className={`size-2 shrink-0 rounded-full ${
                          storageMode === 'supabase' ? 'bg-emerald-400' : 'bg-cyan-400'
                        }`}
                      />
                      <span>{statusText}</span>
                    </p>
                  </div>
                  <ChevronDown
                    aria-hidden="true"
                    className={`size-4 shrink-0 text-slate-400 transition-transform ${
                      profileMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </>
              ) : null}
            </button>

            {profileMenuOpen ? renderProfilePopover('sidebar') : null}
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="no-print sticky top-0 z-30 border-b border-white/[0.08] bg-[#0B0E17]/95 backdrop-blur-md">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:flex-nowrap lg:gap-4 lg:px-6">
            <h1 className="min-w-[9rem] flex-1 truncate text-base font-bold tracking-tight text-white lg:text-lg">
              {current?.title}
            </h1>

            <div className="flex shrink-0 items-center gap-2">
              <Button
                compact
                onClick={() => setGuideOpen(true)}
                aria-label={`Panduan Uji 60 Detik, progres ${progress.completedCount} dari ${progress.totalCount}`}
              >
                <ListChecks aria-hidden="true" className="size-4 text-cyan-300" />
                <span className="hidden md:inline">Panduan Uji 60 Detik</span>
                <span className="rounded-md bg-indigo-500/25 px-1.5 py-0.5 text-xs font-semibold text-indigo-100 ring-1 ring-indigo-400/35">
                  {progress.completedCount}/{progress.totalCount}
                </span>
              </Button>

              {view !== 'kasir' && permissions.allowedViews.includes('kasir') ? (
                <Button variant="primary" compact onClick={() => navigate('kasir')}>
                  <ShoppingCart aria-hidden="true" className="size-4" />
                  <span className="hidden sm:inline">Buka</span> Kasir
                </Button>
              ) : null}

              {/* Tombol Pengaturan & Profil Ringkas khusus Mobile (< 768px) */}
              <div className="flex items-center gap-1.5 md:hidden">
                <Button compact onClick={() => setSettingsOpen(true)} aria-label="Pengaturan">
                  <Settings aria-hidden="true" className="size-4" />
                </Button>

                <div ref={mobileProfileRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setProfileMenuOpen((open) => !open)}
                    aria-expanded={profileMenuOpen}
                    aria-haspopup="dialog"
                    aria-label={`Menu profil ${permissions.label} (${statusText})`}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.05] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-white/[0.1]"
                  >
                    <span
                      aria-hidden="true"
                      className={`size-2 rounded-full ${
                        storageMode === 'supabase' ? 'bg-emerald-400' : 'bg-cyan-400'
                      }`}
                    />
                    <span>{permissions.label}</span>
                    <ChevronDown aria-hidden="true" className="size-3.5 text-slate-300" />
                  </button>
                  {profileMenuOpen ? renderProfilePopover('mobile') : null}
                </div>
              </div>
            </div>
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

      {settingsOpen ? (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            onRequestReset={() => setConfirmReset(true)}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
