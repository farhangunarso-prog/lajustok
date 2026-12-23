import { describe, expect, it } from 'vitest';
import { createSeedState } from '../../data/seedData.ts';
import type { InventoryState } from '../../types/inventory.ts';
import { buildBiContextSnapshot } from '../../utils/biAnalytics.ts';
import { formatRupiah } from '../../utils/format.ts';
import { computePeriodKpiSummary } from '../../utils/presentation.ts';
import {
  buildStructuredPromptContext,
  classifyBiIntent,
  queryBiCopilot,
} from '../biCopilotService.ts';

const REF_DATE = '2026-12-23';
const OWNER_OPTS = { canViewFinancials: true, canViewCogs: true };
const KASIR_OPTS = { canViewFinancials: true, canViewCogs: false };
const GUDANG_OPTS = { canViewFinancials: false, canViewCogs: false };

describe('Stage 4 — BI Copilot Service (6 Capabilities, Fallback & Safety)', () => {
  it('1. menjawab pertanyaan omzet dengan angka 100% cocok dengan computePeriodKpiSummary', async () => {
    const seed = createSeedState(REF_DATE);
    const expected = computePeriodKpiSummary(seed, 30, REF_DATE);
    const res = await queryBiCopilot(seed, 'Bagaimana performa penjualan bulan ini?', 30, OWNER_OPTS);

    expect(res.intent).toBe('business');
    expect(res.engineMode).toBe('local-rules');
    expect(res.engineLabel).toBe('Local Analytics (Rule-Based)');
    expect(res.headline).toContain(formatRupiah(expected.totalRevenue));
    expect(res.summary).toContain(formatRupiah(expected.grossProfit));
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
    expect(fail500.fallbackReason).toMatch(/HTTP 500/);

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
    expect(timeoutRes.fallbackReason).toMatch(/timeout/i);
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
    expect(resInvalid.fallbackReason).toMatch(/88,50%/);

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

    // Kombinasi sapaan + pertanyaan bisnis -> TIDAK tertahan sebagai greeting
    const greetSales = await queryBiCopilot(seed, 'Halo, berapa omzet hari ini?', 30, OWNER_OPTS);
    expect(greetSales.intent).toBe('business');
    expect(greetSales.headline).toContain(formatRupiah(snap.business.revenue));
    expect(greetSales.summary.startsWith('Halo!')).toBe(true);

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
});
