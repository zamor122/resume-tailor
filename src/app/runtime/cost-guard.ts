import { getModelConfig, parseModelKey } from '@/app/config/models';
import {
  isFeaturedGatewayModel,
  isTokenPassEnabled,
  resolveTokenPassModelKey,
} from '@/app/config/tokenPass';
import type { CostClass, CostPolicy, StepId } from './types';

// ---------------------------------------------------------------
// Provider classification (free vs paid-opt-in)
// ---------------------------------------------------------------

const FREE_PROVIDERS = new Set(['cerebras', 'gemini', 'groq', 'huggingface']);
const PAID_OPT_IN_PROVIDERS = new Set(['openai', 'anthropic', 'mistral', 'deepseek', 'openrouter']);

// Penny providers are operator-funded gateways whose per-run cost is negligible
// (target <$0.005). Unlike paid-opt-in providers they do NOT require a
// user-supplied key — the server-side key pays — but they are still refused
// when that server-side key is absent. See mission-control.md §2.3.
const PENNY_PROVIDERS = new Set(['cline']);

// DeepSeek is marked "No free tier" in models.ts, so it goes in paid-opt-in.
// OpenRouter is an aggregator: it CAN serve free-rate models, but the model key
// alone doesn't prove a specific model is free, so it is gated as paid-opt-in
// (fail safe — an OpenRouter key must never silently buy a paid model).

export function classifyProvider(provider: string): CostClass {
  if (FREE_PROVIDERS.has(provider)) return 'free';
  // Vercel AI Gateway on the Token Pass scoped key (ART-148): operator-funded
  // with a hard stop, never pay-as-you-go. Gated by flag + key in checkPayGate.
  if (provider === 'gateway') return 'token-pass';
  if (PENNY_PROVIDERS.has(provider)) return 'penny';
  if (PAID_OPT_IN_PROVIDERS.has(provider)) return 'paid-opt-in';
  // Unknown providers default to paid-opt-in (fail safe — don't auto-spend).
  return 'paid-opt-in';
}

// ---------------------------------------------------------------
// Free-only fallback chain (diverse providers; no single-key dep)
// ---------------------------------------------------------------

/** The ONLY models ever used in automatic (free) fallback.
 *  Live-verified only (see tests/integration/model-probe.test.ts). */
export const FREE_FALLBACK_CHAIN = [
  'gemini:gemini-2.5-flash',
  'groq:openai/gpt-oss-120b',
  'gemini:gemini-2.5-flash-lite',
] as const;

// ---------------------------------------------------------------
// Step-to-model mapping (best-for-free)
// ---------------------------------------------------------------

/** Heavy generation node → most capable free model. */
const HEAVY_GEN_STEPS = new Set<StepId>(['tailor']);
/** Structured-extraction nodes → penny engine (cheap JSON extraction). */
const STRUCTURED_STEPS = new Set<StepId>(['extractKeywords']);
/** Token-light read nodes → fastest free model to preserve heavy quota. */
const READ_STEPS = new Set<StepId>(['readResume', 'extractKeywords', 'researchCompany']);

/**
 * Penny engine — DeepSeek v4.1 Flash via ClinePass (operator-funded).
 * Preferred for heavy generation + structured extraction when its server-side
 * key is present. Any failure falls back to the free chain (see
 * getFallbackChainFor + generateContentWithFallback), so cost cannot escalate.
 *
 * DISABLED BY DEFAULT: the live probe shows the default ClinePass gateway/model
 * id returns a non-OpenAI-shaped response (no `choices`), so routing here only
 * burns a wasted round-trip before falling back. Re-enable with PENNY_ENABLED=1
 * once the model id is verified against `GET $CLINE_API_URL/models`.
 */
export const PENNY_MODEL = 'cline:cline-pass/qwen3.8-max';
export const PENNY_FAST_MODEL = 'cline:cline-pass/minimax-m3.1-flash';

const PENNY_ENABLED_CTRL = 'PENNY_ENABLED';

function pennyAvailable(modelKey: string = PENNY_MODEL): boolean {
  // Enabled by default whenever CLINE_API_KEY is present; set PENNY_ENABLED=0 to disable.
  if (process.env[PENNY_ENABLED_CTRL] === '0') return false;
  const config = getModelConfig(modelKey);
  return !!(config?.apiKeyEnvVar && process.env[config.apiKeyEnvVar]);
}

