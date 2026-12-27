import type { AIProvider, ModelOptions, GenerateContentResult } from '@/app/types/model';
import { parseModelKey, getModelConfig, DEFAULT_MODEL, FALLBACK_MODELS } from '@/app/config/models';
import { checkPayGate } from '@/app/runtime/cost-guard';
import type { CostPolicy } from '@/app/runtime/types';
import { isRateLimitError as checkRateLimit } from './error-utils';
import { OpenAIProvider } from './providers/openai';
import { AnthropicProvider } from './providers/anthropic';
import { GeminiProvider } from './providers/gemini';
import { CerebrasProvider } from './providers/cerebras';
import { DeepSeekProvider } from './providers/deepseek';
import { GroqProvider } from './providers/groq';
import { MistralProvider } from './providers/mistral';
import { HuggingFaceProvider } from './providers/huggingface';
import { OpenRouterProvider } from './providers/openrouter';
import { ClineProvider } from './providers/cline';
import { AiGatewayProvider } from './providers/ai-gateway';
import {
  isFeaturedGatewayModel,
  isTokenPassEnabled,
  resolveTokenPassModelKey,
} from '@/app/config/tokenPass';
import {
  consumeTokenPassQuota,
  currentTokenPassActor,
  getTokenPassCached,
  isTokenPassLimitError,
  logTokenPassUsage,
  setTokenPassCached,
  tokenPassCacheKey,
  TokenPassQuotaError,
} from './tokenPass';
import { stripModelThinking } from '@/app/utils/stripModelThinking';
import { recordLangfuseGeneration, currentLangfuseTrace } from './observability/langfuse';

export { isRateLimitError, isModelUnavailableError } from './error-utils';

export class AIProviderError extends Error {
  status?: number;
  retryAfter?: number;
  quotaExceeded?: boolean;

  constructor(
    message: string,
    status?: number,
    retryAfter?: number,
    quotaExceeded?: boolean
  ) {
    super(message);
    this.name = 'AIProviderError';
    this.status = status;
    this.retryAfter = retryAfter;
    this.quotaExceeded = quotaExceeded;
  }
}

