import { describe, expect, it } from 'vitest';
import { createSeedState } from '../../data/seedData.ts';
import type { InventoryState } from '../../types/inventory.ts';
import { buildBiContextSnapshot } from '../../utils/biAnalytics.ts';
import { addDaysIso, formatRupiah, toLocalIsoDate } from '../../utils/format.ts';
import { computeMetrics } from '../../utils/inventoryEngine.ts';
import { computePeriodKpiSummary, computeRangeKpiSummary } from '../../utils/presentation.ts';
import {
  buildStructuredPromptContext,
  classifyBiIntent,
  computePaymentMixForRange,
  detectRankingMetric,
  detectTemporalOverride,
  findLeakedInternalFields,
  findUnverifiedDates,
  getCalendarMtdRange,
  getPreviousCalendarMonthRange,
  normalizeUserFacingText,
  queryBiCopilot,
} from '../biCopilotService.ts';
import {
  clearHistoryForRole,
  historyStorageKeyForRole,
  loadHistoryForRole,
  saveHistoryForRole,
} from '../../components/copilot/BiCopilotDrawer.tsx';

const REF_DATE = '2026-12-23';
const OWNER_OPTS = { canViewFinancials: true, canViewCogs: true };
const KASIR_OPTS = { canViewFinancials: true, canViewCogs: false };
const GUDANG_OPTS = { canViewFinancials: false, canViewCogs: false };

