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
import { toLocalIsoDate } from '../utils/format.ts';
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

export function syncReferenceDate(
  current: InventoryState,
  today: string = toLocalIsoDate(),
): InventoryState {
  return current.referenceDate === today ? current : { ...current, referenceDate: today };
}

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
  cloudLoadError: string | null;
  productById: ReadonlyMap<string, Product>;
  supplierById: ReadonlyMap<string, Supplier>;
  /** Satu-satunya jalur mutasi: menjalankan fungsi atomik inventoryEngine lalu menyinkronkan ke Repository aktif. */
  run: <T>(action: (current: InventoryState) => EngineResult<T>) => EngineResult<T>;
  /** Mengganti state dari hasil impor backup JSON yang sudah tervalidasi penuh. */
  replaceState: (nextState: InventoryState) => boolean;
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
  const { storageMode, user } = useAuth();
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
  const [cloudLoadError, setCloudLoadError] = useState<string | null>(null);
  const stateRef = useRef(state);
  const warnedRef = useRef(false);

  useEffect(() => {
    if (initial.loaded.warning && !warnedRef.current) {
      warnedRef.current = true;
      notify('error', initial.loaded.warning);
    }
  }, [initial.loaded.warning, notify]);

  // Saat mode Supabase aktif dengan pengguna terverifikasi, muat data langsung dari PostgreSQL.
  useEffect(() => {
    if (storageMode !== 'supabase' || !user) {
      setIsCloudLoading(false);
      setCloudLoadError(null);
      return undefined;
    }

    let active = true;
    setIsCloudLoading(true);
    setCloudLoadError(null);
    void supabaseRepo
      .loadState()
      .then((res) => {
        if (!active) return;
        if (res.loadError) {
          // Jangan menimpa state aktif dengan cache lokal kosong/bernilai Rp0 secara diam-diam
          setCloudLoadError(res.warning ?? 'Gagal memuat data Supabase.');
          notify('error', res.warning ?? 'Gagal memuat data Supabase.');
          return;
        }
        stateRef.current = res.state;
        dispatch({ type: 'SET', state: res.state });
        setSession(loadSessionMetrics(res.state));
        if (res.warning) {
          notify('error', res.warning);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        const msg = `Gagal memuat data Supabase: ${err instanceof Error ? err.message : String(err)}`;
        setCloudLoadError(msg);
        notify('error', msg);
      })
      .finally(() => {
        if (active) {
          setIsCloudLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [storageMode, user, supabaseRepo, notify]);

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

  // Sinkronkan referenceDate bila aplikasi dibiarkan terbuka melewati tengah malam atau kembali aktif.
  useEffect(() => {
    const checkDate = () => {
      const current = stateRef.current;
      const synced = syncReferenceDate(current);
      if (synced !== current) {
        stateRef.current = synced;
        dispatch({ type: 'SET', state: synced });
      }
    };
    checkDate();
    const timer = window.setInterval(checkDate, 60_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkDate();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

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
              // DEF-006: Kembalikan React state DAN cache localStorage apabila sinkronisasi ditolak.
              stateRef.current = prevState;
              dispatch({ type: 'SET', state: prevState });
              saveInventoryState(prevState);
              notify('error', syncRes.error ?? 'Sinkronisasi ke Supabase ditolak oleh kebijakan RLS.');
            }
          })
          .catch((err: unknown) => {
            stateRef.current = prevState;
            dispatch({ type: 'SET', state: prevState });
            saveInventoryState(prevState);
            notify(
              'error',
              `Sinkronisasi ke Supabase gagal: ${err instanceof Error ? err.message : String(err)}`,
            );
          })
          .finally(() => setIsCloudSyncing(false));
      }

      return result;
    },
    [dbRole, storageMode, supabaseRepo, notify],
  );

  const replaceState = useCallback(
    (nextState: InventoryState): boolean => {
      const guard = canPerformRepositoryMutation(dbRole, 'BACKUP_RESTORE');
      if (!guard.allowed) {
        notify('error', guard.reason ?? 'Impor backup hanya diizinkan untuk Pemilik.');
        return false;
      }

      if (storageMode === 'supabase') {
        // DEF-002: Jangan mengubah state atau localStorage bila restore massal ditolak di mode Cloud.
        notify(
          'error',
          'Impor/Restore Backup JSON massal tidak didukung di mode Cloud PostgreSQL karena ledger bersifat immutable dan seluruh entitas tidak boleh ditimpa parsial. Gunakan Mode Sandbox Lokal atau prosedur restore DBA.',
        );
        return false;
      }

      // Atomic restore: normalisasi referenceDate ke hari ini sebelum simpan, dispatch, dan reset sesi.
      const normalized = syncReferenceDate(nextState);
      const saved = saveInventoryState(normalized);
      if (!saved.ok) {
        notify('error', saved.error ?? 'Gagal menyimpan hasil restore ke penyimpanan lokal.');
        return false;
      }

      stateRef.current = normalized;
      dispatch({ type: 'SET', state: normalized });
      const nextSession = resetSessionMetrics(normalized);
      setSession(nextSession);
      return true;
    },
    [dbRole, storageMode, notify],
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
        .catch((err: unknown) => {
          notify(
            'error',
            err instanceof Error
              ? err.message
              : 'Reset data demo tidak tersedia pada mode Cloud PostgreSQL.',
          );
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
      cloudLoadError,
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
      cloudLoadError,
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
