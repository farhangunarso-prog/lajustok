import { useCallback, useRef, useState } from 'react';
import type { CartLine, PaymentMethod, PriceTier, Product, ValidationError } from '../../types/inventory.ts';
import { getUnitFactor } from '../../utils/inventoryEngine.ts';

export interface CartUiLine {
  lineId: string;
  productId: string;
  unitName: string;
  /** Disimpan sebagai teks agar field boleh dikosongkan sementara saat mengetik. */
  qty: string;
  priceTier: PriceTier;
  /** Persentase promo clearance per baris (DEF-011), terpisah dari diskon transaksi global. */
  promoDiscountPct?: number;
  promoBatchCode?: string;
}

export interface CartState {
  lines: CartUiLine[];
  customerName: string;
  paymentMethod: PaymentMethod;
  discount: string;
  /** Kosong berarti uang pas (sama dengan total tagihan). */
  cashReceived: string;
}

const INITIAL_CART: CartState = {
  lines: [],
  customerName: 'Pelanggan Umum',
  paymentMethod: 'TUNAI',
  discount: '',
  cashReceived: '',
};

function parseQty(text: string): number {
  return /^\d+$/.test(text) ? Number(text) : Number.NaN;
}

export function useCart() {
  const [cart, setCart] = useState<CartState>(INITIAL_CART);
  const counter = useRef(0);

  const addProduct = useCallback((productId: string, baseUnit: string) => {
    counter.current += 1;
    const newLineId = `line-${counter.current}`;
    setCart((current) => {
      const existing = current.lines.find(
        (line) => line.productId === productId && line.unitName === baseUnit && line.priceTier === 'RETAIL',
      );
      if (existing) {
        const nextQty = String((Number.isNaN(parseQty(existing.qty)) ? 0 : parseQty(existing.qty)) + 1);
        return {
          ...current,
          lines: current.lines.map((line) => (line.lineId === existing.lineId ? { ...line, qty: nextQty } : line)),
        };
      }
      const line: CartUiLine = { lineId: newLineId, productId, unitName: baseUnit, qty: '1', priceTier: 'RETAIL' };
      return { ...current, lines: [...current.lines, line] };
    });
  }, []);

  const applyPromoProduct = useCallback(
    (productId: string, baseUnit: string, discountPct: number, batchCode?: string) => {
      const safePct = Math.max(0, Math.min(100, Math.round(discountPct)));
      counter.current += 1;
      const newLineId = `line-${counter.current}`;
      setCart((current) => {
        const existing = current.lines.find(
          (line) =>
            line.productId === productId &&
            line.unitName === baseUnit &&
            line.priceTier === 'RETAIL',
        );
        if (existing) {
          return {
            ...current,
            lines: current.lines.map((line) =>
              line.lineId === existing.lineId
                ? {
                    ...line,
                    promoDiscountPct: safePct,
                    ...(batchCode ? { promoBatchCode: batchCode } : {}),
                  }
                : line,
            ),
          };
        }
        const line: CartUiLine = {
          lineId: newLineId,
          productId,
          unitName: baseUnit,
          qty: '1',
          priceTier: 'RETAIL',
          promoDiscountPct: safePct,
          ...(batchCode ? { promoBatchCode: batchCode } : {}),
        };
        return { ...current, lines: [...current.lines, line] };
      });
    },
    [],
  );

  const clearLinePromo = useCallback((lineId: string) => {
    setCart((current) => ({
      ...current,
      lines: current.lines.map((line) => {
        if (line.lineId !== lineId) {
          return line;
        }
        const { promoDiscountPct: _pct, promoBatchCode: _batch, ...rest } = line;
        return rest;
      }),
    }));
  }, []);

  const updateLine = useCallback(
    (lineId: string, change: Partial<Pick<CartUiLine, 'unitName' | 'qty' | 'priceTier'>>) => {
      setCart((current) => ({
        ...current,
        lines: current.lines.map((line) => (line.lineId === lineId ? { ...line, ...change } : line)),
      }));
    },
    [],
  );

  const removeLine = useCallback((lineId: string) => {
    setCart((current) => ({ ...current, lines: current.lines.filter((line) => line.lineId !== lineId) }));
  }, []);

  const setCustomerName = useCallback((customerName: string) => {
    setCart((current) => ({ ...current, customerName }));
  }, []);
  const setPaymentMethod = useCallback((paymentMethod: PaymentMethod) => {
    setCart((current) => ({
      ...current,
      paymentMethod,
      cashReceived: paymentMethod === 'TUNAI' ? current.cashReceived : '',
    }));
  }, []);
  const setDiscount = useCallback((discount: string) => {
    setCart((current) => ({ ...current, discount }));
  }, []);
  const setCashReceived = useCallback((cashReceived: string) => {
    setCart((current) => ({ ...current, cashReceived }));
  }, []);
  const clear = useCallback(() => setCart(INITIAL_CART), []);

  return {
    cart,
    addProduct,
    applyPromoProduct,
    clearLinePromo,
    updateLine,
    removeLine,
    setCustomerName,
    setPaymentMethod,
    setDiscount,
    setCashReceived,
    clear,
  };
}

