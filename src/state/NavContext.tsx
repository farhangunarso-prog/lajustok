import { createContext, useContext } from 'react';
import type { CashierTab, CatalogFilter, StockCardTab, ViewId } from '../types/ui.ts';

export interface PrefillPoParams {
  readonly supplierId: string;
  readonly productId: string;
  readonly unitName: string;
  readonly qty: number;
  readonly unitCostBase: number;
}

export interface CashierPromoParams {
  readonly productId: string;
  readonly discountPct: number;
  readonly batchCode: string;
}

export interface NavParams {
  catalogFilter?: CatalogFilter;
  cashierTab?: CashierTab;
  cashierQuery?: string;
  cashierPromo?: CashierPromoParams;
  stockCardTab?: StockCardTab;
  ledgerRefQuery?: string;
  prefillPo?: PrefillPoParams;
}

export interface NavApi {
  view: ViewId;
  params: NavParams;
  navigate: (view: ViewId, params?: NavParams) => void;
}

export const NavContext = createContext<NavApi | null>(null);

export function useNav(): NavApi {
  const ctx = useContext(NavContext);
  if (!ctx) {
    throw new Error('useNav harus dipakai di dalam NavContext.');
  }
  return ctx;
}