export function createProvider(
  provider: string,
  modelId: string,
  apiKey?: string
): AIProvider {
  switch (provider) {
    case 'openai':
      return new OpenAIProvider(modelId, apiKey);
    case 'anthropic':
      return new AnthropicProvider(modelId, apiKey);
    case 'gemini':
      return new GeminiProvider(modelId, apiKey);
    case 'cerebras':
      return new CerebrasProvider(modelId, apiKey);
    case 'deepseek':
      return new DeepSeekProvider(modelId, apiKey);
    case 'groq':
      return new GroqProvider(modelId, apiKey);
    case 'mistral':
      return new MistralProvider(modelId, apiKey);
    case 'huggingface':
      return new HuggingFaceProvider(modelId, apiKey);
    case 'openrouter':
      return new OpenRouterProvider(modelId, apiKey);
    case 'cline':
      return new ClineProvider(modelId, apiKey);
    case 'gateway':
      return new AiGatewayProvider(modelId, apiKey);
    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}

export async function getModelProvider(
  modelKey?: string,
  sessionApiKeys?: Record<string, string>
): Promise<AIProvider> {
  const key = modelKey || DEFAULT_MODEL;
  const config = getModelConfig(key);
  if (!config) {
    throw new Error(`Unknown model: ${key}`);
  }
  const { provider, modelId } = parseModelKey(key);
  const apiKey =
    sessionApiKeys?.[config.apiKeyEnvVar || ''] ||
    (config.apiKeyEnvVar ? process.env[config.apiKeyEnvVar] : undefined);
  return createProvider(provider, modelId, apiKey as string | undefined);
}

/**
 * Token Pass path (ART-148/149). Single gateway attempt on a featured model:
 * cache → quota → call → usage log. A 429/403 hard stop (or any gateway
 * failure) propagates to the caller — there is NO fallback to legacy or
 * pay-as-you-go providers while the flag is on. Existing providers are the
 * fallback only when the flag is off (the legacy chain below).
 */
async function generateViaTokenPass(
  prompt: string | string[],
  modelKey: string | undefined,
  options?: ModelOptions
): Promise<GenerateContentResult> {
  const task = options?.task || 'general';
  const routedKey =
    modelKey?.startsWith('gateway:') &&
    isFeaturedGatewayModel(modelKey.slice('gateway:'.length))
      ? modelKey
      : resolveTokenPassModelKey(task);
  const modelId = routedKey.slice('gateway:'.length);
  const actor = options?.quotaActor || currentTokenPassActor();
  const startedAt = Date.now();

  const cacheKey = tokenPassCacheKey({ modelKey: routedKey, prompt, options });
  const cached = getTokenPassCached(cacheKey);
  if (cached) {
    logTokenPassUsage({
      modelId,
      task,
      actor,
      result: cached,
      cached: true,
      latencyMs: Date.now() - startedAt,
      status: 'cache_hit',
    });
    return cached;
  }

  try {
    consumeTokenPassQuota(actor);
  } catch (err) {
    if (err instanceof TokenPassQuotaError) {
      logTokenPassUsage({
        modelId,
        task,
        actor,
        cached: false,
        latencyMs: Date.now() - startedAt,
        status: 'quota',
      });
    }
    throw err;
  }

  const provider = new AiGatewayProvider(modelId);
  try {
    // Same per-model ceiling as the cline penny path: gateway featured
    // models can reason for a while on tailoring prompts.
    let timer: NodeJS.Timeout | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Model ${routedKey} timed out after 45000ms`)),
        45_000
      );
    });
    const resultPromise = provider.generateContent(prompt, options).finally(() => {
      if (timer) clearTimeout(timer);
    });
    const result = await Promise.race([resultPromise, timeoutPromise]);
    const finalResult: GenerateContentResult = {
      ...result,
      text: stripModelThinking(result.text),
      model: routedKey,
      cached: false,
    };
    setTokenPassCached(cacheKey, finalResult);
    logTokenPassUsage({
      modelId,
      task,
      actor,
      result: finalResult,
      cached: false,
      latencyMs: Date.now() - startedAt,
      status: 'ok',
    });
    return finalResult;
  } catch (err) {
    logTokenPassUsage({
      modelId,
      task,
      actor,
      cached: false,
      latencyMs: Date.now() - startedAt,
      status: isTokenPassLimitError(err)
        ? err.status === 429
          ? 'limit_429'
          : 'limit_403'
        : 'error',
    });
    // Hard stop or gateway failure: surface it. Never pay-as-you-go.
    throw err;
  }
}

export async function generateContentWithFallback(
  prompt: string | string[],
  modelKey?: string,
  options?: ModelOptions,
  sessionApiKeys?: Record<string, string>,
  fallbackModels?: string[]
): Promise<GenerateContentResult> {
  // Token Pass enabled → gateway-only for operator-funded inference. A caller
  // supplying its own API keys (BYO) keeps the legacy path on its own dime.
  const hasByoKeys =
    sessionApiKeys && Object.keys(sessionApiKeys).length > 0;
  if (isTokenPassEnabled() && !hasByoKeys) {
    return generateViaTokenPass(prompt, modelKey, options);
  }
  const clineBackups =
    modelKey?.startsWith('cline:') && process.env.CLINE_API_KEY
      ? [
          'cline:cline-pass/kimi-k3',
          'cline:cline-pass/minimax-m3.1-flash',
          'cline:cline-pass/qwen3.8-max',
        ]
      : [];

  const modelsToTry = [
    modelKey,
    ...clineBackups,
    DEFAULT_MODEL,
    ...(fallbackModels || FALLBACK_MODELS),
    // NOTE: deliberately no paid provider in this default tail — the cost guard
    // below is what decides whether a paid model may ever be attempted.
    // Dead model ids (gemini-1.5-flash, groq:llama-3.3-70b-versatile, cerebras:*)
    // were removed per the live liveness probe (tests/integration/model-probe.test.ts).
  ].filter(Boolean) as string[];

  // Deduplicate while preserving priority order, then enforce the cost policy.
  //
  // Cost guard (AUDIT.md F10): applied at this single choke point, so it covers
  // the agent path and every API route — not just the runtime executor. A caller
  // that supplies its own API keys has opted in to paid models; otherwise the
  // policy is zero-cost, so a stray OPENAI_API_KEY (or similar) in the
  // environment can never silently buy inference. Free and penny models always
  // pass; penny models additionally require their server-side key.
  const costPolicy: CostPolicy =
    sessionApiKeys && Object.keys(sessionApiKeys).length > 0 ? 'paid' : 'free';

  const uniqueModels = Array.from(new Set(modelsToTry)).filter(
    (model) => checkPayGate(model, costPolicy, sessionApiKeys).allowed
  );

  let lastError: unknown = null;

  for (const model of uniqueModels) {
    try {
      const config = getModelConfig(model);
      if (!config) continue;

      // Skip models requiring an API key when neither session nor environment has the key
      if (config.requiresApiKey && config.apiKeyEnvVar) {
        const hasKey = !!(sessionApiKeys?.[config.apiKeyEnvVar] || process.env[config.apiKeyEnvVar]);
        if (!hasKey) {
          continue;
        }
      }

      const provider = await getModelProvider(model, sessionApiKeys);
      if (!provider.isAvailable()) {
        continue;
      }
      // Trace EVERY attempt, not just the winner: the model actually used, the raw prompt and
      // completion, latency and usage. A silent fallback (or a slow call) is the single most
      // valuable thing to see here — it is exactly what was invisible when a node took 18s.
      const callStartedAt = Date.now();
      const promptText = Array.isArray(prompt) ? prompt.join("\n\n") : prompt;
      try {
        // ART-086: Tight 12s per-model timeout prevents two slow upstream fallbacks from exhausting Vercel's 60s budget
        const timeoutMs = model.startsWith("cline:") ? 45_000 : 12_000;
        let timer: NodeJS.Timeout | null = null;
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Model ${model} timed out after ${timeoutMs}ms`)), timeoutMs);
        });
        const resultPromise = provider.generateContent(prompt, options).finally(() => {
          if (timer) clearTimeout(timer);
        });
        const result = await Promise.race([resultPromise, timeoutPromise]);
        recordLangfuseGeneration({
          traceId: currentLangfuseTrace() || "unattributed",
          name: "llm.generate",
          model,
          prompt: promptText,
          completion: result.text,
          startTime: callStartedAt,
          endTime: Date.now(),
          usage: result.usage
            ? {
                input: result.usage.promptTokens,
                output: result.usage.completionTokens,
                total: result.usage.totalTokens,
              }
            : undefined,
        });
        return {
          ...result,
          text: stripModelThinking(result.text),
        };
      } catch (callErr) {
        recordLangfuseGeneration({
          traceId: currentLangfuseTrace() || "unattributed",
          name: "llm.generate",
          model,
          prompt: promptText,
          startTime: callStartedAt,
          endTime: Date.now(),
          level: "ERROR",
          metadata: { fallbackTriggered: true, error: callErr instanceof Error ? callErr.message : String(callErr) },
        });
        throw callErr;
      }
    } catch (err) {
      console.warn(`[AIProvider] Model ${model} failed, falling back to next provider:`, err instanceof Error ? err.message : err);
      // (the failure itself was already traced above, with fallbackTriggered: true)
      lastError = err;
      // Continue loop to attempt next provider
    }
  }

  throw lastError || new Error('All configured AI models failed to respond.');
}
