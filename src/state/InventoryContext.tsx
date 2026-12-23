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
  resetDemoState,
  resetSessionMetrics,
  saveInventoryState,
  saveSessionMetrics,
  type DemoSessionMetrics,
} from '../utils/storage.ts';
import { useToast } from '../components/ui/Toast.tsx';

type InventoryAction = { type: 'SET'; state: InventoryState };

function inventoryReducer(_current: InventoryState, action: InventoryAction): InventoryState {
  return action.state;
}

interface InventoryApi {
  state: InventoryState;
  metrics: DashboardMetrics;
  session: DemoSessionMetrics;
  productById: ReadonlyMap<string, Product>;
  supplierById: ReadonlyMap<string, Supplier>;
  /** Satu-satunya jalur mutasi: menjalankan fungsi atomik inventoryEngine lalu menyimpan hasilnya. */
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
  const [initial] = useState(() => {
    const loaded = loadInventoryState();
    const session = loaded.recoveredFromCorruption
      ? resetSessionMetrics(loaded.state)
      : loadSessionMetrics(loaded.state);
    return { loaded, session };
  });
  const [state, dispatch] = useReducer(inventoryReducer, initial.loaded.state);
  const [session, setSession] = useState<DemoSessionMetrics>(initial.session);
  const stateRef = useRef(state);
  const warnedRef = useRef(false);

  useEffect(() => {
    if (initial.loaded.warning && !warnedRef.current) {
      warnedRef.current = true;
      notify('error', initial.loaded.warning);
    }
  }, [initial.loaded.warning, notify]);

  // Auto-save: sinkronisasi state React ke sistem eksternal (localStorage).
  useEffect(() => {
    const result = saveInventoryState(state);
    if (!result.ok && result.error) {
      notify('error', result.error);
    }
  }, [state, notify]);

  useEffect(() => {
    saveSessionMetrics(session);
  }, [session]);

  const run = useCallback(
    <T,>(action: (current: InventoryState) => EngineResult<T>): EngineResult<T> => {
      const result = action(stateRef.current);
      if (result.ok) {
        stateRef.current = result.nextState;
        dispatch({ type: 'SET', state: result.nextState });
      }
      return result;
    },
    [],
  );

  const replaceState = useCallback((nextState: InventoryState) => {
    stateRef.current = nextState;
    dispatch({ type: 'SET', state: nextState });
    const nextSession = resetSessionMetrics(nextState);
    setSession(nextSession);
  }, []);

  const recordOversellingBlocked = useCallback(() => {
    setSession((current) => ({
      ...current,
      oversellingBlockedCount: current.oversellingBlockedCount + 1,
    }));
  }, []);

  const resetDemo = useCallback(() => {
    const fresh = resetDemoState();
    stateRef.current = fresh;
    dispatch({ type: 'SET', state: fresh });
    setSession(resetSessionMetrics(fresh));
  }, []);

  const metrics = useMemo(() => computeMetrics(state), [state]);
  const productById = useMemo(() => new Map(state.products.map((p) => [p.id, p])), [state.products]);
  const supplierById = useMemo(() => new Map(state.suppliers.map((s) => [s.id, s])), [state.suppliers]);

  const api = useMemo<InventoryApi>(
    () => ({
      state,
      metrics,
      session,
      productById,
      supplierById,
      run,
      replaceState,
      recordOversellingBlocked,
      resetDemo,
    }),
    [state, metrics, session, productById, supplierById, run, replaceState, recordOversellingBlocked, resetDemo],
  );

  return <InventoryContext value={api}>{children}</InventoryContext>;
}
