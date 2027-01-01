import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { generateWithFallback } from "@/app/services/model-fallback";
import { stripModelThinking } from "@/app/utils/stripModelThinking";
import {
  buildElicitationQuestionPrompt,
  fallbackElicitationQuestions,
  parseElicitationQuestions,
} from "@/app/utils/elicitation";
import {
  apiErrorResponse,
  checkResumeLikeness,
  enforceDistributedRateLimit,
  methodNotAllowed,
  parseJsonBodyWithCap,
  validateTextFieldCaps,
} from "@/app/utils/apiSecurity";

export async function GET() {
  return methodNotAllowed(["POST"]);
}
export async function PUT() {
  return methodNotAllowed(["POST"]);
}
export async function DELETE() {
  return methodNotAllowed(["POST"]);
}
import { extractAuthToken, getAuthenticatedUser } from "@/app/utils/auth";
import { trackEventServer } from "@/app/utils/umamiServer";
import { getAccessInfoServer } from "@/app/utils/accessManagerServer";
import { FREE_AUDIT_LIMIT } from "@/app/config/pricing";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { getSharedJsonCache, setSharedJsonCache } from "@/app/services/reproducibilityCache";

export const runtime = "nodejs";
export const preferredRegion = "auto";
export const maxDuration = 60;

const ElicitationSchema = z.object({
  resume: z.string().min(1, "Please provide your resume before generating calibration questions."),
  jobDescription: z
    .string()
    .min(1, "Please provide a job description before generating calibration questions."),
  jobTitle: z.string().max(200).optional(),
});

// Deterministic short-lived cache for identical resume+JD calibration questions (ART-069)
const questionCache = new Map<string, ReturnType<typeof fallbackElicitationQuestions>>();

