import { ModelConfig } from '@/app/types/model';

export const MODEL_CONFIGS: Record<string, ModelConfig> = {
  // Gemini Models
  'gemini:gemini-1.5-flash': {
    provider: 'gemini',
    modelId: 'gemini-1.5-flash',
    name: 'Gemini 1.5 Flash',
    freeTierLimit: '15 requests/min',
    requiresApiKey: true,
    apiKeyEnvVar: 'GEMINI_API_KEY',
    description: 'Fast and efficient model for high-volume tasks',
  },
  'gemini:gemini-2.5-flash-lite': {
    provider: 'gemini',
    modelId: 'gemini-1.5-flash', // Fallback alias to working 1.5-flash
    name: 'Gemini 2.5 Flash Lite',
    freeTierLimit: '15 requests/min',
    requiresApiKey: true,
    apiKeyEnvVar: 'GEMINI_API_KEY',
    description: 'Fast and efficient model (mapped to Gemini 1.5 Flash)',
  },
  'gemini:gemini-2.5-flash': {
    provider: 'gemini',
    modelId: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    freeTierLimit: '50 requests/day',
    requiresApiKey: true,
    apiKeyEnvVar: 'GEMINI_API_KEY',
    description: 'Balanced performance model',
  },
  'gemini:gemini-1.5-pro': {
    provider: 'gemini',
    modelId: 'gemini-1.5-pro',
    name: 'Gemini 1.5 Pro',
    freeTierLimit: 'Limited',
    requiresApiKey: true,
    apiKeyEnvVar: 'GEMINI_API_KEY',
    description: 'Advanced reasoning capabilities',
  },

  // OpenAI Models (No free tier - must bring own API key)
  'openai:gpt-4o-mini': {
    provider: 'openai',
    modelId: 'gpt-4o-mini',
    name: 'GPT-4o Mini',
    // No freeTierLimit - no free tier available
    requiresApiKey: true,
    apiKeyEnvVar: 'OPENAI_API_KEY',
    description: 'Cost-effective GPT-4 variant',
  },
  'openai:gpt-4o': {
    provider: 'openai',
    modelId: 'gpt-4o',
    name: 'GPT-4o',
    // No freeTierLimit - no free tier available
    requiresApiKey: true,
    apiKeyEnvVar: 'OPENAI_API_KEY',
    description: 'Most capable GPT-4 model',
  },
  'openai:gpt-3.5-turbo': {
    provider: 'openai',
    modelId: 'gpt-3.5-turbo',
    name: 'GPT-3.5 Turbo',
    // No freeTierLimit - no free tier available
    requiresApiKey: true,
    apiKeyEnvVar: 'OPENAI_API_KEY',
    description: 'Fast and affordable option',
  },

  // Anthropic Claude Models (No free tier - must bring own API key)
  'anthropic:claude-3-5-haiku-20241022': {
    provider: 'anthropic',
    modelId: 'claude-3-5-haiku-20241022',
    name: 'Claude 3.5 Haiku',
    // No freeTierLimit - no free tier available
    requiresApiKey: true,
    apiKeyEnvVar: 'ANTHROPIC_API_KEY',
    description: 'Fast and efficient Claude model',
  },
  'anthropic:claude-3-5-sonnet-20241022': {
    provider: 'anthropic',
    modelId: 'claude-3-5-sonnet-20241022',
    name: 'Claude 3.5 Sonnet',
    // No freeTierLimit - no free tier available
    requiresApiKey: true,
    apiKeyEnvVar: 'ANTHROPIC_API_KEY',
    description: 'Balanced performance and capability',
  },
  'anthropic:claude-3-opus-20240229': {
    provider: 'anthropic',
    modelId: 'claude-3-opus-20240229',
    name: 'Claude 3 Opus',
    // No freeTierLimit - no free tier available
    requiresApiKey: true,
    apiKeyEnvVar: 'ANTHROPIC_API_KEY',
    description: 'Most capable Claude model',
  },

  // Cerebras Models (OpenAI-compatible) - Free tier available
  // Note: Model names may need to be verified with Cerebras API
  'cerebras:llama-3.3-70b': {
    provider: 'cerebras',
    modelId: 'llama-3.1-70b-instruct', // Using known working model name
    name: 'Llama 3.1 70B Instruct (Cerebras)',
    freeTierLimit: '1M tokens/day (High speed)',
    requiresApiKey: true,
    apiKeyEnvVar: 'CEREBRAS_API_KEY',
    baseUrl: 'https://api.cerebras.ai/v1',
    description: 'High-performance Llama 3.1 model (65K context)',
  },
  'cerebras:llama3.1-8b': {
    provider: 'cerebras',
    modelId: 'llama-3.1-8b-instruct', // Using instruct variant
    name: 'Llama 3.1 8B Instruct (Cerebras)',
    freeTierLimit: '1M tokens/day (High speed)',
    requiresApiKey: true,
    apiKeyEnvVar: 'CEREBRAS_API_KEY',
    baseUrl: 'https://api.cerebras.ai/v1',
    description: 'Fast Llama 3.1 model (8K context)',
  },
  'cerebras:gpt-oss-120b': {
    provider: 'cerebras',
    modelId: 'gpt-oss-120b',
    name: 'GPT-OSS 120B (Cerebras)',
    freeTierLimit: '1M tokens/day (High speed)',
    requiresApiKey: true,
    apiKeyEnvVar: 'CEREBRAS_API_KEY',
    baseUrl: 'https://api.cerebras.ai/v1',
    description: 'Large GPT-OSS model (65K context)',
  },
  'cerebras:qwen-3-32b': {
    provider: 'cerebras',
    modelId: 'qwen-3-32b',
    name: 'Qwen 3 32B (Cerebras)',
    freeTierLimit: '1M tokens/day (High speed)',
    requiresApiKey: true,
    apiKeyEnvVar: 'CEREBRAS_API_KEY',
    baseUrl: 'https://api.cerebras.ai/v1',
    description: 'Qwen 3 32B model (65K context)',
  },
  'cerebras:qwen-3-235b-a22b-instruct-2507': {
    provider: 'cerebras',
    modelId: 'qwen-3-235b-a22b-instruct-2507',
    name: 'Qwen 3 235B Instruct (Cerebras)',
    freeTierLimit: '1M tokens/day (High speed, Preview)',
    requiresApiKey: true,
    apiKeyEnvVar: 'CEREBRAS_API_KEY',
    baseUrl: 'https://api.cerebras.ai/v1',
    description: 'Large Qwen 3 instruct model (65K context, Preview)',
  },

  // DeepSeek Models (No free tier - must bring own API key)
  'deepseek:deepseek-chat': {
    provider: 'deepseek',
    modelId: 'deepseek-chat',
    name: 'DeepSeek Chat',
    // No freeTierLimit - no free tier available
    requiresApiKey: true,
    apiKeyEnvVar: 'DEEPSEEK_API_KEY',
    baseUrl: 'https://api.deepseek.com/v1',
    description: 'Cost-effective chat model',
  },
  'deepseek:deepseek-coder': {
    provider: 'deepseek',
    modelId: 'deepseek-coder',
    name: 'DeepSeek Coder',
    // No freeTierLimit - no free tier available
    requiresApiKey: true,
    apiKeyEnvVar: 'DEEPSEEK_API_KEY',
    baseUrl: 'https://api.deepseek.com/v1',
    description: 'Specialized for code generation',
  },

  // Groq Models - Free tier available
  'groq:openai/gpt-oss-120b': {
    provider: 'groq',
    modelId: 'openai/gpt-oss-120b',
    name: 'GPT-OSS 120B (Groq)',
    freeTierLimit: '~14.4k requests/day',
    requiresApiKey: true,
    apiKeyEnvVar: 'GROQ_API_KEY',
    description: 'Ultra-fast inference - OpenAI GPT-OSS 120B on Groq LPUs',
  },
  'groq:qwen/qwen3.6-27b': {
    provider: 'groq',
    modelId: 'qwen/qwen3.6-27b',
    name: 'Qwen 3.6 27B (Groq)',
    freeTierLimit: '~14.4k requests/day',
    requiresApiKey: true,
    apiKeyEnvVar: 'GROQ_API_KEY',
    description: 'Fast open-source reasoning model on Groq',
  },
  'groq:llama-3.3-70b-versatile': {
    provider: 'groq',
    modelId: 'openai/gpt-oss-120b', // Alias to working model
    name: 'GPT-OSS 120B (Groq alias)',
    freeTierLimit: '~14.4k requests/day',
    requiresApiKey: true,
    apiKeyEnvVar: 'GROQ_API_KEY',
    description: 'Ultra-fast inference on Groq LPUs',
  },

  // Mistral Models (Evaluation - Strict limits or trial only)
  'mistral:mistral-small-latest': {
    provider: 'mistral',
    modelId: 'mistral-small-latest',
    name: 'Mistral Small',
    freeTierLimit: 'Evaluation: 1 req/sec or trial only',
    requiresApiKey: true,
    apiKeyEnvVar: 'MISTRAL_API_KEY',
    description: 'Efficient and fast',
  },
  'mistral:mistral-medium-latest': {
    provider: 'mistral',
    modelId: 'mistral-medium-latest',
    name: 'Mistral Medium',
    freeTierLimit: 'Evaluation: 1 req/sec or trial only',
    requiresApiKey: true,
    apiKeyEnvVar: 'MISTRAL_API_KEY',
    description: 'Balanced performance',
  },
  'mistral:mistral-large-latest': {
    provider: 'mistral',
    modelId: 'mistral-large-latest',
    name: 'Mistral Large',
    freeTierLimit: 'Evaluation: 1 req/sec or trial only',
    requiresApiKey: true,
    apiKeyEnvVar: 'MISTRAL_API_KEY',
    description: 'Most capable Mistral model',
  },

  // Hugging Face Models - Free tier available
  'huggingface:meta-llama/Llama-3.1-8B-Instruct': {
    provider: 'huggingface',
    modelId: 'meta-llama/Llama-3.1-8B-Instruct',
    name: 'Llama 3.1 8B (Hugging Face)',
    freeTierLimit: '~1k requests/5 min (Serverless)',
    requiresApiKey: true,
    apiKeyEnvVar: 'HUGGINGFACE_API_KEY',
    description: 'Open-source Llama model',
  },
  'huggingface:mistralai/Mistral-7B-Instruct-v0.2': {
    provider: 'huggingface',
    modelId: 'mistralai/Mistral-7B-Instruct-v0.2',
    name: 'Mistral 7B (Hugging Face)',
    freeTierLimit: '~1k requests/5 min (Serverless)',
    requiresApiKey: true,
    apiKeyEnvVar: 'HUGGINGFACE_API_KEY',
    description: 'Open-source Mistral model',
  },

  // OpenRouter Models (aggregator) - Free tier available (free models only)
  'openrouter:openai/gpt-4o-mini': {
    provider: 'openrouter',
    modelId: 'openai/gpt-4o-mini',
    name: 'GPT-4o Mini (OpenRouter)',
    freeTierLimit: '50 requests/day (Free models only)',
    requiresApiKey: true,
    apiKeyEnvVar: 'OPENROUTER_API_KEY',
    description: 'Access via OpenRouter',
  },
  'openrouter:anthropic/claude-3.5-haiku': {
    provider: 'openrouter',
    modelId: 'anthropic/claude-3.5-haiku',
    name: 'Claude 3.5 Haiku (OpenRouter)',
    freeTierLimit: '50 requests/day (Free models only)',
    requiresApiKey: true,
    apiKeyEnvVar: 'OPENROUTER_API_KEY',
    description: 'Access via OpenRouter',
  },

  // ClinePass Models (OpenAI-compatible gateway) — penny-inference engine
  // Operator-funded (server-side CLINE_API_KEY); classified as `penny` by the
  // runtime cost-guard. See 100-dollar-startup/SPRINT-SPEC.md §Penny-inference.
  'cline:cline-pass/deepseek-v4-pro': {
    provider: 'cline',
    modelId: 'cline-pass/deepseek-v4-pro',
    name: 'DeepSeek v4 Pro (ClinePass)',
    requiresApiKey: true,
    apiKeyEnvVar: 'CLINE_API_KEY',
    baseUrl: 'https://api.cline.bot/api/v1',
  },
  'cline:cline-pass/minimax-m3.1-flash': {
    provider: 'cline',
    modelId: 'cline-pass/minimax-m3.1-flash',
    name: 'MiniMax M3.1 Flash (ClinePass)',
    requiresApiKey: true,
    apiKeyEnvVar: 'CLINE_API_KEY',
    baseUrl: 'https://api.cline.bot/api/v1',
  },
  'cline:cline-pass/kimi-k3': {
    provider: 'cline',
    modelId: 'cline-pass/kimi-k3',
    name: 'Kimi K3 (ClinePass)',
    requiresApiKey: true,
    apiKeyEnvVar: 'CLINE_API_KEY',
    baseUrl: 'https://api.cline.bot/api/v1',
  },
  'cline:cline-pass/qwen3.8-max': {
    provider: 'cline',
    modelId: 'cline-pass/qwen3.8-max',
    name: 'Qwen 3.8 Max (ClinePass)',
    requiresApiKey: true,
    apiKeyEnvVar: 'CLINE_API_KEY',
    baseUrl: 'https://api.cline.bot/api/v1',
  },
  'cline:cline-pass/deepseek-v4.1-flash': {
    provider: 'cline',
    modelId: 'cline-pass/deepseek-v4.1-flash',
    name: 'DeepSeek v4.1 Flash (ClinePass)',
    requiresApiKey: true,
    apiKeyEnvVar: 'CLINE_API_KEY',
    baseUrl: 'https://api.cline.bot/api/v1',
    description: 'Penny-inference engine — target <$0.005 per tailored resume',
  },
  'cline:deepseek/deepseek-v4.1-flash': {
    provider: 'cline',
    modelId: 'deepseek/deepseek-v4.1-flash',
    name: 'DeepSeek v4.1 Flash (Direct)',
    requiresApiKey: true,
    apiKeyEnvVar: 'CLINE_API_KEY',
    baseUrl: 'https://api.cline.bot/api/v1',
    description: 'Direct DeepSeek v4.1 Flash via ClinePass',
  },
  'cline:meta-llama/llama-3.3-70b-instruct': {
    provider: 'cline',
    modelId: 'meta-llama/llama-3.3-70b-instruct',
    name: 'Llama 3.3 70B Instruct (ClinePass)',
    requiresApiKey: true,
    apiKeyEnvVar: 'CLINE_API_KEY',
    baseUrl: 'https://api.cline.bot/api/v1',
    description: 'Open-weight executive resume prose engine via ClinePass',
  },
  'cline:qwen/qwen3.8-max-0902': {
    provider: 'cline',
    modelId: 'qwen/qwen3.8-max-0902',
    name: 'Qwen 3.8 Max (ClinePass)',
    requiresApiKey: true,
    apiKeyEnvVar: 'CLINE_API_KEY',
    baseUrl: 'https://api.cline.bot/api/v1',
    description: 'Flagship open-weight reasoning and vision via ClinePass',
  },

  // Vercel AI Gateway / Token Pass featured models (ART-148/149).
  // Served ONLY when TOKEN_PASS_ENABLED=1 and the scoped production key is
  // set; the scoped key hard-stops (429/403) instead of pay-as-you-go.
  // Routing: audit/score → DeepSeek V4.1 Flash, tailor → GLM 5.3.
  'gateway:deepseek/deepseek-v4.1-flash': {
    provider: 'gateway',
    modelId: 'deepseek/deepseek-v4.1-flash',
    name: 'DeepSeek V4.1 Flash (Token Pass)',
    requiresApiKey: true,
    apiKeyEnvVar: 'AI_GATEWAY_API_KEY',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    description: 'Cheap featured model for audit/scoring',
  },
  'gateway:zai/glm-5.3': {
    provider: 'gateway',
    modelId: 'zai/glm-5.3',
    name: 'GLM 5.3 (Token Pass)',
    requiresApiKey: true,
    apiKeyEnvVar: 'AI_GATEWAY_API_KEY',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    description: 'Stronger featured model for paid tailoring',
  },
  'gateway:zai/glm-5.3-flash': {
    provider: 'gateway',
    modelId: 'zai/glm-5.3-flash',
    name: 'GLM 5.3 Flash (Token Pass)',
    requiresApiKey: true,
    apiKeyEnvVar: 'AI_GATEWAY_API_KEY',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    description: 'Cheap featured fast lane',
  },
  'gateway:moonshotai/kimi-k3': {
    provider: 'gateway',
    modelId: 'moonshotai/kimi-k3',
    name: 'Kimi K3 (Token Pass)',
    requiresApiKey: true,
    apiKeyEnvVar: 'AI_GATEWAY_API_KEY',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    description: 'Featured model, eval candidate',
  },
};

