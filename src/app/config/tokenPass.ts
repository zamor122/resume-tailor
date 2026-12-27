/**
 * Vercel Token Pass conversion (ART-148/149/150).
 *
 * Product inference moves to the Vercel AI Gateway on a Token Pass *scoped*
 * key (`airesumetailor-production`). A scoped key hard-stops instead of
 * falling back to pay-as-you-go credits:
 *   - HTTP 429 when the 5-hour pacing window is exhausted
 *   - HTTP 403 when the monthly allowance is exhausted
 * There is deliberately no code path from a scoped-key failure to a
 * pay-as-you-go provider while the flag below is on (see ai-provider.ts).
 *
 * Only Token Pass *featured* models may be routed to. Coding-agent usage
 * stays on its own separate key/pool (`airesumetailor-agents`, ART-150) and
 * must never be configured as AI_GATEWAY_API_KEY here.
 *
 * Feature flag: TOKEN_PASS_ENABLED=1 AND AI_GATEWAY_API_KEY set.
 * Default OFF — existing providers keep serving until Shayne recreates the
 * production scoped key, sets it in the domain-owning project's env, and
 * flips the flag (docs/TOKEN-PASS.md).
 */

export type TokenPassTask = 'audit' | 'score' | 'tailor' | 'fast' | 'general';

export const AI_GATEWAY_BASE_URL =
  process.env.AI_GATEWAY_BASE_URL || 'https://ai-gateway.vercel.sh/v1';

/**
 * Featured model ids on the AI Gateway (creator/model-name). Env-overridable
 * so a dated snapshot (e.g. deepseek/deepseek-v4.1-flash-1214) can be pinned
 * without a code change. Overrides are still validated against the featured
 * allowlist prefixes in isFeaturedGatewayModel().
 */
export const TOKEN_PASS_MODELS = {
  /** Cheap audit/scoring engine. */
  audit: () =>
    process.env.TOKEN_PASS_MODEL_AUDIT || 'deepseek/deepseek-v4.1-flash',
  /** Stronger model, reserved for paid tailoring quality. */
  tailor: () => process.env.TOKEN_PASS_MODEL_TAILOR || 'zai/glm-5.3',
  /** Cheap fast lane (extraction/classification). */
  fast: () => process.env.TOKEN_PASS_MODEL_FAST || 'zai/glm-5.3-flash',
} as const;

/** Every model id the product is allowed to call on the scoped key. */
export const FEATURED_GATEWAY_MODELS: readonly string[] = [
  'deepseek/deepseek-v4.1-flash',
  'zai/glm-5.3',
  'zai/glm-5.3-flash',
  'moonshotai/kimi-k3',
];

/**
 * A model id is featured if it is listed, or a dated snapshot of a listed
 * model (deepseek/deepseek-v4.1-flash-1214, moonshotai/kimi-k3.1-pro is NOT
 * a snapshot of kimi-k3 and stays excluded unless added explicitly).
 */
export function isFeaturedGatewayModel(modelId: string): boolean {
  return FEATURED_GATEWAY_MODELS.some(
    (featured) =>
      modelId === featured ||
      (modelId.startsWith(`${featured}-`) &&
        /^\d{3,}$/.test(modelId.slice(featured.length + 1)))
  );
}

export function isTokenPassFlagOn(): boolean {
  return process.env.TOKEN_PASS_ENABLED === '1';
}

export function hasAiGatewayKey(): boolean {
  return Boolean(process.env.AI_GATEWAY_API_KEY?.trim());
}

/** Token Pass serves product inference only when flag AND key are present. */
export function isTokenPassEnabled(): boolean {
  return isTokenPassFlagOn() && hasAiGatewayKey();
}

/**
 * Task routing (ART-149): cheap featured model for audit/scoring, stronger
 * model only for tailoring. Returns a `gateway:<model-id>` model key.
 */
export function resolveTokenPassModelKey(task: TokenPassTask = 'general'): string {
  switch (task) {
    case 'tailor':
      return `gateway:${TOKEN_PASS_MODELS.tailor()}`;
    case 'fast':
      return `gateway:${TOKEN_PASS_MODELS.fast()}`;
    case 'audit':
    case 'score':
    case 'general':
    default:
      return `gateway:${TOKEN_PASS_MODELS.audit()}`;
  }
}

/**
 * Estimated allowance burn per 1M tokens (USD list price, Dec 2026 Token
 * Pass featured rates). Used only for usage logging when the gateway does
 * not report an actual cost; never for billing. Kimi K3 rate is not pinned
 * here, so its estimate is null rather than invented.
 */
export const TOKEN_PASS_PRICE_PER_MTOK: Record<
  string,
  { input: number; output: number } | null
> = {
  'deepseek/deepseek-v4.1-flash': { input: 0.15, output: 0.6 },
  'zai/glm-5.3': { input: 1.4, output: 4.4 },
  'zai/glm-5.3-flash': { input: 0.15, output: 0.5 },
  'moonshotai/kimi-k3': null,
};

export function estimateTokenPassCostUsd(
  modelId: string,
  promptTokens?: number,
  completionTokens?: number
): number | null {
  const base = FEATURED_GATEWAY_MODELS.find(
    (f) => modelId === f || modelId.startsWith(`${f}-`)
  );
  const price = base ? TOKEN_PASS_PRICE_PER_MTOK[base] : null;
  if (!price || promptTokens === undefined || completionTokens === undefined) {
    return null;
  }
  return (promptTokens * price.input + completionTokens * price.output) / 1_000_000;
}
