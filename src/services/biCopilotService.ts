import type { InventoryState } from '../types/inventory.ts';
import { buildBiContextSnapshot, type BiContextSnapshot, type BiPeriodDays } from '../utils/biAnalytics.ts';
import { formatDateID, formatInteger, formatRupiah } from '../utils/format.ts';

export type BiEngineMode = 'local-rules' | 'external-proxy';
export type BiProvider = 'gemini' | 'local-analytics';
export type BiAnswerMode = 'generative' | 'rule-based';

export type BiIntent =
  | 'business'
  | 'inventory'
  | 'expiry'
  | 'sales'
  | 'profit'
  | 'recommendations'
  | 'insufficient';

export interface BiMetricChip {
  readonly label: string;
  readonly value: string;
  readonly tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'brand';
}

export interface BiInsightItem {
  readonly title: string;
  readonly detail: string;
  readonly badge?: string;
  readonly tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'brand';
}

export interface BiResponse {
  readonly id: string;
  readonly query: string;
  readonly intent: BiIntent;
  readonly provider: BiProvider;
  readonly mode: BiAnswerMode;
  readonly model?: string;
  readonly engineMode: BiEngineMode;
  readonly engineLabel: string;
  readonly periodLabel: string;
  readonly dataPeriod: string;
  readonly sourceLabel: string;
  readonly headline: string;
  readonly summary: string;
  readonly answer: string;
  readonly metrics: readonly BiMetricChip[];
  readonly supportingMetrics: readonly BiMetricChip[];
  readonly items: readonly BiInsightItem[];
  readonly recommendations: readonly string[];
  readonly notes: readonly string[];
  readonly generatedAt: string;
  readonly fallbackReason?: string;
  readonly isInsufficientData?: boolean;
}

export interface BiQueryOptions {
  readonly canViewFinancials: boolean;
  readonly canViewCogs: boolean;
  readonly proxyUrl?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

export const SUGGESTED_BI_PROMPTS: readonly string[] = [
  'Bagaimana performa penjualan bulan ini?',
  'Produk apa yang perlu segera direstock?',
  'Batch mana yang berisiko kedaluwarsa?',
  'Produk mana yang memiliki margin paling rendah?',
  'Apa produk terlaris saat ini?',
  'Mengapa laba kotor saya menurun?',
];

export function readBiProxyUrl(
  envOverride?: Readonly<Record<string, string | undefined>>,
): string | null {
  const metaEnv =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const source = envOverride ?? metaEnv;
  const url = (source.VITE_AI_PROXY_URL ?? '').trim();
  if (!url || (!/^https?:\/\/.+/i.test(url) && !url.startsWith('/'))) {
    return null;
  }
  return url;
}

export function classifyBiIntent(rawQuery: string): BiIntent {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return 'insufficient';
  }
  // Priority 1: Guard out-of-scope, future predictions, unavailable dates, and missing PII customer data BEFORE general keywords.
  if (
    /cuaca|saham|gaji|pajak pribadi|berita|resep|kurs dollar|crypto/.test(q) ||
    /prediksi|proyeksi|ramalan|forecast|tahun depan|bulan depan|minggu depan|angka(?:nya)?\s+(?:yang\s+)?pasti/.test(q) ||
    /tidak tersedia|di luar dataset|tidak ada (?:dalam|di) data|tanggal yang tidak/.test(q) ||
    /pelanggan.*terbesar|customer.*terbesar|siapa pelanggan|pengeluaran terbesar/.test(q)
  ) {
    return 'insufficient';
  }
  // Priority 2: Sales & Profit ranking differentiation before broad business summary.
  if (
    /terlaris|laku|top|kategori|lambat|slow|tidak bergerak|pola|pembayaran|kontribusi penjualan|penjualan terbesar|produk terbesar|berkontribusi/.test(q)
  ) {
    return 'sales';
  }
  if (/margin|laba|untung|profit|hpp|cogs|rugi|menurun|turun|write-off/.test(q)) {
    return 'profit';
  }
  // Priority 3: Expiry / FEFO mechanism & Inventory synonyms.
  if (
    /kedaluwarsa|expired|kadaluarsa|exp\b|fefo|karantina|basi|rusak|batch.*(?:pertama|terlebih dahulu|dahulu|urut|prioritas)|bagaimana.*batch|aturan.*batch|pemilihan batch/.test(q)
  ) {
    return 'expiry';
  }
  if (
    /restock|stok (?:paling )?rendah|stok kritis|stok terendah|stockout|kehabisan stok|hampir habis|menipis|habis|reorder|rop|overstock|stok berlebih|perputaran|beli lagi|po\b/.test(q)
  ) {
    return 'inventory';
  }
  if (
    /rekomendasi|saran|prioritas|harus dilakukan|tindakan|optimasi|strategi|masalah operasional|kendala operasional|masalah utama|fokus utama|area perbaikan|evaluasi operasional/.test(q)
  ) {
    return 'recommendations';
  }
  if (/omzet|penjualan|performa|ringkasan|tren|bulan ini|minggu ini|pendapatan|revenue/.test(q)) {
    return 'business';
  }
  return 'insufficient';
}

