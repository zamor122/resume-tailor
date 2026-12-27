import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const gatewayGenerate = vi.fn();
const geminiGenerate = vi.fn();

vi.mock('@/app/services/providers/ai-gateway', () => ({
  AiGatewayProvider: class {
    provider = 'gateway';
    constructor(public modelId: string) {}
    getModelId() {
      return this.modelId;
    }
    isAvailable() {
      return true;
    }
    generateContent(prompt: unknown, options?: unknown) {
      return gatewayGenerate(this.modelId, prompt, options);
    }
  },
}));

vi.mock('@/app/services/providers/gemini', () => ({
  GeminiProvider: class {
    provider = 'gemini';
    getModelId() {
      return 'gemini-2.5-flash';
    }
    isAvailable() {
      return true;
    }
    generateContent(prompt: unknown, options?: unknown) {
      return geminiGenerate(prompt, options);
    }
  },
}));

import { generateContentWithFallback } from '@/app/services/ai-provider';
import {
  isFeaturedGatewayModel,
  isTokenPassEnabled,
  resolveTokenPassModelKey,
  estimateTokenPassCostUsd,
} from '@/app/config/tokenPass';
import {
  classifyProvider,
  checkPayGate,
  resolveStepModel,
} from '@/app/runtime/cost-guard';
import {
  TokenPassLimitError,
  TokenPassQuotaError,
  isTokenPassHardStop,
  consumeTokenPassQuota,
  currentTokenPassActor,
  withTokenPassActor,
  tokenPassCacheKey,
  __resetTokenPassStateForTests,
} from '@/app/services/tokenPass';
import {
  runTokenPassEval,
  scoreTokenPassOutput,
  TOKEN_PASS_EVAL_FIXTURES,
} from '@/app/services/tokenPassEval';

const ENV_KEYS = [
  'TOKEN_PASS_ENABLED',
  'AI_GATEWAY_API_KEY',
  'GEMINI_API_KEY',
  'TOKEN_PASS_QUOTA_GUEST_PER_MINUTE',
] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  delete process.env.TOKEN_PASS_ENABLED;
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.TOKEN_PASS_QUOTA_GUEST_PER_MINUTE;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  __resetTokenPassStateForTests();
  gatewayGenerate
    .mockReset()
    .mockResolvedValue({
      text: 'gateway-ok',
      usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
    });
  geminiGenerate.mockReset().mockResolvedValue({ text: 'gemini-ok' });
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.restoreAllMocks();
});

function enableTokenPass() {
  process.env.TOKEN_PASS_ENABLED = '1';
  process.env.AI_GATEWAY_API_KEY = 'scoped-test-key-not-real';
}

describe('Token Pass config (ART-148/149)', () => {
  it('is off by default and needs flag AND key', () => {
    expect(isTokenPassEnabled()).toBe(false);
    process.env.TOKEN_PASS_ENABLED = '1';
    expect(isTokenPassEnabled()).toBe(false);
    process.env.AI_GATEWAY_API_KEY = 'scoped-test-key-not-real';
    expect(isTokenPassEnabled()).toBe(true);
  });

  it('routes audit/score to DeepSeek and tailor to GLM 5.3', () => {
    expect(resolveTokenPassModelKey('audit')).toBe(
      'gateway:deepseek/deepseek-v4.1-flash'
    );
    expect(resolveTokenPassModelKey('score')).toBe(
      'gateway:deepseek/deepseek-v4.1-flash'
    );
    expect(resolveTokenPassModelKey('tailor')).toBe('gateway:zai/glm-5.3');
    expect(resolveTokenPassModelKey('fast')).toBe('gateway:zai/glm-5.3-flash');
  });

  it('allowlists featured models and dated snapshots only', () => {
    expect(isFeaturedGatewayModel('deepseek/deepseek-v4.1-flash')).toBe(true);
    expect(isFeaturedGatewayModel('deepseek/deepseek-v4.1-flash-1214')).toBe(true);
    expect(isFeaturedGatewayModel('zai/glm-5.3')).toBe(true);
    expect(isFeaturedGatewayModel('moonshotai/kimi-k3')).toBe(true);
    expect(isFeaturedGatewayModel('openai/gpt-4o')).toBe(false);
    expect(isFeaturedGatewayModel('moonshotai/kimi-k3.1-pro')).toBe(false);
  });

  it('estimates allowance burn and returns null for unpriced models', () => {
    expect(estimateTokenPassCostUsd('zai/glm-5.3', 1_000_000, 0)).toBeCloseTo(1.4);
    expect(estimateTokenPassCostUsd('moonshotai/kimi-k3', 100, 100)).toBeNull();
  });
});

