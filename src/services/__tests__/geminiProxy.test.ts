import { beforeEach, describe, expect, it } from 'vitest';
import {
  handleBiCopilotRequest,
  resetProxyRateLimitForTest,
} from '../../../functions/api/bi-copilot.ts';
import { createSeedState } from '../../data/seedData.ts';
import { formatRupiah } from '../../utils/format.ts';
import { computePeriodKpiSummary } from '../../utils/presentation.ts';
import { queryBiCopilot } from '../biCopilotService.ts';

const REF_DATE = '2026-12-23';
const OWNER_OPTS = { canViewFinancials: true, canViewCogs: true };

function makeProxyRequest(body: unknown, overrides?: { method?: string; origin?: string; ip?: string }) {
  return new Request('https://lajustok.pages.dev/api/bi-copilot', {
    method: overrides?.method ?? 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(overrides?.origin ? { Origin: overrides.origin } : {}),
      'CF-Connecting-IP': overrides?.ip ?? '203.0.113.10',
    },
    body: overrides?.method === 'GET' ? null : JSON.stringify(body),
  });
}

describe('Stage 5 — Cloudflare Pages Gemini Proxy (functions/api/bi-copilot.ts)', () => {
  beforeEach(() => {
    resetProxyRateLimitForTest();
  });

  it('mengembalikan 200 dengan respons terstruktur ketika Gemini berhasil & tidak membocorkan API key', async () => {
    const fakeSecret = 'TEST_ONLY_NON_REAL_SECRET_KEY';
    let capturedKey: string | null = null;
    let capturedUrl = '';

    const req = makeProxyRequest({
      query: 'Bagaimana performa penjualan?',
      context: { periodDays: 30, business: { revenue: 10_062_500 } },
    });

    const res = await handleBiCopilotRequest(
      req,
      {
        GEMINI_API_KEY: fakeSecret,
        GEMINI_MODEL: 'gemini-test-model',
        AI_ALLOWED_ORIGIN: 'https://lajustok.pages.dev',
      },
      async (input, init) => {
        capturedUrl = String(input);
        capturedKey = new Headers(init?.headers).get('x-goog-api-key');
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        headline: 'Omzet 30 hari mencapai Rp10.062.500',
                        summary: 'Berdasarkan data terverifikasi periode 30 hari.',
                        recommendations: ['Pertahankan stok SKU terlaris'],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    );

    expect(res.status).toBe(200);
    // API key WAJIB di header x-goog-api-key, BUKAN di query URL
    expect(capturedUrl).not.toContain(fakeSecret);
    expect(capturedKey).toBe(fakeSecret);
    const bodyText = await res.text();
    expect(bodyText).not.toContain(fakeSecret);
    const json = JSON.parse(bodyText) as Record<string, unknown>;
    expect(json.provider).toBe('gemini');
    expect(json.mode).toBe('generative');
    expect(json.model).toBe('gemini-test-model');
  });

  it('menolak konfigurasi hilang (503), method salah (405), origin salah (403), & context kosong (400)', async () => {
    const missingEnv = await handleBiCopilotRequest(
      makeProxyRequest({ query: 'Omzet?', context: { periodDays: 30 } }),
      {},
    );
    expect(missingEnv.status).toBe(503);

    const wrongMethod = await handleBiCopilotRequest(
      makeProxyRequest({}, { method: 'GET' }),
      { GEMINI_API_KEY: 'k', GEMINI_MODEL: 'm' },
    );
    expect(wrongMethod.status).toBe(405);

    const badOrigin = await handleBiCopilotRequest(
      makeProxyRequest(
        { query: 'Omzet?', context: { periodDays: 30 } },
        { origin: 'https://evil.example' },
      ),
      { GEMINI_API_KEY: 'k', GEMINI_MODEL: 'm', AI_ALLOWED_ORIGIN: 'https://lajustok.pages.dev' },
    );
    expect(badOrigin.status).toBe(403);

    const emptyContext = await handleBiCopilotRequest(
      makeProxyRequest({ query: 'Omzet?', context: null }),
      { GEMINI_API_KEY: 'k', GEMINI_MODEL: 'm' },
    );
    expect(emptyContext.status).toBe(400);
  });

  it('menangani HTTP 429, HTTP 500, timeout, dan invalid JSON dari Gemini tanpa crash', async () => {
    const env = { GEMINI_API_KEY: 'k', GEMINI_MODEL: 'gemini-test-model' };
    const reqBody = { query: 'Omzet?', context: { periodDays: 30 } };

    const r429 = await handleBiCopilotRequest(
      makeProxyRequest(reqBody),
      env,
      async () => new Response('quota', { status: 429 }),
    );
    expect(r429.status).toBe(429);

    const r500 = await handleBiCopilotRequest(
      makeProxyRequest(reqBody),
      env,
      async () => new Response('boom', { status: 500 }),
    );
    expect(r500.status).toBe(502);

    const rTimeout = await handleBiCopilotRequest(makeProxyRequest(reqBody), env, async () => {
      const e = new Error('aborted');
      e.name = 'AbortError';
      throw e;
    });
    expect(rTimeout.status).toBe(504);

    const rBadJson = await handleBiCopilotRequest(
      makeProxyRequest(reqBody),
      env,
      async () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{not-valid-json' }] } }],
          }),
          { status: 200 },
        ),
    );
    expect(rBadJson.status).toBe(502);
  });
});