/**
 * Default model can be configured via environment variable(s).
 *
 * - Server/runtime: DEFAULT_MODEL_KEY
 * - Client/build-time: NEXT_PUBLIC_DEFAULT_MODEL_KEY
 *
 * Both should be a valid key from MODEL_CONFIGS, e.g. "cerebras:gpt-oss-120b".
 */
export const DEFAULT_MODEL =
  (process.env.NEXT_PUBLIC_DEFAULT_MODEL_KEY ||
    process.env.DEFAULT_MODEL_KEY ||
    'gemini:gemini-2.5-flash') as string;

// Rebuilt from the live liveness probe (tests/integration/model-probe.test.ts).
// Every entry MUST answer a real request — dead ids were removed after the probe
// failed them: gemini-1.5-flash (404), groq:llama-3.3-70b-versatile (404),
// cerebras:* (401 invalid key). The only live free models are Gemini 2.5 Flash,
// Gemini 2.5 Flash-Lite, and Groq GPT-OSS 120B.
//
// Do NOT "fix" a dead key by aliasing MODEL_CONFIGS[key].modelId to a live model
// id — the provider layer derives the wire id from the key string via
// parseModelKey(), so a config-level alias is silently ignored.
export const FALLBACK_MODELS = [
  'gemini:gemini-2.5-flash',
  'groq:openai/gpt-oss-120b',
  'gemini:gemini-2.5-flash-lite',
];

export function getModelConfig(modelKey: string): ModelConfig | undefined {
  return MODEL_CONFIGS[modelKey];
}

export function getAvailableModels(): ModelConfig[] {
  return Object.values(MODEL_CONFIGS).filter((config) => {
    if (!config.requiresApiKey) return true;
    const apiKey = process.env[config.apiKeyEnvVar || ''];
    return !!apiKey;
  });
}

export function parseModelKey(modelKey: string): { provider: string; modelId: string } {
  const [provider, ...modelIdParts] = modelKey.split(':');
  return {
    provider,
    modelId: modelIdParts.join(':'),
  };
}

