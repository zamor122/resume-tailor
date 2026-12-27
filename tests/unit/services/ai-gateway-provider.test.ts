import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const createMock = vi.fn();
const constructorMock = vi.fn();

vi.mock('openai', () => ({
  default: class {
    chat = { completions: { create: createMock } };
    constructor(opts: unknown) {
      constructorMock(opts);
    }
  },
}));

import { AiGatewayProvider } from '@/app/services/providers/ai-gateway';
import { TokenPassLimitError } from '@/app/services/tokenPass';

describe('AiGatewayProvider (ART-148)', () => {
  const savedKey = process.env.AI_GATEWAY_API_KEY;

  beforeEach(() => {
    process.env.AI_GATEWAY_API_KEY = 'scoped-test-key-not-real';
    createMock.mockReset();
    constructorMock.mockReset();
  });

  afterEach(() => {
    if (savedKey === undefined) delete process.env.AI_GATEWAY_API_KEY;
    else process.env.AI_GATEWAY_API_KEY = savedKey;
  });

  it('points the OpenAI SDK at the gateway with retries disabled', () => {
    new AiGatewayProvider('zai/glm-5.3');
    expect(constructorMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseURL: 'https://ai-gateway.vercel.sh/v1',
        maxRetries: 0,
      })
    );
  });

  it('refuses non-featured models before any request', () => {
    expect(() => new AiGatewayProvider('openai/gpt-4o')).toThrow(
      /not a Token Pass featured model/
    );
    expect(createMock).not.toHaveBeenCalled();
  });

  it('throws when the scoped key is missing', () => {
    delete process.env.AI_GATEWAY_API_KEY;
    expect(() => new AiGatewayProvider('zai/glm-5.3')).toThrow(
      /AI_GATEWAY_API_KEY is not defined/
    );
  });

  it('returns text + usage including gateway-reported cost', async () => {
    createMock.mockResolvedValue({
      choices: [{ message: { content: 'tailored synthetic' } }],
      usage: {
        prompt_tokens: 200,
        completion_tokens: 80,
        total_tokens: 280,
        cost: 0.0012,
      },
    });
    const provider = new AiGatewayProvider('deepseek/deepseek-v4.1-flash');
    const res = await provider.generateContent('synthetic prompt', {
      temperature: 0,
    });
    expect(res.text).toBe('tailored synthetic');
    expect(res.usage).toMatchObject({
      promptTokens: 200,
      completionTokens: 80,
      costUsd: 0.0012,
    });
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'deepseek/deepseek-v4.1-flash' })
    );
  });

  it('maps 429 pacing hard stop to TokenPassLimitError with retry-after', async () => {
    createMock.mockRejectedValue({
      status: 429,
      headers: { 'retry-after': '900' },
      message: 'pacing limit',
    });
    const provider = new AiGatewayProvider('zai/glm-5.3');
    await expect(provider.generateContent('x')).rejects.toMatchObject({
      name: 'TokenPassLimitError',
      status: 429,
      retryAfter: 900,
      quotaExceeded: true,
    });
    await expect(provider.generateContent('x')).rejects.toBeInstanceOf(
      TokenPassLimitError
    );
  });

  it('maps 403 monthly hard stop to TokenPassLimitError', async () => {
    createMock.mockRejectedValue({ status: 403, message: 'allowance used' });
    const provider = new AiGatewayProvider('zai/glm-5.3');
    await expect(provider.generateContent('x')).rejects.toMatchObject({
      name: 'TokenPassLimitError',
      status: 403,
      userMessage: expect.stringContaining('try again later'),
    });
  });

  it('passes through non-limit errors unchanged', async () => {
    const boom = new Error('gateway 500');
    createMock.mockRejectedValue(boom);
    const provider = new AiGatewayProvider('zai/glm-5.3');
    await expect(provider.generateContent('x')).rejects.toBe(boom);
  });
});
