// Bare specifier (not node:async_hooks): Next's Edge runtime polyfills
// AsyncLocalStorage for 'async_hooks', while 'node:async_hooks' fails the
// build for edge routes that import the AI provider chain.
import { AsyncLocalStorage } from 'async_hooks';
import type { GenerateContentResult, ModelOptions } from '@/app/types/model';
import {
  estimateTokenPassCostUsd,
  type TokenPassTask,
} from '@/app/config/tokenPass';

/**
 * Token Pass runtime guards (ART-148/149): hard-stop error surface, response
 * cache, per-user/IP quotas, and content-free usage logging.
 *
 * Privacy: prompts/resume content are never logged or persisted here. The
 * cache key is a hash of the input; cached response text lives only in
 * process memory with a bounded size and TTL.
 *
 * Edge-compatible by necessity: several tool routes run on the Edge runtime
 * and import the AI provider chain, so this module must not import
 * node:crypto / node:async_hooks (that broke `next build` page-data
 * collection for /api/ai-detection). Hashing is cyrb53 (cache/fingerprint
 * use only, not security) and AsyncLocalStorage is used only when the
 * runtime provides it globally.
 */

function hashString(input: string, seed = 0): string {
  // cyrb53 — fast, good avalanche, synchronous in every runtime.
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/** 128-bit hash (4 seeds) — collision-safe for a 200-entry cache. */
function hash128(input: string): string {
  return [0, 1, 2, 3].map((seed) => hashString(input, seed)).join('');
}

// ---------------------------------------------------------------------------
// Hard-stop errors (429 pacing / 403 monthly allowance)
// ---------------------------------------------------------------------------

export class TokenPassLimitError extends Error {
  status: 429 | 403;
  retryAfter?: number;
  quotaExceeded = true;
  /** Safe to show to the user verbatim. */
  userMessage: string;

  constructor(status: 429 | 403, retryAfter?: number) {
    const userMessage =
      status === 429
        ? 'Our AI is at capacity right now. Please wait a few minutes and try again — your work so far is saved.'
        : 'Our AI capacity for this period is used up. Please try again later — your work so far is saved.';
    super(userMessage);
    this.name = 'TokenPassLimitError';
    this.status = status;
    this.retryAfter = retryAfter;
    this.userMessage = userMessage;
  }
}

export function isTokenPassLimitError(err: unknown): err is TokenPassLimitError {
  return err instanceof TokenPassLimitError;
}

/**
 * Hard stops that must reach the user as a retry message instead of being
 * swallowed by agent-node fallbacks (which would silently return the
 * original resume as if it had been tailored).
 */
export function isTokenPassHardStop(err: unknown): boolean {
  return err instanceof TokenPassLimitError || err instanceof TokenPassQuotaError;
}

// ---------------------------------------------------------------------------
// Actor context (per-user/IP quota identity for the current request)
// ---------------------------------------------------------------------------

export interface TokenPassActor {
  id: string;
  tier: 'guest' | 'free' | 'paid';
}

interface ActorStorage {
  enterWith(actor: TokenPassActor): void;
  getStore(): TokenPassActor | undefined;
  run<T>(actor: TokenPassActor, fn: () => T): T;
}

// If the runtime's AsyncLocalStorage is a stub, actor context degrades to
// a no-op and quotas rely on explicit options.quotaActor — never a shared
// mutable fallback, which could leak one request's actor into another.
const actorStorage: ActorStorage = (() => {
  try {
    const storage = new AsyncLocalStorage<TokenPassActor>();
    if (
      typeof storage.enterWith === 'function' &&
      typeof storage.getStore === 'function' &&
      typeof storage.run === 'function'
    ) {
      return storage;
    }
  } catch {
    // fall through to no-op
  }
  return {
    enterWith: () => {},
    getStore: () => undefined,
    run: (_actor, fn) => fn(),
  };
})();

/**
 * Called by enforceDistributedRateLimit once the request's actor (user id or
 * hashed IP) is known, so downstream generate calls share one quota identity
 * without threading it through every route/agent node.
 */
export function setTokenPassActor(actor: TokenPassActor): void {
  actorStorage.enterWith(actor);
}

export function currentTokenPassActor(): TokenPassActor | undefined {
  return actorStorage.getStore();
}

/** Run fn with an explicit actor (tests, cron/system jobs). */
export function withTokenPassActor<T>(actor: TokenPassActor, fn: () => T): T {
  return actorStorage.run(actor, fn);
}

// ---------------------------------------------------------------------------
// Per-user/IP quotas (ART-149)
// ---------------------------------------------------------------------------

interface QuotaWindow {
  minute: number[];
  day: number[];
}

const quotaStore = new Map<string, QuotaWindow>();
const QUOTA_STORE_MAX = 10_000;

function quotaLimits(tier: TokenPassActor['tier']): {
  perMinute: number;
  perDay: number;
} {
  const env = (name: string, fallback: number) => {
    const n = parseInt(process.env[name] || '', 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  // Per generate-call caps (one tailoring run makes several calls), sized so
  // a real run fits comfortably while a farming loop hits the wall.
  switch (tier) {
    case 'paid':
      return {
        perMinute: env('TOKEN_PASS_QUOTA_PAID_PER_MINUTE', 60),
        perDay: env('TOKEN_PASS_QUOTA_PAID_PER_DAY', 2000),
      };
    case 'free':
      return {
        perMinute: env('TOKEN_PASS_QUOTA_FREE_PER_MINUTE', 30),
        perDay: env('TOKEN_PASS_QUOTA_FREE_PER_DAY', 300),
      };
    case 'guest':
    default:
      return {
        perMinute: env('TOKEN_PASS_QUOTA_GUEST_PER_MINUTE', 15),
        perDay: env('TOKEN_PASS_QUOTA_GUEST_PER_DAY', 60),
      };
  }
}

export class TokenPassQuotaError extends Error {
  status = 429;
  retryAfter: number;
  quotaExceeded = true;
  userMessage =
    'You have reached the AI usage limit for now. Please wait a bit and try again.';

  constructor(retryAfter: number) {
    super(
      'You have reached the AI usage limit for now. Please wait a bit and try again.'
    );
    this.name = 'TokenPassQuotaError';
    this.retryAfter = retryAfter;
  }
}

/**
 * Consume one unit of quota for the actor. Throws TokenPassQuotaError when
 * the per-minute or per-day cap is exceeded. No actor (internal/system
 * call) = no quota, by design; routes set the actor via apiSecurity.
 */
export function consumeTokenPassQuota(
  actor: TokenPassActor | undefined,
  now: number = Date.now()
): void {
  if (!actor) return;
  const limits = quotaLimits(actor.tier);
  const key = `${actor.tier}:${actor.id}`;
  let entry = quotaStore.get(key);
  if (!entry) {
    if (quotaStore.size >= QUOTA_STORE_MAX) quotaStore.clear();
    entry = { minute: [], day: [] };
    quotaStore.set(key, entry);
  }
  entry.minute = entry.minute.filter((ts) => ts > now - 60_000);
  entry.day = entry.day.filter((ts) => ts > now - 24 * 60 * 60_000);

  if (entry.minute.length >= limits.perMinute) {
    throw new TokenPassQuotaError(
      Math.max(1, Math.ceil((entry.minute[0] + 60_000 - now) / 1000))
    );
  }
  if (entry.day.length >= limits.perDay) {
    throw new TokenPassQuotaError(
      Math.max(1, Math.ceil((entry.day[0] + 24 * 60 * 60_000 - now) / 1000))
    );
  }
  entry.minute.push(now);
  entry.day.push(now);
}

// ---------------------------------------------------------------------------
// Response cache by input hash (ART-149)
// ---------------------------------------------------------------------------

interface CacheEntry {
  result: GenerateContentResult;
  expiresAt: number;
}

const responseCache = new Map<string, CacheEntry>();
const CACHE_MAX_ENTRIES = 200;

function cacheTtlMs(): number {
  const n = parseInt(process.env.TOKEN_PASS_CACHE_TTL_SECONDS || '', 10);
  return (Number.isFinite(n) && n >= 0 ? n : 24 * 60 * 60) * 1000;
}

/**
 * Cache key = hash(model + task + sampling options + cache/rubric version +
 * prompt). Bump TOKEN_PASS_CACHE_VERSION (or the rubric) to invalidate.
 * The prompt itself is never stored — only its hash.
 */
export function tokenPassCacheKey(params: {
  modelKey: string;
  prompt: string | string[];
  options?: ModelOptions;
}): string {
  const promptText = Array.isArray(params.prompt)
    ? params.prompt.join('\n\n')
    : params.prompt;
  const canonical = JSON.stringify({
    v: process.env.TOKEN_PASS_CACHE_VERSION || '1',
    model: params.modelKey,
    task: params.options?.task || 'general',
    temperature: params.options?.temperature ?? null,
    maxTokens: params.options?.maxTokens ?? null,
    topP: params.options?.topP ?? null,
    seed: params.options?.seed ?? null,
    prompt: promptText.replace(/\r\n/g, '\n'),
  });
  return hash128(canonical);
}

export function getTokenPassCached(key: string): GenerateContentResult | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    responseCache.delete(key);
    return null;
  }
  // Refresh LRU position.
  responseCache.delete(key);
  responseCache.set(key, entry);
  return { ...entry.result, cached: true };
}

export function setTokenPassCached(
  key: string,
  result: GenerateContentResult
): void {
  if (cacheTtlMs() === 0) return;
  if (responseCache.size >= CACHE_MAX_ENTRIES) {
    const oldest = responseCache.keys().next().value;
    if (oldest) responseCache.delete(oldest);
  }
  responseCache.set(key, {
    result: { ...result, cached: false },
    expiresAt: Date.now() + cacheTtlMs(),
  });
}

/** Test hook: isolate cache/quota state between cases. */
export function __resetTokenPassStateForTests(): void {
  responseCache.clear();
  quotaStore.clear();
}

// ---------------------------------------------------------------------------
// Usage / cost logging — counts and model only, never resume content
// ---------------------------------------------------------------------------

export function logTokenPassUsage(params: {
  modelId: string;
  task: TokenPassTask;
  actor?: TokenPassActor;
  result?: GenerateContentResult;
  cached: boolean;
  latencyMs: number;
  status: 'ok' | 'cache_hit' | 'limit_429' | 'limit_403' | 'quota' | 'error';
}): void {
  const usage = params.result?.usage;
  const estimatedCostUsd = params.cached
    ? 0
    : (usage?.costUsd ??
      estimateTokenPassCostUsd(
        params.modelId,
        usage?.promptTokens,
        usage?.completionTokens
      ));
  console.info(
    JSON.stringify({
      event: 'token_pass_usage',
      model: params.modelId,
      task: params.task,
      tier: params.actor?.tier ?? 'system',
      // Hashed, truncated actor fingerprint for abuse correlation only.
      actorHash: params.actor
        ? hashString(params.actor.id).slice(0, 12)
        : null,
      promptTokens: usage?.promptTokens ?? null,
      completionTokens: usage?.completionTokens ?? null,
      totalTokens: usage?.totalTokens ?? null,
      estimatedCostUsd,
      cached: params.cached,
      latencyMs: params.latencyMs,
      status: params.status,
    })
  );
}
