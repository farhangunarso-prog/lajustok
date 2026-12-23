import { Suspense, lazy, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  Box,
  Coffee,
  Cookie,
  FlaskConical,
  Leaf,
  Milk,
  Package,
  ScanBarcode,
  Search,
  ShoppingCart,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { DEMO_SPLIT_BATCH_PRODUCT_ID } from '../../data/seedData.ts';
import { useMediaQuery } from '../../hooks/useMediaQuery.ts';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useNav } from '../../state/NavContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import type { Product } from '../../types/inventory.ts';
import type { CashierTab } from '../../types/ui.ts';
import { diffDaysIso, formatDualUnit, formatRupiah } from '../../utils/format.ts';
import { checkoutCart, isBatchSellable, previewFefoAllocation } from '../../utils/inventoryEngine.ts';
import { Badge } from '../ui/Badge.tsx';

const ReceiptModal = lazy(() =>
  import('../ReceiptModal.tsx').then((m) => ({ default: m.ReceiptModal })),
);
import { BottomSheet } from '../ui/Modal.tsx';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { TabPanel, Tabs } from '../ui/Tabs.tsx';
import { useToast } from '../ui/Toast.tsx';
import { CartPanel } from './CartPanel.tsx';
import { TransactionHistory } from './TransactionHistory.tsx';
import { NO_ISSUES, mapPreviewErrors, parseDiscount, toEngineLines } from './useCart.ts';
import type { CartApi } from './useCart.ts';

const TAB_PREFIX = 'cashier';
const TABS = [
  { id: 'jual', label: 'Penjualan' },
  { id: 'riwayat', label: 'Riwayat & Retur' },
] as const;

type QuickCategory = 'semua' | 'kopi' | 'teh' | 'bahan' | 'kemasan';

const QUICK_CATEGORIES: readonly { id: QuickCategory; label: string }[] = [
  { id: 'semua', label: 'Semua' },
  { id: 'kopi', label: 'Kopi' },
  { id: 'teh', label: 'Teh' },
  { id: 'bahan', label: 'Bahan' },
  { id: 'kemasan', label: 'Kemasan' },
];

function matchesQuickCategory(product: Product, cat: QuickCategory): boolean {
  if (cat === 'semua') {
    return true;
  }
  const sku = product.sku.toUpperCase();
  const category = product.category.toLowerCase();
  if (cat === 'kopi') {
    return sku.startsWith('KOP');
  }
  if (cat === 'teh') {
    return sku.startsWith('TEH');
  }
  if (cat === 'kemasan') {
    return sku.startsWith('KMS') || category.includes('kemasan');
  }
  return !sku.startsWith('KOP') && !sku.startsWith('TEH') && !sku.startsWith('KMS');
}