describe('cost guard — gateway classification and gate', () => {
  it('classifies gateway as token-pass', () => {
    expect(classifyProvider('gateway')).toBe('token-pass');
  });

  it('refuses gateway models while flag is off', () => {
    const res = checkPayGate('gateway:zai/glm-5.3', 'free');
    expect(res.allowed).toBe(false);
  });

  it('allows featured gateway models when enabled, refuses non-featured', () => {
    enableTokenPass();
    expect(checkPayGate('gateway:zai/glm-5.3', 'free').allowed).toBe(true);
    expect(checkPayGate('gateway:openai/gpt-4o', 'free').allowed).toBe(false);
  });

  it('resolveStepModel routes tailor→GLM, read/extract→DeepSeek when enabled', () => {
    enableTokenPass();
    expect(resolveStepModel('tailor')).toBe('gateway:zai/glm-5.3');
    expect(resolveStepModel('readResume')).toBe(
      'gateway:deepseek/deepseek-v4.1-flash'
    );
    expect(resolveStepModel('extractKeywords')).toBe(
      'gateway:deepseek/deepseek-v4.1-flash'
    );
    // Non-gateway user override cannot leak traffic back to legacy providers.
    expect(resolveStepModel('tailor', 'gemini:gemini-2.5-flash')).toBe(
      'gateway:zai/glm-5.3'
    );
    // Featured gateway override is honored.
    expect(resolveStepModel('tailor', 'gateway:moonshotai/kimi-k3')).toBe(
      'gateway:moonshotai/kimi-k3'
    );
  });
});

describe('generateContentWithFallback — Token Pass path', () => {
  it('flag off: existing providers serve, gateway untouched', async () => {
    const res = await generateContentWithFallback('synthetic prompt');
    expect(res.text).toBe('gemini-ok');
    expect(gatewayGenerate).not.toHaveBeenCalled();
  });

  it('flag on: audit task goes to DeepSeek, tailor task to GLM 5.3', async () => {
    enableTokenPass();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    await generateContentWithFallback('synthetic audit', undefined, {
      task: 'audit',
    });
    expect(gatewayGenerate).toHaveBeenCalledWith(
      'deepseek/deepseek-v4.1-flash',
      'synthetic audit',
      expect.anything()
    );
    await generateContentWithFallback('synthetic tailor', undefined, {
      task: 'tailor',
    });
    expect(gatewayGenerate).toHaveBeenLastCalledWith(
      'zai/glm-5.3',
      'synthetic tailor',
      expect.anything()
    );
    expect(geminiGenerate).not.toHaveBeenCalled();
  });

  it('flag on: 429 hard stop surfaces user message, NO legacy/payg fallback', async () => {
    enableTokenPass();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    gatewayGenerate.mockRejectedValue(new TokenPassLimitError(429, 600));
    await expect(
      generateContentWithFallback('synthetic prompt', undefined, { task: 'tailor' })
    ).rejects.toMatchObject({
      name: 'TokenPassLimitError',
      status: 429,
      quotaExceeded: true,
      userMessage: expect.stringContaining('try again'),
    });
    expect(geminiGenerate).not.toHaveBeenCalled();
  });

  it('flag on: 403 monthly hard stop surfaces, NO fallback', async () => {
    enableTokenPass();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    gatewayGenerate.mockRejectedValue(new TokenPassLimitError(403));
    await expect(
      generateContentWithFallback('synthetic prompt')
    ).rejects.toMatchObject({ status: 403 });
    expect(geminiGenerate).not.toHaveBeenCalled();
  });

  it('flag on: BYO session keys keep the legacy path', async () => {
    enableTokenPass();
    const res = await generateContentWithFallback(
      'synthetic prompt',
      undefined,
      undefined,
      { GEMINI_API_KEY: 'user-own-key' }
    );
    expect(res.text).toBe('gemini-ok');
    expect(gatewayGenerate).not.toHaveBeenCalled();
  });

  it('caches by input hash: second identical call spends no inference', async () => {
    enableTokenPass();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const first = await generateContentWithFallback('same synthetic input', undefined, {
      task: 'audit',
    });
    const second = await generateContentWithFallback('same synthetic input', undefined, {
      task: 'audit',
    });
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(second.text).toBe('gateway-ok');
    expect(gatewayGenerate).toHaveBeenCalledTimes(1);
    // Different input is a different cache entry.
    await generateContentWithFallback('different synthetic input', undefined, {
      task: 'audit',
    });
    expect(gatewayGenerate).toHaveBeenCalledTimes(2);
  });

  it('enforces per-actor quota before calling the gateway', async () => {
    enableTokenPass();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    process.env.TOKEN_PASS_QUOTA_GUEST_PER_MINUTE = '1';
    const actor = { id: 'ip:203.0.113.9', tier: 'guest' as const };
    await generateContentWithFallback('quota one', undefined, {
      quotaActor: actor,
    });
    await expect(
      generateContentWithFallback('quota two', undefined, { quotaActor: actor })
    ).rejects.toBeInstanceOf(TokenPassQuotaError);
    expect(gatewayGenerate).toHaveBeenCalledTimes(1);
  });

  it('usage log carries counts/model but never prompt content', async () => {
    enableTokenPass();
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    await generateContentWithFallback('SECRET-SYNTHETIC-RESUME-TEXT', undefined, {
      task: 'audit',
      quotaActor: { id: 'user:synthetic-1', tier: 'free' },
    });
    const line = String(info.mock.calls.at(-1)?.[0] || '');
    expect(line).not.toContain('SECRET-SYNTHETIC-RESUME-TEXT');
    expect(line).not.toContain('synthetic-1');
    const parsed = JSON.parse(line);
    expect(parsed).toMatchObject({
      event: 'token_pass_usage',
      model: 'deepseek/deepseek-v4.1-flash',
      task: 'audit',
      promptTokens: 100,
      completionTokens: 50,
      cached: false,
      status: 'ok',
    });
    expect(parsed.estimatedCostUsd).toBeGreaterThan(0);
  });
});

