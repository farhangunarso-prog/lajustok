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
});
