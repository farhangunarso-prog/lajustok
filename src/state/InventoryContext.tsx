import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import {
  LocalRepository,
  SupabaseRepository,
  canPerformRepositoryMutation,
  detectMutationKind,
  type StorageMode,
} from '../services/inventoryRepository.ts';
import type {
  DashboardMetrics,
  EngineResult,
  InventoryState,
  Product,
  Supplier,
} from '../types/inventory.ts';
import { computeMetrics } from '../utils/inventoryEngine.ts';
import {
  loadInventoryState,
  loadSessionMetrics,
  resetSessionMetrics,
  saveInventoryState,
  saveSessionMetrics,
  type DemoSessionMetrics,
} from '../utils/storage.ts';
import { useToast } from '../components/ui/Toast.tsx';
import { useAuth } from './AuthContext.tsx';
import { useRole } from './RoleContext.tsx';

type InventoryAction = { type: 'SET'; state: InventoryState };

function inventoryReducer(_current: InventoryState, action: InventoryAction): InventoryState {
  return action.state;
}

interface InventoryApi {
  state: InventoryState;
  metrics: DashboardMetrics;
  session: DemoSessionMetrics;
  storageMode: StorageMode;
  isCloudLoading: boolean;
  isCloudSyncing: boolean;
  productById: ReadonlyMap<string, Product>;
  supplierById: ReadonlyMap<string, Supplier>;
  /** Satu-satunya jalur mutasi: menjalankan fungsi atomik inventoryEngine lalu menyinkronkan ke Repository aktif. */
  run: <T>(action: (current: InventoryState) => EngineResult<T>) => EngineResult<T>;
  /** Mengganti state dari hasil impor backup JSON yang sudah tervalidasi penuh. */
  replaceState: (nextState: InventoryState) => void;
  /** Mencatat kejadian validasi anti-overselling menolak keranjang/kuantitas berlebih. */
  recordOversellingBlocked: () => void;
  resetDemo: () => void;
}

const InventoryContext = createContext<InventoryApi | null>(null);

export function useInventory(): InventoryApi {
  const ctx = useContext(InventoryContext);
  if (!ctx) {
    throw new Error('useInventory harus dipakai di dalam <InventoryProvider>.');
  }
  return ctx;
}

