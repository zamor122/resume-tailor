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
  parseJsonBodyWithCap,
  validateTextFieldCaps,
} from "@/app/utils/apiSecurity";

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

  const rate = await enforceDistributedRateLimit({
    req,
    endpoint: "elicitation-questions",
    maxPerMinute: 20,
    maxPerHour: 100,
    estimatedTokens: 600,
  });
  if (!rate.allowed) return rate.response;

  const cacheKey = createHash("sha256")
    .update(`${trimmedResume.toLowerCase()}||${trimmedJd.toLowerCase()}||${(jobTitle || "").trim().toLowerCase()}`)
    .digest("hex");
  const cached = questionCache.get(cacheKey);
  if (cached) {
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
      maxTokens: 400,
      temperature: 0,
    });
    const questions = parseElicitationQuestions(stripModelThinking(res.text || ""));
    if (questions.length > 0) {
      if (questionCache.size > 500) questionCache.clear();
      questionCache.set(cacheKey, questions);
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
    return NextResponse.json({
      questions: fallbackElicitationQuestions(),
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
  return NextResponse.json({
    questions: fallbackElicitationQuestions(),
    source: "fallback",
    fallback: true,
    reason: "model_error",
  });
}