export function resolveStepModel(stepId: StepId, userModelKey?: string): string {
  // Token Pass (ART-148/149): when enabled, product inference is gateway-only.
  // A non-gateway user override is ignored so traffic cannot leak back to
  // legacy/pay-as-you-go providers; a featured gateway override is honored.
  if (isTokenPassEnabled()) {
    if (
      userModelKey?.startsWith('gateway:') &&
      isFeaturedGatewayModel(userModelKey.slice('gateway:'.length))
    ) {
      return userModelKey;
    }
    if (HEAVY_GEN_STEPS.has(stepId)) return resolveTokenPassModelKey('tailor');
    if (READ_STEPS.has(stepId) || STRUCTURED_STEPS.has(stepId)) {
      return resolveTokenPassModelKey('audit');
    }
    return resolveTokenPassModelKey('general');
  }

  // User override always wins (e.g., from session preferences).
  if (userModelKey) return userModelKey;

  // Route 100% of steps to ClinePass with reasoning disabled (3-7s reliable response):
  // Qwen 3.8 Max (~6s) for heavy tailoring, MiniMax M3.1 Flash (~3s) for fast read/JSON steps.
  if (pennyAvailable(PENNY_MODEL)) {
    if (HEAVY_GEN_STEPS.has(stepId)) return PENNY_MODEL;
    if (READ_STEPS.has(stepId) || STRUCTURED_STEPS.has(stepId)) return PENNY_FAST_MODEL;
    return PENNY_MODEL;
  }

  // Heavy nodes get the most capable free model.
  if (HEAVY_GEN_STEPS.has(stepId)) return FREE_FALLBACK_CHAIN[0]; // gemini:gemini-2.5-flash
  // Light read nodes get the fastest model to preserve quota.
  if (READ_STEPS.has(stepId)) return FREE_FALLBACK_CHAIN[2]; // gemini:gemini-2.5-flash-lite
  // Default: first free model.
  return FREE_FALLBACK_CHAIN[0];
}

// ---------------------------------------------------------------
// Refuse-to-pay enforcement
// ---------------------------------------------------------------

export interface PayGateResult {
  allowed: boolean;
  reason?: string;
}

export function checkPayGate(
  modelKey: string,
  costPolicy: CostPolicy,
  userApiKeys?: Record<string, string>
): PayGateResult {
  const config = getModelConfig(modelKey);
  if (!config) {
    return { allowed: false, reason: `Unknown model: ${modelKey}` };
  }

  const { provider } = parseModelKey(modelKey);
  const costClass = classifyProvider(provider);

  // Free models always allowed regardless of policy.
  if (costClass === 'free') return { allowed: true };

  // Token Pass gateway models: allowed only with flag on + scoped key set,
  // and only for featured models (a non-featured model would bill outside
  // the Token Pass allowance). No user key or costPolicy:'paid' required —
  // the scoped key hard-stops instead of spending pay-as-you-go.
  if (costClass === 'token-pass') {
    const { modelId } = parseModelKey(modelKey);
    if (!isFeaturedGatewayModel(modelId)) {
      return {
        allowed: false,
        reason: `Model ${modelId} is not a Token Pass featured model.`,
      };
    }
    if (!isTokenPassEnabled()) {
      return {
        allowed: false,
        reason:
          'Token Pass is disabled (needs TOKEN_PASS_ENABLED=1 and AI_GATEWAY_API_KEY).',
      };
    }
    return { allowed: true };
  }

  // Penny models (operator-funded, <$0.005/run) are allowed whenever the
  // server-side key is configured — no user key or costPolicy:'paid' required.
  if (costClass === 'penny') {
    const envVar = config.apiKeyEnvVar;
    if (envVar && process.env[envVar]) return { allowed: true };
    return {
      allowed: false,
      reason: `Penny model ${modelKey} requires server-side key in ${envVar}.`,
    };
  }

  // Paid model requires explicit opt-in + a valid user key.
  if (costPolicy !== 'paid') {
    return {
      allowed: false,
      reason: `Model ${modelKey} is ${costClass}. Requires costPolicy:'paid' + user-supplied API key.`,
    };
  }

  const envVar = config.apiKeyEnvVar;
  // A user-supplied key covering this provider must exist.
  if (!envVar || !userApiKeys?.[envVar]) {
    return {
      allowed: false,
      reason: `Paid model ${modelKey} requires user-supplied key in ${envVar}.`,
    };
  }

  return { allowed: true };
}

// ---------------------------------------------------------------
// Fallback chain resolver (in-order, no paid escalation)
// ---------------------------------------------------------------

export function getFallbackChainFor(modelKey: string): string[] {
  const idx = FREE_FALLBACK_CHAIN.indexOf(
    modelKey as (typeof FREE_FALLBACK_CHAIN)[number]
  );
  if (idx === -1) {
    // If the primary isn't in the free chain, start from chain[0].
    return [...FREE_FALLBACK_CHAIN];
  }
  // Return everything after the current model (inclusive of next, not repeat-self).
  return [...FREE_FALLBACK_CHAIN.slice(idx + 1)];
}