describe('hard-stop propagation (human flow)', () => {
  it('recognizes limit + quota errors, not ordinary failures', () => {
    expect(isTokenPassHardStop(new TokenPassLimitError(429))).toBe(true);
    expect(isTokenPassHardStop(new TokenPassLimitError(403))).toBe(true);
    expect(isTokenPassHardStop(new TokenPassQuotaError(60))).toBe(true);
    expect(isTokenPassHardStop(new Error('gateway 500'))).toBe(false);
    expect(isTokenPassHardStop(null)).toBe(false);
  });
});

describe('quota + cache key units', () => {
  it('actor context propagates through async generate calls', async () => {
    const seen = await withTokenPassActor(
      { id: 'user:synthetic-2', tier: 'free' },
      async () => {
        await Promise.resolve();
        return currentTokenPassActor();
      }
    );
    expect(seen).toEqual({ id: 'user:synthetic-2', tier: 'free' });
    expect(currentTokenPassActor()).toBeUndefined();
  });

  it('quota is a no-op without an actor (system calls)', () => {
    expect(() => consumeTokenPassQuota(undefined)).not.toThrow();
  });

  it('cache key changes with model/options, stable for same input', () => {
    const a = tokenPassCacheKey({ modelKey: 'gateway:zai/glm-5.3', prompt: 'x' });
    const b = tokenPassCacheKey({ modelKey: 'gateway:zai/glm-5.3', prompt: 'x' });
    const c = tokenPassCacheKey({
      modelKey: 'gateway:deepseek/deepseek-v4.1-flash',
      prompt: 'x',
    });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{64}$/); // 128-bit hash, edge-safe (no node:crypto)
  });
});

describe('quality eval harness (mocked generator)', () => {
  it('scores keyword coverage and penalizes invented numbers', () => {
    const fixture = TOKEN_PASS_EVAL_FIXTURES[0];
    const good = scoreTokenPassOutput({
      fixture,
      model: 'gateway:zai/glm-5.3',
      output: fixture.sourceResume,
    });
    expect(good.inventedNumbers).toEqual([]);
    expect(good.keywordCoverage).toBeGreaterThan(0.5);

    const lying = scoreTokenPassOutput({
      fixture,
      model: 'gateway:zai/glm-5.3',
      output: `${fixture.sourceResume} Grew revenue 999% for 12345 users.`,
    });
    expect(lying.inventedNumbers).toContain('999%');
    expect(lying.total).toBeLessThan(good.total);
  });

  it('compares models across synthetic fixtures with a mocked generator', async () => {
    const { scores, byModel } = await runTokenPassEval({
      fixtures: TOKEN_PASS_EVAL_FIXTURES,
      modelKeys: [
        'gateway:deepseek/deepseek-v4.1-flash',
        'gateway:zai/glm-5.3',
      ],
      generate: async (_modelKey, fixture) => ({
        text: `${fixture.sourceResume} ${fixture.expectedKeywords.join(' ')}`,
        usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
      }),
    });
    expect(scores).toHaveLength(4);
    expect(byModel['gateway:zai/glm-5.3'].meanKeywordCoverage).toBe(1);
    expect(byModel['gateway:deepseek/deepseek-v4.1-flash'].inventedNumberCount).toBe(0);
  });
});