describe('Stage 5 — Hybrid Routing & Numeric Grounding Guard (biCopilotService.ts)', () => {
  it('menerima jawaban Gemini yang angkanya cocok dengan context & memberi label Gemini', async () => {
    const seed = createSeedState(REF_DATE);
    const kpi = computePeriodKpiSummary(seed, 30, REF_DATE);
    const res = await queryBiCopilot(seed, 'Bagaimana performa penjualan?', 30, {
      ...OWNER_OPTS,
      proxyUrl: '/api/bi-copilot',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            provider: 'gemini',
            mode: 'generative',
            model: 'gemini-test-model',
            headline: `Omzet 30 hari adalah ${formatRupiah(kpi.totalRevenue)}`,
            summary: `Laba kotor bersih ${formatRupiah(kpi.grossProfit)} selama 30 hari.`,
            recommendations: ['Pantau batch yang mendekati kedaluwarsa'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    expect(res.provider).toBe('gemini');
    expect(res.mode).toBe('generative');
    expect(res.engineLabel).toContain('Gemini Generative AI');
    expect(res.fallbackReason).toBeUndefined();
  });

  it('menolak jawaban Gemini dengan angka fiktif (unverified) & fallback ke Local Analytics', async () => {
    const seed = createSeedState(REF_DATE);
    const res = await queryBiCopilot(seed, 'Bagaimana performa penjualan?', 30, {
      ...OWNER_OPTS,
      proxyUrl: '/api/bi-copilot',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            provider: 'gemini',
            mode: 'generative',
            headline: 'Omzet melonjak menjadi Rp999.999.000',
            summary: 'Margin meningkat drastis menjadi 88,5%.',
            recommendations: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    expect(res.provider).toBe('local-analytics');
    expect(res.mode).toBe('rule-based');
    expect(res.fallbackReason).toMatch(/tidak terverifikasi/i);
  });

  it('fallback bersih pada HTTP 429, invalid schema, invalid JSON, & network error', async () => {
    const seed = createSeedState(REF_DATE);

    const f429 = await queryBiCopilot(seed, 'Omzet?', 30, {
      ...OWNER_OPTS,
      proxyUrl: '/api/bi-copilot',
      fetchImpl: async () => new Response('rate limit', { status: 429 }),
    });
    expect(f429.provider).toBe('local-analytics');
    expect(f429.fallbackReason).toMatch(/batas permintaan/i);
    expect(f429.fallbackReason).not.toMatch(/HTTP\s*429/i);

    const fBadSchema = await queryBiCopilot(seed, 'Omzet?', 30, {
      ...OWNER_OPTS,
      proxyUrl: '/api/bi-copilot',
      fetchImpl: async () => new Response(JSON.stringify({ wrong: true }), { status: 200 }),
    });
    expect(fBadSchema.provider).toBe('local-analytics');
    expect(fBadSchema.fallbackReason).toMatch(/Skema respons/i);

    const fBadJson = await queryBiCopilot(seed, 'Omzet?', 30, {
      ...OWNER_OPTS,
      proxyUrl: '/api/bi-copilot',
      fetchImpl: async () => new Response('not json at all', { status: 200 }),
    });
    expect(fBadJson.provider).toBe('local-analytics');
    expect(fBadJson.fallbackReason).toMatch(/JSON/i);

    const fNet = await queryBiCopilot(seed, 'Omzet?', 30, {
      ...OWNER_OPTS,
      proxyUrl: '/api/bi-copilot',
      fetchImpl: async () => {
        throw new TypeError('NetworkError');
      },
    });
    expect(fNet.provider).toBe('local-analytics');
    expect(fNet.fallbackReason).toMatch(/NetworkError/);
  });

  it('membedakan MAX_TOKENS, empty response, malformed JSON, & mem-parse markdown fenced JSON / thought parts', async () => {
    const env = { GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-3.5-flash-lite', AI_ALLOWED_ORIGIN: 'https://lajustok.pages.dev' };
    const req = () =>
      makeProxyRequest(
        { query: 'Ringkasan', context: { periodDays: 30 } },
        { origin: 'https://lajustok.pages.dev' },
      );

    const maxTokRes = await handleBiCopilotRequest(req(), env, async () =>
      new Response(
        JSON.stringify({
          candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"headline":"terpotong' }] } }],
        }),
        { status: 200 },
      ),
    );
    expect(maxTokRes.status).toBe(502);
    expect(((await maxTokRes.json()) as { error: string }).error).toBe('MODEL_OUTPUT_TRUNCATED');

    const emptyRes = await handleBiCopilotRequest(req(), env, async () =>
      new Response(JSON.stringify({ candidates: [] }), { status: 200 }),
    );
    expect(emptyRes.status).toBe(502);
    expect(((await emptyRes.json()) as { error: string }).error).toBe('EMPTY_MODEL_RESPONSE');

    const malformedRes = await handleBiCopilotRequest(req(), env, async () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'bukan json sama sekali' }] } }],
        }),
        { status: 200 },
      ),
    );
    expect(malformedRes.status).toBe(502);
    expect(((await malformedRes.json()) as { error: string }).error).toBe('INVALID_MODEL_RESPONSE');

    const fencedRes = await handleBiCopilotRequest(req(), env, async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  { thought: true, text: 'reasoning internal bukan json' },
                  {
                    text: '```json\n{"headline":"OK","summary":"Valid","recommendations":["A"]}\n```',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    expect(fencedRes.status).toBe(200);
    const fencedJson = (await fencedRes.json()) as { provider: string; headline: string };
    expect(fencedJson.provider).toBe('gemini');
    expect(fencedJson.headline).toBe('OK');
  });

  it('Resilience: fail-fast tanpa retry berulang pada upstream 503/502/504/400/429 & malformed JSON', async () => {
    const env = {
      GEMINI_API_KEY: 'TEST_SECRET_NEVER_LEAK',
      GEMINI_MODEL: 'gemini-3.5-flash-lite',
      AI_ALLOWED_ORIGIN: 'https://lajustok.pages.dev',
    };
    const req = () =>
      makeProxyRequest(
        { query: 'Omzet?', context: { periodDays: 30 } },
        { origin: 'https://lajustok.pages.dev' },
      );

    // Upstream 503 -> fail-fast 1 attempt (zero wasted retries), returns 502 with upstream status
    let fail503Count = 0;
    const fail503 = await handleBiCopilotRequest(req(), env, async () => {
      fail503Count += 1;
      return new Response('unavailable', { status: 503 });
    });
    expect(fail503Count).toBe(1);
    expect(fail503.status).toBe(502);
    const json503 = (await fail503.json()) as { error: string; status: number; attempts: number };
    expect(json503.error).toBe('UPSTREAM_ERROR');
    expect(json503.status).toBe(503);
    expect(json503.attempts).toBe(1);

    // Upstream 502 -> fail-fast 1 attempt
    let fail502Count = 0;
    const fail502 = await handleBiCopilotRequest(req(), env, async () => {
      fail502Count += 1;
      return new Response('bad gateway', { status: 502 });
    });
    expect(fail502Count).toBe(1);
    expect(fail502.status).toBe(502);
    const json502 = (await fail502.json()) as { error: string; status: number; attempts: number };
    expect(json502.error).toBe('UPSTREAM_ERROR');
    expect(json502.status).toBe(502);
    expect(json502.attempts).toBe(1);

    // Upstream timeout -> fail-fast 1 attempt, returns 504
    let timeoutCount = 0;
    const failTimeout = await handleBiCopilotRequest(req(), env, async () => {
      timeoutCount += 1;
      const err = new Error('timeout');
      err.name = 'AbortError';
      throw err;
    });
    expect(timeoutCount).toBe(1);
    expect(failTimeout.status).toBe(504);
    const jsonTimeout = (await failTimeout.json()) as { error: string; attempts: number };
    expect(jsonTimeout.error).toBe('UPSTREAM_TIMEOUT');
    expect(jsonTimeout.attempts).toBe(1);

    // Non-retryable 400 -> only 1 attempt
    let badReqCount = 0;
    const noRetry400 = await handleBiCopilotRequest(req(), env, async () => {
      badReqCount += 1;
      return new Response('bad request', { status: 400 });
    });
    expect(badReqCount).toBe(1);
    expect(noRetry400.status).toBe(502);

    // Non-retryable 429 -> only 1 attempt, preserves HTTP 429
    let rateCount = 0;
    const noRetry429 = await handleBiCopilotRequest(req(), env, async () => {
      rateCount += 1;
      return new Response('quota exceeded', { status: 429 });
    });
    expect(rateCount).toBe(1);
    expect(noRetry429.status).toBe(429);

    // Malformed model JSON -> 1 attempt only
    let badJsonCount = 0;
    const noRetryMalformed = await handleBiCopilotRequest(req(), env, async () => {
      badJsonCount += 1;
      return new Response(
        JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'not-json' }] } }] }),
        { status: 200 },
      );
    });
    expect(badJsonCount).toBe(1);
    expect(noRetryMalformed.status).toBe(502);
    expect(((await noRetryMalformed.json()) as { error: string; attempts: number }).error).toBe(
      'INVALID_MODEL_RESPONSE',
    );
  });

  it('Resilience client: fallback cepat ke Analisis lokal akurat pada 503/502/timeout & jujur untuk pertanyaan tidak didukung', async () => {
    const seed = createSeedState(REF_DATE);
    const kpi = computePeriodKpiSummary(seed, 30, REF_DATE);

    // 503 -> Local Analytics with exact revenue & 1 fetch call
    let calls503 = 0;
    const f503 = await queryBiCopilot(seed, 'Bagaimana performa penjualan 30 hari terakhir?', 30, {
      ...OWNER_OPTS,
      proxyUrl: '/api/bi-copilot',
      fetchImpl: async () => {
        calls503 += 1;
        return new Response(JSON.stringify({ error: 'UPSTREAM_ERROR', status: 503, attempts: 1 }), { status: 503 });
      },
    });
    expect(calls503).toBe(1);
    expect(f503.provider).toBe('local-analytics');
    expect(f503.mode).toBe('rule-based');
    expect(f503.answer).toContain(formatRupiah(kpi.totalRevenue));
    expect(f503.fallbackReason).toMatch(/Analisis lokal/i);
    expect(f503.fallbackReason).not.toMatch(/HTTP\s*50[234]/i);

    // 502 -> Local Analytics with exact revenue & 1 fetch call
    let calls502 = 0;
    const f502 = await queryBiCopilot(seed, 'Bagaimana performa penjualan 30 hari terakhir?', 30, {
      ...OWNER_OPTS,
      proxyUrl: '/api/bi-copilot',
      fetchImpl: async () => {
        calls502 += 1;
        return new Response(JSON.stringify({ error: 'UPSTREAM_ERROR', status: 503, attempts: 1 }), { status: 502 });
      },
    });
    expect(calls502).toBe(1);
    expect(f502.provider).toBe('local-analytics');
    expect(f502.answer).toContain(formatRupiah(kpi.totalRevenue));
    expect(f502.fallbackReason).toMatch(/Analisis lokal/i);
    expect(f502.fallbackReason).not.toMatch(/HTTP\s*50[234]/i);

    // Timeout -> Local Analytics cleanly without hanging
    const fTimeout = await queryBiCopilot(seed, 'Bagaimana performa penjualan 30 hari terakhir?', 30, {
      ...OWNER_OPTS,
      proxyUrl: '/api/bi-copilot',
      timeoutMs: 50,
      fetchImpl: async (_u, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const e = new Error('aborted');
            e.name = 'AbortError';
            reject(e);
          });
        }),
    });
    expect(fTimeout.provider).toBe('local-analytics');
    expect(fTimeout.fallbackReason).toMatch(/batas waktu|timeout/i);
    expect(fTimeout.answer).toContain(formatRupiah(kpi.totalRevenue));

    // Pertanyaan tidak didukung dijaga di lokal tanpa diteruskan ke Gemini -> isInsufficientData=true & tidak mengarang angka
    let unsupportedCalledFetch = false;
    const fUnsupported = await queryBiCopilot(seed, 'Prediksi laba bersih setelah biaya listrik bulan depan?', 30, {
      ...OWNER_OPTS,
      proxyUrl: '/api/bi-copilot',
      fetchImpl: async () => {
        unsupportedCalledFetch = true;
        return new Response('unavailable', { status: 503 });
      },
    });
    expect(unsupportedCalledFetch).toBe(false);
    expect(fUnsupported.provider).toBe('local-analytics');
    expect(fUnsupported.isInsufficientData).toBe(true);
    expect(fUnsupported.queryStatus).toBe('insufficient');
  });

  it('Stage 2: proxy membersihkan nama field internal & mengirim instruksi tanggal/ranking eksplisit ke Gemini', async () => {
    let capturedSystemText = '';
    let capturedTemperature: number | undefined;
    const res = await handleBiCopilotRequest(
      makeProxyRequest({
        query: 'Berapa risiko kedaluwarsa 30 hari?',
        context: {
          timezone: 'Asia/Jakarta',
          referenceDate: '2026-12-23',
          referenceDateLabel: '23 Des 2026',
          periodDays: 30,
          periodRangeLabel: '24 Nov 2026 – 23 Des 2026',
          defaultRankingMetric: 'revenue',
          requestedRankingMetric: 'revenue',
        },
      }),
      { GEMINI_API_KEY: 'TEST_SECRET_NEVER_LEAK', GEMINI_MODEL: 'gemini-test-model' },
      async (_url, init) => {
        const parsedReq = JSON.parse(String(init?.body)) as {
          systemInstruction?: { parts?: { text?: string }[] };
          generationConfig?: { temperature?: number };
        };
        capturedSystemText = parsedReq.systemInstruction?.parts?.[0]?.text ?? '';
        capturedTemperature = parsedReq.generationConfig?.temperature;
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        headline: 'Risiko expiringSoon',
                        summary:
                          'Terdapat 4 batch segera kedaluwarsa (expiringSoon) dengan nilai berisiko (atRiskValue) Rp2.107.000; prevRevenue dan prevGrossProfit bernilai Rp0.',
                        recommendations: ['Tindak lanjuti lowStockTop segera.'],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        );
      },
    );

    expect(res.status).toBe(200);
    expect(capturedTemperature).toBe(0);
    expect(capturedSystemText).toContain('Ringkasan kondisi');
    expect(capturedSystemText).toContain('Temuan utama');
    expect(capturedSystemText).toContain('Analisis berdasarkan data');
    expect(capturedSystemText).toContain('Rekomendasi tindakan');
    expect(capturedSystemText).toContain('Asia/Jakarta');
    expect(capturedSystemText).toContain('calendar_mtd');
    expect(capturedSystemText).toContain('previous_calendar_month');
    expect(capturedSystemText).toContain('comparisonPeriod');
    expect(capturedSystemText).toContain('referenceDateLabel');
    expect(capturedSystemText).toContain('topProductsByRevenue');
    expect(capturedSystemText).toContain('topProductsByQty');
    expect(capturedSystemText).toContain('topProductsByGrossProfit');

    const json = (await res.json()) as {
      headline: string;
      summary: string;
      recommendations: string[];
    };
    expect(json.headline).not.toContain('expiringSoon');
    expect(json.summary).not.toContain('expiringSoon');
    expect(json.summary).not.toContain('atRiskValue');
    expect(json.summary).not.toContain('prevRevenue');
    expect(json.summary).not.toContain('prevGrossProfit');
    expect(json.summary).toContain('Rp2.107.000');
    expect(json.recommendations[0]).not.toContain('lowStockTop');
    expect(json.recommendations[0]).toContain('daftar produk stok menipis');
  });
});
