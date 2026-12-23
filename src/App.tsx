import { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { AppShell } from './components/layout/AppShell.tsx';
import { Dashboard } from './components/dashboard/Dashboard.tsx';
import { Button } from './components/ui/Button.tsx';
import { ErrorBoundary } from './components/ui/ErrorBoundary.tsx';
import { PageTransition } from './components/ui/MotionPrimitives.tsx';
import { PageSkeleton } from './components/ui/Skeleton.tsx';
import { ToastProvider } from './components/ui/Toast.tsx';
import { AuthProvider } from './state/AuthContext.tsx';
import { InventoryProvider, useInventory } from './state/InventoryContext.tsx';
import { NavContext } from './state/NavContext.tsx';
import type { NavApi, NavParams } from './state/NavContext.tsx';
import { RoleProvider, useRole } from './state/RoleContext.tsx';
import { useCart } from './components/cashier/useCart.ts';
import type { ViewId } from './types/ui.ts';

const Catalog = lazy(() =>
  import('./components/catalog/Catalog.tsx').then((m) => ({ default: m.Catalog })),
);
const StockIn = lazy(() =>
  import('./components/purchasing/StockIn.tsx').then((m) => ({ default: m.StockIn })),
);
const Cashier = lazy(() =>
  import('./components/cashier/Cashier.tsx').then((m) => ({ default: m.Cashier })),
);
const StockCard = lazy(() =>
  import('./components/ledger/StockCard.tsx').then((m) => ({ default: m.StockCard })),
);

interface NavState {
  view: ViewId;
  params: NavParams;
  /** Berubah di setiap navigasi agar modul diinisialisasi ulang dengan parameter baru. */
  key: number;
}

function Workspace() {
  const { isCloudLoading } = useInventory();
  const { permissions, canAccessView, setRole } = useRole();
  const [nav, setNav] = useState<NavState>({ view: 'dashboard', params: {}, key: 0 });
  // Keranjang diangkat ke sini agar tidak hilang saat pindah modul.
  const cart = useCart();

  const navigate = useCallback((view: ViewId, params: NavParams = {}) => {
    setNav((current) => ({ view, params, key: current.key + 1 }));
  }, []);

  const api = useMemo<NavApi>(
    () => ({ view: nav.view, params: nav.params, navigate }),
    [nav.view, nav.params, navigate],
  );

  const allowed = canAccessView(nav.view);

  return (
    <NavContext value={api}>
      <AppShell>
        {isCloudLoading ? (
          <PageSkeleton />
        ) : !allowed ? (
          <PageTransition key={`denied-${nav.key}`}>
            <section className="mx-auto max-w-lg rounded-2xl border border-[#FED7AA] bg-white p-6 text-center shadow-[0_8px_28px_-14px_rgb(33_29_73/0.15)]">
              <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl border border-[#FED7AA] bg-accent-soft text-[#B54708]">
                <ShieldAlert aria-hidden="true" className="size-6" />
              </div>
              <h2 className="text-base font-bold text-ink">Akses Terbatas ({permissions.displayMode})</h2>
              <p className="mt-1.5 text-sm text-[#5B5B73]">
                Halaman ini tidak tersedia untuk peran <strong className="text-ink">{permissions.label}</strong>.{' '}
                Kembali ke beranda peran Anda atau beralih ke Mode Pemilik untuk akses penuh.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Button onClick={() => navigate(permissions.defaultView)}>Kembali ke Beranda</Button>
                <Button variant="primary" onClick={() => setRole('ADMIN')}>
                  Beralih ke Mode Pemilik
                </Button>
              </div>
            </section>
          </PageTransition>
        ) : nav.view === 'dashboard' ? (
          <PageTransition key={`dashboard-${nav.key}`}>
            <Dashboard />
          </PageTransition>
        ) : (
          <Suspense fallback={<PageSkeleton />}>
            <PageTransition key={`${nav.view}-${nav.key}`}>
              {nav.view === 'katalog' ? <Catalog /> : null}
              {nav.view === 'stok-masuk' ? <StockIn /> : null}
              {nav.view === 'kasir' ? <Cashier cart={cart} /> : null}
              {nav.view === 'kartu-stok' ? <StockCard /> : null}
            </PageTransition>
          </Suspense>
        )}
      </AppShell>
    </NavContext>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <RoleProvider>
            <InventoryProvider>
              <Workspace />
            </InventoryProvider>
          </RoleProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