function getSkuIconVisual(sku: string): { icon: LucideIcon; boxClass: string } {
  const upper = sku.toUpperCase();
  if (upper.startsWith('KOP')) {
    return { icon: Coffee, boxClass: 'border-amber-400/25 bg-amber-500/14 text-amber-300' };
  }
  if (upper.startsWith('TEH')) {
    return { icon: Leaf, boxClass: 'border-emerald-400/25 bg-emerald-500/14 text-emerald-300' };
  }
  if (upper.startsWith('COK') || upper.startsWith('BTR')) {
    return { icon: Cookie, boxClass: 'border-violet-400/25 bg-violet-500/14 text-violet-300' };
  }
  if (upper.startsWith('KMS')) {
    return { icon: Package, boxClass: 'border-cyan-400/25 bg-cyan-500/14 text-cyan-300' };
  }
  if (upper.startsWith('SAU') || upper.startsWith('SYR')) {
    return { icon: FlaskConical, boxClass: 'border-orange-400/25 bg-orange-500/14 text-orange-300' };
  }
  if (upper.startsWith('SUS') || upper.startsWith('CRM')) {
    return { icon: Milk, boxClass: 'border-sky-400/25 bg-sky-500/14 text-sky-300' };
  }
  return { icon: Box, boxClass: 'border-indigo-400/25 bg-indigo-500/14 text-indigo-300' };
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

export function Cashier({ cart: cartApi }: { cart: CartApi }) {
  const { state, metrics, productById, run, recordOversellingBlocked } = useInventory();
  const { params } = useNav();
  const { permissions } = useRole();
  const { notify } = useToast();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const listId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const announceCount = useRef(0);
  const submittingRef = useRef(false);
  const promoAppliedRef = useRef(false);

  const [tab, setTab] = useState<CashierTab>(params.cashierTab ?? 'jual');
  const [query, setQuery] = useState(params.cashierQuery ?? '');
  const [quickCat, setQuickCat] = useState<QuickCategory>('semua');
  const deferredQuery = useDeferredValue(query);
  const [activeIndex, setActiveIndex] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const { cart } = cartApi;

  const { sellableBatchCount, nearestExpiryDaysByProduct } = useMemo(() => {
    const counts = new Map<string, number>();
    const nearest = new Map<string, number>();
    for (const batch of state.batches) {
      if (isBatchSellable(batch, state.referenceDate)) {
        counts.set(batch.productId, (counts.get(batch.productId) ?? 0) + 1);
        const days = diffDaysIso(state.referenceDate, batch.expiryDate);
        const prev = nearest.get(batch.productId);
        if (prev === undefined || days < prev) {
          nearest.set(batch.productId, days);
        }
      }
    }
    return { sellableBatchCount: counts, nearestExpiryDaysByProduct: nearest };
  }, [state.batches, state.referenceDate]);

  const results = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    return state.products
      .filter(
        (product) =>
          product.isActive &&
          matchesQuickCategory(product, quickCat) &&
          (needle === '' || `${product.sku} ${product.name} ${product.category}`.toLowerCase().includes(needle)),
      )
      .toSorted(
        (a, b) =>
          Number(b.id === DEMO_SPLIT_BATCH_PRODUCT_ID) - Number(a.id === DEMO_SPLIT_BATCH_PRODUCT_ID) ||
          a.name.localeCompare(b.name, 'id-ID'),
      );
  }, [state.products, deferredQuery, quickCat]);

  const active = results.length === 0 ? -1 : Math.min(activeIndex, results.length - 1);
  const activeProduct = active >= 0 ? results[active] : undefined;

  const engineLines = useMemo(() => toEngineLines(cart.lines), [cart.lines]);
  const discountValue = parseDiscount(cart.discount);
  const preview = useMemo(
    () => (cart.lines.length === 0 ? null : previewFefoAllocation(state, engineLines, discountValue)),
    [state, engineLines, discountValue, cart.lines.length],
  );
  const issues = useMemo(
    () => (preview && !preview.ok ? mapPreviewErrors(preview.errors, cart.lines) : NO_ISSUES),
    [preview, cart.lines],
  );
  const customerError = attempted && cart.customerName.trim() === '' ? 'Nama pelanggan wajib diisi.' : undefined;

  function announce(message: string) {
    announceCount.current += 1;
    setAnnouncement(`${message}${'\u200b'.repeat(announceCount.current % 2)}`);
  }

  function addToCart(product: Product) {
    const stock = metrics.byProduct.get(product.id)?.availableStock ?? 0;
    if (stock === 0) {
      recordOversellingBlocked();
      notify('error', `${product.name}: stok layak jual habis, tidak dapat ditambahkan.`);
      return;
    }
    cartApi.addProduct(product.id, product.baseUnit);
    announce(`${product.name} ditambahkan ke keranjang.`);
  }

  function requestCheckout() {
    setAttempted(true);
    if (cart.lines.length === 0) {
      notify('error', 'Keranjang masih kosong. Tambahkan produk terlebih dahulu.');
      return;
    }
    if (cart.customerName.trim() === '') {
      notify('error', 'Nama pelanggan wajib diisi.');
      return;
    }
    if (!preview || !preview.ok) {
      if (preview && !preview.ok && preview.errors.some((e) => e.code === 'INSUFFICIENT_STOCK')) {
        recordOversellingBlocked();
      }
      const first = preview && !preview.ok ? preview.errors[0]?.message : undefined;
      notify('error', `Checkout ditolak: ${first ?? 'keranjang belum valid.'}`);
      return;
    }
    if (cart.paymentMethod === 'TUNAI' && cart.cashReceived.trim() !== '') {
      const cashVal = /^\d+$/.test(cart.cashReceived) ? Number(cart.cashReceived) : Number.NaN;
      if (!Number.isSafeInteger(cashVal) || cashVal < preview.totalRevenue) {
        notify('error', 'Checkout ditolak: uang diterima kurang dari total tagihan.');
        return;
      }
    }
    setConfirmOpen(true);
  }

  const availableByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const [id, m] of metrics.byProduct.entries()) {
      map.set(id, m.availableStock);
    }
    return map;
  }, [metrics]);

  useEffect(() => {
    const promo = params.cashierPromo;
    if (!promo || promoAppliedRef.current) {
      return;
    }
    promoAppliedRef.current = true;
    const product = productById.get(promo.productId);
    if (!product) {
      return;
    }
    const stock = availableByProduct.get(product.id) ?? 0;
    if (stock <= 0) {
      return;
    }
    cartApi.addProduct(product.id, product.baseUnit);
    const promoDiscount = Math.round((product.retailPrice * promo.discountPct) / 100);
    cartApi.setDiscount(String(promoDiscount));
  }, [params.cashierPromo, productById, availableByProduct, cartApi]);

  function handleCheckout() {
    if (submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    const parsedCash =
      cart.paymentMethod === 'TUNAI' && cart.cashReceived.trim() !== '' && /^\d+$/.test(cart.cashReceived)
        ? Number(cart.cashReceived)
        : undefined;
    const result = run((current) =>
      checkoutCart(current, {
        lines: engineLines,
        customerName: cart.customerName,
        paymentMethod: cart.paymentMethod,
        transactionDiscount: discountValue,
        ...(parsedCash !== undefined ? { cashReceived: parsedCash } : {}),
        timestamp: new Date().toISOString(),
        actorRole: permissions.label,
        actorName: permissions.actorName,
      }),
    );
    submittingRef.current = false;
    setConfirmOpen(false);
    if (result.ok) {
      cartApi.clear();
      setSheetOpen(false);
      setAttempted(false);
      setReceiptId(result.record.id);
      notify('success', `${result.record.invoiceNumber} berhasil · ${formatRupiah(result.record.totalRevenue)}`);
    } else {
      notify('error', `Checkout ditolak: ${result.errors[0]?.message ?? 'data tidak valid.'}`);
    }
  }

  function closeReceipt() {
    setReceiptId(null);
    requestAnimationFrame(() => searchRef.current?.focus());
  }

  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length === 0) {
        return;
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next = Math.max(0, Math.min(results.length - 1, (active < 0 ? 0 : active) + delta));
      setActiveIndex(next);
      const target = results[next];
      if (target) {
        document.getElementById(`${listId}-${target.id}`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (event.key === 'Enter') {
      if (event.ctrlKey || event.metaKey) {
        return;
      }
      event.preventDefault();
      const trimmed = query.trim().toLowerCase();
      const exactSku =
        trimmed !== ''
          ? state.products.find((p) => p.isActive && p.sku.toLowerCase() === trimmed)
          : undefined;
      if (exactSku) {
        addToCart(exactSku);
        setQuery('');
        setActiveIndex(0);
        notify('info', `Scan barcode ${exactSku.sku}: ${exactSku.name} ditambahkan.`);
      } else if (activeProduct) {
        addToCart(activeProduct);
      }
    } else if (event.key === 'Escape' && query !== '') {
      event.preventDefault();
      setQuery('');
      setActiveIndex(0);
    }
  }

  // Pintasan keyboard Kasir tetap aktif penuh (F2, Ctrl/Cmd+K, /, Ctrl/Cmd+Enter).
  const latest = useRef({ requestCheckout, tab });
  useEffect(() => {
    latest.current = { requestCheckout, tab };
  });
  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (latest.current.tab !== 'jual' || document.querySelector('dialog[open]')) {
        return;
      }
      const modifier = event.ctrlKey || event.metaKey;
      if (event.key === 'F2' || (modifier && event.key.toLowerCase() === 'k')) {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (event.key === '/' && !modifier && !event.altKey && !isTypingTarget(event.target)) {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (modifier && event.key === 'Enter') {
        event.preventDefault();
        latest.current.requestCheckout();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const cartPanel = (
    <CartPanel
      cartApi={cartApi}
      preview={preview}
      issues={issues}
      productById={productById}
      availableByProduct={availableByProduct}
      customerError={customerError}
      onCheckout={requestCheckout}
    />
  );
  const total = preview?.ok ? formatRupiah(preview.totalRevenue) : preview ? 'Periksa keranjang' : 'Rp0';

  function handleSimulateScan() {
    const target =
      productById.get(DEMO_SPLIT_BATCH_PRODUCT_ID) ??
      results.find((p) => (availableByProduct.get(p.id) ?? 0) > 0);
    if (!target) {
      notify('error', 'Tidak ada produk aktif dengan stok tersedia untuk simulasi scan.');
      return;
    }
    addToCart(target);
    notify('info', `Simulasi scan barcode (${target.sku}): ${target.name} ditambahkan ke keranjang.`);
    searchRef.current?.focus();
  }

  return (
    <div className="flex flex-col gap-4">
      <Tabs
        tabs={TABS}
        value={tab}
        onChange={(id) => setTab(id === 'riwayat' ? 'riwayat' : 'jual')}
        label="Bagian kasir"
        idPrefix={TAB_PREFIX}
      />

      {tab === 'riwayat' ? (
        <TabPanel idPrefix={TAB_PREFIX} id="riwayat">
          <TransactionHistory onShowReceipt={setReceiptId} />
        </TabPanel>
      ) : (
        <TabPanel idPrefix={TAB_PREFIX} id="jual">
          {/* Penanda alur 1 baris + chip shortcut keyboard halus */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-2 text-xs text-slate-300">
            <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <li className="font-medium text-slate-100">1. Pilih Barang</li>
              <li aria-hidden="true" className="text-slate-500">→</li>
              <li className="font-medium text-slate-100">2. Cek Batch Otomatis (FEFO)</li>
              <li aria-hidden="true" className="text-slate-500">→</li>
              <li className="font-medium text-slate-100">3. Bayar &amp; Struk</li>
            </ol>
            <div className="hidden items-center gap-1.5 text-[11px] text-slate-400 sm:flex">
              <kbd className="rounded border border-white/15 bg-white/[0.05] px-1.5 py-0.5 font-mono text-slate-200">F2</kbd>
              <span>Cari</span>
              <kbd className="ml-1 rounded border border-white/15 bg-white/[0.05] px-1.5 py-0.5 font-mono text-slate-200">Enter</kbd>
              <span>Tambah</span>
              <kbd className="ml-1 rounded border border-white/15 bg-white/[0.05] px-1.5 py-0.5 font-mono text-slate-200">Esc</kbd>
              <span>Bersihkan</span>
            </div>
          </div>

          {/* Layout flex anti-terpotong pada 1280px–1440px: katalog fleksibel + panel keranjang sticky */}
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
            <section aria-labelledby="catalog-title" className="min-w-0 flex-1">
              <h2 id="catalog-title" className="sr-only">
                Katalog produk
              </h2>
              <div className="mb-3 flex flex-col gap-2.5">
                <label htmlFor={`${listId}-search`} className="text-sm font-medium text-slate-200">
                  Cari SKU atau nama produk
                </label>
                <div className="flex items-stretch gap-2">
                  <div className="relative flex-1">
                    <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id={`${listId}-search`}
                      ref={searchRef}
                      type="text"
                      role="combobox"
                      aria-expanded="true"
                      aria-controls={listId}
                      aria-autocomplete="list"
                      aria-activedescendant={activeProduct ? `${listId}-${activeProduct.id}` : undefined}
                      autoComplete="off"
                      value={query}
                      placeholder="Ketik / scan kode SKU atau nama produk…"
                      onChange={(event) => {
                        setQuery(event.target.value);
                        setActiveIndex(0);
                      }}
                      onKeyDown={onSearchKeyDown}
                      className="field-input pl-9"
                    />
                  </div>
                  <Button
                    compact
                    onClick={handleSimulateScan}
                    aria-label="Simulasi scan barcode SKU demo ke keranjang"
                    title="Simulasi scan barcode USB/Bluetooth (demo SKU split-batch)"
                  >
                    <ScanBarcode aria-hidden="true" className="size-4 text-cyan-300" />
                    <span className="hidden sm:inline">Simulasi Scan</span>
                  </Button>
                </div>

                {/* Pill filter kategori cepat */}
                <div role="group" aria-label="Filter kategori cepat" className="flex flex-wrap gap-1.5">
                  {QUICK_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      aria-pressed={quickCat === cat.id}
                      onClick={() => {
                        setQuickCat(cat.id);
                        setActiveIndex(0);
                      }}
                      className={`min-h-9 rounded-full border px-3.5 text-xs font-medium transition-all duration-150 ${
                        quickCat === cat.id
                          ? 'border-indigo-400/50 bg-indigo-500/28 text-white shadow-xs'
                          : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-indigo-400/35 hover:text-white'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <p role="status" className="sr-only">
                  {results.length} produk ditemukan.
                </p>
                <p role="status" className="sr-only">
                  {announcement}
                </p>
              </div>

              {results.length === 0 ? (
                <EmptyState
                  icon={Search}
                  title="Produk tidak ditemukan"
                  description="Periksa ejaan atau reset kategori untuk melihat seluruh katalog."
                  action={
                    <Button
                      onClick={() => {
                        setQuery('');
                        setQuickCat('semua');
                      }}
                    >
                      Bersihkan pencarian
                    </Button>
                  }
                />
              ) : (
                <ul id={listId} role="listbox" aria-label="Hasil pencarian produk" className="grid gap-2.5 sm:grid-cols-2">
                  {results.map((product, index) => {
                    const metric = metrics.byProduct.get(product.id);
                    const stock = metric?.availableStock ?? 0;
                    const selected = index === active;
                    const showcase =
                      product.id === DEMO_SPLIT_BATCH_PRODUCT_ID && (sellableBatchCount.get(product.id) ?? 0) >= 2;
                    const nearestExp = nearestExpiryDaysByProduct.get(product.id);
                    const visual = getSkuIconVisual(product.sku);
                    const Icon = visual.icon;

                    return (
                      <li
                        key={product.id}
                        id={`${listId}-${product.id}`}
                        role="option"
                        aria-selected={selected}
                        aria-disabled={stock === 0}
                        onClick={() => {
                          setActiveIndex(index);
                          addToCart(product);
                        }}
                        className={`spotlight-card min-h-11 cursor-pointer rounded-2xl p-3.5 transition-all duration-150 ${
                          selected
                            ? 'border-indigo-400/70 bg-indigo-500/14 shadow-[0_0_24px_-8px_rgb(99_102_241/0.6)] ring-1 ring-indigo-400/40'
                            : 'hover:-translate-y-0.5 hover:bg-[#1a1f35]'
                        } ${stock === 0 ? 'opacity-55' : ''}`}
                      >
                        <div className="flex items-start gap-3">
                          <div
                            aria-hidden="true"
                            className={`flex size-10 shrink-0 items-center justify-center rounded-xl border ${visual.boxClass}`}
                          >
                            <Icon className="size-5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-sm font-semibold leading-snug text-slate-100">{product.name}</p>
                              {stock === 0 ? (
                                <Badge tone="danger">Habis</Badge>
                              ) : metric?.isBelowReorderPoint ? (
                                <Badge tone="warning">Menipis</Badge>
                              ) : null}
                            </div>
                            <p className="mt-0.5 text-xs text-slate-400">
                              {product.sku} · stok {formatDualUnit(stock, product)}
                            </p>
                            <p className="mt-1 text-xs text-slate-300">
                              Eceran {formatRupiah(product.retailPrice)} · Grosir {formatRupiah(product.wholesalePrice)} /{' '}
                              {product.baseUnit}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              {nearestExp !== undefined && nearestExp <= 30 ? (
                                <Badge tone={nearestExp <= 10 ? 'danger' : 'warning'}>
                                  Exp terdekat: {nearestExp} hr
                                </Badge>
                              ) : null}
                              {showcase ? (
                                <Badge tone="brand">Demo split-batch FEFO: coba 1 Dus (12 Pcs)</Badge>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {isDesktop ? (
              <aside
                aria-label="Keranjang & pembayaran"
                className="sticky top-20 max-h-[calc(100dvh-6rem)] w-[350px] shrink-0 self-start overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#131726]/94 p-4 shadow-[0_16px_40px_-20px_rgb(0_0_0/0.75)] backdrop-blur-md xl:w-[380px]"
              >
                {cartPanel}
              </aside>
            ) : null}
          </div>

          {!isDesktop ? (
            <div className="no-print fixed inset-x-0 bottom-16 z-30 border-t border-white/[0.08] bg-[#0e121f]/95 p-3">
              <button
                type="button"
                onClick={() => setSheetOpen(true)}
                className="cta-shimmer flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-indigo-400/30 px-4 text-sm font-semibold text-white active:scale-[0.98]"
              >
                <span className="flex items-center gap-2">
                  <ShoppingCart aria-hidden="true" className="size-5" />
                  Keranjang ({cart.lines.length} baris)
                </span>
                <span>{total} · Lihat & bayar</span>
              </button>
            </div>
          ) : null}

          <BottomSheet
            open={sheetOpen && !isDesktop}
            onClose={() => setSheetOpen(false)}
            title="Keranjang & Pembayaran"
          >
            {cartPanel}
          </BottomSheet>
        </TabPanel>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Selesaikan transaksi?"
        message={
          preview?.ok ? (
            <>
              <p>
                Pelanggan <strong>{cart.customerName.trim()}</strong> · {cart.lines.length} baris · pembayaran{' '}
                {cart.paymentMethod === 'TUNAI' ? 'tunai' : cart.paymentMethod === 'QRIS' ? 'QRIS' : 'transfer'}.
              </p>
              <p className="mt-2 text-base font-bold text-slate-100">Total {formatRupiah(preview.totalRevenue)}</p>
              <p className="mt-1">Stok akan dipotong otomatis dengan urutan FEFO dan dicatat di kartu stok.</p>
            </>
          ) : (
            'Keranjang belum valid.'
          )
        }
        confirmLabel="Selesaikan & buat nota"
        onConfirm={handleCheckout}
        onCancel={() => setConfirmOpen(false)}
      />
      {receiptId ? (
        <Suspense fallback={null}>
          <ReceiptModal transactionId={receiptId} onClose={closeReceipt} />
        </Suspense>
      ) : null}
    </div>
  );
}