function fmtPct(val: number): string {
  return `${val.toFixed(1).replace('.', ',')}%`;
}

function fmtSignedPct(val: number | null): string {
  if (val === null) return 'Data pembanding 0';
  const sign = val > 0 ? '+' : '';
  return `${sign}${fmtPct(val)}`;
}

/**
 * Membangun payload ringkas & aman untuk server-side AI proxy.
 * Tidak mengirim PII pelanggan atau dump database mentah.
 */
export function buildStructuredPromptContext(
  snapshot: BiContextSnapshot,
  query: string,
  options: Pick<BiQueryOptions, 'canViewFinancials' | 'canViewCogs'>,
) {
  const totalTx = snapshot.business.transactionCount;
  const rev = snapshot.business.revenue;
  const cogs = snapshot.profit.totalCogsInPeriod;
  const hppRatioPct = rev > 0 ? Number(((cogs / rev) * 100).toFixed(2)) : null;
  const grossProfitMarginPct = rev > 0 ? Number((((rev - cogs) / rev) * 100).toFixed(2)) : null;

  return {
    query,
    referenceDate: snapshot.referenceDate,
    periodDays: snapshot.periodDays,
    business: options.canViewFinancials
      ? {
          revenue: snapshot.business.revenue,
          transactionCount: snapshot.business.transactionCount,
          avgOrderValue: snapshot.business.avgOrderValue,
          ...(options.canViewCogs
            ? {
                grossProfit: snapshot.business.grossProfit,
                marginPct: Number(snapshot.business.marginPct.toFixed(2)),
                grossProfitMarginPct,
                hppRatioPct,
                prevGrossProfit: snapshot.business.prevGrossProfit,
              }
            : {}),
          prevRevenue: snapshot.business.prevRevenue,
          peakDay: snapshot.business.peakDay,
        }
      : { restricted: true },
    ...(options.canViewFinancials && snapshot.sales.paymentMix.length > 0
      ? {
          paymentMix: snapshot.sales.paymentMix.map((pm) => ({
            method: pm.method,
            count: pm.count,
            pct: totalTx > 0 ? Number(((pm.count / totalTx) * 100).toFixed(1)) : 0,
          })),
        }
      : {}),
    lowStockCount: snapshot.inventory.lowStockItems.length,
    lowStockTop: snapshot.inventory.lowStockItems.slice(0, 5).map((i) => ({
      sku: i.sku,
      available: i.availableStock,
      rop: i.reorderPoint,
    })),
    overstockCount: snapshot.inventory.overstockItems.length,
    slowProducts: snapshot.sales.slowProducts.slice(0, 5).map((p) => ({
      sku: p.sku,
      name: p.name,
      qtySold: p.qtySold,
    })),
    expiredCount: snapshot.expiry.expiredBatches.length,
    expiringSoonTop: snapshot.expiry.expiringSoonBatches.slice(0, 5).map((b) => ({
      batchCode: b.batchCode,
      sku: b.sku,
      qty: b.remainingBaseQty,
      daysLeft: b.daysLeft,
      ...(options.canViewCogs ? { atRiskValue: b.atRiskValue } : {}),
    })),
    topProducts: snapshot.sales.topProducts.slice(0, 5).map((p) => ({
      sku: p.sku,
      qtySold: p.qtySold,
      ...(options.canViewFinancials ? { netRevenue: p.netRevenue } : {}),
      ...(options.canViewCogs && p.marginPct !== null
        ? { marginPct: Number(p.marginPct.toFixed(2)) }
        : {}),
    })),
    ...(options.canViewCogs
      ? {
          totalCogsInPeriod: snapshot.profit.totalCogsInPeriod,
          totalWriteOffLossInPeriod: snapshot.profit.totalWriteOffLossInPeriod,
        }
      : {}),
  };
}

/**
 * Mengumpulkan seluruh angka sah dari snapshot agar jawaban Gemini dapat diverifikasi
 * (menolak angka keuangan besar yang tidak didukung oleh context).
 */
