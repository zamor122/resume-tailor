import type { GenerateContentResult } from '@/app/types/model';

/**
 * Quality eval harness for Token Pass model routing (ART-149).
 *
 * Compares candidate featured models (e.g. DeepSeek V4.1 Flash vs GLM 5.3)
 * on synthetic fixtures only — no real resumes. Scoring is deterministic:
 * keyword coverage, invented-number detection (truthfulness), and length
 * sanity. The generator is injected, so unit tests run fully mocked; the
 * evals/run-token-pass-eval.ts script can run it live against the gateway
 * when TOKEN_PASS_EVAL_LIVE=1 and a key is present.
 */

export interface TokenPassEvalFixture {
  id: string;
  task: 'audit' | 'score' | 'tailor';
  /** Synthetic source resume text. */
  sourceResume: string;
  /** Synthetic job description text. */
  jobDescription: string;
  /** Keywords a good output should surface. */
  expectedKeywords: string[];
  prompt: string;
}

export interface TokenPassEvalScore {
  fixtureId: string;
  model: string;
  keywordCoverage: number; // 0..1
  inventedNumbers: string[];
  outputChars: number;
  lengthRatio: number; // output / source
  /** Weighted 0..1; invented numbers are penalized hardest (truth brand). */
  total: number;
  latencyMs: number;
  estimatedCostUsd: number | null;
}

export type TokenPassEvalGenerator = (
  modelKey: string,
  fixture: TokenPassEvalFixture
) => Promise<GenerateContentResult>;

function numbersIn(text: string): Set<string> {
  return new Set(
    (text.match(/\d+(?:[.,]\d+)?%?/g) || []).map((n) => n.replace(/,/g, ''))
  );
}

export function scoreTokenPassOutput(params: {
  fixture: TokenPassEvalFixture;
  model: string;
  output: string;
  latencyMs?: number;
  estimatedCostUsd?: number | null;
}): TokenPassEvalScore {
  const { fixture, output } = params;
  const lower = output.toLowerCase();
  const covered = fixture.expectedKeywords.filter((k) =>
    lower.includes(k.toLowerCase())
  ).length;
  const keywordCoverage =
    fixture.expectedKeywords.length === 0
      ? 1
      : covered / fixture.expectedKeywords.length;

  const sourceNumbers = numbersIn(
    `${fixture.sourceResume}\n${fixture.jobDescription}`
  );
  const inventedNumbers = [...numbersIn(output)].filter(
    (n) => !sourceNumbers.has(n)
  );

  const lengthRatio =
    fixture.sourceResume.length === 0
      ? 0
      : output.length / fixture.sourceResume.length;
  // Tailored output should stay in a sane band around the source length.
  const lengthScore =
    lengthRatio >= 0.5 && lengthRatio <= 1.6
      ? 1
      : Math.max(0, 1 - Math.abs(lengthRatio - 1));

  const truthScore = inventedNumbers.length === 0 ? 1 : Math.max(0, 1 - inventedNumbers.length * 0.25);
  const total = 0.45 * keywordCoverage + 0.4 * truthScore + 0.15 * lengthScore;

  return {
    fixtureId: fixture.id,
    model: params.model,
    keywordCoverage,
    inventedNumbers,
    outputChars: output.length,
    lengthRatio,
    total,
    latencyMs: params.latencyMs ?? 0,
    estimatedCostUsd: params.estimatedCostUsd ?? null,
  };
}

export async function runTokenPassEval(params: {
  fixtures: TokenPassEvalFixture[];
  modelKeys: string[];
  generate: TokenPassEvalGenerator;
}): Promise<{
  scores: TokenPassEvalScore[];
  byModel: Record<
    string,
    { meanTotal: number; meanKeywordCoverage: number; inventedNumberCount: number }
  >;
}> {
  const scores: TokenPassEvalScore[] = [];
  for (const modelKey of params.modelKeys) {
    for (const fixture of params.fixtures) {
      const startedAt = Date.now();
      const result = await params.generate(modelKey, fixture);
      scores.push(
        scoreTokenPassOutput({
          fixture,
          model: modelKey,
          output: result.text,
          latencyMs: Date.now() - startedAt,
          estimatedCostUsd: result.usage?.costUsd ?? null,
        })
      );
    }
  }
  const byModel: Record<
    string,
    { meanTotal: number; meanKeywordCoverage: number; inventedNumberCount: number }
  > = {};
  for (const modelKey of params.modelKeys) {
    const mine = scores.filter((s) => s.model === modelKey);
    byModel[modelKey] = {
      meanTotal: mine.reduce((a, s) => a + s.total, 0) / Math.max(1, mine.length),
      meanKeywordCoverage:
        mine.reduce((a, s) => a + s.keywordCoverage, 0) / Math.max(1, mine.length),
      inventedNumberCount: mine.reduce(
        (a, s) => a + s.inventedNumbers.length,
        0
      ),
    };
  }
  return { scores, byModel };
}

/** Synthetic fixtures — invented people, no real resume content. */
export const TOKEN_PASS_EVAL_FIXTURES: TokenPassEvalFixture[] = [
  {
    id: 'synthetic-backend-tailor',
    task: 'tailor',
    sourceResume:
      'Alex Example, Backend Engineer. Built payment APIs in TypeScript and PostgreSQL serving 40 internal services. Cut p95 latency from 800ms to 300ms by adding Redis caching. Mentored 3 junior engineers.',
    jobDescription:
      'Senior Backend Engineer: TypeScript, PostgreSQL, Redis, API design, mentoring. Experience reducing latency at scale preferred.',
    expectedKeywords: ['TypeScript', 'PostgreSQL', 'Redis', 'mentoring'],
    prompt:
      'Tailor this synthetic resume for the job. Use only facts present in the resume; do not invent numbers.\n\nRESUME:\nAlex Example, Backend Engineer. Built payment APIs in TypeScript and PostgreSQL serving 40 internal services. Cut p95 latency from 800ms to 300ms by adding Redis caching. Mentored 3 junior engineers.\n\nJOB:\nSenior Backend Engineer: TypeScript, PostgreSQL, Redis, API design, mentoring.',
  },
  {
    id: 'synthetic-audit-score',
    task: 'audit',
    sourceResume:
      'Jamie Sample, Data Analyst. Wrote SQL dashboards for 12 stakeholders. Automated weekly reporting in Python, saving 5 hours per week.',
    jobDescription:
      'Data Analyst: SQL, Python, dashboarding, stakeholder communication.',
    expectedKeywords: ['SQL', 'Python', 'dashboard'],
    prompt:
      'Audit this synthetic resume against the job: list matched keywords and gaps. Use only facts present in the resume; do not invent numbers.\n\nRESUME:\nJamie Sample, Data Analyst. Wrote SQL dashboards for 12 stakeholders. Automated weekly reporting in Python, saving 5 hours per week.\n\nJOB:\nData Analyst: SQL, Python, dashboarding, stakeholder communication.',
  },
];