export type CartApi = ReturnType<typeof useCart>;

export function computeLinePromoDiscount(
  line: CartUiLine,
  product: Product | undefined,
): number {
  if (!line.promoDiscountPct || line.promoDiscountPct <= 0 || !product) {
    return 0;
  }
  const qty = parseQty(line.qty);
  if (!Number.isInteger(qty) || qty <= 0) {
    return 0;
  }
  const factor = getUnitFactor(product, line.unitName);
  if (factor === undefined || factor <= 0) {
    return 0;
  }
  const unitPriceBase =
    line.priceTier === 'WHOLESALE' ? product.wholesalePrice : product.retailPrice;
  const lineRevenue = qty * factor * unitPriceBase;
  const clampedPct = Math.max(0, Math.min(100, line.promoDiscountPct));
  return Math.min(lineRevenue, Math.round((lineRevenue * clampedPct) / 100));
}

export function toEngineLines(
  lines: readonly CartUiLine[],
  productById?: ReadonlyMap<string, Product>,
): CartLine[] {
  return lines.map((line) => {
    const discountAmount = computeLinePromoDiscount(line, productById?.get(line.productId));
    return {
      lineId: line.lineId,
      productId: line.productId,
      unitName: line.unitName,
      qty: parseQty(line.qty),
      priceTier: line.priceTier,
      ...(discountAmount > 0 ? { discountAmount } : {}),
    };
  });
}

export function parseDiscount(text: string): number {
  return text === '' ? 0 : parseQty(text);
}

export interface CartIssues {
  byLine: ReadonlyMap<string, readonly string[]>;
  global: readonly string[];
}

export const NO_ISSUES: CartIssues = { byLine: new Map(), global: [] };

/** Memetakan error pratinjau engine ke baris keranjang terkait (termasuk error stok akumulatif per SKU). */
export function mapPreviewErrors(errors: readonly ValidationError[], lines: readonly CartUiLine[]): CartIssues {
  const byLine = new Map<string, string[]>();
  const global: string[] = [];
  const push = (lineId: string, message: string) => {
    const list = byLine.get(lineId) ?? [];
    if (!list.includes(message)) {
      list.push(message);
    }
    byLine.set(lineId, list);
  };
  for (const error of errors) {
    const lineMatch = /^lines\[(\d+)\]/.exec(error.field);
    if (lineMatch) {
      const line = lines[Number(lineMatch[1])];
      if (line) {
        push(line.lineId, error.message);
      }
    } else if (error.field.startsWith('stock.')) {
      const productId = error.field.slice('stock.'.length);
      for (const line of lines) {
        if (line.productId === productId) {
          push(line.lineId, error.message);
        }
      }
    } else if (error.code !== 'EMPTY_CART') {
      global.push(error.message);
    }
  }
  return { byLine, global };
}
