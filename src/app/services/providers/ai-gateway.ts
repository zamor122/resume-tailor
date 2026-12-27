import OpenAI from 'openai';
import {
  AIProvider,
  ModelOptions,
  GenerateContentResult,
} from '@/app/types/model';
import {
  AI_GATEWAY_BASE_URL,
  isFeaturedGatewayModel,
} from '@/app/config/tokenPass';
import { TokenPassLimitError } from '../tokenPass';

/**
 * Vercel AI Gateway provider (ART-148) — OpenAI-compatible endpoint
 * (https://ai-gateway.vercel.sh/v1) authenticated with the Token Pass
 * *scoped* production key in AI_GATEWAY_API_KEY.
 *
 * Hard-stop contract: the scoped key returns 429 (5h pacing) / 403 (monthly
 * allowance) instead of billing pay-as-you-go. Those map to
 * TokenPassLimitError with a user-facing retry message, and the caller must
 * NOT fall back to any pay-as-you-go provider. SDK retries are disabled so a
 * limit response surfaces immediately instead of hammering the pacing window.
 *
 * Only featured models may be called on this key; anything else throws
 * before a request is made (a non-featured model would bill outside the
 * Token Pass allowance).
 */
export class AiGatewayProvider implements AIProvider {
  private client: OpenAI;
  public provider = 'gateway';

  constructor(
    private modelId: string,
    apiKey?: string
  ) {
    const key = apiKey || process.env.AI_GATEWAY_API_KEY;
    if (!key) {
      throw new Error('AI_GATEWAY_API_KEY is not defined');
    }
    if (!isFeaturedGatewayModel(modelId)) {
      throw new Error(
        `Model ${modelId} is not a Token Pass featured model; refusing to call it on the scoped key`
      );
    }
    this.client = new OpenAI({
      apiKey: key,
      baseURL: AI_GATEWAY_BASE_URL,
      maxRetries: 0,
    });
  }

  getModelId(): string {
    return this.modelId;
  }

  isAvailable(): boolean {
    return (
      Boolean(process.env.AI_GATEWAY_API_KEY?.trim()) &&
      isFeaturedGatewayModel(this.modelId)
    );
  }

  async generateContent(
    prompt: string | string[],
    options?: ModelOptions
  ): Promise<GenerateContentResult> {
    const promptText = Array.isArray(prompt) ? prompt.join('\n\n') : prompt;
    try {
      const response = await this.client.chat.completions.create({
        model: this.modelId,
        messages: [{ role: 'user', content: promptText }],
        temperature: options?.temperature,
        max_completion_tokens: options?.maxTokens,
        top_p: options?.topP,
        frequency_penalty: options?.frequencyPenalty,
        presence_penalty: options?.presencePenalty,
        ...(options?.seed !== undefined ? { seed: options.seed } : {}),
      } as Parameters<typeof this.client.chat.completions.create>[0]);

      const raw = response as unknown as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
          cost?: number;
          total_cost?: number;
        };
      };
      const text = raw.choices?.[0]?.message?.content || '';
      const usage = raw.usage
        ? {
            promptTokens: raw.usage.prompt_tokens,
            completionTokens: raw.usage.completion_tokens,
            totalTokens: raw.usage.total_tokens,
            costUsd: raw.usage.cost ?? raw.usage.total_cost,
          }
        : undefined;
      return { text, usage, model: `gateway:${this.modelId}` };
    } catch (error) {
      const e = error as {
        status?: number;
        response?: { status?: number; headers?: Record<string, string> };
        headers?: Record<string, string>;
      };
      const status = e?.status || e?.response?.status;
      if (status === 429 || status === 403) {
        const retryHeader =
          e?.headers?.['retry-after'] || e?.response?.headers?.['retry-after'];
        const retryAfter = retryHeader
          ? parseInt(retryHeader, 10)
          : undefined;
        throw new TokenPassLimitError(
          status,
          Number.isFinite(retryAfter) ? retryAfter : undefined
        );
      }
      throw error;
    }
  }
}
