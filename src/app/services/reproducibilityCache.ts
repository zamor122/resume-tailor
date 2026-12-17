import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { RUBRIC_VERSION } from "@/app/utils/deterministicScorer";

export const MODEL_VERSION =
  process.env.CEREBRAS_DEFAULT_MODEL || "cerebras:llama-3.3-70b";

export interface CachedTailorPayload {
  tailoredResume: string;
  suggestions: unknown[];
  sectionGroups?: unknown[];
  resumeAST?: unknown;
  improvementMetrics?: Record<string, unknown>;
  beforeScore: number;
  afterScore: number;
  keywordGap?: { foundInResume: string[]; missingKeywords: string[] };
  rubricVersion: string;
  modelVersion: string;
}

const memoryResultCache = new Map<string, CachedTailorPayload>();

function normalizeForHash(s: string): string {
  return (s || "").replace(/\r\n/g, "\n").trim().replace(/\s+/g, " ");
}

/**
 * Computes deterministic cache key from normalized inputs + model + rubric versions (ART-007 / ART-041).
 */
export function computeTailorInputHash(params: {
  resumeText: string;
  jobDescription: string;
  calibrationAnswers?: Array<{ question: string; answer: string }>;
  preferences?: Record<string, unknown>;
  outputLanguage?: string;
  modelVersion?: string;
  rubricVersion?: string;
}): string {
  const canonicalPayload = JSON.stringify({
    resume: normalizeForHash(params.resumeText),
    jd: normalizeForHash(params.jobDescription),
    calibration: (params.calibrationAnswers || []).map((c) => ({
      q: normalizeForHash(c.question),
      a: normalizeForHash(c.answer),
    })),
    preferences: params.preferences || {},
    lang: params.outputLanguage || "en",
    modelVersion: params.modelVersion || MODEL_VERSION,
    rubricVersion: params.rubricVersion || RUBRIC_VERSION,
  });

  return createHash("sha256").update(canonicalPayload, "utf8").digest("hex");
}

export async function getCachedTailorWinner(
  inputHash: string
): Promise<CachedTailorPayload | null> {
  const local = memoryResultCache.get(inputHash);
  if (local) return local;

  try {
    const { data, error } = await supabaseAdmin
      .from("tailor_result_cache")
      .select("payload, model_version, rubric_version")
      .eq("input_hash", inputHash)
      .eq("rubric_version", RUBRIC_VERSION)
      .maybeSingle();

    if (error || !data?.payload) return null;
    const payload = data.payload as CachedTailorPayload;
    if (memoryResultCache.size > 200) memoryResultCache.clear();
    memoryResultCache.set(inputHash, payload);
    return payload;
  } catch {
    return null;
  }
}

export async function saveCachedTailorWinner(
  inputHash: string,
  payload: CachedTailorPayload
): Promise<void> {
  if (memoryResultCache.size > 200) memoryResultCache.clear();
  memoryResultCache.set(inputHash, payload);

  try {
    await supabaseAdmin.from("tailor_result_cache").upsert(
      {
        input_hash: inputHash,
        model_version: payload.modelVersion,
        rubric_version: payload.rubricVersion,
        payload,
      },
      { onConflict: "input_hash" }
    );
  } catch {
    // Cache persistence is best-effort
  }
}