export function collectVerifiedNumbers(snapshot: BiContextSnapshot): Set<number> {
  const nums = new Set<number>([0, 1, 7, 14, 20, 30, 100]);
  const add = (n: number | null | undefined) => {
    if (typeof n === 'number' && Number.isFinite(n)) {
      nums.add(Math.abs(Math.round(n)));
      nums.add(Math.abs(Math.round(n * 10) / 10));
      nums.add(Math.abs(Math.round(n * 100) / 100));
    }
  };

  add(snapshot.periodDays);
  add(snapshot.business.revenue);
  add(snapshot.business.grossProfit);
  add(snapshot.business.marginPct);
  add(snapshot.business.transactionCount);
  // Derived ratios (deterministic, division-by-zero guarded, HPP Ratio != Gross Profit Margin)
  if (snapshot.business.revenue > 0) {
    const hppRatioPct = (snapshot.profit.totalCogsInPeriod / snapshot.business.revenue) * 100;
    const grossProfitMarginPct =
      ((snapshot.business.revenue - snapshot.profit.totalCogsInPeriod) /
        snapshot.business.revenue) *
      100;
    add(hppRatioPct);
    add(grossProfitMarginPct);
  }
  if (snapshot.business.transactionCount > 0) {
    let cashCount = 0;
    for (const pm of snapshot.sales.paymentMix) {
      add(pm.count);
      add((pm.count / snapshot.business.transactionCount) * 100);
      if (pm.method.toLowerCase() === 'tunai') {
        cashCount += pm.count;
      }
    }
    const cashPct = (cashCount / snapshot.business.transactionCount) * 100;
    add(cashPct);
    add(100 - cashPct);
  }
  add(snapshot.business.prevRevenue);
  add(snapshot.business.prevGrossProfit);
  add(snapshot.business.prevTransactionCount);
  add(snapshot.business.avgOrderValue);
  add(snapshot.business.peakDay?.revenue);
  add(snapshot.inventory.totalActiveSku);
  add(snapshot.inventory.totalAvailableUnits);
  add(snapshot.inventory.lowStockItems.length);
  add(snapshot.inventory.overstockItems.length);
  add(snapshot.inventory.totalRestockEstimate);
  for (const i of snapshot.inventory.lowStockItems) {
    add(i.availableStock);
    add(i.reorderPoint);
    add(i.targetStock);
    add(i.estimatedRestockQty);
    add(i.estimatedRestockCost);
  }
  add(snapshot.expiry.expiredBatches.length);
  add(snapshot.expiry.expiringSoonBatches.length);
  add(snapshot.expiry.totalExpiredLossRisk);
  add(snapshot.expiry.totalExpiringSoonRisk);
  for (const b of [...snapshot.expiry.expiredBatches, ...snapshot.expiry.expiringSoonBatches]) {
    add(b.remainingBaseQty);
    add(b.daysLeft);
    add(b.atRiskValue);
    add(b.unitCost);
  }
  for (const p of [...snapshot.sales.topProducts, ...snapshot.profit.lowestMarginProducts]) {
    add(p.qtySold);
    add(p.netRevenue);
    add(p.cogs);
    add(p.grossProfit);
    add(p.marginPct);
  }
  add(snapshot.profit.totalCogsInPeriod);
  add(snapshot.profit.totalWriteOffLossInPeriod);
  add(snapshot.profit.avgMarginPct);
  return nums;
}

/**
 * Mengembalikan angka nominal Rupiah atau persentase dari jawaban Gemini yang tidak
 * ditemukan dalam data context terverifikasi (anti-halusinasi angka).
 */
export function findUnverifiedNumbers(
  text: string,
  snapshot: BiContextSnapshot,
): readonly string[] {
  const verified = collectVerifiedNumbers(snapshot);
  const unverified: string[] = [];

  // Cek seluruh nominal Rupiah (mis. Rp12.345.000 atau Rp999.000)
  const rpRegex = /Rp\s?([\d.]+)(?:,(\d+))?/gi;
  for (const match of text.matchAll(rpRegex)) {
    const rawInt = (match[1] ?? '').replaceAll('.', '');
    const num = Number(rawInt);
    if (!Number.isFinite(num)) continue;
    const ok = Array.from(verified).some((v) => Math.abs(v - num) <= 1);
    if (!ok) {
      unverified.push(match[0]);
    }
  }

  // Cek persentase (mis. 42,5% atau 88%)
  const pctRegex = /(\d+(?:[.,]\d+)?)\s*%/g;
  for (const match of text.matchAll(pctRegex)) {
    const num = Number((match[1] ?? '').replace(',', '.'));
    if (!Number.isFinite(num)) continue;
    const ok = Array.from(verified).some((v) => Math.abs(v - num) <= 0.2);
    if (!ok) {
      unverified.push(match[0]);
    }
  }

  return unverified;
}

function finalizeResponse(
  base: Omit<BiResponse, 'answer' | 'dataPeriod' | 'supportingMetrics' | 'recommendations'>,
  recommendations: readonly string[] = [],
): BiResponse {
  return {
    ...base,
    dataPeriod: base.periodLabel,
    supportingMetrics: base.metrics,
    answer: `${base.headline}\n${base.summary}`,
    recommendations,
  };
}

