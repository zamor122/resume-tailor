export interface ModelConfig {
  provider: string;
  modelId: string;
  name: string;
  freeTierLimit?: string;
  requiresApiKey: boolean;
  apiKeyEnvVar?: string;
  baseUrl?: string;
  description?: string;
}

export interface ModelPreferences {
  defaultModel: string; // Format: "provider:modelId"
  fallbackModels: string[]; // Ordered fallback list
}

export interface ModelOptions {
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  stream?: boolean;
  /** Optional deterministic RNG seed when provider supports seeded decoding (ART-007 / ART-041). */
  seed?: number;
  /** Gemini 2.5 reasoning budget. 0 disables thinking (see GeminiProvider). */
  thinkingBudget?: number;
  /**
   * Token Pass task routing (ART-149): audit/score → cheap featured model,
   * tailor → stronger featured model. Only consulted when TOKEN_PASS_ENABLED.
   */
  task?: 'audit' | 'score' | 'tailor' | 'fast' | 'general';
  /**
   * Actor for per-user/IP Token Pass quotas. `id` is a user id or an
   * already-hashed IP key — never log it raw. When omitted, the actor set by
   * enforceDistributedRateLimit for this request is used, if any.
   */
  quotaActor?: { id: string; tier: 'guest' | 'free' | 'paid' };
}

export interface GenerateContentResult {
  text: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    /** Actual cost reported by the gateway, when it provides one. */
    costUsd?: number;
  };
  /** Model key that actually served the request, when known. */
  model?: string;
  /** True when served from the Token Pass response cache (no inference spent). */
  cached?: boolean;
}

export interface AIProvider {
  provider: string;
  generateContent(
    prompt: string | string[],
    options?: ModelOptions
  ): Promise<GenerateContentResult>;
  isAvailable(): boolean;
  getModelId(): string;
}

export interface RateLimitError {
  status: number;
  message: string;
  retryAfter?: number;
  quotaExceeded: boolean;
}





