import { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { AppShell } from './components/layout/AppShell.tsx';
import { Dashboard } from './components/dashboard/Dashboard.tsx';
import { Button } from './components/ui/Button.tsx';
import { ErrorBoundary } from './components/ui/ErrorBoundary.tsx';
import { PageSkeleton } from './components/ui/Skeleton.tsx';
import { ToastProvider } from './components/ui/Toast.tsx';
import { InventoryProvider } from './state/InventoryContext.tsx';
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
        {!allowed ? (
          <section className="mx-auto max-w-lg rounded-2xl border border-amber-400/35 bg-[#131726]/92 p-6 text-center shadow-xl">
            <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/15 text-amber-300">
              <ShieldAlert aria-hidden="true" className="size-6" />
            </div>
            <h2 className="text-base font-bold text-white">Akses Terbatas ({permissions.displayMode})</h2>
            <p className="mt-1.5 text-sm text-slate-300">
              Halaman ini tidak tersedia untuk peran <strong>{permissions.label}</strong>. Kembali ke beranda peran Anda atau beralih ke Mode Pemilik untuk akses penuh.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button onClick={() => navigate(permissions.defaultView)}>Kembali ke Beranda</Button>
              <Button variant="primary" onClick={() => setRole('ADMIN')}>
                Beralih ke Mode Pemilik
              </Button>
            </div>
          </section>
        ) : (
          <>
            {nav.view === 'dashboard' ? <Dashboard key={nav.key} /> : null}
            {nav.view !== 'dashboard' ? (
              <Suspense fallback={<PageSkeleton />}>
                {nav.view === 'katalog' ? <Catalog key={nav.key} /> : null}
                {nav.view === 'stok-masuk' ? <StockIn key={nav.key} /> : null}
                {nav.view === 'kasir' ? <Cashier key={nav.key} cart={cart} /> : null}
                {nav.view === 'kartu-stok' ? <StockCard key={nav.key} /> : null}
              </Suspense>
            ) : null}
          </>
        )}
      </AppShell>
    </NavContext>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <RoleProvider>
          <InventoryProvider>
            <Workspace />
          </InventoryProvider>
        </RoleProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