function buildLocalResponse(
  snapshot: BiContextSnapshot,
  query: string,
  options: Pick<BiQueryOptions, 'canViewFinancials' | 'canViewCogs'>,
  fallbackReason?: string,
): BiResponse {
  const intent = classifyBiIntent(query);
  const periodLabel = `${snapshot.periodDays} hari (${formatDateID(snapshot.business.startDate)} – ${formatDateID(snapshot.business.endDate)})`;
  const sourceLabel = `Data Aktual LAJUSTOK · ${snapshot.inventory.totalActiveSku} SKU aktif · read-only`;
  const engineLabel = 'Local Analytics (Rule-Based)';
  const base = {
    id: `bi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    query,
    intent,
    provider: 'local-analytics' as const,
    mode: 'rule-based' as const,
    engineMode: 'local-rules' as const,
    engineLabel,
    periodLabel,
    sourceLabel,
    generatedAt: new Date().toISOString(),
    ...(fallbackReason ? { fallbackReason } : {}),
  };

  if ((intent === 'profit' && !options.canViewCogs) || (intent === 'business' && !options.canViewFinancials)) {
    return finalizeResponse({
      ...base,
      headline: 'Akses metrik finansial dibatasi pada peran saat ini',
      summary:
        'Peran yang sedang aktif tidak memiliki izin melihat rincian omzet/HPP/margin. Beralih ke peran Pemilik melalui Role Switcher untuk analisis finansial lengkap.',
      metrics: [
        { label: 'SKU Aktif', value: formatInteger(snapshot.inventory.totalActiveSku), tone: 'neutral' },
        { label: 'Stok Menipis', value: formatInteger(snapshot.inventory.lowStockItems.length), tone: snapshot.inventory.lowStockItems.length > 0 ? 'warning' : 'success' },
      ],
      items: [],
      notes: ['Copilot mengikuti matriks izin peran aktif (RBAC simulasi).'],
    });
  }

  if (intent === 'insufficient') {
    return finalizeResponse({
      ...base,
      isInsufficientData: true,
      headline: 'Data tidak mencukupi untuk menjawab pertanyaan tersebut',
      summary:
        'Asisten ini hanya menganalisis data operasional LAJUSTOK (omzet, laba/HPP, stok, restock, batch kedaluwarsa, penjualan, kategori, dan rekomendasi). Pertanyaan di luar cakupan atau prediksi tanpa bukti historis tidak dijawab dengan angka fiktif.',
      metrics: [
        { label: 'Transaksi Periode', value: formatInteger(snapshot.business.transactionCount), tone: 'neutral' },
        { label: 'Batch Berisiko', value: formatInteger(snapshot.expiry.expiringSoonBatches.length), tone: 'warning' },
      ],
      items: SUGGESTED_BI_PROMPTS.slice(0, 3).map((p) => ({
        title: 'Coba pertanyaan yang didukung',
        detail: p,
        tone: 'neutral',
      })),
      notes: ['Tidak ada data eksternal atau prediksi fiktif yang dihasilkan.'],
    });
  }

  if (intent === 'business') {
    if (!snapshot.hasTransactionsInPeriod) {
      return finalizeResponse({
        ...base,
        isInsufficientData: true,
        headline: `Belum ada transaksi pada rentang ${snapshot.periodDays} hari`,
        summary:
          'Tidak ditemukan penjualan pada periode yang dipilih sehingga tren dan pertumbuhan omzet belum dapat dibandingkan.',
        metrics: [
          { label: `Omzet (${snapshot.periodDays} hr)`, value: 'Rp0', tone: 'neutral' },
          { label: 'Transaksi', value: '0', tone: 'neutral' },
        ],
        items: [],
        notes: ['Ubah rentang analisis ke 30 hari atau catat transaksi penjualan di modul Kasir.'],
      });
    }

    const b = snapshot.business;
    const peakText = b.peakDay
      ? `Puncak penjualan terjadi pada ${formatDateID(b.peakDay.date)} (${formatRupiah(b.peakDay.revenue)}).`
      : 'Belum ada puncak penjualan teridentifikasi.';
    return finalizeResponse({
      ...base,
      headline: `Omzet ${snapshot.periodDays} hari: ${formatRupiah(b.revenue)} (${formatInteger(b.transactionCount)} transaksi)`,
      summary: options.canViewCogs
        ? `Laba kotor bersih tercatat ${formatRupiah(b.grossProfit)} dengan margin ${fmtPct(b.marginPct)}. Rata-rata nilai transaksi ${formatRupiah(b.avgOrderValue)}. ${peakText}`
        : `Rata-rata nilai transaksi ${formatRupiah(b.avgOrderValue)}. ${peakText}`,
      metrics: [
        { label: `Omzet (${snapshot.periodDays} hr)`, value: formatRupiah(b.revenue), tone: 'brand' },
        ...(options.canViewCogs
          ? [
              { label: 'Laba Kotor', value: formatRupiah(b.grossProfit), tone: b.grossProfit >= 0 ? 'success' as const : 'danger' as const },
              { label: 'Margin Kotor', value: fmtPct(b.marginPct), tone: b.marginPct >= 20 ? 'success' as const : 'warning' as const },
            ]
          : []),
        { label: 'vs Periode Lalu', value: fmtSignedPct(b.revenueDeltaPct), tone: 'neutral' },
      ],
      items: snapshot.sales.paymentMix.map((pm) => ({
        title: `Metode ${pm.method}`,
        detail: `${formatInteger(pm.count)} transaksi dalam periode ${snapshot.periodDays} hari.`,
        badge: `${Math.round((pm.count / Math.max(b.transactionCount, 1)) * 100)}%`,
        tone: 'neutral',
      })),
      notes: [
        b.prevRevenue === 0
          ? `Periode pembanding (${formatDateID(b.prevStartDate)} – ${formatDateID(b.prevEndDate)}) memiliki omzet Rp0 sehingga persentase pertumbuhan tidak dihitung.`
          : `Pembanding: ${formatRupiah(b.prevRevenue)} (${formatInteger(b.prevTransactionCount)} transaksi) pada ${formatDateID(b.prevStartDate)} – ${formatDateID(b.prevEndDate)}.`,
      ],
    });
  }

  if (intent === 'inventory') {
    const low = snapshot.inventory.lowStockItems;
    const over = snapshot.inventory.overstockItems;
    return finalizeResponse({
      ...base,
      headline:
        low.length > 0
          ? `${formatInteger(low.length)} SKU perlu segera direstock`
          : 'Seluruh SKU aktif berada di atas batas reorder point',
      summary:
        low.length > 0
          ? `Terdapat ${formatInteger(low.length)} SKU di bawah batas minimum dengan estimasi total PO ${formatRupiah(snapshot.inventory.totalRestockEstimate)} dari ${formatInteger(snapshot.inventory.suggestedPoSupplierCount)} pemasok.`
          : `Total ${formatInteger(snapshot.inventory.totalAvailableUnits)} unit layak jual tersebar pada ${formatInteger(snapshot.inventory.totalActiveSku)} SKU aktif.`,
      metrics: [
        { label: 'Stok Rendah', value: formatInteger(low.length), tone: low.length > 0 ? 'danger' : 'success' },
        { label: 'Stok Berlebih', value: formatInteger(over.length), tone: over.length > 0 ? 'warning' : 'neutral' },
        { label: 'Estimasi PO', value: formatRupiah(snapshot.inventory.totalRestockEstimate), tone: 'brand' },
      ],
      items: [
        ...low.slice(0, 5).map((item) => ({
          title: `${item.sku} — ${item.name}`,
          detail: `Tersedia ${formatInteger(item.availableStock)} ${item.baseUnit} (ROP ${formatInteger(item.reorderPoint)}). Saran restock ${formatInteger(item.estimatedRestockQty)} ${item.baseUnit} (${formatRupiah(item.estimatedRestockCost)}).`,
          badge: item.daysOfInventory !== null ? `${formatInteger(item.daysOfInventory)} hr tersisa` : 'Prioritas',
          tone: 'danger' as const,
        })),
        ...over.slice(0, 2).map((item) => ({
          title: `Stok Berlebih: ${item.sku}`,
          detail: `Tersedia ${formatInteger(item.availableStock)} ${item.baseUnit} (target ${formatInteger(item.targetStock)}). Pertimbangkan menahan pembelian baru.`,
          badge: 'Overstock',
          tone: 'warning' as const,
        })),
      ],
      notes: ['Copilot bersifat read-only. Gunakan tombol Buat Draf PO pada Dashboard untuk menindaklanjuti restock.'],
    });
  }

  if (intent === 'expiry') {
    const exp = snapshot.expiry.expiredBatches;
    const soon = snapshot.expiry.expiringSoonBatches;
    const totalRisk = snapshot.expiry.totalExpiredLossRisk + snapshot.expiry.totalExpiringSoonRisk;
    const isFefoRuleQuery = /bagaimana|aturan|urutan|terlebih dahulu|pertama|memilih|menentukan/.test(
      query.toLowerCase(),
    );
    return finalizeResponse({
      ...base,
      headline: isFefoRuleQuery
        ? 'Urutan batch memakai FEFO (First Expired, First Out)'
        : exp.length + soon.length > 0
          ? `${formatInteger(exp.length)} batch kedaluwarsa & ${formatInteger(soon.length)} batch ≤ 30 hari`
          : 'Tidak ada batch kedaluwarsa atau mendekati kedaluwarsa',
      summary: isFefoRuleQuery
        ? `Sistem otomatis memprioritaskan batch layak jual dengan tanggal kedaluwarsa paling dekat (split-batch bila satu batch tidak cukup) dan memblokir batch kedaluwarsa/karantina saat checkout. Saat ini terdapat ${formatInteger(exp.length)} batch kedaluwarsa dan ${formatInteger(soon.length)} batch ≤ 30 hari${options.canViewCogs ? ` (total risiko HPP ${formatRupiah(totalRisk)})` : ''}.`
        : options.canViewCogs
          ? `Total potensi risiko HPP mencapai ${formatRupiah(totalRisk)} (${formatRupiah(snapshot.expiry.totalExpiredLossRisk)} sudah kedaluwarsa, ${formatRupiah(snapshot.expiry.totalExpiringSoonRisk)} mendekati kedaluwarsa).`
          : `Prioritaskan penjualan FEFO untuk batch dengan sisa hari terpendek dan lakukan write-off pada batch yang sudah melewati tanggal kedaluwarsa.`,
      metrics: [
        { label: 'Kedaluwarsa', value: formatInteger(exp.length), tone: exp.length > 0 ? 'danger' : 'success' },
        { label: '≤ 30 Hari', value: formatInteger(soon.length), tone: soon.length > 0 ? 'warning' : 'success' },
        ...(options.canViewCogs
          ? [{ label: 'Risiko HPP', value: formatRupiah(totalRisk), tone: totalRisk > 0 ? 'danger' as const : 'success' as const }]
          : []),
      ],
      items: [
        ...exp.slice(0, 3).map((b) => ({
          title: `${b.batchCode} — ${b.productName}`,
          detail: `Kedaluwarsa ${formatDateID(b.expiryDate)} (${Math.abs(b.daysLeft)} hr lalu) · sisa ${formatInteger(b.remainingBaseQty)} ${b.baseUnit}.${options.canViewCogs ? ` Nilai HPP ${formatRupiah(b.atRiskValue)}.` : ''}`,
          badge: 'Karantina',
          tone: 'danger' as const,
        })),
        ...soon.slice(0, 4).map((b) => ({
          title: `${b.batchCode} — ${b.productName}`,
          detail: `Exp ${formatDateID(b.expiryDate)} (${formatInteger(b.daysLeft)} hr lagi) · sisa ${formatInteger(b.remainingBaseQty)} ${b.baseUnit}.${options.canViewCogs ? ` Risiko HPP ${formatRupiah(b.atRiskValue)}.` : ''}`,
          badge: `${formatInteger(b.daysLeft)} hr`,
          tone: b.daysLeft <= 7 ? 'danger' as const : 'warning' as const,
        })),
      ],
      notes: ['Batch kedaluwarsa sudah diblokir otomatis oleh mesin FEFO saat checkout POS.'],
    });
  }

  if (intent === 'sales') {
    if (!snapshot.hasTransactionsInPeriod) {
      return finalizeResponse({
        ...base,
        isInsufficientData: true,
        headline: 'Belum ada data penjualan untuk analisis produk',
        summary: `Tidak ada transaksi pada periode ${snapshot.periodDays} hari terakhir.`,
        metrics: [{ label: 'Produk Terjual', value: '0', tone: 'neutral' }],
        items: [],
        notes: ['Tambahkan transaksi di Kasir atau pilih rentang 30 hari.'],
      });
    }

    return finalizeResponse({
      ...base,
      headline: `Produk terlaris: ${snapshot.sales.topProducts[0]?.name ?? '—'}`,
      summary: `Analisis ${snapshot.periodDays} hari mencakup ${formatInteger(snapshot.sales.topProducts.length)} produk aktif teratas dan ${formatInteger(snapshot.sales.slowProducts.length)} SKU tanpa pergerakan.`,
      metrics: [
        { label: 'Transaksi', value: formatInteger(snapshot.business.transactionCount), tone: 'brand' },
        { label: 'Kategori Aktif', value: formatInteger(snapshot.sales.categoryBreakdown.length), tone: 'neutral' },
        { label: 'Slow Mover', value: formatInteger(snapshot.sales.slowProducts.length), tone: snapshot.sales.slowProducts.length > 0 ? 'warning' : 'success' },
      ],
      items: [
        ...snapshot.sales.topProducts.slice(0, 4).map((p, idx) => ({
          title: `#${idx + 1} ${p.name}`,
          detail: `Terjual ${formatInteger(p.qtySold)} ${p.baseUnit}${options.canViewFinancials ? ` · omzet bersih ${formatRupiah(p.netRevenue)}` : ''}.`,
          badge: options.canViewCogs && p.marginPct !== null ? `Margin ${fmtPct(p.marginPct)}` : `${formatInteger(p.qtySold)} ${p.baseUnit}`,
          tone: 'success' as const,
        })),
        ...snapshot.sales.slowProducts.slice(0, 2).map((p) => ({
          title: `Kurang laku: ${p.name}`,
          detail: `0 ${p.baseUnit} terjual selama ${snapshot.periodDays} hari terakhir.`,
          badge: '0 terjual',
          tone: 'warning' as const,
        })),
      ],
      notes: ['Perhitungan omzet bersih telah memperhitungkan prorata diskon transaksi dan retur.'],
    });
  }

  if (intent === 'profit') {
    if (!snapshot.hasTransactionsInPeriod) {
      return finalizeResponse({
        ...base,
        isInsufficientData: true,
        headline: 'Data transaksi tidak mencukupi untuk analisis laba/margin',
        summary: `Tidak ada transaksi pada periode ${snapshot.periodDays} hari sehingga HPP dan margin per produk tidak dapat dihitung.`,
        metrics: [
          { label: 'Laba Kotor', value: 'Rp0', tone: 'neutral' },
          { label: 'Margin', value: '0,0%', tone: 'neutral' },
        ],
        items: [],
        notes: ['Coba ubah rentang ke 30 hari.'],
      });
    }

    const lowest = snapshot.profit.lowestMarginProducts;
    const qLower = query.toLowerCase();
    const isDropQuery = /menurun|turun|mengapa/.test(qLower);
    const isTopProfitQuery =
      /terbesar|tertinggi|terbanyak|paling menguntungkan|kontribusi laba|kontribusi profit/.test(
        qLower,
      ) && !/terendah|kecil|perlu diperhatikan/.test(qLower);
    const topProfitList = snapshot.sales.topProducts
      .toSorted((a, b) => b.grossProfit - a.grossProfit)
      .slice(0, 4);
    const dropSummary =
      isDropQuery && snapshot.business.prevGrossProfit === 0
        ? 'Tidak ada data laba kotor pada periode pembanding sehingga belum cukup bukti untuk menyimpulkan penurunan laba kotor dibanding periode sebelumnya.'
        : `Rumus: Laba Kotor = Omzet Bersih (${formatRupiah(snapshot.business.revenue)}) − HPP Batch FEFO (${formatRupiah(snapshot.profit.totalCogsInPeriod)}) = ${formatRupiah(snapshot.business.grossProfit)} (margin ${fmtPct(snapshot.business.marginPct)}). Laba bersih tidak ditampilkan karena biaya operasional tidak tersedia dalam dataset.`;

    const displayList = isTopProfitQuery ? topProfitList : lowest.slice(0, 4);

    return finalizeResponse({
      ...base,
      headline: isTopProfitQuery && topProfitList[0]
        ? `Kontributor laba kotor terbesar: ${topProfitList[0].name} (${formatRupiah(topProfitList[0].grossProfit)})`
        : lowest[0] && lowest[0].marginPct !== null
          ? `Margin terendah: ${lowest[0].name} (${fmtPct(lowest[0].marginPct)})`
          : `Margin kotor periode ${snapshot.periodDays} hari: ${fmtPct(snapshot.business.marginPct)}`,
      summary: `${dropSummary}${snapshot.profit.totalWriteOffLossInPeriod > 0 ? ` Kerugian write-off tercatat ${formatRupiah(snapshot.profit.totalWriteOffLossInPeriod)}.` : ''}`,
      metrics: [
        { label: 'HPP Periode', value: formatRupiah(snapshot.profit.totalCogsInPeriod), tone: 'neutral' },
        { label: 'Laba Kotor', value: formatRupiah(snapshot.business.grossProfit), tone: snapshot.business.grossProfit >= 0 ? 'success' : 'danger' },
        { label: 'Margin Rata-rata', value: fmtPct(snapshot.business.marginPct), tone: snapshot.business.marginPct >= 20 ? 'success' : 'warning' },
      ],
      items: displayList.map((p) => ({
        title: `${p.sku} — ${p.name}`,
        detail: `Omzet bersih ${formatRupiah(p.netRevenue)} · HPP ${formatRupiah(p.cogs)} · laba ${formatRupiah(p.grossProfit)}.`,
        badge: isTopProfitQuery
          ? `${formatRupiah(p.grossProfit)}`
          : p.marginPct !== null
            ? fmtPct(p.marginPct)
            : '—',
        tone: isTopProfitQuery
          ? ('success' as const)
          : (p.marginPct ?? 100) < 20
            ? ('warning' as const)
            : ('success' as const),
      })),
      notes: [
        'Seluruh HPP berasal dari biaya aktual batch FEFO (bukan estimasi tetap). Laba bersih tidak dihitung karena data biaya operasional tidak tersedia.',
      ],
    });
  }

  return finalizeResponse(
    {
      ...base,
      headline: `${formatInteger(snapshot.recommendations.length)} rekomendasi operasional prioritas`,
      summary: 'Seluruh rekomendasi diturunkan langsung dari ambang stok, tanggal kedaluwarsa batch FEFO, serta margin aktual periode aktif.',
      metrics: [
        { label: 'Prioritas Tinggi', value: formatInteger(snapshot.recommendations.filter((r) => r.priority === 'HIGH').length), tone: 'danger' },
        { label: 'Prioritas Sedang', value: formatInteger(snapshot.recommendations.filter((r) => r.priority === 'MEDIUM').length), tone: 'warning' },
        { label: 'Total Saran', value: formatInteger(snapshot.recommendations.length), tone: 'brand' },
      ],
      items: snapshot.recommendations.map((r) => ({
        title: r.title,
        detail: `${r.reason} (${r.supportingData})`,
        badge: r.priority === 'HIGH' ? 'Tinggi' : r.priority === 'MEDIUM' ? 'Sedang' : 'Rendah',
        tone: r.priority === 'HIGH' ? 'danger' as const : r.priority === 'MEDIUM' ? 'warning' as const : 'neutral' as const,
      })),
      notes: ['Tidak ada perubahan data yang dieksekusi otomatis — seluruh keputusan tetap berada pada pengguna.'],
    },
    snapshot.recommendations.map((r) => r.title),
  );
}

