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

const memoryResultCache = new Map<string, { payload: CachedTailorPayload; expiresAtMs: number }>();

/** JSON.stringify with recursively sorted object keys (array order preserved). */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

function normalizeForHash(s: string): string {
  return (s || "").replace(/\r\n/g, "\n").split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n").trim();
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
  // Canonical form: calibration order and preference key order are presentation
  // details, not different inputs — they must not bust the cache and re-roll
  // generation for an identical request (ART-007).
  const calibration = Array.from(
    new Map(
      (params.calibrationAnswers || []).map((c) => {
        const entry = { q: normalizeForHash(c.question), a: normalizeForHash(c.answer) };
        return [JSON.stringify(entry), entry] as const;
      })
    ).values()
  ).sort((x, y) => (x.q + "\n" + x.a).localeCompare(y.q + "\n" + y.a));

  const canonicalPayload = stableStringify({
    resume: normalizeForHash(params.resumeText),
    jd: normalizeForHash(params.jobDescription),
    calibration,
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
  if (local && local.expiresAtMs > Date.now() && local.payload.rubricVersion === RUBRIC_VERSION) return local.payload;
  if (local) memoryResultCache.delete(inputHash);

  try {
    const { data, error } = await supabaseAdmin
      .from("tailor_result_cache")
      .select("payload, model_version, rubric_version, expires_at")
      .eq("input_hash", inputHash)
      .eq("rubric_version", RUBRIC_VERSION)
      .maybeSingle();

    if (error || !data?.payload) return null;
    if (data.expires_at && new Date(data.expires_at).getTime() <= Date.now()) return null;
    const payload = data.payload as CachedTailorPayload;
    if (memoryResultCache.size > 200) memoryResultCache.clear();
    memoryResultCache.set(inputHash, { payload, expiresAtMs: data.expires_at ? new Date(data.expires_at).getTime() : Date.now() + 3600_000 });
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
  memoryResultCache.set(inputHash, { payload, expiresAtMs: Date.now() + 30 * 24 * 60 * 60 * 1000 });

  const cacheKey = `tailor:${payload.modelVersion}:${payload.rubricVersion}:${inputHash}`;
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  try {
    const { error } = await supabaseAdmin.from("tailor_result_cache").upsert(
      {
        cache_key: cacheKey,
        input_hash: inputHash,
        model_version: payload.modelVersion,
        rubric_version: payload.rubricVersion,
        is_guest: false,
        payload,
        expires_at: expiresAt,
      },
      { onConflict: "cache_key" }
    );
    if (error) {
      console.warn("[ReproducibilityCache] upsert error:", error.message);
    }
  } catch (err) {
    console.warn("[ReproducibilityCache] upsert exception:", err);
  }
}

const memorySharedJsonCache = new Map<string, { payload: unknown; expiresAtMs: number }>();

export async function getSharedJsonCache<T>(cacheKey: string): Promise<T | null> {
  const local = memorySharedJsonCache.get(cacheKey);
  if (local && local.expiresAtMs > Date.now()) {
    return local.payload as T;
  }

  try {
    const { data, error } = await supabaseAdmin
      .from("tailor_result_cache")
      .select("payload, expires_at")
      .eq("cache_key", cacheKey)
      .maybeSingle();

    if (error || !data?.payload) return null;
    if (data.expires_at && new Date(data.expires_at).getTime() <= Date.now()) {
      return null;
    }
    const payload = data.payload as T;
    if (memorySharedJsonCache.size > 300) memorySharedJsonCache.clear();
    memorySharedJsonCache.set(cacheKey, {
      payload,
      expiresAtMs: data.expires_at ? new Date(data.expires_at).getTime() : Date.now() + 3600_000,
    });
    return payload;
  } catch {
    return null;
  }
}

export async function setSharedJsonCache(
  cacheKey: string,
  payload: unknown,
  options?: { modelVersion?: string; rubricVersion?: string; ttlSeconds?: number }
): Promise<void> {
  const ttlMs = (options?.ttlSeconds ?? 7 * 24 * 60 * 60) * 1000;
  if (memorySharedJsonCache.size > 300) memorySharedJsonCache.clear();
  memorySharedJsonCache.set(cacheKey, { payload, expiresAtMs: Date.now() + ttlMs });

  try {
    await supabaseAdmin.from("tailor_result_cache").upsert(
      {
        cache_key: cacheKey,
        input_hash: cacheKey,
        model_version: options?.modelVersion || MODEL_VERSION,
        rubric_version: options?.rubricVersion || RUBRIC_VERSION,
        is_guest: false,
        payload,
        expires_at: new Date(Date.now() + ttlMs).toISOString(),
      },
      { onConflict: "cache_key" }
    );
  } catch {
    // Best-effort durable cache
  }
}