function looksLikeStandaloneUrl(text: string): boolean {
  const trimmed = text.trim();
  return /^https?:\/\/\S+$/i.test(trimmed) || (/^https?:\/\//i.test(trimmed) && trimmed.split(/\s+/).length <= 3);
}

/**
 * Generate 3-5 plain-English elicitation questions for THIS resume + THIS job.
 * Validates inputs strictly (ART-065/066/069) and signals `fallback: true/false` + `reason`.
 */
export async function POST(req: NextRequest) {
  const parsed = await parseJsonBodyWithCap(req, ElicitationSchema);
  if (!parsed.ok) return parsed.response;

  const { resume, jobDescription, jobTitle } = parsed.data;
  const trimmedResume = resume.trim();
  const trimmedJd = jobDescription.trim();

  const capErr = validateTextFieldCaps({
    resume: trimmedResume,
    jobDescription: trimmedJd,
    requestId: parsed.requestId,
  });
  if (capErr) return capErr;

  if (looksLikeStandaloneUrl(trimmedJd)) {
    return apiErrorResponse({
      code: "JD_IS_URL",
      message:
        "You pasted a URL instead of the job description text. Use 'Import from URL' (signed in) or paste the full posting text.",
      status: 422,
      fields: { jobDescription: "Paste the job description text rather than a bare URL." },
      requestId: parsed.requestId,
    });
  }

  if (trimmedResume.length < 50 || trimmedJd.length < 50 || trimmedJd.split(/\s+/).length < 6) {
    return apiErrorResponse({
      code: "INSUFFICIENT_INPUT",
      message:
        "Please provide both a real resume and full job description (at least 50 characters and 6 words) so we can generate tailored questions.",
      status: 422,
      fields: {
        ...(trimmedResume.length < 50 ? { resume: "Resume is too short for calibration." } : {}),
        ...(trimmedJd.length < 50 || trimmedJd.split(/\s+/).length < 6
          ? { jobDescription: "Job description is too short for calibration." }
          : {}),
      },
      extra: {
        fallback: true,
        reason: "insufficient_input",
      },
      requestId: parsed.requestId,
    });
  }

  const likeness = checkResumeLikeness(trimmedResume);
  if (likeness.status === "reject") {
    return apiErrorResponse({
      code: "NON_RESUME_INPUT",
      message: likeness.reason || "The resume field does not look like a resume.",
      status: 422,
      fields: { resume: likeness.reason || "Please paste your resume text." },
      extra: { fallback: true, reason: "insufficient_input" },
      requestId: parsed.requestId,
    });
  }

  // ART-003: Gate authenticated exhausted accounts BEFORE any LLM calibration work
  let authUserId: string | null = null;
  const authToken = extractAuthToken(req);
  if (authToken) {
    const authUser = await getAuthenticatedUser(authToken);
    if (authUser?.id) {
      authUserId = authUser.id;
      try {
        const accessInfo = await getAccessInfoServer(authUser.id);
        if (!accessInfo?.hasAccess) {
          const { count } = await supabaseAdmin
            .from("resumes")
            .select("id", { count: "exact", head: true })
            .eq("user_id", authUser.id)
            .eq("counted_against_quota", true);
          const used = count ?? 0;
          if (used >= FREE_AUDIT_LIMIT) {
            return apiErrorResponse({
              code: "FREE_AUDITS_EXHAUSTED",
              message: `You've used your ${FREE_AUDIT_LIMIT} free ATS audits. Unlock unlimited tailoring & full exports with a pass starting at $9.`,
              status: 402,
              extra: { reason: "free_audits_exhausted", remaining: 0, requireUpgrade: true },
              requestId: parsed.requestId,
            });
          }
        }
      } catch (e) {
        console.warn("[Elicitation] Pre-flight quota check warning:", e);
      }
    }
  }

  const rate = await enforceDistributedRateLimit({
    req,
    endpoint: "elicitation-questions",
    userId: authUserId,
    maxPerMinute: 20,
    maxPerHour: 100,
    estimatedTokens: 600,
  });
  if (!rate.allowed) return rate.response;

  const cacheKey = `elicit:${createHash("sha256")
    .update(`${trimmedResume.toLowerCase()}||${trimmedJd.toLowerCase()}||${(jobTitle || "").trim().toLowerCase()}`)
    .digest("hex")}`;
  const cached =
    questionCache.get(cacheKey) ||
    (await getSharedJsonCache<ReturnType<typeof fallbackElicitationQuestions>>(cacheKey));
  if (cached) {
    questionCache.set(cacheKey, cached);
    return NextResponse.json({
      questions: cached,
      source: "generated",
      fallback: false,
      cached: true,
    });
  }

  try {
    const prompt = buildElicitationQuestionPrompt(trimmedResume, trimmedJd, jobTitle);
    const res = await generateWithFallback(prompt, undefined, {
      maxTokens: 1200,
      temperature: 0,
    });
    const questions = parseElicitationQuestions(stripModelThinking(res.text || ""), {
      resume: trimmedResume,
      jobDescription: trimmedJd,
    });
    if (questions.length > 0) {
      if (questionCache.size > 500) questionCache.clear();
      questionCache.set(cacheKey, questions);
      await setSharedJsonCache(cacheKey, questions, { ttlSeconds: 7 * 24 * 60 * 60 });
      return NextResponse.json({
        questions,
        source: "generated",
        fallback: false,
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isTimeout = /timeout|abort/i.test(msg);
    console.warn("[Elicitation:fallback]", {
      reason: isTimeout ? "timeout" : "model_error",
      requestId: parsed.requestId,
      message: msg,
    });
    // ART-086: emit a countable analytics event so the model_error fallback
    // rate is alertable/trackable, not just a log line lost in server output.
    await trackEventServer("elicitation_fallback", {
      endpoint: "elicitation-questions",
      reason: isTimeout ? "timeout" : "model_error",
      requestId: parsed.requestId,
    });
    return NextResponse.json({
      questions: fallbackElicitationQuestions({ resume: trimmedResume, jobDescription: trimmedJd, jobTitle }),
      source: "fallback",
      fallback: true,
      reason: isTimeout ? "timeout" : "model_error",
    });
  }

  console.warn("[Elicitation:fallback]", {
    reason: "model_error",
    requestId: parsed.requestId,
    message: "Empty parsed questions",
  });
  await trackEventServer("elicitation_fallback", {
    endpoint: "elicitation-questions",
    reason: "model_error",
    requestId: parsed.requestId,
  });
  return NextResponse.json({
    questions: fallbackElicitationQuestions({ resume: trimmedResume, jobDescription: trimmedJd, jobTitle }),
    source: "fallback",
    fallback: true,
    reason: "model_error",
  });
}