/**
 * Hybrid Routing BI Copilot:
 * 1. Jika `VITE_AI_PROXY_URL` / `proxyUrl` tersedia, kirim structured context ke proxy Gemini.
 * 2. Validasi schema response DAN grounding angka terhadap context terverifikasi.
 * 3. Jika gagal (missing config, 429, 500, timeout, network error, invalid JSON/schema,
 *    atau angka tidak terverifikasi), otomatis fallback ke Local Analytics (Rule-Based).
 */
export async function queryBiCopilot(
  state: InventoryState,
  query: string,
  periodDays: BiPeriodDays,
  options: BiQueryOptions,
): Promise<BiResponse> {
  const snapshot = buildBiContextSnapshot(state, periodDays);
  const proxyUrl = options.proxyUrl ?? readBiProxyUrl();

  if (proxyUrl) {
    const fetchFn = options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);
    if (fetchFn) {
      const controller = new AbortController();
      const timeoutMs = options.timeoutMs ?? 12_000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchFn(proxyUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            query,
            context: buildStructuredPromptContext(snapshot, query, options),
          }),
        });

        if (res.status === 429) {
          throw new Error('Batas permintaan AI tercapai (HTTP 429).');
        }
        if (res.status === 503) {
          throw new Error('API key / model Gemini belum dikonfigurasi pada server (HTTP 503).');
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        let data: Record<string, unknown>;
        try {
          const parsed: unknown = await res.json();
          if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            throw new Error('Struktur JSON proxy tidak valid.');
          }
          data = parsed as Record<string, unknown>;
        } catch {
          throw new Error('Respons JSON dari proxy AI tidak valid.');
        }

        const headline =
          typeof data.headline === 'string' && data.headline.trim().length > 0
            ? data.headline.trim()
            : typeof (data.answer as Record<string, unknown> | undefined)?.headline === 'string'
              ? String((data.answer as Record<string, unknown>).headline).trim()
              : '';
        const summary =
          typeof data.summary === 'string' && data.summary.trim().length > 0
            ? data.summary.trim()
            : typeof (data.answer as Record<string, unknown> | undefined)?.summary === 'string'
              ? String((data.answer as Record<string, unknown>).summary).trim()
              : '';

        if (!headline || !summary) {
          throw new Error('Skema respons AI tidak sesuai kontrak.');
        }

        // Validasi anti-halusinasi angka terhadap context terverifikasi
        const unverified = findUnverifiedNumbers(`${headline}\n${summary}`, snapshot);
        if (unverified.length > 0) {
          throw new Error(
            `Jawaban Gemini memuat angka tidak terverifikasi (${unverified.slice(0, 3).join(', ')}).`,
          );
        }

        const localBaseline = buildLocalResponse(snapshot, query, options);
        const recommendations = Array.isArray(data.recommendations)
          ? data.recommendations.filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
          : [];
        const modelName = typeof data.model === 'string' ? data.model : undefined;

        return {
          ...localBaseline,
          provider: 'gemini',
          mode: 'generative',
          ...(modelName ? { model: modelName } : {}),
          engineMode: 'external-proxy',
          engineLabel: modelName ? `Gemini Generative AI (${modelName})` : 'Gemini Generative AI',
          headline,
          summary,
          answer: `${headline}\n${summary}`,
          recommendations,
          ...(recommendations.length > 0
            ? {
                items: recommendations.map((rec) => ({
                  title: 'Rekomendasi Gemini',
                  detail: rec,
                  tone: 'brand' as const,
                })),
              }
            : {}),
        };
      } catch (err) {
        const reason =
          err instanceof Error && err.name === 'AbortError'
            ? 'Koneksi Gemini timeout. Menampilkan Local Analytics (Rule-Based).'
            : `${err instanceof Error ? err.message : 'Layanan AI tidak tersedia.'} Menampilkan Local Analytics (Rule-Based).`;
        return buildLocalResponse(snapshot, query, options, reason);
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return buildLocalResponse(snapshot, query, options);
}