export function InventoryProvider({ children }: { children: ReactNode }) {
  const { notify } = useToast();
  const { status: authStatus, storageMode, user } = useAuth();
  const { dbRole } = useRole();

  const localRepo = useMemo(() => new LocalRepository(), []);
  const supabaseRepo = useMemo(() => new SupabaseRepository(), []);

  const [initial] = useState(() => {
    const loaded = loadInventoryState();
    const session = loaded.recoveredFromCorruption
      ? resetSessionMetrics(loaded.state)
      : loadSessionMetrics(loaded.state);
    return { loaded, session };
  });

  const [state, dispatch] = useReducer(inventoryReducer, initial.loaded.state);
  const [session, setSession] = useState<DemoSessionMetrics>(initial.session);
  const [isCloudLoading, setIsCloudLoading] = useState(false);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const stateRef = useRef(state);
  const warnedRef = useRef(false);

  useEffect(() => {
    if (initial.loaded.warning && !warnedRef.current) {
      warnedRef.current = true;
      notify('error', initial.loaded.warning);
    }
  }, [initial.loaded.warning, notify]);

  // Saat autentikasi Supabase aktif, muat data langsung dari PostgreSQL dengan RLS pengguna tersebut.
  useEffect(() => {
    if (storageMode !== 'supabase' || authStatus !== 'authenticated' || !user) {
      setIsCloudLoading(false);
      return undefined;
    }

    let active = true;
    setIsCloudLoading(true);
    void supabaseRepo
      .loadState()
      .then((res) => {
        if (!active) return;
        stateRef.current = res.state;
        dispatch({ type: 'SET', state: res.state });
        setSession(loadSessionMetrics(res.state));
        if (res.warning) {
          notify('error', res.warning);
        }
      })
      .finally(() => {
        if (active) {
          setIsCloudLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [storageMode, authStatus, user, supabaseRepo, notify]);

  // Auto-save cache lokal saat di Mode Sandbox Lokal
  useEffect(() => {
    if (storageMode !== 'local') {
      return;
    }
    const result = saveInventoryState(state);
    if (!result.ok && result.error) {
      notify('error', result.error);
    }
  }, [state, storageMode, notify]);

  useEffect(() => {
    saveSessionMetrics(session);
  }, [session]);

  const run = useCallback(
    <T,>(action: (current: InventoryState) => EngineResult<T>): EngineResult<T> => {
      const prevState = stateRef.current;
      const result = action(prevState);
      if (!result.ok) {
        return result;
      }

      const kind = detectMutationKind(prevState, result.nextState);
      if (kind) {
        const guard = canPerformRepositoryMutation(dbRole, kind);
        if (!guard.allowed) {
          return {
            ok: false,
            errors: [
              {
                field: 'role',
                code: 'FORBIDDEN_ROLE',
                message: guard.reason ?? 'Peran Anda tidak diizinkan menjalankan aksi ini.',
              },
            ],
          };
        }
      }

      stateRef.current = result.nextState;
      dispatch({ type: 'SET', state: result.nextState });

      if (storageMode === 'supabase') {
        setIsCloudSyncing(true);
        void supabaseRepo
          .syncDelta(prevState, result.nextState, dbRole)
          .then((syncRes) => {
            if (!syncRes.ok) {
              // Kembalikan state lokal apabila ditolak oleh PostgreSQL RLS / RPC di server
              stateRef.current = prevState;
              dispatch({ type: 'SET', state: prevState });
              notify('error', syncRes.error ?? 'Sinkronisasi ke Supabase ditolak oleh kebijakan RLS.');
            }
          })
          .finally(() => setIsCloudSyncing(false));
      }

      return result;
    },
    [dbRole, storageMode, supabaseRepo, notify],
  );

  const replaceState = useCallback(
    (nextState: InventoryState) => {
      const guard = canPerformRepositoryMutation(dbRole, 'BACKUP_RESTORE');
      if (!guard.allowed) {
        notify('error', guard.reason ?? 'Impor backup hanya diizinkan untuk Pemilik.');
        return;
      }
      stateRef.current = nextState;
      dispatch({ type: 'SET', state: nextState });
      const nextSession = resetSessionMetrics(nextState);
      setSession(nextSession);

      if (storageMode === 'supabase') {
        setIsCloudSyncing(true);
        void supabaseRepo.saveState(nextState, dbRole).finally(() => setIsCloudSyncing(false));
      }
    },
    [dbRole, storageMode, supabaseRepo, notify],
  );

  const recordOversellingBlocked = useCallback(() => {
    setSession((current) => ({
      ...current,
      oversellingBlockedCount: current.oversellingBlockedCount + 1,
    }));
  }, []);

  const resetDemo = useCallback(() => {
    const guard = canPerformRepositoryMutation(dbRole, 'RESET_DEMO');
    if (!guard.allowed) {
      notify('error', guard.reason ?? 'Reset demo hanya diizinkan untuk Pemilik.');
      return;
    }

    if (storageMode === 'supabase') {
      setIsCloudSyncing(true);
      void supabaseRepo
        .resetDemo(undefined, dbRole)
        .then((fresh) => {
          stateRef.current = fresh;
          dispatch({ type: 'SET', state: fresh });
          setSession(resetSessionMetrics(fresh));
        })
        .finally(() => setIsCloudSyncing(false));
      return;
    }

    void localRepo.resetDemo(undefined, dbRole).then((fresh) => {
      stateRef.current = fresh;
      dispatch({ type: 'SET', state: fresh });
      setSession(resetSessionMetrics(fresh));
    });
  }, [dbRole, storageMode, supabaseRepo, localRepo, notify]);

  const metrics = useMemo(() => computeMetrics(state), [state]);
  const productById = useMemo(() => new Map(state.products.map((p) => [p.id, p])), [state.products]);
  const supplierById = useMemo(() => new Map(state.suppliers.map((s) => [s.id, s])), [state.suppliers]);

  const api = useMemo<InventoryApi>(
    () => ({
      state,
      metrics,
      session,
      storageMode,
      isCloudLoading,
      isCloudSyncing,
      productById,
      supplierById,
      run,
      replaceState,
      recordOversellingBlocked,
      resetDemo,
    }),
    [
      state,
      metrics,
      session,
      storageMode,
      isCloudLoading,
      isCloudSyncing,
      productById,
      supplierById,
      run,
      replaceState,
      recordOversellingBlocked,
      resetDemo,
    ],
  );

  return <InventoryContext value={api}>{children}</InventoryContext>;
}
