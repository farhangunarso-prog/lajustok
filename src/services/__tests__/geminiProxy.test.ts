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
    expect(f429.fallbackReason).toMatch(/429/);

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

  it('Stage 5.37: retry 1x untuk upstream 503 transien, tidak retry 400/429, dan kembalikan 502 + attempts jika gagal berulang', async () => {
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

    // Transient 503 -> succeeds on 2nd attempt
    let callCount = 0;
    const retryOk = await handleBiCopilotRequest(req(), env, async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response('unavailable', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      headline: 'Berhasil setelah retry',
                      summary: 'Respons Gemini pulih dari 503 transien.',
                      recommendations: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    });
    expect(callCount).toBe(2);
    expect(retryOk.status).toBe(200);
    const retryBody = await retryOk.text();
    expect(retryBody).not.toContain('TEST_SECRET_NEVER_LEAK');

    // Persistent 503 -> stops after 2 attempts with HTTP 502 & upstream status
    let failCount = 0;
    const retryFail = await handleBiCopilotRequest(req(), env, async () => {
      failCount += 1;
      return new Response('unavailable', { status: 503 });
    });
    expect(failCount).toBe(2);
    expect(retryFail.status).toBe(502);
    const failJson = (await retryFail.json()) as { error: string; status: number; attempts: number };
    expect(failJson.error).toBe('UPSTREAM_ERROR');
    expect(failJson.status).toBe(503);
    expect(failJson.attempts).toBe(2);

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

    // Malformed model JSON -> 1 attempt only (no retry on schema/parse error)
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
