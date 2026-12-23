import { useState } from 'react';
import { ShoppingCart, Sparkles } from 'lucide-react';
import { useNav } from '../../state/NavContext.tsx';
import type { FefoPromoSuggestion } from '../../utils/phase3Helpers.ts';
import { formatDateID, formatDualUnit, formatInteger, formatRupiah } from '../../utils/format.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Modal } from '../ui/Modal.tsx';
import { useToast } from '../ui/Toast.tsx';

interface MarginRescueModalProps {
  suggestion: FefoPromoSuggestion | null;
  onClose: () => void;
}

/**
 * Smart FEFO Clearance & Margin Rescue Simulator:
 * Membandingkan kerugian 100% jika batch expired vs nilai kas/margin yang diselamatkan lewat diskon clearance.
 */
export function MarginRescueModal({ suggestion, onClose }: MarginRescueModalProps) {
  const { navigate } = useNav();
  const { notify } = useToast();
  const [discountPct, setDiscountPct] = useState(() =>
    suggestion?.tier === 'URGENT_CLEARANCE' ? 30 : suggestion?.tier === 'WHOLESALE_BUNDLE' ? 15 : 10,
  );

  if (!suggestion) {
    return null;
  }

  const { batch, product, daysLeft, atRiskValue } = suggestion;
  const qty = batch.remainingBaseQty;
  const normalUnitPrice = product.retailPrice;
  const promoUnitPrice = Math.round((normalUnitPrice * (100 - discountPct)) / 100);
  const projectedRevenue = promoUnitPrice * qty;
  const projectedProfit = projectedRevenue - atRiskValue;
  const lossIfExpired = atRiskValue;
  const rescuedCash = projectedRevenue;

  function handleApplyToCashier() {
    onClose();
    navigate('kasir', {
      cashierTab: 'jual',
      cashierQuery: product.sku,
      cashierPromo: {
        productId: product.id,
        discountPct,
        batchCode: batch.batchCode,
      },
    });
    notify(
      'success',
      `Promo clearance ${discountPct}% untuk ${product.name} (${batch.batchCode}) diterapkan ke Kasir.`,
    );
  }

  return (
    <Modal
      open={true}
      onClose={onClose}
      size="lg"
      title="Simulasi Penyelamatan Margin FEFO"
      description="Bandingkan potensi kerugian jika batch kedaluwarsa versus nilai kas yang diselamatkan dengan diskon clearance."
      footer={
        <>
          <Button onClick={onClose}>Batal</Button>
          <Button variant="primary" onClick={handleApplyToCashier}>
            <ShoppingCart aria-hidden="true" className="size-4" />
            Terapkan Harga Promo Batch Ini
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.04] p-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-white">{product.name}</p>
              <p className="text-xs text-slate-400">
                Batch <strong className="text-slate-200">{batch.batchCode}</strong> · exp{' '}
                {formatDateID(batch.expiryDate)} · sisa {formatDualUnit(qty, product)}
              </p>
            </div>
            <Badge tone={suggestion.tone}>{formatInteger(daysLeft)} hari lagi</Badge>
          </div>
        </div>

        <div className="rounded-xl border border-indigo-400/25 bg-indigo-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="clearance-slider" className="flex items-center gap-1.5 text-sm font-semibold text-white">
              <Sparkles aria-hidden="true" className="size-4 text-cyan-300" />
              Diskon Clearance Simulasi
            </label>
            <span className="rounded-lg bg-indigo-500/25 px-2.5 py-0.5 text-sm font-bold text-indigo-100 tabular-nums">
              {discountPct}%
            </span>
          </div>
          <input
            id="clearance-slider"
            type="range"
            min={5}
            max={40}
            step={5}
            value={discountPct}
            onChange={(event) => setDiscountPct(Number(event.target.value))}
            className="mt-3 h-2 w-full cursor-pointer accent-indigo-500"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
            <span>
              Harga normal {formatRupiah(normalUnitPrice)} → Promo{' '}
              <strong className="text-cyan-200">{formatRupiah(promoUnitPrice)}</strong> / {product.baseUnit}
            </span>
            <div className="flex gap-1.5">
              {[10, 20, 30, 40].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDiscountPct(preset)}
                  className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                    discountPct === preset
                      ? 'bg-indigo-500 text-white'
                      : 'bg-white/[0.08] text-slate-300 hover:bg-white/[0.15]'
                  }`}
                >
                  {preset}%
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/12 p-3.5">
            <p className="text-xs font-medium text-rose-200">Kerugian Jika Dibiarkan Expired</p>
            <p className="mt-1 text-xl font-bold text-rose-100 tabular-nums">-{formatRupiah(lossIfExpired)}</p>
            <p className="mt-1 text-xs text-rose-200/80">100% HPP batch ({formatRupiah(batch.unitCost)} × {qty}) hangus.</p>
          </div>

          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/12 p-3.5">
            <p className="text-xs font-medium text-emerald-200">Potensi Nilai Terselamatkan</p>
            <p className="mt-1 text-xl font-bold text-emerald-100 tabular-nums">{formatRupiah(rescuedCash)}</p>
            <p className="mt-1 text-xs text-emerald-200/90">
              {projectedProfit >= 0
                ? `Masih menyisakan laba bersih +${formatRupiah(projectedProfit)} di atas HPP.`
                : `Menutup ${Math.round((rescuedCash / lossIfExpired) * 100)}% modal HPP (selisih ${formatRupiah(projectedProfit)}).`}
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
}
