import { Lock, Trash2, TriangleAlert } from 'lucide-react';
import { useRole } from '../../state/RoleContext.tsx';
import type { FefoPreviewLine, FefoPreviewResult } from '../../utils/inventoryEngine.ts';
import { getUnitFactor } from '../../utils/inventoryEngine.ts';
import type { PaymentMethod, PriceTier, Product } from '../../types/inventory.ts';
import { formatDateID, formatInteger, formatRupiah } from '../../utils/format.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { IntegerField, SelectField, TextField } from '../ui/Fields.tsx';
import { Kbd } from '../ui/Kbd.tsx';
import type { CartApi, CartIssues, CartUiLine } from './useCart.ts';

interface CartLineItemProps {
  line: CartUiLine;
  product: Product;
  availableStock: number;
  canViewCogs: boolean;
  messages: readonly string[];
  preview: FefoPreviewLine | undefined;
  onChange: CartApi['updateLine'];
  onClearPromo: CartApi['clearLinePromo'];
  onRemove: CartApi['removeLine'];
}

function CartLineItem({
  line,
  product,
  availableStock,
  canViewCogs,
  messages,
  preview,
  onChange,
  onClearPromo,
  onRemove,
}: CartLineItemProps) {
  const errId = `${line.lineId}-err`;
  const unitOptions = [product.baseUnit, ...product.secondaryUnits.map((unit) => unit.unitName)];
  const error = messages.length > 0 ? messages.join(' ') : undefined;
  const hasStockError = messages.some((m) => m.includes('melebihi stok layak jual'));
  const factor = getUnitFactor(product, line.unitName) ?? 1;
  const maxUnitsInSelected = Math.floor(availableStock / factor);
  const isNegativeMargin =
    canViewCogs && preview ? preview.lineRevenue - preview.lineDiscount < preview.lineCogs : false;

  return (
    <li className="animate-dialog-in flex flex-col gap-2 rounded-xl border border-border bg-[#FAFAFE] p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-ink">{product.name}</p>
          <p className="text-xs text-[#5B5B73]">{product.sku}</p>
        </div>
        {line.promoDiscountPct ? (
          <Badge tone="brand">
            Promo -{line.promoDiscountPct}%{line.promoBatchCode ? ` · ${line.promoBatchCode}` : ''}
          </Badge>
        ) : null}
      </div>
      <div className="grid grid-cols-[5.25rem_1fr_1fr] items-start gap-2">
        <IntegerField
          label="Jumlah"
          value={line.qty}
          error={error}
          errorId={errId}
          hideError
          onValueChange={(next) => onChange(line.lineId, { qty: next })}
        />
        <SelectField
          label="Satuan"
          value={line.unitName}
          onChange={(event) => onChange(line.lineId, { unitName: event.target.value })}
        >
          {unitOptions.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Harga"
          value={line.priceTier}
          onChange={(event) => onChange(line.lineId, { priceTier: event.target.value as PriceTier })}
        >
          <option value="RETAIL">Eceran</option>
          <option value="WHOLESALE">Grosir</option>
        </SelectField>
      </div>
      <div id={errId} aria-live="polite">
        {error ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-danger-ink">{error}</p>
            {hasStockError && availableStock > 0 ? (
              <Button
                compact
                onClick={() => {
                  if (maxUnitsInSelected > 0) {
                    onChange(line.lineId, { qty: String(maxUnitsInSelected) });
                  } else {
                    onChange(line.lineId, { unitName: product.baseUnit, qty: String(availableStock) });
                  }
                }}
              >
                Set ke Maksimal (
                {maxUnitsInSelected > 0
                  ? `${formatInteger(maxUnitsInSelected)} ${line.unitName}`
                  : `${formatInteger(availableStock)} ${product.baseUnit}`}
                )
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {isNegativeMargin ? (
        <p className="flex items-center gap-1.5 rounded-lg border border-[#FED7AA] bg-accent-soft px-2.5 py-1.5 text-xs font-medium text-[#B54708]">
          <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0 text-accent" />
          Peringatan margin negatif: harga jual bersih lebih rendah dari HPP batch.
        </p>
      ) : null}
      {preview ? (
        <div className="rounded-xl border border-[#DDD6FE] bg-[#F8F5FF] p-2.5 text-xs text-[#5B5B73]">
          <p className="mb-1 flex flex-wrap items-center justify-between gap-2 font-bold text-sidebar">
            <span className="inline-flex flex-wrap items-center gap-1.5">
              Alokasi FEFO · {formatInteger(preview.baseQty)} {product.baseUnit}
              {preview.allocations.length > 1 ? <Badge tone="brand">Split-batch</Badge> : null}
            </span>
            {canViewCogs && preview.lineRevenue - preview.lineDiscount > 0 ? (
              <span className={`tabular-nums text-[11px] font-bold ${isNegativeMargin ? 'text-[#B54708]' : 'text-mint-ink'}`}>
                Margin {(((preview.lineRevenue - preview.lineDiscount - preview.lineCogs) / (preview.lineRevenue - preview.lineDiscount)) * 100).toFixed(1).replace('.', ',')}%
              </span>
            ) : null}
          </p>
          <ul className="flex flex-col gap-0.5">
            {preview.allocations.map((allocation, idx) => (
              <li key={allocation.batchId}>
                <span className="mr-1 font-bold text-sidebar">#{idx + 1}</span>
                <strong className="text-ink">{allocation.batchCode}</strong> · exp{' '}
                {formatDateID(allocation.expiryDate)} ·{' '}
                <span className="font-semibold text-ink">
                  {formatInteger(allocation.allocatedBaseQty)} {product.baseUnit}
                </span>
                {canViewCogs ? ` × ${formatRupiah(allocation.unitCost)}` : ''}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-[#5B5B73]">
            Dipilih otomatis berdasarkan tanggal kedaluwarsa paling dekat.
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex flex-wrap items-baseline gap-2 tabular-nums">
          <p className="text-sm font-bold text-ink">
            {preview ? formatRupiah(preview.lineRevenue - preview.lineDiscount) : '—'}
          </p>
          {preview && preview.lineDiscount > 0 ? (
            <span className="text-xs text-[#5B5B73] line-through">
              {formatRupiah(preview.lineRevenue)}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          {line.promoDiscountPct ? (
            <Button
              compact
              variant="ghost"
              aria-label={`Hapus promo ${product.name}`}
              onClick={() => onClearPromo(line.lineId)}
            >
              Hapus promo
            </Button>
          ) : null}
          <Button compact variant="ghost" aria-label={`Hapus ${product.name} dari keranjang`} onClick={() => onRemove(line.lineId)}>
            <Trash2 aria-hidden="true" className="size-4" />
            Hapus
          </Button>
        </div>
      </div>
    </li>
  );
}

interface CartPanelProps {
  cartApi: CartApi;
  preview: FefoPreviewResult | null;
  issues: CartIssues;
  productById: ReadonlyMap<string, Product>;
  availableByProduct: ReadonlyMap<string, number>;
  customerError: string | undefined;
  onCheckout: () => void;
}

export function CartPanel({
  cartApi,
  preview,
  issues,
  productById,
  availableByProduct,
  customerError,
  onCheckout,
}: CartPanelProps) {
  const { permissions } = useRole();
  const { cart } = cartApi;
  const previewByLine = new Map<string, FefoPreviewLine>();
  if (preview?.ok) {
    for (const line of preview.lines) {
      previewByLine.set(line.lineId, line);
    }
  }
  const cashEntered =
    cart.cashReceived.trim() !== '' && /^\d+$/.test(cart.cashReceived) ? Number(cart.cashReceived) : null;
  const cashInsufficient =
    cart.paymentMethod === 'TUNAI' &&
    preview?.ok === true &&
    cashEntered !== null &&
    cashEntered < preview.totalRevenue;
  const changeAmount =
    cart.paymentMethod === 'TUNAI' && preview?.ok === true
      ? Math.max(0, (cashEntered ?? preview.totalRevenue) - preview.totalRevenue)
      : 0;

  return (
    <section aria-labelledby="cart-title" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2 border-b border-[#EFEFF6] pb-2.5">
        <h2 id="cart-title" className="flex items-center gap-2 text-base font-bold text-ink">
          Keranjang
          <Badge tone="brand">{cart.lines.length} baris</Badge>
        </h2>
      </div>

      {cart.lines.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D8D6E6] bg-[#FAFAFE] p-4 text-center text-sm text-[#5B5B73]">
          Belum ada barang di keranjang — pilih produk di sebelah kiri.
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {cart.lines.map((line) => {
            const product = productById.get(line.productId);
            return product ? (
              <CartLineItem
                key={line.lineId}
                line={line}
                product={product}
                availableStock={availableByProduct.get(product.id) ?? 0}
                canViewCogs={permissions.canViewCogs}
                messages={issues.byLine.get(line.lineId) ?? []}
                preview={previewByLine.get(line.lineId)}
                onChange={cartApi.updateLine}
                onClearPromo={cartApi.clearLinePromo}
                onRemove={cartApi.removeLine}
              />
            ) : null;
          })}
        </ul>
      )}

      {issues.global.length > 0 ? (
        <p role="alert" className="rounded-xl border border-[#FBCACA] bg-danger-soft p-3 text-sm font-medium text-danger-ink">
          {issues.global.join(' ')}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <TextField
          label="Nama pelanggan"
          required
          value={cart.customerName}
          error={customerError}
          onChange={(event) => cartApi.setCustomerName(event.target.value)}
        />
        <SelectField
          label="Pembayaran"
          value={cart.paymentMethod}
          onChange={(event) => cartApi.setPaymentMethod(event.target.value as PaymentMethod)}
        >
          <option value="TUNAI">Tunai</option>
          <option value="QRIS">QRIS</option>
          <option value="TRANSFER">Transfer</option>
        </SelectField>
      </div>
      <IntegerField
        label="Diskon transaksi (Rp)"
        value={cart.discount}
        hint="Opsional. Tidak boleh melebihi subtotal."
        onValueChange={cartApi.setDiscount}
      />

      {cart.paymentMethod === 'TUNAI' && preview?.ok ? (
        <div className="flex flex-col gap-2">
          <IntegerField
            label="Uang diterima (Rp)"
            value={cart.cashReceived}
            placeholder={String(preview.totalRevenue)}
            hint="Kosongkan untuk uang pas."
            error={
              cashInsufficient
                ? `Kurang ${formatRupiah(preview.totalRevenue - (cashEntered ?? 0))} dari total tagihan.`
                : undefined
            }
            onValueChange={cartApi.setCashReceived}
          />
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => cartApi.setCashReceived(String(preview.totalRevenue))}
              className="min-h-9 cursor-pointer rounded-lg border border-[#D8D6E6] bg-white px-3 text-xs font-semibold text-ink transition-colors hover:border-sidebar hover:bg-[#F4F3F9]"
            >
              Uang pas
            </button>
            <button
              type="button"
              onClick={() =>
                cartApi.setCashReceived(String(Math.ceil(preview.totalRevenue / 50_000) * 50_000))
              }
              className="min-h-9 cursor-pointer rounded-lg border border-[#D8D6E6] bg-white px-3 text-xs font-semibold text-ink transition-colors hover:border-sidebar hover:bg-[#F4F3F9]"
            >
              Bulatkan 50rb
            </button>
            <button
              type="button"
              onClick={() =>
                cartApi.setCashReceived(String(Math.ceil(preview.totalRevenue / 100_000) * 100_000))
              }
              className="min-h-9 cursor-pointer rounded-lg border border-[#D8D6E6] bg-white px-3 text-xs font-semibold text-ink transition-colors hover:border-sidebar hover:bg-[#F4F3F9]"
            >
              Bulatkan 100rb
            </button>
          </div>
        </div>
      ) : null}

      <dl className="flex flex-col gap-1.5 border-t border-[#EFEFF6] pt-3 text-sm tabular-nums">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-[#5B5B73]">Subtotal</dt>
          <dd className="shrink-0 text-right font-medium text-ink">
            {preview?.ok ? formatRupiah(preview.subtotalRevenue) : '—'}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-[#5B5B73]">Diskon</dt>
          <dd className="shrink-0 text-right font-medium text-ink">
            {preview?.ok ? `-${formatRupiah(preview.totalDiscount)}` : '—'}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 border-t border-[#EFEFF6] pt-2 text-base font-extrabold text-ink">
          <dt>Total</dt>
          <dd className="shrink-0 text-right">{preview?.ok ? formatRupiah(preview.totalRevenue) : '—'}</dd>
        </div>
        {cart.paymentMethod === 'TUNAI' && preview?.ok ? (
          <div className="flex items-baseline justify-between gap-3 text-xs font-bold text-mint-ink">
            <dt>Kembalian</dt>
            <dd className="shrink-0 text-right">{formatRupiah(changeAmount)}</dd>
          </div>
        ) : null}
        {permissions.canViewCogs ? (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs text-[#5B5B73]">
              <dt>Perkiraan HPP (FEFO) · laba kotor</dt>
              <dd className={`text-right ${preview?.ok && preview.grossProfit < 0 ? 'font-bold text-[#B54708]' : 'font-semibold text-ink'}`}>
                {preview?.ok
                  ? `${formatRupiah(preview.totalCogs)} · ${formatRupiah(preview.grossProfit)}${
                      preview.totalRevenue > 0
                        ? ` (${((preview.grossProfit / preview.totalRevenue) * 100).toFixed(1).replace('.', ',')}%)`
                        : ''
                    }`
                  : '—'}
              </dd>
            </div>
            {preview?.ok && preview.grossProfit < 0 ? (
              <p className="mt-1 flex items-center gap-1.5 rounded-lg border border-[#FED7AA] bg-accent-soft px-2.5 py-1.5 text-xs font-medium text-[#B54708]">
                <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0 text-accent" />
                Peringatan margin negatif: total bersih lebih rendah dari HPP batch (clearance).
              </p>
            ) : null}
          </>
        ) : (
          <div className="flex items-center justify-between text-xs text-[#5B5B73]">
            <dt className="inline-flex items-center gap-1">
              <Lock aria-hidden="true" className="size-3" />
              Perkiraan HPP
            </dt>
            <dd>Terkunci · Khusus Pemilik</dd>
          </div>
        )}
      </dl>

      <Button variant="primary" onClick={onCheckout} disabled={cart.lines.length === 0}>
        Bayar &amp; buat nota
        <span className="hidden items-center gap-1 lg:inline-flex" aria-hidden="true">
          <Kbd tone="on-primary">Ctrl</Kbd>
          <Kbd tone="on-primary">↵</Kbd>
        </span>
      </Button>
      <p className="sr-only">Pintasan checkout: Ctrl+Enter.</p>
    </section>
  );
}
