/**
 * Token Pass quality eval (ART-149): DeepSeek V4.1 Flash vs GLM 5.3 on
 * synthetic fixtures.
 *
 * Default: mocked generator (deterministic, no key, no spend) — proves the
 * harness wiring. Live: TOKEN_PASS_EVAL_LIVE=1 with AI_GATEWAY_API_KEY set
 * to a scoped key runs both featured models through the real gateway.
 *
 * Run: npx tsx evals/run-token-pass-eval.ts
 */
import {
  runTokenPassEval,
  TOKEN_PASS_EVAL_FIXTURES,
} from "../src/app/services/tokenPassEval";
import { AiGatewayProvider } from "../src/app/services/providers/ai-gateway";

const MODEL_KEYS = [
  "gateway:deepseek/deepseek-v4.1-flash",
  "gateway:zai/glm-5.3",
];

async function main() {
  const live = process.env.TOKEN_PASS_EVAL_LIVE === "1";
  if (live && !process.env.AI_GATEWAY_API_KEY) {
    console.error(
      "TOKEN_PASS_EVAL_LIVE=1 but AI_GATEWAY_API_KEY is not set. Refusing to run live."
    );
    process.exit(1);
  }

  const { scores, byModel } = await runTokenPassEval({
    fixtures: TOKEN_PASS_EVAL_FIXTURES,
    modelKeys: MODEL_KEYS,
    generate: async (modelKey, fixture) => {
      if (!live) {
        // Mocked: echo a keyword-complete, number-faithful synthetic output.
        return {
          text: `${fixture.sourceResume} Keywords: ${fixture.expectedKeywords.join(", ")}.`,
          usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
        };
      }
      const provider = new AiGatewayProvider(
        modelKey.slice("gateway:".length)
      );
      return provider.generateContent(fixture.prompt, {
        task: fixture.task,
        temperature: 0,
      });
    },
  });

  console.log(live ? "LIVE gateway eval" : "MOCKED eval (no spend)");
  for (const s of scores) {
    console.log(
      `${s.model} ${s.fixtureId}: total=${s.total.toFixed(3)} coverage=${s.keywordCoverage.toFixed(2)} invented=${s.inventedNumbers.join(",") || "none"} latencyMs=${s.latencyMs}`
    );
  }
  console.log(JSON.stringify(byModel, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