describe('Stage 4 — BI Copilot Service (6 Capabilities, Fallback & Safety)', () => {
  it('1. menjawab pertanyaan omzet dengan angka 100% cocok dengan sumber KPI (bulan ini = calendar MTD, 30 hari = rolling)', async () => {
    const seed = createSeedState(REF_DATE);
    const mtdRange = getCalendarMtdRange(REF_DATE);
    const expectedMtd = computeRangeKpiSummary(seed, mtdRange.startDate, mtdRange.endDate);
    const expected30 = computePeriodKpiSummary(seed, 30, REF_DATE);

    const resMonth = await queryBiCopilot(seed, 'Bagaimana performa penjualan bulan ini?', 30, OWNER_OPTS);
    expect(resMonth.intent).toBe('business');
    expect(resMonth.engineMode).toBe('local-rules');
    expect(resMonth.engineLabel).toBe('Local Analytics (Rule-Based)');
    expect(resMonth.headline).toContain(formatRupiah(expectedMtd.totalRevenue));
    expect(resMonth.summary).toContain(formatRupiah(expectedMtd.grossProfit));

    const res30 = await queryBiCopilot(seed, 'Bagaimana performa penjualan 30 hari terakhir?', 30, OWNER_OPTS);
    expect(res30.intent).toBe('business');
    expect(res30.headline).toContain(formatRupiah(expected30.totalRevenue));
    expect(res30.summary).toContain(formatRupiah(expected30.grossProfit));
  });

  it('2. menjawab pertanyaan laba/margin & membatasi akses HPP bagi Kasir/Gudang', async () => {
    const seed = createSeedState(REF_DATE);
    const ownerRes = await queryBiCopilot(seed, 'Produk mana yang memiliki margin paling rendah?', 30, OWNER_OPTS);
    expect(ownerRes.intent).toBe('profit');
    expect(ownerRes.metrics.some((m) => m.label === 'HPP Periode')).toBe(true);

    const kasirRes = await queryBiCopilot(seed, 'Mengapa laba kotor saya menurun?', 30, KASIR_OPTS);
    expect(kasirRes.headline).toMatch(/dibatasi/i);
    expect(kasirRes.metrics.some((m) => m.label === 'HPP Periode')).toBe(false);

    const gudangRes = await queryBiCopilot(seed, 'Bagaimana performa penjualan bulan ini?', 30, GUDANG_OPTS);
    expect(gudangRes.headline).toMatch(/dibatasi/i);
  });

  it('3. menjawab pertanyaan stok rendah & rekomendasi restock sesuai snapshot aktual', async () => {
    const seed = createSeedState(REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);
    const res = await queryBiCopilot(seed, 'Produk apa yang perlu segera direstock?', 30, OWNER_OPTS);

    expect(res.intent).toBe('inventory');
    expect(res.headline).toContain(String(snap.inventory.lowStockItems.length));
    expect(res.items.length).toBeGreaterThan(0);
  });

  it('4. menjawab pertanyaan batch kedaluwarsa & risiko FEFO', async () => {
    const seed = createSeedState(REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);
    const res = await queryBiCopilot(seed, 'Batch mana yang berisiko kedaluwarsa?', 30, OWNER_OPTS);

    expect(res.intent).toBe('expiry');
    expect(res.headline).toContain(String(snap.expiry.expiredBatches.length));
    expect(res.items.some((i) => i.title.includes('CRM-EXP01'))).toBe(true);
  });

  it('5. menjawab pertanyaan produk terlaris dan rekomendasi operasional', async () => {
    const seed = createSeedState(REF_DATE);
    const salesRes = await queryBiCopilot(seed, 'Apa produk terlaris saat ini?', 30, OWNER_OPTS);
    expect(salesRes.intent).toBe('sales');
    expect(salesRes.items.length).toBeGreaterThan(0);

    const recRes = await queryBiCopilot(seed, 'Berikan rekomendasi prioritas hari ini', 30, OWNER_OPTS);
    expect(recRes.intent).toBe('recommendations');
    expect(recRes.items.length).toBeGreaterThan(0);
  });

  it('6. menolak pertanyaan di luar data / saat transaksi kosong tanpa angka fiktif', async () => {
    const seed = createSeedState(REF_DATE);
    const oos = await queryBiCopilot(seed, 'Bagaimana cuaca dan harga saham besok?', 30, OWNER_OPTS);
    expect(oos.intent).toBe('insufficient');
    expect(oos.isInsufficientData).toBe(true);

    const emptyState: InventoryState = { ...seed, transactions: [], returns: [] };
    const emptySales = await queryBiCopilot(emptyState, 'Bagaimana performa penjualan bulan ini?', 30, OWNER_OPTS);
    expect(emptySales.isInsufficientData).toBe(true);
    expect(emptySales.metrics[0]?.value).toBe('Rp0');
  });

  it('7 & 8. fallback aman ke mesin aturan lokal saat proxy gagal HTTP 500 atau timeout AbortError', async () => {
    const seed = createSeedState(REF_DATE);

    const fail500 = await queryBiCopilot(seed, 'Bagaimana performa penjualan?', 30, {
      ...OWNER_OPTS,
      proxyUrl: 'https://example.invalid/ai-proxy',
      fetchImpl: async () => new Response('Server error', { status: 500 }),
    });
    expect(fail500.engineMode).toBe('local-rules');
    expect(fail500.provider).toBe('local-analytics');
    expect(fail500.fallbackReason).toBeUndefined();

    const abortErr = new Error('The operation was aborted.');
    abortErr.name = 'AbortError';
    const timeoutRes = await queryBiCopilot(seed, 'Bagaimana performa penjualan?', 30, {
      ...OWNER_OPTS,
      proxyUrl: 'https://example.invalid/ai-proxy',
      fetchImpl: async () => {
        throw abortErr;
      },
    });
    expect(timeoutRes.engineMode).toBe('local-rules');
    expect(timeoutRes.provider).toBe('local-analytics');
    expect(timeoutRes.fallbackReason).toBeUndefined();
  });

  it('9 & 10. context terstruktur tidak membocorkan PII pelanggan & tidak memodifikasi state (read-only)', async () => {
    const seed = createSeedState(REF_DATE);
    const before = JSON.stringify(seed);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);
    const promptCtx = buildStructuredPromptContext(snap, 'Ringkasan', OWNER_OPTS);
    const serializedCtx = JSON.stringify(promptCtx);

    expect(serializedCtx).not.toContain('Kopi Senja Kemang');
    expect(serializedCtx).not.toContain('Bakery Harum Manis');

    await queryBiCopilot(seed, 'Berikan rekomendasi', 30, OWNER_OPTS);
    expect(JSON.stringify(seed)).toBe(before);
    expect(classifyBiIntent('expired')).toBe('expiry');
  });

  it('11. Stage 5.24: structured context memuat paymentMix & slowProducts serta membedakan HPP Ratio vs Gross Profit Margin', async () => {
    const seed = createSeedState(REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);
    const ctx = buildStructuredPromptContext(snap, 'Rasio HPP?', OWNER_OPTS);

    expect(Array.isArray(ctx.paymentMix)).toBe(true);
    expect(Array.isArray(ctx.slowProducts)).toBe(true);
    expect(ctx.business).toHaveProperty('hppRatioPct');
    expect(ctx.business).toHaveProperty('grossProfitMarginPct');

    const biz = ctx.business as { hppRatioPct: number; grossProfitMarginPct: number };
    expect(biz.hppRatioPct).not.toBe(biz.grossProfitMarginPct);
    expect(Math.round((biz.hppRatioPct + biz.grossProfitMarginPct) * 10) / 10).toBe(100);

    // Numeric Grounding Guard menerima rasio turunan sah (75,86%) tetapi menolak angka karangan (88,5%)
    const resValid = await queryBiCopilot(seed, 'Berapa rasio biaya modal?', 30, {
      ...OWNER_OPTS,
      proxyUrl: '/api/bi-copilot',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            provider: 'gemini',
            mode: 'generative',
            headline: `HPP Ratio ${biz.hppRatioPct.toFixed(2).replace('.', ',')}%`,
            summary: `Gross Profit Margin ${biz.grossProfitMarginPct.toFixed(2).replace('.', ',')}%`,
            recommendations: [],
          }),
          { status: 200 },
        ),
    });
    expect(resValid.provider).toBe('gemini');

    const resInvalid = await queryBiCopilot(seed, 'Berapa rasio biaya modal?', 30, {
      ...OWNER_OPTS,
      proxyUrl: '/api/bi-copilot',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            provider: 'gemini',
            mode: 'generative',
            headline: 'HPP Ratio 88,50%',
            summary: 'Angka tidak berasal dari data.',
            recommendations: [],
          }),
          { status: 200 },
        ),
    });
    expect(resInvalid.provider).toBe('local-analytics');
    expect(resInvalid.fallbackReason).toBeUndefined();
    expect(resInvalid.answer).not.toContain('88,50%');

    // Aman terhadap division by zero pada state tanpa transaksi
    const emptyState = { ...seed, transactions: [], returns: [] };
    const emptySnap = buildBiContextSnapshot(emptyState, 30, REF_DATE);
    const emptyCtx = buildStructuredPromptContext(emptySnap, 'Rasio?', OWNER_OPTS);
    expect((emptyCtx.business as { hppRatioPct: number | null }).hppRatioPct).toBeNull();
    expect(emptyCtx.paymentMix).toBeUndefined();
  });

  it('12. Stage 5.36: nilai persediaan (Q13) dan multi-intent bertypo ringan (Q29) + RBAC', async () => {
    const seed = createSeedState(REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);
    const expectedInvVal = formatRupiah(snap.inventory.totalInventoryValue);

    const q13Owner = await queryBiCopilot(seed, 'Berapa nilai persediaan?', 30, OWNER_OPTS);
    expect(q13Owner.intent).toBe('inventory');
    expect(q13Owner.headline).toContain(expectedInvVal);
    expect(q13Owner.metrics.some((m) => m.label === 'Nilai Persediaan' && m.value === expectedInvVal)).toBe(true);

    // RBAC: Kasir tidak melihat nilai HPP persediaan
    const q13Kasir = await queryBiCopilot(seed, 'Berapa nilai persediaan?', 30, KASIR_OPTS);
    expect(q13Kasir.headline).toMatch(/dibatasi/i);
    expect(q13Kasir.headline).not.toContain(expectedInvVal);

    // Structured context menyertakan totalInventoryValue hanya untuk Pemilik
    const ownerCtx = buildStructuredPromptContext(snap, 'Nilai persediaan', OWNER_OPTS);
    const kasirCtx = buildStructuredPromptContext(snap, 'Nilai persediaan', KASIR_OPTS);
    expect(ownerCtx).toHaveProperty('totalInventoryValue', snap.inventory.totalInventoryValue);
    expect(kasirCtx).not.toHaveProperty('totalInventoryValue');

    // Multi-intent dengan typo ringan (Q29)
    const q29 = await queryBiCopilot(
      seed,
      'omset prodak terlaris dan stok menpis skrg brp?',
      30,
      OWNER_OPTS,
    );
    expect(q29.summary).toContain(formatRupiah(snap.business.revenue));
    expect(q29.summary).toContain(snap.sales.topProducts[0]!.name);
    expect(q29.summary).toContain(String(snap.inventory.lowStockItems.length));

    // RBAC tetap dihormati pada multi-intent (Gudang tidak melihat omzet)
    const q29Gudang = await queryBiCopilot(
      seed,
      'omset prodak terlaris dan stok menpis skrg brp?',
      30,
      GUDANG_OPTS,
    );
    expect(q29Gudang.summary).toMatch(/dibatasi/i);
    expect(q29Gudang.summary).not.toContain(formatRupiah(snap.business.revenue));

    // Conditional clause with comma ("Kalau ..., berapa potensi kerugian?") must NOT trigger false multi-intent
    const condExpiry = await queryBiCopilot(
      seed,
      'Kalau semua stok hampir basi tidak terjual, berapa potensi kerugian modalnya?',
      30,
      OWNER_OPTS,
    );
    expect(condExpiry.intent).toBe('expiry');
    expect(condExpiry.headline).not.toMatch(/multi-topik/i);
  });

  it('13. Stage 5.37: lowStockTop memuat nama & satuan produk akurat, tanpa duplikat atau field sensitif', () => {
    const seed = createSeedState(REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);
    const productBySku = new Map(seed.products.map((p) => [p.sku, p]));

    const ownerCtx = buildStructuredPromptContext(snap, 'Stok terendah', OWNER_OPTS);
    const gudangCtx = buildStructuredPromptContext(snap, 'Stok terendah', GUDANG_OPTS);

    expect(ownerCtx.lowStockTop.length).toBeGreaterThan(0);
    const seenSkus = new Set<string>();
    for (const row of ownerCtx.lowStockTop) {
      const prod = productBySku.get(row.sku);
      expect(prod).toBeDefined();
      expect(prod?.isActive).toBe(true);
      expect(row.name).toBe(prod?.name);
      expect(row.baseUnit).toBe(prod?.baseUnit);
      expect(row.available).toBeLessThan(row.rop);
      expect(seenSkus.has(row.sku)).toBe(false);
      seenSkus.add(row.sku);
      expect(row).not.toHaveProperty('wholesalePrice');
      expect(row).not.toHaveProperty('unitCost');
    }

    // RBAC: Gudang tetap melihat lowStockTop tanpa totalInventoryValue atau business revenue
    expect(gudangCtx.lowStockTop.length).toBe(ownerCtx.lowStockTop.length);
    expect(gudangCtx).not.toHaveProperty('totalInventoryValue');
    expect(gudangCtx.business).toEqual({ restricted: true });
  });

  it('14. Stage 5.37: padanan istilah bisnis/inventori/akuntansi Indonesia & kanal pembayaran (tanpa halusinasi)', async () => {
    const seed = createSeedState(REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);

    const payRes = await queryBiCopilot(seed, 'Orang-orang lebih sering bayar pakai QRIS atau transfer sih?', 30, OWNER_OPTS);
    expect(payRes.intent).toBe('business');
    expect(payRes.headline).toMatch(/Transfer/i);
    expect(payRes.summary).toContain('QRIS');
    expect(payRes.summary).toContain('Transfer');

    const cogsRes = await queryBiCopilot(seed, 'Berapakah total biaya pokok barang terjual dan selisihnya terhadap pemasukan bersih?', 30, OWNER_OPTS);
    expect(cogsRes.intent).toBe('profit');
    expect(cogsRes.summary).toContain(formatRupiah(snap.profit.totalCogsInPeriod));

    const assetRes = await queryBiCopilot(seed, 'Total aset stok yang masih layak jual saat ini nilainya berapa?', 30, OWNER_OPTS);
    expect(assetRes.intent).toBe('inventory');
    expect(assetRes.headline).toContain(formatRupiah(snap.inventory.totalInventoryValue));

    const reorderRes = await queryBiCopilot(seed, 'barang apa yg hrs cepet dipesan ulang ke supplier?', 30, OWNER_OPTS);
    expect(reorderRes.intent).toBe('inventory');
    expect(reorderRes.headline).toContain(String(snap.inventory.lowStockItems.length));

    const overstockRes = await queryBiCopilot(seed, 'Apakah ada persediaan yang menumpuk berlebihan di gudang sekarang?', 30, OWNER_OPTS);
    expect(overstockRes.intent).toBe('inventory');
    expect(overstockRes.metrics.some((m) => m.label === 'Stok Berlebih' && m.value === '0')).toBe(true);

    const safetyRes = await queryBiCopilot(seed, 'Berapa sisa SKU yang di bawah batas aman dan berapa estimasi dana pembeliannya?', 30, OWNER_OPTS);
    expect(safetyRes.intent).toBe('inventory');
    expect(safetyRes.summary).toContain(formatRupiah(snap.inventory.totalRestockEstimate));

    // RBAC tetap aman untuk padanan pembayaran dan biaya pokok
    const payGudang = await queryBiCopilot(seed, 'Lebih banyak QRIS atau transfer?', 30, GUDANG_OPTS);
    expect(payGudang.headline).toMatch(/dibatasi/i);
    const cogsKasir = await queryBiCopilot(seed, 'Berapa biaya pokok barang terjual?', 30, KASIR_OPTS);
    expect(cogsKasir.headline).toMatch(/dibatasi/i);

    // Kata "melakukan" tidak boleh salah cocok dengan "laku" (N19 regression)
    const cashierMistake = await queryBiCopilot(
      seed,
      'Siapa nama kasir yang paling sering melakukan kesalahan input?',
      30,
      OWNER_OPTS,
    );
    expect(cashierMistake.intent).toBe('insufficient');
    expect(cashierMistake.isInsufficientData).toBe(true);

    // Multi-intent nilai persediaan + terlaris (N17 regression)
    const multiInvSales = await queryBiCopilot(
      seed,
      'brp nilai persediaan dan produk apa yg paling laris?',
      30,
      OWNER_OPTS,
    );
    expect(multiInvSales.summary).toContain(formatRupiah(snap.inventory.totalInventoryValue));
    expect(multiInvSales.summary).toContain(snap.sales.topProducts[0]!.name);
  });

  it('15. Stage 5.38: N01 (AOV), N04 (belum terjual), overstock headline, dan top gross profit', async () => {
    const seed = createSeedState(REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);

    const aov = await queryBiCopilot(
      seed,
      'Berapakah rata-rata nilai belanja per transaksi dalam 30 hari?',
      30,
      OWNER_OPTS,
    );
    expect(aov.intent).toBe('business');
    expect(aov.headline).toContain(formatRupiah(snap.business.avgOrderValue));

    const unsold = await queryBiCopilot(
      seed,
      'Ada SKU yang belum terjual sama sekali dalam 30 hari?',
      30,
      OWNER_OPTS,
    );
    expect(unsold.intent).toBe('sales');
    expect(unsold.headline).toContain(snap.sales.slowProducts[0]!.name);

    const overstock = await queryBiCopilot(
      seed,
      'Apakah saat ini ada kelebihan stok di toko?',
      30,
      OWNER_OPTS,
    );
    expect(overstock.intent).toBe('inventory');
    expect(overstock.headline).toMatch(/0 SKU overstock/i);

    const topProfit = await queryBiCopilot(
      seed,
      'Produk mana yang menyumbang keuntungan kotor paling besar?',
      30,
      OWNER_OPTS,
    );
    expect(topProfit.intent).toBe('profit');
    expect(topProfit.headline).toMatch(/Kopi Arabika/i);
  });

  it('16. Stage 5.38: conversational greeting tanpa memanggil proxy Gemini + kombinasi sapaan & pertanyaan bisnis', async () => {
    const seed = createSeedState(REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);
    let proxyCalled = 0;
    const mockProxy = async () => {
      proxyCalled += 1;
      return new Response(JSON.stringify({ error: 'should not be called' }), { status: 500 });
    };

    const pureGreetings: readonly string[] = [
      'Hai',
      'Halo',
      'Hi',
      'Hello',
      'haloo!!',
      'Selamat pagi',
      'Selamat siang',
      'Selamat sore',
      'Selamat malam',
      'Apa kabar?',
      'Terima kasih',
      'Makasih ya',
      'Dadah',
    ];

    for (const msg of pureGreetings) {
      const res = await queryBiCopilot(seed, msg, 30, {
        ...OWNER_OPTS,
        proxyUrl: '/api/bi-copilot',
        fetchImpl: mockProxy,
      });
      expect(res.intent).toBe('greeting');
      expect(res.provider).toBe('local-analytics');
      expect(res.metrics).toHaveLength(0);
      expect(res.headline).not.toMatch(/Rp\d/);
    }
    expect(proxyCalled).toBe(0);

    // Kombinasi sapaan + pertanyaan bisnis -> TIDAK tertahan sebagai greeting & akurat secara temporal
    const greetSalesToday = await queryBiCopilot(seed, 'Halo, berapa omzet hari ini?', 30, OWNER_OPTS);
    expect(greetSalesToday.intent).toBe('business');
    expect(greetSalesToday.headline).toContain('Rp0');
    expect(greetSalesToday.summary.startsWith('Halo!')).toBe(true);

    const greetSalesMonth = await queryBiCopilot(seed, 'Halo, berapa omzet bulan ini?', 30, OWNER_OPTS);
    expect(greetSalesMonth.intent).toBe('business');
    expect(greetSalesMonth.headline).toContain(
      formatRupiah(computeRangeKpiSummary(seed, '2026-12-01', REF_DATE).totalRevenue),
    );
    expect(greetSalesMonth.summary.startsWith('Halo!')).toBe(true);

    const greetStock = await queryBiCopilot(
      seed,
      'Selamat pagi, bagaimana kondisi stok sekarang?',
      30,
      OWNER_OPTS,
    );
    expect(greetStock.intent).toBe('inventory');
    expect(greetStock.summary.startsWith('Selamat pagi!')).toBe(true);
    expect(greetStock.headline).toContain(String(snap.inventory.lowStockItems.length));

    // Kata "hari" / "hijau" tidak boleh salah dianggap sapaan
    const greetOos = await queryBiCopilot(seed, 'Halo, berapa cuaca besok?', 30, OWNER_OPTS);
    expect(greetOos.intent).toBe('insufficient');
  });

  it('17. Comprehensive Audit: single source of truth totalInventoryValue, temporal accuracy, Asia/Jakarta date, & laba setelah biaya guard', async () => {
    const seed = createSeedState(REF_DATE);
    const metrics = computeMetrics(seed, REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);

    // Single source of truth: DashboardMetrics.totalInventoryValue === biAnalytics.totalInventoryValue
    expect(metrics.totalInventoryValue).toBe(snap.inventory.totalInventoryValue);
    expect(metrics.totalInventoryValue).toBe(15_864_600);
    expect(metrics.atRiskValue).toBe(2_107_000);

    // Temporal accuracy: kemarin (2026-12-22), 7 hari, 14 hari, bulan lalu (0), tahun ini
    const yesterday = addDaysIso(REF_DATE, -1);
    const kpiYesterday = computePeriodKpiSummary(seed, 1, yesterday);
    const kpi7 = computePeriodKpiSummary(seed, 7, REF_DATE);
    const kpi14 = computePeriodKpiSummary(seed, 14, REF_DATE);

    const resYesterday = await queryBiCopilot(seed, 'Berapa omzet kemarin?', 30, OWNER_OPTS);
    expect(resYesterday.headline).toContain(formatRupiah(kpiYesterday.totalRevenue));

    const res7 = await queryBiCopilot(seed, 'Berapa omzet minggu ini?', 30, OWNER_OPTS);
    expect(res7.headline).toContain(formatRupiah(kpi7.totalRevenue));

    const res14 = await queryBiCopilot(seed, 'Berapa omzet 14 hari terakhir?', 30, OWNER_OPTS);
    expect(res14.headline).toContain(formatRupiah(kpi14.totalRevenue));

    const prevNovRange = getPreviousCalendarMonthRange(REF_DATE);
    const kpiPrevNov = computeRangeKpiSummary(seed, prevNovRange.startDate, prevNovRange.endDate);
    const resPrevMonth = await queryBiCopilot(seed, 'Berapa omzet bulan lalu?', 30, OWNER_OPTS);
    expect(resPrevMonth.headline).toContain(formatRupiah(kpiPrevNov.totalRevenue));
    expect(resPrevMonth.headline).toContain('01 Nov 2026');
    expect(resPrevMonth.headline).toContain('30 Nov 2026');

    // Laba setelah biaya -> ditolak jujur (data biaya operasional tidak tersedia)
    const resNetProfit = await queryBiCopilot(seed, 'Berapa laba setelah biaya?', 30, OWNER_OPTS);
    expect(resNetProfit.intent).toBe('insufficient');
    expect(resNetProfit.isInsufficientData).toBe(true);

    // C04: "nol penjualan" menampilkan headline slow mover
    const resZeroSales = await queryBiCopilot(seed, 'SKU apa yang tercatat nol penjualan pada periode aktif?', 30, OWNER_OPTS);
    expect(resZeroSales.intent).toBe('sales');
    expect(resZeroSales.headline).toContain(snap.sales.slowProducts[0]!.name);

    // toLocalIsoDate mengikuti Asia/Jakarta (+07:00), bukan UTC
    expect(toLocalIsoDate(new Date('2026-12-23T18:30:00Z'))).toBe('2026-12-24');
  });

  it('18. Final AI Hardening: BUS-28 FEFO priority, BUS-37 recommendations multi-intent, & null/NaN safety', async () => {
    const seed = createSeedState(REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);

    // BUS-28: prioritas FEFO harus menyebut FEFO + batch layak jual terdekat + risiko HPP utuh
    const fefoPriority = await queryBiCopilot(seed, 'Produk apa yang harus diprioritaskan FEFO?', 30, OWNER_OPTS);
    expect(fefoPriority.intent).toBe('expiry');
    expect(fefoPriority.headline).toContain('FEFO');
    expect(fefoPriority.headline).toContain(snap.expiry.expiringSoonBatches[0]!.productName);
    expect(fefoPriority.summary).toContain(snap.expiry.expiringSoonBatches[0]!.batchCode);
    expect(fefoPriority.summary).toContain('Rp2.367.000');

    // BUS-37: permintaan saran/rekomendasi lintas stok & FEFO harus ber-intent recommendations
    const recMulti = await queryBiCopilot(seed, 'Berikan saran tindakan untuk stok dan FEFO.', 30, OWNER_OPTS);
    expect(recMulti.intent).toBe('recommendations');
    expect(recMulti.summary.toLowerCase()).toContain('rekomendasi');
    expect(recMulti.summary.toLowerCase()).toContain('fefo');
    expect(recMulti.items.length).toBeGreaterThanOrEqual(2);

    // RBAC: Gudang tidak boleh melihat nominal HPP pada BUS-28
    const fefoWarehouse = await queryBiCopilot(seed, 'Produk apa yang harus diprioritaskan FEFO?', 30, GUDANG_OPTS);
    expect(fefoWarehouse.headline).toContain('FEFO');
    expect(fefoWarehouse.summary).not.toContain('Rp2.367.000');

    // Safety: null/NaN pada konteks dengan transaksi kosong tidak berubah menjadi rasio fiktif / Rp NaN
    const emptyState = { ...seed, transactions: [], returns: [] };
    const emptySnap = buildBiContextSnapshot(emptyState, 30, REF_DATE);
    const emptyCtx = buildStructuredPromptContext(emptySnap, 'Berapa laba kotor bulan ini?', OWNER_OPTS);
    expect('hppRatioPct' in emptyCtx.business ? emptyCtx.business.hppRatioPct : undefined).toBeNull();
    expect('grossProfitMarginPct' in emptyCtx.business ? emptyCtx.business.grossProfitMarginPct : undefined).toBeNull();
    expect(emptySnap.business.revenueDeltaPct).toBeNull();
  });

  it('19. Stage 2 BUG-01: temporal accuracy, Asia/Jakarta boundary, month/year rollover, & date grounding guard', async () => {
    const seed = createSeedState(REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);
    const ctx = buildStructuredPromptContext(snap, 'Berapa omzet bulan ini?', OWNER_OPTS);

    expect(ctx.timezone).toBe('Asia/Jakarta');
    expect(ctx.referenceDate).toBe('2026-12-23');
    expect(ctx.referenceDateLabel).toBe('23 Des 2026');
    expect(ctx.periodStartDate).toBe('2026-11-24');
    expect(ctx.periodEndDate).toBe('2026-12-23');
    expect(ctx.prevPeriodEndDate).toBe('2026-11-23');

    // Batas timezone WIB (UTC+7): 23 Des 17:30Z = 24 Des 00:30 WIB
    expect(toLocalIsoDate(new Date('2026-12-23T17:30:00Z'))).toBe('2026-12-24');
    expect(toLocalIsoDate(new Date('2026-12-23T16:59:59Z'))).toBe('2026-12-23');

    // Pergantian bulan (Feb 2026 bukan kabisat) & pergantian tahun
    const monthRoll = buildBiContextSnapshot(createSeedState('2026-03-01'), 7, '2026-03-01');
    expect(monthRoll.business.startDate).toBe('2026-02-23');
    const yearRoll = buildBiContextSnapshot(createSeedState('2027-01-01'), 7, '2027-01-01');
    expect(yearRoll.business.startDate).toBe('2026-12-26');
    expect(yearRoll.business.prevEndDate).toBe('2026-12-25');

    // Semua periode relatif: hari ini, kemarin, minggu ini, bulan ini (bahkan dari toggle 7 hr), bulan lalu, 30 hari terakhir
    const resToday = await queryBiCopilot(seed, 'Berapa omzet hari ini?', 30, OWNER_OPTS);
    expect(resToday.headline).toContain('23 Des 2026');
    const resYesterday = await queryBiCopilot(seed, 'Berapa omzet kemarin?', 30, OWNER_OPTS);
    expect(resYesterday.headline).toContain('22 Des 2026');
    const resWeek = await queryBiCopilot(seed, 'Berapa omzet minggu ini?', 30, OWNER_OPTS);
    expect(resWeek.headline).toContain(formatRupiah(computePeriodKpiSummary(seed, 7, REF_DATE).totalRevenue));
    const mtdExpected = computeRangeKpiSummary(seed, '2026-12-01', REF_DATE);
    const novExpected = computeRangeKpiSummary(seed, '2026-11-01', '2026-11-30');
    const resMonthFrom7 = await queryBiCopilot(seed, 'Berapa omzet bulan ini?', 7, OWNER_OPTS);
    expect(resMonthFrom7.headline).toContain(formatRupiah(mtdExpected.totalRevenue));
    expect(resMonthFrom7.headline).toContain('01 Des 2026');
    const resPrevMonth = await queryBiCopilot(seed, 'Berapa omzet bulan lalu?', 30, OWNER_OPTS);
    expect(resPrevMonth.headline).toContain('01 Nov 2026');
    expect(resPrevMonth.headline).toContain('30 Nov 2026');
    expect(resPrevMonth.headline).toContain(formatRupiah(novExpected.totalRevenue));
    const res30 = await queryBiCopilot(seed, 'Ringkasan 30 hari terakhir', 30, OWNER_OPTS);
    expect(res30.headline).toContain(formatRupiah(computePeriodKpiSummary(seed, 30, REF_DATE).totalRevenue));

    // Guard tanggal: tolak tanggal halusinasi "26 Desember 2026" & fallback aman ke Local Analytics
    expect(findUnverifiedDates('Data hingga 26 Desember 2026', snap)).toContain('26 Desember 2026');
    expect(findUnverifiedDates('Data hingga 2026-12-26', snap)).toContain('2026-12-26');
    expect(findUnverifiedDates('Data hingga 26/12/2026', snap)).toContain('26/12/2026');
    expect(findUnverifiedDates('Data 24 Nov 2026 – 23 Des 2026', snap)).toEqual([]);

    const badDateRes = await queryBiCopilot(seed, 'Berapa total transaksi?', 30, {
      ...OWNER_OPTS,
      proxyUrl: 'https://fake.local/api/bi-copilot',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            provider: 'gemini',
            model: 'gemini-test',
            headline: 'Total Transaksi Periode Ini',
            summary: 'Berdasarkan data 30 hari terakhir hingga 26 Desember 2026, total transaksi 8 transaksi dengan omzet Rp10.062.500.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    expect(badDateRes.provider).toBe('local-analytics');
    expect(badDateRes.fallbackReason).toBeUndefined();
    expect(badDateRes.summary).not.toContain('26 Desember 2026');
    expect(badDateRes.answer).not.toContain('26 Desember 2026');
  });

  it('20. Stage 2 BUG-02: normalizes raw internal field names without breaking numbers or grammar', async () => {
    const seed = createSeedState(REF_DATE);

    const gl4Sample =
      'Terdapat 4 produk mendekati kedaluwarsa (expiringSoon) dengan total nilai berisiko (atRiskValue) Rp2.107.000.';
    const gl4Clean = normalizeUserFacingText(gl4Sample);
    expect(findLeakedInternalFields(gl4Clean)).toEqual([]);
    expect(gl4Clean).toContain('Rp2.107.000');
    expect(gl4Clean).not.toContain('expiringSoon');
    expect(gl4Clean).not.toContain('atRiskValue');
    expect(gl4Clean).not.toContain('()');

    const gl8Sample =
      'Omzet bulan lalu (prevRevenue dan prevGrossProfit) tercatat Rp0. Nilai totalInventoryValue Rp15.864.600, hppRatioPct 75,9%, grossProfitMarginPct 24,1%, revenueDeltaPct 0%.';
    const gl8Clean = normalizeUserFacingText(gl8Sample);
    expect(findLeakedInternalFields(gl8Clean)).toEqual([]);
    expect(gl8Clean).toContain('Rp0');
    expect(gl8Clean).toContain('Rp15.864.600');
    expect(gl8Clean).toContain('75,9%');
    expect(gl8Clean).toContain('24,1%');
    expect(gl8Clean).toContain('nilai persediaan layak jual');
    expect(gl8Clean).toContain('rasio HPP');
    expect(gl8Clean).toContain('margin laba kotor');

    // End-to-end proxy response normalization
    const normalizedGemini = await queryBiCopilot(seed, 'Berapa risiko kedaluwarsa 30 hari?', 30, {
      ...OWNER_OPTS,
      proxyUrl: 'https://fake.local/api/bi-copilot',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            provider: 'gemini',
            model: 'gemini-test',
            headline: 'Risiko expiringSoon 30 hari',
            summary:
              'Periode 24 Nov 2026 – 23 Des 2026: total modal berisiko (atRiskValue) Rp2.107.000 dan prevRevenue Rp0.',
            recommendations: ['Pantau lowStockTop dan totalExpiredLossRisk Rp260.000.'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    expect(normalizedGemini.provider).toBe('gemini');
    expect(
      findLeakedInternalFields(
        `${normalizedGemini.headline}\n${normalizedGemini.summary}\n${normalizedGemini.recommendations.join('\n')}`,
      ),
    ).toEqual([]);
    expect(normalizedGemini.summary).toContain('Rp2.107.000');
    expect(normalizedGemini.recommendations[0]).toContain('Rp260.000');
  });

  it('21. Stage 2 BUG-03: product ranking semantic consistency (qty vs revenue vs grossProfit, returns, zero-sales, ties, stock)', async () => {
    const seed = createSeedState(REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);

    expect(detectRankingMetric('Produk apa yang paling laris?')).toBe('revenue');
    expect(detectRankingMetric('Produk terlaris berdasarkan omzet')).toBe('revenue');
    expect(detectRankingMetric('Produk terlaris berdasarkan jumlah terjual')).toBe('qty');
    expect(detectRankingMetric('Produk mana dengan kuantitas pcs paling banyak terjual?')).toBe('qty');
    expect(detectRankingMetric('Produk kontributor laba kotor terbesar')).toBe('grossProfit');

    // Default "paling laris" memakai omzet bersih & menyebut dasar pengurutan + stok
    const resDefault = await queryBiCopilot(seed, 'Produk apa yang paling laris dan berapa stoknya?', 30, OWNER_OPTS);
    expect(resDefault.headline).toContain('berdasarkan omzet bersih');
    expect(resDefault.headline).toContain(snap.sales.topProductsByRevenue[0]!.name);
    expect(resDefault.summary).toContain('stok tersedia');

    // Kuantitas terjual tertinggi
    const resQty = await queryBiCopilot(seed, 'Produk apa yang paling laris berdasarkan jumlah unit terjual?', 30, OWNER_OPTS);
    expect(resQty.headline).toContain('berdasarkan jumlah unit terjual');
    expect(resQty.headline).toContain(snap.sales.topProductsByQty[0]!.name);

    // Kontributor laba kotor terbesar
    const resProfit = await queryBiCopilot(seed, 'Produk kontributor laba kotor terbesar?', 30, OWNER_OPTS);
    expect(resProfit.headline).toContain(snap.sales.topProductsByGrossProfit[0]!.name);

    // Structured context membawa ketiga ranking terpisah + availableStock
    const ctx = buildStructuredPromptContext(snap, 'Produk terlaris berdasarkan jumlah terjual', OWNER_OPTS);
    expect(ctx.defaultRankingMetric).toBe('revenue');
    expect(ctx.requestedRankingMetric).toBe('qty');
    expect(ctx.topProductsByRevenue[0]?.sku).toBe(snap.sales.topProductsByRevenue[0]?.sku);
    expect(ctx.topProductsByQty[0]?.sku).toBe(snap.sales.topProductsByQty[0]?.sku);
    expect(ctx.topProductsByRevenue[0]?.availableStock).toBe(snap.sales.topProductsByRevenue[0]?.availableStock);

    // Synthetic test: high-qty low-rev vs high-rev low-qty, tie-breaker, SELLABLE return shifting rank, zero-sales excluded
    const pA = seed.products[0]!; // High qty, low price
    const pB = seed.products[1]!; // Low qty, high price
    const pZero = seed.products[2]!; // Zero sales
    const syntheticState: InventoryState = {
      ...seed,
      returns: [],
      transactions: [
        {
          id: 'tx-syn-1',
          invoiceNumber: 'INV-SYN-1',
          createdAt: '2026-12-20T03:00:00Z',
          businessDate: '2026-12-20',
          customerName: 'Test',
          paymentMethod: 'TUNAI',
          subtotalRevenue: 1_200_000,
          totalDiscount: 0,
          totalRevenue: 1_200_000,
          totalCogs: 700_000,
          grossProfit: 500_000,
          items: [
            {
              lineId: 'l1',
              productId: pA.id,
              sku: pA.sku,
              productName: pA.name,
              unitName: pA.baseUnit,
              unitFactor: 1,
              inputQty: 10,
              baseQty: 10,
              priceTier: 'RETAIL',
              unitPriceBase: 20_000,
              lineRevenue: 200_000,
              lineDiscount: 0,
              allocations: [],
              lineCogs: 150_000,
            },
            {
              lineId: 'l2',
              productId: pB.id,
              sku: pB.sku,
              productName: pB.name,
              unitName: pB.baseUnit,
              unitFactor: 1,
              inputQty: 2,
              baseQty: 2,
              priceTier: 'RETAIL',
              unitPriceBase: 500_000,
              lineRevenue: 1_000_000,
              lineDiscount: 0,
              allocations: [],
              lineCogs: 550_000,
            },
          ],
        },
      ],
    };
    const synSnap = buildBiContextSnapshot(syntheticState, 30, REF_DATE);
    expect(synSnap.sales.topProductsByQty[0]?.productId).toBe(pA.id);
    expect(synSnap.sales.topProductsByRevenue[0]?.productId).toBe(pB.id);
    expect(synSnap.sales.topProductsByGrossProfit[0]?.productId).toBe(pB.id);
    expect(synSnap.sales.topProductsByRevenue.some((p) => p.productId === pZero.id)).toBe(false);

    // Retur SELLABLE menurunkan omzet & qty pB sehingga pA menyalip omzet pB
    const returnedState: InventoryState = {
      ...syntheticState,
      returns: [
        {
          id: 'ret-syn-1',
          returnNumber: 'RET-SYN-1',
          transactionId: 'tx-syn-1',
          invoiceNumber: 'INV-SYN-1',
          lineId: 'l2',
          productId: pB.id,
          createdAt: '2026-12-21T03:00:00Z',
          businessDate: '2026-12-21',
          baseQty: 2,
          condition: 'SELLABLE',
          reason: 'Retur penuh test ranking',
          restoredAllocations: [],
          refundAmount: 900_000,
          cogsReversed: 550_000,
        },
      ],
    };
    const retSnap = buildBiContextSnapshot(returnedState, 30, REF_DATE);
    expect(retSnap.sales.topProductsByRevenue[0]?.productId).toBe(pA.id);
    expect(retSnap.sales.topProductsByRevenue.find((p) => p.productId === pB.id)?.netRevenue).toBe(100_000);
    expect(retSnap.sales.topProductsByRevenue.find((p) => p.productId === pB.id)?.qtySold).toBe(0);

    // Tie-breaker deterministik saat dua produk memiliki nilai omzet & qty persis sama
    const tiedState: InventoryState = {
      ...seed,
      returns: [],
      transactions: [
        {
          ...syntheticState.transactions[0]!,
          items: [
            { ...syntheticState.transactions[0]!.items[0]!, productId: pB.id, sku: pB.sku, productName: pB.name, inputQty: 5, baseQty: 5, lineRevenue: 500_000, lineCogs: 300_000 },
            { ...syntheticState.transactions[0]!.items[1]!, productId: pA.id, sku: pA.sku, productName: pA.name, inputQty: 5, baseQty: 5, lineRevenue: 500_000, lineCogs: 300_000 },
          ],
        },
      ],
    };
    const tiedSnap = buildBiContextSnapshot(tiedState, 30, REF_DATE);
    const expectedFirst = pA.name.localeCompare(pB.name, 'id-ID') <= 0 ? pA.id : pB.id;
    expect(tiedSnap.sales.topProductsByRevenue[0]?.productId).toBe(expectedFirst);
  });

  it('22. Stage 5 Temporal Semantic Correction: calendar MTD vs previous month vs rolling 7/14/30d, YTD, leap year, rollover, & Gemini context', async () => {
    const seed = createSeedState(REF_DATE);

    // Stage 4 exact fixture verification (diturunkan langsung dari transaksi seed, bukan hardcode palsu)
    const rolling30 = computePeriodKpiSummary(seed, 30, REF_DATE);
    const decMtd = computeRangeKpiSummary(seed, '2026-12-01', REF_DATE);
    const novFull = computeRangeKpiSummary(seed, '2026-11-01', '2026-11-30');
    expect(rolling30.totalRevenue).toBe(10_062_500);
    expect(decMtd.totalRevenue).toBe(7_202_500);
    expect(novFull.totalRevenue).toBe(2_860_000);
    expect(rolling30.totalRevenue - decMtd.totalRevenue).toBe(2_860_000);

    // "bulan ini" WAJIB calendar MTD, TIDAK boleh kembali ke rolling 30 hari
    for (const q of [
      'bulan ini',
      'penjualan bulan ini',
      'transaksi bulan berjalan',
      'omzet bulan ini',
      'penjualan selama Desember',
    ]) {
      const ov = detectTemporalOverride(q, seed, 30);
      expect(ov).not.toBeNull();
      expect(ov!.summary.startDate).toBe('2026-12-01');
      expect(ov!.summary.endDate).toBe('2026-12-23');
      expect(ov!.summary.totalRevenue).toBe(decMtd.totalRevenue);
      expect(ov!.summary.totalRevenue).not.toBe(rolling30.totalRevenue);
    }

    // "bulan lalu" WAJIB bulan kalender sebelumnya penuh (1–30 Nov 2026)
    const prevOv = detectTemporalOverride('Berapa penjualan bulan lalu?', seed, 30);
    expect(prevOv?.key).toBe('previous_calendar_month');
    expect(prevOv?.summary.startDate).toBe('2026-11-01');
    expect(prevOv?.summary.endDate).toBe('2026-11-30');
    expect(prevOv?.summary.totalRevenue).toBe(novFull.totalRevenue);

    // "30 hari terakhir" dan "sebulan terakhir" tetap rolling 30 hari
    for (const q of ['Berapa penjualan 30 hari terakhir?', 'Berapa omzet sebulan terakhir?']) {
      const ov30 = detectTemporalOverride(q, seed, 30);
      expect(ov30?.key).toBe('rolling_30d');
      expect(ov30?.summary.startDate).toBe('2026-11-24');
      expect(ov30?.summary.endDate).toBe('2026-12-23');
      expect(ov30?.summary.totalRevenue).toBe(rolling30.totalRevenue);
    }

    // Rolling 14 hari & 7 hari tetap rolling
    const ov14 = detectTemporalOverride('14 hari terakhir', seed, 30);
    expect(ov14?.key).toBe('rolling_14d');
    expect(ov14?.summary.startDate).toBe('2026-12-10');
    expect(ov14?.summary.endDate).toBe('2026-12-23');
    const ov7 = detectTemporalOverride('7 hari terakhir', seed, 30);
    expect(ov7?.key).toBe('rolling_7d');
    expect(ov7?.summary.startDate).toBe('2026-12-17');
    expect(ov7?.summary.endDate).toBe('2026-12-23');

    // "tahun ini" = calendar YTD
    const ovYtd = detectTemporalOverride('Berapa penjualan tahun ini?', seed, 30);
    expect(ovYtd?.key).toBe('calendar_ytd');
    expect(ovYtd?.summary.startDate).toBe('2026-01-01');
    expect(ovYtd?.summary.endDate).toBe('2026-12-23');

    // Perbandingan "bulan ini" vs "bulan lalu" mengirim kedua periode secara eksplisit
    const cmpRes = await queryBiCopilot(seed, 'Bandingkan omzet bulan ini dengan bulan lalu.', 30, OWNER_OPTS);
    expect(cmpRes.headline).toContain(formatRupiah(decMtd.totalRevenue));
    expect(cmpRes.headline).toContain(formatRupiah(novFull.totalRevenue));
    expect(cmpRes.summary).toContain('01 Des 2026');
    expect(cmpRes.summary).toContain('01 Nov 2026');
    expect(cmpRes.summary).toContain('30 Nov 2026');

    // Pergantian tahun, Februari tahun kabisat (2024) vs non-kabisat (2026), bulan 30 vs 31 hari, ref tanggal 1
    expect(getPreviousCalendarMonthRange('2027-01-15')).toMatchObject({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
    });
    expect(getPreviousCalendarMonthRange('2024-03-10')).toMatchObject({
      startDate: '2024-02-01',
      endDate: '2024-02-29',
    });
    expect(getPreviousCalendarMonthRange('2026-03-10')).toMatchObject({
      startDate: '2026-02-01',
      endDate: '2026-02-28',
    });
    expect(getPreviousCalendarMonthRange('2026-05-10')).toMatchObject({
      startDate: '2026-04-01',
      endDate: '2026-04-30',
    });
    expect(getPreviousCalendarMonthRange('2026-04-10')).toMatchObject({
      startDate: '2026-03-01',
      endDate: '2026-03-31',
    });
    expect(getCalendarMtdRange('2026-12-01')).toMatchObject({
      startDate: '2026-12-01',
      endDate: '2026-12-01',
    });

    // Multi-intent memakai calendar MTD saat bertanya "bulan ini"
    const multiMonth = await queryBiCopilot(seed, 'Omzet bulan ini dan stok menipis?', 30, OWNER_OPTS);
    expect(multiMonth.summary).toContain(formatRupiah(decMtd.totalRevenue));
    expect(multiMonth.summary).not.toContain(formatRupiah(rolling30.totalRevenue));

    // Verifikasi payload Gemini menerima requestedPeriod (calendar_mtd) & comparisonPeriod (previous_calendar_month)
    let capturedContext: Record<string, unknown> = {};
    const geminiCmp = await queryBiCopilot(seed, 'Bandingkan omzet bulan ini dengan bulan lalu.', 30, {
      ...OWNER_OPTS,
      proxyUrl: 'https://fake.local/api/bi-copilot',
      fetchImpl: async (_url, init) => {
        const parsed = JSON.parse(String(init?.body)) as { context: Record<string, unknown> };
        capturedContext = parsed.context;
        return new Response(
          JSON.stringify({
            provider: 'gemini',
            model: 'gemini-test',
            headline: 'Perbandingan Bulan Ini vs Bulan Lalu',
            summary:
              'Bulan ini (01 Des 2026 – 23 Des 2026) tercatat Rp7.202.500 dibandingkan bulan lalu (01 Nov 2026 – 30 Nov 2026) Rp2.860.000 (selisih +Rp4.342.500).',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });
    expect(geminiCmp.provider).toBe('gemini');
    expect(capturedContext.timezone).toBe('Asia/Jakarta');
    expect(capturedContext.requestedPeriod).toMatchObject({
      temporalIntent: 'calendar_mtd',
      timezone: 'Asia/Jakarta',
      startDate: '2026-12-01',
      endDate: '2026-12-23',
      revenue: 7_202_500,
    });
    expect(capturedContext.comparisonPeriod).toMatchObject({
      temporalIntent: 'previous_calendar_month',
      timezone: 'Asia/Jakarta',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      revenue: 2_860_000,
    });

    // Pastikan Dashboard rolling 30 hari tetap eksplisit & berbeda dari calendar MTD
    const dashboard30 = computePeriodKpiSummary(seed, 30, REF_DATE);
    expect(dashboard30.totalRevenue).toBe(10_062_500);
    expect(dashboard30.totalRevenue).not.toBe(decMtd.totalRevenue);
  });

  it('21. Hotfix BUG-01 & BUG-02: pemisahan ranking low-stock vs overstock & proteksi RBAC biaya PO pada inventory/supplier', async () => {
    const seed = createSeedState(REF_DATE);
    const beforeSnapshot = JSON.stringify(seed);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);

    // 1. "3 produk dengan stok paling rendah" tidak boleh memuat item Overstock
    const low3 = await queryBiCopilot(seed, 'Sebutkan 3 produk dengan stok paling rendah', 30, OWNER_OPTS);
    expect(low3.intent).toBe('inventory');
    expect(low3.items.every((i) => i.badge !== 'Overstock' && !i.title.startsWith('Stok Berlebih:'))).toBe(true);
    expect(low3.items.length).toBeLessThanOrEqual(3);
    expect(low3.items.length).toBe(Math.min(3, snap.inventory.lowStockItems.length));

    // 2. Jika hanya ada 2 SKU di bawah ROP, jangan memaksa item ke-3 dari Overstock
    const twoLowSkus = snap.inventory.lowStockItems.slice(0, 2);
    const allowedLowIds = new Set(twoLowSkus.map((i) => i.productId));
    const droppedLowIds = new Set(snap.inventory.lowStockItems.slice(2).map((i) => i.productId));
    const twoLowState: InventoryState = {
      ...seed,
      products: seed.products.filter((p) => !droppedLowIds.has(p.id)),
      batches: seed.batches.filter((b) => !droppedLowIds.has(b.productId)),
    };
    const resOnlyTwo = await queryBiCopilot(twoLowState, 'Sebutkan 3 produk dengan stok paling rendah', 30, OWNER_OPTS);
    expect(resOnlyTwo.items.length).toBe(2);
    expect(resOnlyTwo.items.every((i) => i.badge !== 'Overstock')).toBe(true);
    for (const item of twoLowSkus) {
      expect(allowedLowIds.has(item.productId)).toBe(true);
      expect(resOnlyTwo.items.some((r) => r.title.startsWith(item.sku))).toBe(true);
    }

    // 3. Pertanyaan restock hanya memberikan SKU di bawah ROP
    const restockOnly = await queryBiCopilot(seed, 'Produk apa yang perlu segera direstock?', 30, OWNER_OPTS);
    expect(restockOnly.items.every((i) => i.badge !== 'Overstock')).toBe(true);
    expect(restockOnly.items.length).toBe(Math.min(5, snap.inventory.lowStockItems.length));

    // 4. Pertanyaan overstock hanya memberikan SKU overstock
    const overOnly = await queryBiCopilot(seed, 'Produk mana yang overstock atau menumpuk?', 30, OWNER_OPTS);
    expect(overOnly.intent).toBe('inventory');
    expect(overOnly.items.every((i) => i.badge === 'Overstock')).toBe(true);

    // 5. Ringkasan inventori umum tetap menampilkan kedua kategori secara terpisah & berlabel jelas
    const generalInv = await queryBiCopilot(seed, 'Bagaimana kondisi persediaan saat ini?', 30, OWNER_OPTS);
    expect(generalInv.intent).toBe('inventory');
    expect(generalInv.items.some((i) => i.badge !== 'Overstock')).toBe(true);
    if (snap.inventory.overstockItems.length > 0) {
      expect(generalInv.items.some((i) => i.badge === 'Overstock')).toBe(true);
    }

    // 6. canViewCogs: true tetap menerima nominal biaya yang diizinkan
    expect(low3.metrics.some((m) => m.label === 'Estimasi PO')).toBe(true);
    const supOwner = await queryBiCopilot(seed, 'Supplier mana yang perlu diprioritaskan?', 30, OWNER_OPTS);
    expect(supOwner.metrics.some((m) => m.label === 'Est. Total PO')).toBe(true);

    // 7. canViewCogs: false tidak menerima nominal biaya pada seluruh struktur response inventory
    const invKasir = await queryBiCopilot(seed, 'Produk apa yang perlu segera direstock?', 30, KASIR_OPTS);
    const invKasirJson = JSON.stringify(invKasir);
    expect(invKasirJson).not.toMatch(/Estimasi PO|Nilai Persediaan/);
    expect(invKasirJson).not.toContain(formatRupiah(snap.inventory.totalRestockEstimate));
    expect(invKasir.items.every((i) => !/Rp\d/.test(i.detail))).toBe(true);

    // 8. canViewCogs: false tidak menerima nominal biaya pada supplier umum & anggaran (seluruh JSON)
    const supKasir = await queryBiCopilot(seed, 'Supplier mana yang perlu diprioritaskan?', 30, KASIR_OPTS);
    const supKasirJson = JSON.stringify(supKasir);
    expect(supKasirJson).not.toMatch(/Est\. Total PO|Total Est\. PO/);
    expect(supKasirJson).not.toContain(formatRupiah(snap.inventory.totalRestockEstimate));
    for (const s of snap.suppliers.priorityRestockSuppliers) {
      if (s.suggestedPoCost > 0) {
        expect(supKasirJson).not.toContain(formatRupiah(s.suggestedPoCost));
      }
    }

    const supBudgetKasir = await queryBiCopilot(seed, 'Prioritas anggaran pengadaan supplier?', 30, KASIR_OPTS);
    const supBudgetJson = JSON.stringify(supBudgetKasir);
    expect(supBudgetKasir.headline).toMatch(/dibatasi/i);
    expect(supBudgetJson).not.toContain(formatRupiah(snap.inventory.totalRestockEstimate));
    expect(supBudgetKasir.items.every((i) => !/Rp\d/.test(i.detail) && !/Rp\d/.test(i.badge ?? ''))).toBe(true);

    // 9. Read-only: seed tidak berubah
    expect(JSON.stringify(seed)).toBe(beforeSnapshot);
  });

  it('22. Supplementary Review: ranking rasio pemenuhan ROP lintas satuan & query multi-kategori stok rendah + overstock', async () => {
    const seed = createSeedState(REF_DATE);

    // 1. Produk A (Kg: 2/10 = 20%) harus mengungguli Produk B (Pcs: 15/30 = 50%)
    //    walaupun selisih absolut B (-15) lebih besar dari A (-8).
    const prodA = {
      ...seed.products[0]!,
      id: 'prod-ratio-a',
      sku: 'RATIO-KG',
      name: 'Bubuk Uji Kg',
      baseUnit: 'Kg',
      secondaryUnits: [],
      primaryPurchaseUnit: 'Kg',
      reorderPoint: 10,
      targetStock: 25,
      isActive: true,
    };
    const prodB = {
      ...seed.products[0]!,
      id: 'prod-ratio-b',
      sku: 'RATIO-PCS',
      name: 'Cup Uji Pcs',
      baseUnit: 'Pcs',
      secondaryUnits: [],
      primaryPurchaseUnit: 'Pcs',
      reorderPoint: 30,
      targetStock: 60,
      isActive: true,
    };
    const prodZeroRop = {
      ...seed.products[0]!,
      id: 'prod-ratio-zero',
      sku: 'RATIO-ZERO',
      name: 'Item ROP Nol',
      baseUnit: 'Botol',
      secondaryUnits: [],
      primaryPurchaseUnit: 'Botol',
      reorderPoint: 0,
      targetStock: 10,
      isActive: true,
    };
    const ratioState: InventoryState = {
      ...seed,
      products: [prodA, prodB, prodZeroRop],
      batches: [
        {
          id: 'b-ratio-a',
          productId: prodA.id,
          batchCode: 'BA-1',
          expiryDate: '2027-06-01',
          receivedAt: `${REF_DATE}T08:00:00+07:00`,
          unitCost: 10_000,
          initialBaseQty: 2,
          remainingBaseQty: 2,
          status: 'ACTIVE',
          poId: 'po-ratio',
        },
        {
          id: 'b-ratio-b',
          productId: prodB.id,
          batchCode: 'BB-1',
          expiryDate: '2027-06-01',
          receivedAt: `${REF_DATE}T08:00:00+07:00`,
          unitCost: 10_000,
          initialBaseQty: 15,
          remainingBaseQty: 15,
          status: 'ACTIVE',
          poId: 'po-ratio',
        },
      ],
      transactions: [],
      returns: [],
      purchaseOrders: [],
    };
    const ratioSnap = buildBiContextSnapshot(ratioState, 30, REF_DATE);
    // RATIO-KG (0.2) harus di atas RATIO-PCS (0.5); tidak error bila ada ROP = 0
    expect(ratioSnap.inventory.lowStockItems.map((i) => i.sku).slice(0, 2)).toEqual([
      'RATIO-KG',
      'RATIO-PCS',
    ]);

    // 2. Multi-category inventory queries: tampilkan kedua kategori terpisah & berlabel jelas
    //    (tambahkan batch overstock sintetis pada state uji bila seed tidak memiliki SKU overstock)
    const multiTarget = seed.products.find((p) => p.id === 'prod-kms-002') ?? seed.products[0]!;
    const multiCatState: InventoryState = {
      ...seed,
      batches: [
        ...seed.batches,
        {
          id: 'b-overstock-test',
          productId: multiTarget.id,
          batchCode: 'OVR-TEST-01',
          expiryDate: '2027-12-01',
          receivedAt: `${REF_DATE}T08:00:00+07:00`,
          unitCost: 5_000,
          initialBaseQty: multiTarget.targetStock * 3,
          remainingBaseQty: multiTarget.targetStock * 3,
          status: 'ACTIVE',
          poId: 'po-overstock-test',
        },
      ],
    };

    const q1 = await queryBiCopilot(multiCatState, 'Tampilkan produk stok rendah dan overstock.', 30, OWNER_OPTS);
    expect(q1.intent).toBe('inventory');
    expect(q1.items.some((i) => i.title.startsWith('Stok Rendah: '))).toBe(true);
    expect(q1.items.some((i) => i.title.startsWith('Stok Berlebih: ') && i.badge === 'Overstock')).toBe(true);

    const q2 = await queryBiCopilot(
      multiCatState,
      'Produk mana yang perlu direstock serta produk yang kelebihan stok?',
      30,
      OWNER_OPTS,
    );
    expect(q2.intent).toBe('inventory');
    expect(q2.items.some((i) => i.title.startsWith('Stok Rendah: '))).toBe(true);
    expect(q2.items.some((i) => i.title.startsWith('Stok Berlebih: ') && i.badge === 'Overstock')).toBe(true);

    // 3. RBAC tetap aman pada multi-category query
    const q2Kasir = await queryBiCopilot(
      multiCatState,
      'Produk mana yang perlu direstock serta produk yang kelebihan stok?',
      30,
      KASIR_OPTS,
    );
    expect(JSON.stringify(q2Kasir)).not.toMatch(/Estimasi PO|Nilai Persediaan/);
    expect(q2Kasir.items.every((i) => !/Rp\d/.test(i.detail))).toBe(true);

    // 4. Penjelasan tingkat pemenuhan ROP muncul pada low-stock query
    const lowExplanation = await queryBiCopilot(seed, 'Sebutkan 3 produk dengan stok paling rendah', 30, OWNER_OPTS);
    expect(lowExplanation.summary + lowExplanation.notes.join(' ')).toMatch(/tingkat pemenuhan ROP|stok \/ ROP/i);
  });

  it('23. Hotfix BUG 1 (P0): role Kasir & Gudang tidak pernah menerima biaya HPP dari Gemini maupun local fallback', async () => {
    const seed = createSeedState(REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);
    const invValueText = formatRupiah(snap.inventory.totalInventoryValue);
    const restockEstText = formatRupiah(snap.inventory.totalRestockEstimate);

    // 1. Gemini mock mencoba membocorkan Nilai Persediaan & Estimasi PO pada role Kasir -> WAJIB ditolak & fallback aman
    const leakedInvGemini = await queryBiCopilot(seed, 'Produk apa yang perlu segera direstock?', 30, {
      ...KASIR_OPTS,
      proxyUrl: 'https://fake.local/api/bi-copilot',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            provider: 'gemini',
            model: 'gemini-test',
            headline: `Nilai Persediaan ${invValueText}`,
            summary: `Estimasi PO restock sebesar ${restockEstText}.`,
            recommendations: [`Siapkan anggaran ${restockEstText}.`],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    expect(leakedInvGemini.provider).toBe('local-analytics');
    const leakedInvJson = JSON.stringify(leakedInvGemini);
    expect(leakedInvJson).not.toContain(invValueText);
    expect(leakedInvJson).not.toContain(restockEstText);
    expect(leakedInvJson).not.toMatch(/Nilai Persediaan|Estimasi PO|Est\. Total PO/i);

    // 2. Gemini mock mencoba membocorkan Nilai Persediaan & Estimasi PO pada role Gudang -> WAJIB ditolak & fallback aman
    const leakedGudangGemini = await queryBiCopilot(
      seed,
      'Supplier mana yang perlu diprioritaskan dan berapa estimasi PO-nya?',
      30,
      {
        ...GUDANG_OPTS,
        proxyUrl: 'https://fake.local/api/bi-copilot',
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              provider: 'gemini',
              model: 'gemini-test',
              headline: `Estimasi PO ${restockEstText}`,
              summary: `Nilai persediaan saat ini ${invValueText}.`,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      },
    );
    expect(leakedGudangGemini.provider).toBe('local-analytics');
    const leakedGudangJson = JSON.stringify(leakedGudangGemini);
    expect(leakedGudangJson).not.toContain(invValueText);
    expect(leakedGudangJson).not.toContain(restockEstText);

    // 3. Pemilik (canViewCogs: true) tetap diizinkan menerima Nilai Persediaan & Estimasi PO dari Gemini
    const ownerGemini = await queryBiCopilot(seed, 'Bagaimana kondisi persediaan saat ini?', 30, {
      ...OWNER_OPTS,
      proxyUrl: 'https://fake.local/api/bi-copilot',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            provider: 'gemini',
            model: 'gemini-test',
            headline: `Nilai Persediaan ${invValueText}`,
            summary: `Estimasi PO restock sebesar ${restockEstText}.`,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    expect(ownerGemini.provider).toBe('gemini');
    expect(ownerGemini.headline).toContain(invValueText);
    expect(ownerGemini.summary).toContain(restockEstText);

    // 4. General / inventory / supplier local fallback untuk Kasir bebas nominal HPP di seluruh field respons
    for (const q of [
      'Bagaimana kondisi stok saat ini?',
      'Produk apa yang perlu segera direstock?',
      'Supplier mana yang perlu diprioritaskan dan berapa estimasi PO-nya?',
      'Berapa nilai persediaan?',
    ]) {
      const res = await queryBiCopilot(seed, q, 30, KASIR_OPTS);
      const serialized = JSON.stringify(res);
      expect(serialized).not.toContain(invValueText);
      expect(serialized).not.toContain(restockEstText);
      expect(res.metrics.some((m) => /nilai persediaan|estimasi po|est\.?\s*total\s*po|\bhpp\b|\blaba\b|\bmargin\b/i.test(m.label))).toBe(false);
      expect(res.supportingMetrics.some((m) => /nilai persediaan|estimasi po|est\.?\s*total\s*po|\bhpp\b|\blaba\b|\bmargin\b/i.test(m.label))).toBe(false);
    }

    // 5. Payload konteks Gemini untuk Kasir tidak mengirim totalInventoryValue / totalRestockEstimate / suggestedPoCost / estimatedRestockCost
    const kasirCtx = buildStructuredPromptContext(snap, 'Supplier prioritas?', KASIR_OPTS);
    expect(kasirCtx).not.toHaveProperty('totalInventoryValue');
    expect(kasirCtx).not.toHaveProperty('totalRestockEstimate');
    for (const item of kasirCtx.lowStockTop) {
      expect(item).not.toHaveProperty('estimatedRestockCost');
    }
    for (const sup of kasirCtx.prioritySuppliers) {
      expect(sup).not.toHaveProperty('suggestedPoCost');
    }
  });

  it('24. Hotfix BUG 2 (P1): prioritas supplier menyebut nama supplier aktual, produk restock terkait, lead time, & patuh RBAC', async () => {
    const seed = createSeedState(REF_DATE);
    const snap = buildBiContextSnapshot(seed, 30, REF_DATE);
    const q = 'Supplier mana yang perlu diprioritaskan dan berapa estimasi PO-nya?';

    // Pemilik melihat nama supplier aktual, SKU restock milik supplier tsb, lead time, dan estimasi biaya PO
    const ownerRes = await queryBiCopilot(seed, q, 30, OWNER_OPTS);
    expect(ownerRes.intent).toBe('supplier');
    expect(ownerRes.items.length).toBeGreaterThan(0);

    const prioritySuppliers = snap.suppliers.priorityRestockSuppliers;
    expect(prioritySuppliers.length).toBeGreaterThan(0);
    const topSup = prioritySuppliers[0]!;
    expect(ownerRes.items.some((i) => i.title.includes(topSup.name))).toBe(true);
    expect(ownerRes.items.some((i) => i.detail.includes(`lead time ${topSup.leadTimeDays} hari`))).toBe(true);
    expect(ownerRes.items.some((i) => i.detail.includes('Produk:'))).toBe(true);
    expect(ownerRes.metrics.some((m) => m.label === 'Est. Total PO')).toBe(true);

    // Pastikan structured prompt context menyertakan prioritySuppliers untuk Gemini
    const ownerCtx = buildStructuredPromptContext(snap, q, OWNER_OPTS);
    expect(ownerCtx.prioritySuppliers.length).toBeGreaterThan(0);
    expect(ownerCtx.prioritySuppliers[0]?.name).toBe(topSup.name);
    expect(ownerCtx.prioritySuppliers[0]?.leadTimeDays).toBe(topSup.leadTimeDays);
    expect(ownerCtx.prioritySuppliers[0]?.suggestedPoCost).toBe(topSup.suggestedPoCost);

    // Kasir tetap melihat nama supplier & produk restock terkait + lead time, tetapi TANPA nominal biaya PO
    const kasirRes = await queryBiCopilot(seed, q, 30, KASIR_OPTS);
    expect(kasirRes.intent).toBe('supplier');
    expect(kasirRes.items.some((i) => i.title.includes(topSup.name))).toBe(true);
    expect(kasirRes.items.some((i) => i.detail.includes('Produk:'))).toBe(true);
    expect(kasirRes.items.some((i) => i.detail.includes(`lead time ${topSup.leadTimeDays} hari`))).toBe(true);
    expect(JSON.stringify(kasirRes)).not.toContain(formatRupiah(snap.inventory.totalRestockEstimate));
    expect(kasirRes.items.every((i) => !/Rp\d/.test(i.detail) && !/Rp\d/.test(i.badge ?? ''))).toBe(true);
  });

  it('25. Hotfix BUG 2 (P0): riwayat chat BI Copilot terisolasi per role & tidak terbawa saat berganti peran', async () => {
    const seed = createSeedState(REF_DATE);
    const ownerRes = await queryBiCopilot(seed, 'Berapa nilai persediaan?', 30, OWNER_OPTS);
    const kasirRes = await queryBiCopilot(seed, 'Produk apa yang perlu segera direstock?', 30, KASIR_OPTS);

    expect(historyStorageKeyForRole('ADMIN')).not.toBe(historyStorageKeyForRole('KASIR'));
    expect(historyStorageKeyForRole('KASIR')).not.toBe(historyStorageKeyForRole('GUDANG'));

    clearHistoryForRole('ADMIN');
    clearHistoryForRole('KASIR');
    clearHistoryForRole('GUDANG');

    saveHistoryForRole('ADMIN', [ownerRes]);
    saveHistoryForRole('KASIR', [kasirRes]);

    const loadedAdmin = loadHistoryForRole('ADMIN');
    const loadedKasir = loadHistoryForRole('KASIR');
    const loadedGudang = loadHistoryForRole('GUDANG');

    expect(loadedAdmin).toHaveLength(1);
    expect(loadedAdmin[0]?.headline).toContain('Rp15.864.600');
    expect(loadedKasir).toHaveLength(1);
    expect(JSON.stringify(loadedKasir)).not.toContain('Rp15.864.600');
    expect(loadedGudang).toHaveLength(0);

    clearHistoryForRole('KASIR');
    expect(loadHistoryForRole('KASIR')).toHaveLength(0);
    expect(loadHistoryForRole('ADMIN')).toHaveLength(1);
    clearHistoryForRole('ADMIN');
  });

  it('26. Hotfix BUG 3 (P1): paymentMix pada payload Gemini selalu cocok dengan periode yang diminta (MTD vs 30 hari)', async () => {
    const seed = createSeedState(REF_DATE);
    const mtdMix = computePaymentMixForRange(seed, '2026-12-01', REF_DATE);
    const rolling30Mix = computePaymentMixForRange(seed, '2026-11-24', REF_DATE);

    const mtdTotalCount = mtdMix.reduce((s, m) => s + m.count, 0);
    const rolling30TotalCount = rolling30Mix.reduce((s, m) => s + m.count, 0);
    expect(mtdTotalCount).not.toBe(rolling30TotalCount);

    let capturedCtx: Record<string, unknown> = {};
    await queryBiCopilot(seed, 'Bagaimana performa penjualan bulan ini?', 30, {
      ...OWNER_OPTS,
      proxyUrl: 'https://fake.local/api/bi-copilot',
      fetchImpl: async (_url, init) => {
        const parsed = JSON.parse(String(init?.body)) as { context: Record<string, unknown> };
        capturedCtx = parsed.context;
        return new Response(
          JSON.stringify({
            provider: 'gemini',
            model: 'gemini-test',
            headline: 'Performa Bulan Ini',
            summary: 'Omzet bulan ini (01 Des 2026 – 23 Des 2026): Rp7.202.500 (7 transaksi).',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    expect(capturedCtx.paymentMix).toEqual(mtdMix);
    expect(capturedCtx.paymentMix).not.toEqual(rolling30Mix);
    expect((capturedCtx.requestedPeriod as Record<string, unknown>).paymentMix).toEqual(mtdMix);
    expect((capturedCtx.requestedPeriod as Record<string, unknown>).transactionCount).toBe(mtdTotalCount);
  });
});
