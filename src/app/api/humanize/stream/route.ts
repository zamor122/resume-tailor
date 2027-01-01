import { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getModelFromSession } from "@/app/utils/model-helper";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { obfuscateResume } from "@/app/utils/resumeObfuscator";
import { checkApiRateLimit, trackRateLimitHit, estimateTokens } from "@/app/utils/apiRateLimiter";
import { trackEventServer } from "@/app/utils/umamiServer";
import {
  extractAuthToken,
  getAuthenticatedUserDetailed,
  requireAuth,
  verifyUserIdMatch,
} from "@/app/utils/auth";
import {
  checkAnonymousTailorAllowed,
  recordAnonymousTailorUsage,
  recordExhaustedAccountSubnetLock,
} from "@/app/utils/anonymousTailorAllowance";
import {
  startLangfuseTrace,
  endLangfuseTrace,
  setCurrentLangfuseTrace,
  flushLangfuse,
} from "@/app/services/observability/langfuse";
import { buildResumeAgentGraph } from "@/app/agent/graph";
import type { TailoringPreferences } from "@/app/types/tailoringPreferences";
import { DEFAULT_PREFERENCES } from "@/app/types/tailoringPreferences";
import type { ElicitationFact } from "@/app/types/elicitation";
import type { AgentState } from "@/app/agent/state";
import { getAccessInfoServer } from "@/app/utils/accessManagerServer";
import { FREE_RESUME_LIMIT, FREE_AUDIT_LIMIT } from "@/app/config/pricing";
import { runWithProgressEmitter } from "@/app/utils/agentProgressEmitter";
import { containsLockedPlaceholder } from "@/app/utils/gatingSanitizer";
import {
  apiErrorResponse,
  checkJobDescriptionLikeness,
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
import { getGuestTokenFromRequest, setGuestTokenCookie } from "@/app/lib/authCookies";
import {
  GUEST_RUN_TTL_MS,
  generateGuestToken,
  hashGuestToken,
  isValidGuestToken,
} from "@/app/utils/guestToken";import { getGuestPassFromRequest } from "@/app/lib/guestPass";

import {
  serializeResumeResult,
  redactImprovementMetrics,
} from "@/app/utils/resultSerializer";
import {
  RUBRIC_VERSION,
  computeKeywordPanel,
  selectBestHonestCandidate,
} from "@/app/utils/deterministicScorer";
import {
  allocateScoreDeltas,
  isTrivialRewrite,
  sortSuggestionsRecentFirst,
  specificChangeReason,
} from "@/app/utils/changeQuality";
import { groupSuggestionsBySection } from "@/app/utils/resumeReassemble";
import {
  groundKeywordsWithEvidence,
  stripUnresolvedPlaceholders,
} from "@/app/utils/honestyGrounding";
import {
  MODEL_VERSION,
  computeTailorInputHash,
  getCachedTailorWinner,
  saveCachedTailorWinner,
} from "@/app/services/reproducibilityCache";
import { detectResumeLanguage } from "@/app/utils/languageSupport";
import { remainingAuditsAfterCachedRun } from "@/app/utils/remainingAudits";

const HumanizeStreamSchema = z.object({
  resume: z.string().min(1, "Missing resume content (minimum 50 characters)"),
  jobDescription: z.string().optional().default(""),
  sessionId: z.string().max(256).optional(),
  guestToken: z.string().max(256).optional(),
  modelKey: z.string().max(128).optional(),
  userId: z.string().max(128).optional(),
  accessToken: z.string().max(4096).optional(),
  jobTitle: z.string().max(200).optional(),
  parentResumeId: z.string().max(128).optional(),
  preferences: z.record(z.string(), z.unknown()).optional(),
  elicitationFacts: z.array(z.unknown()).max(12).optional(),
  outputLanguage: z.enum(["auto", "en", "es"]).optional().default("auto"),
  optionalKeywordsToInclude: z.array(z.string().max(80)).max(20).optional(),
});

export const runtime = "nodejs";
export const preferredRegion = "auto";
// 60 is the hard ceiling on Vercel's Hobby plan. A larger value does not just cap
// this route — it makes the ENTIRE deployment fail at the "Deploying outputs"
// step with "Serverless Functions must have a maxDuration between 1 and 60 for
// plan hobby". That silently froze production on the account serving
// airesumetailor.com for weeks. 60 also matches the client's TAILOR_TIMEOUT_MS
// (62s), which was already written to detect a 60s server-side timeout.
export const maxDuration = 60;

const NODE_PROGRESS_MAP: Record<string, { progress: number; message: string; step: string; tool: string }> = {
  intakeParser: {
    progress: 26,
    message: "Structured work history and accomplishment bullets.",
    step: "analyzing",
    tool: "Resume Extractor",
  },
  candidateProfiler: {
    progress: 40,
    message: "Identified target domain and career seniority level.",
    step: "profiling",
    tool: "Career Profiler",
  },
  jobDiscovery: {
    progress: 48,
    message: "Gathered target role benchmarks and qualifications.",
    step: "discovery",
    tool: "Role Matcher",
  },
  keywordAnalyzer: {
    progress: 55,
    message: "Matched existing skills and isolated missing job keywords.",
    step: "matching",
    tool: "Keyword & Gap Analyzer",
  },
  bulletPlanner: {
    progress: 62,
    message: "Built tailoring roadmap across your experience.",
    step: "planning",
    tool: "Tailoring Planner",
  },
  surgicalTailor: {
    progress: 91,
    message: "Completed bullet rewrites and Jev authenticity checks.",
    step: "tailoring",
    tool: "Jev Quality Gate",
  },
  reassembleAndScore: {
    progress: 96,
    message: "Finalized tailored resume and measured match score boost.",
    step: "finalizing",
    tool: "Jev Alignment Scorer",
  },
};

function getHeartbeatStatus(progress: number): string {
  if (progress < 30) return "Reviewing career milestones, work experience, and accomplishments...";
  if (progress < 45) return "Analyzing career narrative, leadership trajectory, and core strengths...";
  if (progress < 60) return "Identifying high-priority competencies employers look for...";
  if (progress < 70) return "Planning strategic accomplishment framing for each role...";
  if (progress < 80) return "Elevating accomplishment bullets with quantified business outcomes...";
  if (progress < 90) return "Verifying bullet truthfulness and authentic tone with Jev AI...";
  return "Synthesizing executive summary and measuring match score boost...";
}

/**
 * Send SSE event to client
 */
function sendSSE(controller: ReadableStreamDefaultController, event: string, data: any): boolean {
  const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  try {
    controller.enqueue(new TextEncoder().encode(message));
    return true;
  } catch {
    return false;
  }
}

/**
 * Stream resume tailoring process using LangGraph Agentic Engine
 */
export async function POST(req: NextRequest) {
  const parsedBody = await parseJsonBodyWithCap(req, HumanizeStreamSchema);
  if (!parsedBody.ok) return parsedBody.response;

  const {
    resume,
    jobDescription,
    sessionId,
    guestToken: bodyGuestToken,
    modelKey,
    userId,
    accessToken,
    jobTitle: clientJobTitle,
    parentResumeId,
    preferences: incomingPreferences,
    elicitationFacts: incomingElicitationFacts,
    outputLanguage: requestedLang,
  } = parsedBody.data;

  const capError = validateTextFieldCaps({
    resume,
    jobDescription,
    requestId: parsedBody.requestId,
  });
  if (capError) return capError;

  const preferences: TailoringPreferences = (incomingPreferences as unknown as TailoringPreferences) || DEFAULT_PREFERENCES;

  // Guided-elicitation facts: TRUE specifics the candidate supplied in their own words.
  const userSuppliedFacts: ElicitationFact[] = Array.isArray(incomingElicitationFacts)
    ? incomingElicitationFacts
        .filter(
          (f: unknown): f is { question?: unknown; answer?: unknown } =>
            !!f && typeof f === "object"
        )
        .map((f) => ({
          question: typeof f.question === "string" ? f.question : "",
          answer: typeof f.answer === "string" ? f.answer.trim() : "",
        }))
        .filter((f) => f.answer.length > 0)
        .slice(0, 8)
    : [];

  if (!resume || resume.trim().length < 50) {
    return apiErrorResponse({
      code: "RESUME_TOO_SHORT",
      message: "Missing resume content (minimum 50 characters).",
      status: 400,
      fields: { resume: "Minimum 50 characters required." },
      requestId: parsedBody.requestId,
    });
  }

  if (containsLockedPlaceholder(resume)) {
    return apiErrorResponse({
      code: "LOCKED_PREVIEW_INPUT",
      message:
        "Your resume input contains locked preview text from a previous version. Please paste or upload your original resume text.",
      status: 400,
      fields: { resume: "Please paste your original unlocked resume text." },
      requestId: parsedBody.requestId,
    });
  }

  // ART-065: Deterministic pre-inference resume & JD likeness gate
  const resumeLikeness = checkResumeLikeness(resume);
  if (resumeLikeness.status === "reject") {
    return apiErrorResponse({
      code: "NON_RESUME_INPUT",
      message: resumeLikeness.reason || "That does not look like a resume.",
      status: 422,
      fields: { resume: resumeLikeness.reason || "Please paste a valid resume." },
      extra: { detectedType: resumeLikeness.detectedType },
      requestId: parsedBody.requestId,
    });
  }

  if (jobDescription && jobDescription.trim().length > 0) {
    const jdLikeness = checkJobDescriptionLikeness(jobDescription);
    if (jdLikeness.status === "reject") {
      return apiErrorResponse({
        code: "INVALID_JOB_DESCRIPTION",
        message: jdLikeness.reason || "Please provide a valid job description.",
        status: 422,
        fields: { jobDescription: jdLikeness.reason || "Invalid job description." },
        extra: { detectedType: jdLikeness.detectedType },
        requestId: parsedBody.requestId,
      });
    }
  }

  // ART-067: Language detection & supported-language gate
  const langDetection = detectResumeLanguage(resume);
  if (!langDetection.supported && requestedLang === "auto") {
    return apiErrorResponse({
      code: "UNSUPPORTED_LANGUAGE",
      message:
        langDetection.warning ||
        "English and Spanish resumes are supported right now. Select English output to translate or paste an English/Spanish resume.",
      status: 422,
      extra: { detectedLanguage: langDetection.languageLabel },
      requestId: parsedBody.requestId,
    });
  }
  const effectiveOutputLanguage =
    requestedLang !== "auto"
      ? requestedLang
      : langDetection.detectedLanguage === "es"
        ? "es"
        : "en";

  let authenticatedUserId: string | null = null;
  let anonymousHashedIP: string | null = null;
  let remainingAuditsBeforeRun: number | null = null;

  const passiveToken = extractAuthToken(req, { accessToken });
  if (userId) {
    const authResult = await requireAuth(req, { accessToken });
    if ("error" in authResult) {
      return apiErrorResponse({
        code: "AUTH_REQUIRED",
        message: `Sign in to tailor your resume. Your first ${FREE_RESUME_LIMIT} is free.`,
        status: 401,
        extra: { requireAuth: true },
        requestId: parsedBody.requestId,
      });
    }
    const verifyResult = verifyUserIdMatch(authResult.userId, userId);
    if ("error" in verifyResult) return verifyResult.error;
    authenticatedUserId = authResult.userId;
  } else if (passiveToken) {
    const userObj = await getAuthenticatedUserDetailed(passiveToken);
    if (userObj) {
      authenticatedUserId = userObj.id;
    }
  }

  // Paid guest checkout: signed pass cookie -> act as the pass account so
  // new runs are unlimited/unlocked and stored under that account.
  if (!authenticatedUserId) {
    const guestPass = getGuestPassFromRequest(req);
    if (guestPass) {
      const passInfo = await getAccessInfoServer(guestPass.userId);
      if (passInfo?.hasAccess && !passInfo.isExpired) {
        authenticatedUserId = guestPass.userId;
      }
    }
  }

  // Enforce verified email before running free account audits (ART-035)
  if (authenticatedUserId && passiveToken) {
    const detailedUser = await getAuthenticatedUserDetailed(passiveToken);
    if (detailedUser && detailedUser.emailConfirmed === false) {
      return apiErrorResponse({
        code: "EMAIL_UNVERIFIED",
        message: "Please confirm your email address via the link we sent you before running your free ATS audits.",
        status: 403,
        extra: { requireEmailConfirmation: true },
        requestId: parsedBody.requestId,
      });
    }
  }

  // Compute deterministic cache key first so identical reruns hit cache without consuming audits (ART-002 / ART-007)
  const resolvedModelVersion = modelKey || MODEL_VERSION;
  const inputHash = computeTailorInputHash({
    resumeText: resume,
    jobDescription: jobDescription || "",
    calibrationAnswers: userSuppliedFacts,
    preferences: preferences as unknown as Record<string, unknown>,
    outputLanguage: effectiveOutputLanguage,
    modelVersion: resolvedModelVersion,
    rubricVersion: RUBRIC_VERSION,
  });
  const cachedWinner = await getCachedTailorWinner(inputHash);

  // Check whether this exact owner already saved a row for this inputHash (idempotent replay, ART-001 / ART-003 / ART-062)
  let issuedGuestToken: string | null = null;
  let guestTokenHash: string | null = null;
  const existingGuestToken = !authenticatedUserId
    ? getGuestTokenFromRequest(req, bodyGuestToken)
    : null;
  if (!authenticatedUserId) {
    if (isValidGuestToken(existingGuestToken)) {
      guestTokenHash = hashGuestToken(existingGuestToken);
    } else {
      issuedGuestToken = generateGuestToken();
      guestTokenHash = hashGuestToken(issuedGuestToken);
    }
  }

  let existingOwnerResumeId: string | null = null;
  if (cachedWinner) {
    try {
      if (authenticatedUserId) {
        const { data: existingRow } = await supabaseAdmin
          .from("resumes")
          .select("id")
          .eq("user_id", authenticatedUserId)
          .eq("input_hash", inputHash)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        existingOwnerResumeId = existingRow?.id ?? null;
      } else if (isValidGuestToken(existingGuestToken) && guestTokenHash) {
        const { data: existingRow } = await supabaseAdmin
          .from("resumes")
          .select("id")
          .eq("guest_token_hash", guestTokenHash)
          .eq("input_hash", inputHash)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        existingOwnerResumeId = existingRow?.id ?? null;
      }
    } catch {
      existingOwnerResumeId = null;
    }
  }

  if (authenticatedUserId) {
    // ART-003 + ART-131: Pre-flight entitlement check & quota count resolution (even on cache hits)
    try {
      const accessInfo = await getAccessInfoServer(authenticatedUserId);
      // Match the session endpoint's semantics exactly (ART-131): an expired
      // grant is NOT access, so the numeric count must still be resolved.
      if (!accessInfo?.hasAccess || accessInfo.isExpired) {
        const { count } = await supabaseAdmin
          .from("resumes")
          .select("id", { count: "exact", head: true })
          .eq("user_id", authenticatedUserId)
          .eq("counted_against_quota", true);
        const used = count ?? 0;
        remainingAuditsBeforeRun = Math.max(0, FREE_AUDIT_LIMIT - used);
        if (!existingOwnerResumeId && used >= FREE_AUDIT_LIMIT) {
          await recordExhaustedAccountSubnetLock(req);
          return apiErrorResponse({
            code: "FREE_AUDITS_EXHAUSTED",
            message: `You've used your ${FREE_AUDIT_LIMIT} free ATS audits. Unlock unlimited tailoring & full PDF/DOCX exports with a one-time pass starting at $9.`,
            status: 402,
            extra: {
              reason: "free_audits_exhausted",
              remaining: 0,
              requireUpgrade: true,
              upgrade_options: [
                { tier: "2D", priceCents: 900, label: "7-Day Sprint Pass ($9)" },
                { tier: "14D", priceCents: 1900, label: "14-Day Job Hunt Pass ($19)" },
                { tier: "30D", priceCents: 2900, label: "30-Day Full Access ($29)" },
              ],
            },
            requestId: parsedBody.requestId,
          });
        }
      }
    } catch (quotaErr) {
      console.warn("[Stream API] Pre-flight audit quota check failed:", quotaErr);
    }
  } else if (!existingOwnerResumeId) {
    const { allowed, hashedIP: anonHashedIP } = await checkAnonymousTailorAllowed(req);
    anonymousHashedIP = anonHashedIP;
    if (!allowed) {
      return apiErrorResponse({
        code: "GUEST_LIMIT_REACHED",
        message: "You've used your 1 free guest preview. Create a free account for 2 more free ATS audits, or purchase a pass from $9 for full exports.",
        status: 401,
        extra: { requireAuth: true, anonymousLimitExceeded: true },
        requestId: parsedBody.requestId,
      });
    }
  }

  // Shared distributed rate limit + global daily budget circuit breaker (ART-034 / ART-062)
  const estimatedTokens = estimateTokens(resume + (jobDescription || ""));
  const modelToUse = modelKey || undefined;
  const { modelKey: selectedModel, sessionApiKeys } = await getModelFromSession(
    sessionId,
    modelToUse,
    req.nextUrl.origin
  );

  const distRate = await enforceDistributedRateLimit({
    req,
    endpoint: "humanize-stream",
    userId: authenticatedUserId,
    maxPerMinute: 12,
    maxPerHour: 45,
    estimatedTokens,
    consumeGlobalBudget: !cachedWinner,
  });
  if (!distRate.allowed) return distRate.response;

  const rateLimitCheck = await checkApiRateLimit(req, "humanize-stream", selectedModel, estimatedTokens);
  if (!rateLimitCheck.allowed) {
    await trackRateLimitHit(req, "humanize-stream", rateLimitCheck, selectedModel, authenticatedUserId ?? undefined);
    return apiErrorResponse({
      code: "RATE_LIMIT_EXCEEDED",
      message: "Service temporarily busy. Please try again in a moment.",
      status: 429,
      extra: { retryAfter: rateLimitCheck.retryAfter, quotaExceeded: true },
      requestId: parsedBody.requestId,
    });
  }

  // Fast deterministic cache-hit response (ART-002 / ART-007 / ART-090): identical inputs return identical winner
  if (cachedWinner) {
    const isUnlockedCache = authenticatedUserId
      ? Boolean((await getAccessInfoServer(authenticatedUserId))?.hasAccess)
      : false;
    const obfuscationCache = obfuscateResume(resume, cachedWinner.tailoredResume);
    const cacheScoreDelta = cachedWinner.afterScore - cachedWinner.beforeScore;
    const jdForCache = jobDescription || "";
    const detCachePanel = jdForCache ? computeKeywordPanel(resume, jdForCache) : null;
    const finalCacheKeywordGap = detCachePanel
      ? {
          foundInResume: detCachePanel.foundInResume,
          missingKeywords: detCachePanel.missingKeywords,
        }
      : cachedWinner.keywordGap;

    const cacheKeywordGrounding = groundKeywordsWithEvidence({
      sourceResume: resume,
      candidateKeywords: [
        ...(finalCacheKeywordGap?.missingKeywords || []),
        ...(finalCacheKeywordGap?.foundInResume || []),
      ],
      calibrationAnswers: userSuppliedFacts,
    });
    const cacheUngroundedSet = new Set(
      cacheKeywordGrounding.optionalIfTrueKeywords.map((k) => k.keyword.toLowerCase())
    );
    const vettedCachedSuggestions = (cachedWinner.suggestions || []).map((sug: any) => {
      if (sug?.honestyReverted || !Array.isArray(sug?.addedMissingKeywords)) {
        return sug?.honestyReverted ? { ...sug, addedMissingKeywords: [] } : sug;
      }
      const finalText = String(sug.suggestedText || "").toLowerCase();
      return {
        ...sug,
        addedMissingKeywords: sug.addedMissingKeywords.filter(
          (kw: string) =>
            typeof kw === "string" &&
            !cacheUngroundedSet.has(kw.trim().toLowerCase()) &&
            finalText.includes(kw.trim().toLowerCase())
        ),
      };
    });

    const serializedCache = serializeResumeResult(
      {
        originalResume: resume,
        tailoredResume: cachedWinner.tailoredResume,
        obfuscatedResume: obfuscationCache.obfuscatedResume,
        contentMap: obfuscationCache.contentMap,
        suggestions: vettedCachedSuggestions,
        sectionGroups: cachedWinner.sectionGroups as any[],
        resumeAST: cachedWinner.resumeAST as any,
        freeReveal: obfuscationCache.freeReveal,
      },
      isUnlockedCache
    );

    let cachedResumeId = existingOwnerResumeId;
    // ART-131: only report an audit as consumed if a new counted row actually persisted.
    let cachedRowPersisted = false;
    if (!cachedResumeId) {
      try {
        const guestExpiresAtCache = !authenticatedUserId
          ? new Date(Date.now() + GUEST_RUN_TTL_MS).toISOString()
          : null;
        const { data: insertedCacheRow } = await supabaseAdmin
          .from("resumes")
          .insert({
            original_content: resume,
            tailored_content: cachedWinner.tailoredResume,
            obfuscated_content: obfuscationCache.obfuscatedResume,
            content_map: obfuscationCache.contentMap,
            job_description: jdForCache,
            match_score: {
              before: cachedWinner.beforeScore,
              after: cachedWinner.afterScore,
              keywordGap: finalCacheKeywordGap,
            },
            improvement_metrics: {
              ...(cachedWinner.improvementMetrics || {}),
              scoreImprovement: cacheScoreDelta,
              suggestions: cachedWinner.suggestions,
              sectionGroups: cachedWinner.sectionGroups,
              resumeAST: cachedWinner.resumeAST,
              rubricVersion: cachedWinner.rubricVersion,
              modelVersion: cachedWinner.modelVersion,
            },
            free_reveal: obfuscationCache.freeReveal,
            job_title: clientJobTitle || null,
            company_name: null,
            parent_resume_id: parentResumeId || null,
            version_number: 1,
            user_id: authenticatedUserId || null,
            is_guest_run: !authenticatedUserId,
            counted_against_quota: Boolean(authenticatedUserId),
            guest_token_hash: guestTokenHash,
            guest_expires_at: guestExpiresAtCache,
            rubric_version: cachedWinner.rubricVersion,
            model_version: cachedWinner.modelVersion,
            input_hash: inputHash,
          })
          .select("id")
          .single();
        if (insertedCacheRow?.id) {
          cachedResumeId = insertedCacheRow.id;
          cachedRowPersisted = true;
        }
      } catch (cacheInsertErr) {
        console.warn("[Stream API] Failed to persist cache-hit resume row:", cacheInsertErr);
      }
    }
    const enc = new TextEncoder();
    let cachedCompleteEnqueued = false;
    const cachedStream = new ReadableStream({
      start(controller) {
        try {
          controller.enqueue(
            enc.encode(
              `event: complete\ndata: ${JSON.stringify({
                tailoredResume: serializedCache.tailoredResume,
                obfuscatedResume: serializedCache.obfuscatedResume,
                segments: serializedCache.segments,
                sampleBullets: serializedCache.sampleBullets,
                suggestions: serializedCache.suggestions,
                sectionGroups: serializedCache.sectionGroups,
                resumeAST: serializedCache.resumeAST,
                improvementMetrics: redactImprovementMetrics(
                  {
                    ...(cachedWinner.improvementMetrics || {}),
                    scoreImprovement: cacheScoreDelta,
                  },
                  serializedCache,
                  isUnlockedCache
                ),
                matchScore: cachedWinner.afterScore,
                beforeScore: cachedWinner.beforeScore,
                scoreIsProjected: !isUnlockedCache,
                scoreLabel: isUnlockedCache
                  ? "Final tailored match score"
                  : "Projected match score if you unlock all changes",
                keywordGap: finalCacheKeywordGap,
                groundedKeywords: cacheKeywordGrounding.groundedKeywords,
                optionalIfTrueKeywords: cacheKeywordGrounding.optionalIfTrueKeywords,
                validationResult: null,
                contentMap: serializedCache.contentMap,
                freeReveal: serializedCache.freeReveal,
                isUnlocked: isUnlockedCache,
                isGuestRun: !authenticatedUserId,
                resumeId: cachedResumeId || undefined,
                rubricVersion: cachedWinner.rubricVersion,
                modelVersion: cachedWinner.modelVersion,
                inputHash,
                reproducibilityReceipt: { inputHash, rubricVersion: cachedWinner.rubricVersion, modelVersion: cachedWinner.modelVersion, cached: true },
                cached: true,
                // ART-131 contract: numeric for signed-in free users, and only
                // decremented when a new counted row actually persisted.
                remainingAudits: remainingAuditsAfterCachedRun(
                  remainingAuditsBeforeRun,
                  {
                    isExistingOwnerRerun: Boolean(existingOwnerResumeId),
                    newCountedRowPersisted: cachedRowPersisted && Boolean(authenticatedUserId),
                  }
                ),
                progress: 100,
              })}\n\n`
            )
          );
          cachedCompleteEnqueued = true;
        } finally {
          controller.close();
        }
      },
    });
    if (!existingOwnerResumeId && cachedCompleteEnqueued && !authenticatedUserId && anonymousHashedIP) {
      await recordAnonymousTailorUsage(anonymousHashedIP);
    }
    const cachedResponse = new NextResponse(cachedStream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
    if (issuedGuestToken) setGuestTokenCookie(cachedResponse, issuedGuestToken);
    return cachedResponse;
  }

  const stream = new ReadableStream({
    async start(controller) {
      let streamClosed = false;
      let heartbeatTimer: NodeJS.Timeout | null = null;
      let currentProgress = 15;
      let lsTraceId: string | null = null;
      let lsTraceOutput: unknown = undefined;
      let lsTraceError: string | null = null;

      req.signal?.addEventListener?.("abort", () => {
        streamClosed = true;
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        try {
          controller.close();
        } catch {}
      });

      try {
        console.log(`[Stream API] ▶ Starting tailoring pipeline`, {
          model: selectedModel,
          resumeLength: resume.length,
          jobDescLength: jobDescription?.length || 0,
          intensity: preferences.intensity,
          userId: authenticatedUserId || "anonymous",
          jobTitle: clientJobTitle,
        });

        // One trace per tailoring run, so the dashboard answers "how well is the agent doing?"
        // with real per-run latency, model choices and outcomes.
        lsTraceId = startLangfuseTrace({
          name: "tailor-resume",
          userId: authenticatedUserId ?? undefined,
          sessionId,
          metadata: {
            resumeChars: resume.length,
            jdChars: jobDescription?.length || 0,
            intensity: preferences.intensity,
            authenticated: !!authenticatedUserId,
          },
        });
        setCurrentLangfuseTrace(lsTraceId);

        // Step 1: Initial event
        streamClosed = !sendSSE(controller, "status", {
          stage: "preprocessing",
          message: "Analyzing your career experience and target role...",
          progress: currentProgress,
        });
        if (streamClosed) return;

        // Build and execute LangGraph Agent with real-time update streaming
        const startTime = Date.now();
        const graph = buildResumeAgentGraph();

        streamClosed = !sendSSE(controller, "agent_step", {
          step: "analyzing",
          tool: "Resume Extractor",
          message: "Reviewing career milestones, skills, and key accomplishments...",
          progress: 16,
        });
        if (streamClosed) return;

        let lastRealEventAt = Date.now();

        // Fallback heartbeat keepalive ONLY if >4s passes without a live tool event
        heartbeatTimer = setInterval(() => {
          if (streamClosed) return;
          const idleMs = Date.now() - lastRealEventAt;
          if (idleMs >= 4000 && currentProgress < 94) {
            currentProgress += 1;
            sendSSE(controller, "agent_step", {
              step: "processing",
              tool: "Tailoring Engine",
              message: getHeartbeatStatus(currentProgress),
              progress: currentProgress,
            });
          } else {
            try {
              controller.enqueue(new TextEncoder().encode(": keepalive\n\n"));
            } catch {}
          }
        }, 2500);

        // Execute graph with live per-tool & node-by-node update streaming
        let agentResult: AgentState = {} as AgentState;
        const GRAPH_TIMEOUT_MS = 52_000;
        let graphTimedOut = false;
        let graphTimeoutTimer: ReturnType<typeof setTimeout> | null = null;

        const graphTimeoutPromise = new Promise<void>((resolve) => {
          graphTimeoutTimer = setTimeout(() => {
            graphTimedOut = true;
            console.warn(`[Stream API] ⚠️ LangGraph execution reached ${GRAPH_TIMEOUT_MS}ms safety limit`);
            resolve();
          }, GRAPH_TIMEOUT_MS);
        });

        const graphWorkPromise = runWithProgressEmitter(
          (evt) => {
            if (streamClosed || graphTimedOut) return;
            currentProgress = Math.max(currentProgress, evt.progress);
            lastRealEventAt = Date.now();
            sendSSE(controller, "agent_step", {
              step: evt.step,
              tool: evt.tool,
              message: evt.message,
              progress: currentProgress,
            });
          },
          async () => {
            const streamIterable = await graph.stream(
              {
                rawResume: resume,
                rawJobDescription: jobDescription,
                sessionId,
                userId: authenticatedUserId ?? undefined,
                parentResumeId,
                preferences,
                modelKey: modelKey || undefined,
                sessionApiKeys,
                jobTitle: clientJobTitle,
                userSuppliedFacts: userSuppliedFacts.length ? userSuppliedFacts : undefined,
              },
              { streamMode: ["updates", "values"] }
            );

            for await (const [mode, payload] of streamIterable) {
              if (streamClosed || graphTimedOut) break;

              if (mode === "values") {
                agentResult = payload as AgentState;
              } else if (mode === "updates" && payload && typeof payload === "object") {
                const finishedNode = Object.keys(payload)[0];
                const meta = NODE_PROGRESS_MAP[finishedNode];
                if (meta) {
                  currentProgress = Math.max(currentProgress, meta.progress);
                  lastRealEventAt = Date.now();
                  sendSSE(controller, "agent_step", {
                    step: meta.step,
                    tool: meta.tool,
                    message: meta.message,
                    progress: currentProgress,
                  });
                }
              }
            }
          }
        );

        await Promise.race([graphWorkPromise, graphTimeoutPromise]);

        if (graphTimeoutTimer) {
          clearTimeout(graphTimeoutTimer);
          graphTimeoutTimer = null;
        }
        // Prevent unhandled rejection if the timed-out background promise rejects later
        if (graphTimedOut) {
          graphWorkPromise.catch((err) => {
            console.warn("[Stream API] Background graph error after timeout:", err?.message || err);
          });
        }

        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }

        if (graphTimedOut && !agentResult.finalResumeText) {
          throw new Error("Tailoring took longer than expected. Please try again with targeted intensity.");
        }

        const elapsedMs = Date.now() - startTime;
        lsTraceOutput = {
          suggestions: agentResult.suggestions?.length || 0,
          beforeScore: agentResult.beforeScore,
          afterScore: agentResult.afterScore,
          elapsedMs,
        };
        console.log(`[Stream API] ✔ Agent graph completed in ${elapsedMs}ms`, {
          scoreBefore: agentResult.beforeScore,
          scoreAfter: agentResult.afterScore,
          outputLength: agentResult.finalResumeText?.length,
          agentSteps: agentResult.logs?.length || 0,
          errors: agentResult.errors?.length ? agentResult.errors : undefined,
        });

        // Check if jobs were discovered and emit
        if (agentResult.discoveredJobs && agentResult.discoveredJobs.length > 0) {
          sendSSE(controller, "jobs_found", { jobs: agentResult.discoveredJobs });
        }

        currentProgress = 98;
        streamClosed = !sendSSE(controller, "agent_step", {
          step: "finalizing",
          message: "Formatting your tailored resume and computing your match improvement...",
          progress: currentProgress,
        });
        if (streamClosed) return;

        const rawTailoredResume = agentResult.finalResumeText || resume;
        const placeholderSanitized = stripUnresolvedPlaceholders(rawTailoredResume).cleaned;

        // Deterministic Best-of-N + honesty gate + floor guarantee (ART-007 / ART-040 / ART-041)
        const jdForScoring = agentResult.selectedJobDescription || jobDescription || "";
        const selectedCandidate = selectBestHonestCandidate({
          candidates: [
            {
              tailoredResume: placeholderSanitized,
              suggestions: agentResult.suggestions || [],
            },
          ],
          rawSourceResume: resume,
          jobDescription: jdForScoring,
          calibrationAnswers: userSuppliedFacts,
        });

        const tailoredResume = selectedCandidate.winner.tailoredResume || placeholderSanitized;
        const finalBeforeScore = selectedCandidate.beforeScore;
        const finalAfterScore = selectedCandidate.afterScore;
        const detPanel = jdForScoring
          ? computeKeywordPanel(resume, jdForScoring)
          : null;
        const finalKeywordGap = detPanel
          ? {
              foundInResume: detPanel.foundInResume,
              missingKeywords: detPanel.missingKeywords,
            }
          : agentResult.keywordGap;

        const keywordGrounding = groundKeywordsWithEvidence({
          sourceResume: resume,
          candidateKeywords: [
            ...(finalKeywordGap?.missingKeywords || []),
            ...(finalKeywordGap?.foundInResume || []),
          ],
          calibrationAnswers: userSuppliedFacts,
        });

        // ART-006: Never label ungrounded JD buzzwords or reverted terms as "added" keywords on suggestions
        const ungroundedSet = new Set(
          keywordGrounding.optionalIfTrueKeywords.map((k) => k.keyword.toLowerCase())
        );
        const reconciledSuggestions = allocateScoreDeltas(
          sortSuggestionsRecentFirst(
            (selectedCandidate.winner.suggestions || [])
              .filter((sug: any) => !isTrivialRewrite(sug))
              .map((sug: any) => ({ ...sug, reason: specificChangeReason(sug, agentResult.sortedMissingKeywords || []) }))
          ),
          finalAfterScore - finalBeforeScore
        );
        const reconciledSectionGroups = groupSuggestionsBySection(
          reconciledSuggestions,
          agentResult.resumeAST,
          resume
        );
        const vettedSuggestions = reconciledSuggestions.map((sug: any) => {
          if (sug?.honestyReverted || !Array.isArray(sug?.addedMissingKeywords)) {
            return sug?.honestyReverted
              ? { ...sug, addedMissingKeywords: [] }
              : sug;
          }
          const finalText = String(sug.suggestedText || "").toLowerCase();
          const filteredAdded = sug.addedMissingKeywords.filter(
            (kw: string) =>
              typeof kw === "string" &&
              !ungroundedSet.has(kw.trim().toLowerCase()) &&
              finalText.includes(kw.trim().toLowerCase())
          );
          return {
            ...sug,
            addedMissingKeywords: filteredAdded,
          };
        });

        // Obfuscate for unauthorized / teaser view & persist canonical run (defer section streaming until isUnlocked is resolved — ART-022)
        const obfuscationResult = obfuscateResume(resume, tailoredResume);

        // Cache deterministic winning result keyed by normalized inputs + model/rubric version
        await saveCachedTailorWinner(inputHash, {
          tailoredResume,
          suggestions: vettedSuggestions,
          sectionGroups: reconciledSectionGroups,
          resumeAST: agentResult.resumeAST,
          improvementMetrics: {
            ...(agentResult.improvementMetrics || {}),
            rubricVersion: RUBRIC_VERSION,
            modelVersion: resolvedModelVersion,
            floorApplied: selectedCandidate.floorApplied,
          },
          beforeScore: finalBeforeScore,
          afterScore: finalAfterScore,
          keywordGap: finalKeywordGap,
          rubricVersion: RUBRIC_VERSION,
          modelVersion: resolvedModelVersion,
        });

        // Store in Supabase for both authenticated users and ephemeral guest runs (24h TTL)
        let storedResumeId: string | null = null;
        const guestExpiresAtIso = !authenticatedUserId
          ? new Date(Date.now() + GUEST_RUN_TTL_MS).toISOString()
          : null;
        try {
          let versionNumber = 1;
          let parentResumeIdVal: string | null = null;
          let rootResumeIdVal: string | null = null;
          let originalContent = resume;
          let jobDescriptionForInsert = jdForScoring;

          if (parentResumeId) {
            const { data: parentRow } = await supabaseAdmin
              .from("resumes")
              .select("id, user_id, guest_token_hash, version_number, root_resume_id, original_content, job_description")
              .eq("id", parentResumeId)
              .single();
            const ownsParent = parentRow && ((authenticatedUserId && parentRow.user_id === authenticatedUserId) || (!authenticatedUserId && !parentRow.user_id && guestTokenHash && parentRow.guest_token_hash === guestTokenHash));
            if (parentRow && ownsParent) {
              parentResumeIdVal = parentResumeId;
              versionNumber = (parentRow.version_number ?? 1) + 1;
              rootResumeIdVal = parentRow.root_resume_id ?? parentRow.id;
              originalContent = parentRow.original_content ?? resume;
              jobDescriptionForInsert = parentRow.job_description ?? jobDescriptionForInsert;
            }
          }

          const insertData: any = {
            original_content: originalContent,
            tailored_content: tailoredResume,
            obfuscated_content: obfuscationResult.obfuscatedResume,
            content_map: obfuscationResult.contentMap,
            job_description: jobDescriptionForInsert,
            match_score: {
              before: finalBeforeScore,
              after: finalAfterScore,
              keywordGap: finalKeywordGap,
            },
            improvement_metrics: {
              ...agentResult.improvementMetrics,
              scoreImprovement: finalAfterScore - finalBeforeScore,
              suggestions: vettedSuggestions,
              sectionGroups: reconciledSectionGroups,
              resumeAST: agentResult.resumeAST,
              rubricVersion: RUBRIC_VERSION,
              modelVersion: resolvedModelVersion,
            },
            free_reveal: obfuscationResult.freeReveal,
            job_title: agentResult.jobTitle || clientJobTitle || null,
            company_name: null,
            parent_resume_id: parentResumeIdVal,
            version_number: versionNumber,
            root_resume_id: rootResumeIdVal,
            user_id: authenticatedUserId || null,
            is_guest_run: !authenticatedUserId,
            counted_against_quota: Boolean(authenticatedUserId),
            guest_token_hash: guestTokenHash,
            guest_expires_at: guestExpiresAtIso,
            rubric_version: RUBRIC_VERSION,
            model_version: resolvedModelVersion,
            input_hash: inputHash,
          };

          const { data: resumeData, error: insertError } = await supabaseAdmin
            .from("resumes")
            .insert(insertData)
            .select("id")
            .single();

          if (insertError) {
            console.error("[Stream API] Error storing resume in Supabase:", insertError);
          } else if (resumeData) {
            storedResumeId = resumeData.id;
            if (!parentResumeIdVal && !rootResumeIdVal) {
              await supabaseAdmin
                .from("resumes")
                .update({ root_resume_id: storedResumeId })
                .eq("id", storedResumeId);
            }
          }
        } catch (err) {
          console.error("[Stream API] Error storing resume in Supabase:", err);
        }

        // Determine whether user is entitled to full unredacted access
        let isUnlocked = false;
        let updatedRemainingAudits = remainingAuditsBeforeRun;
        if (authenticatedUserId) {
          try {
            const accessInfo = await getAccessInfoServer(authenticatedUserId);
            const paidAccess = Boolean(accessInfo?.hasAccess && !accessInfo.isExpired);

            const { count } = await supabaseAdmin
              .from("resumes")
              .select("id", { count: "exact", head: true })
              .eq("user_id", authenticatedUserId)
              .eq("counted_against_quota", true);

            const used = count ?? 0;
            updatedRemainingAudits = paidAccess ? null : Math.max(0, FREE_AUDIT_LIMIT - used);
            const withinFreeQuota = FREE_RESUME_LIMIT > 0 && used <= FREE_RESUME_LIMIT;
            isUnlocked = paidAccess || withinFreeQuota;
          } catch (e) {
            console.warn("[Stream API] Access check error, defaulting to locked for safety:", e);
            isUnlocked = false;
          }
        }

        // ONE shared server-side serializer (ART-004 / ART-022 / ART-070)
        const serialized = serializeResumeResult(
          {
            originalResume: resume,
            tailoredResume,
            obfuscatedResume: obfuscationResult.obfuscatedResume,
            contentMap: obfuscationResult.contentMap,
            suggestions: vettedSuggestions,
            sectionGroups: reconciledSectionGroups,
            resumeAST: agentResult.resumeAST as Record<string, unknown> | null,
            freeReveal: obfuscationResult.freeReveal,
          },
          isUnlocked
        );

        const safeTailoredResume = serialized.tailoredResume;
        const safeSuggestions = serialized.suggestions;
        const safeSectionGroups = serialized.sectionGroups;
        const safeResumeAST = serialized.resumeAST;
        const safeContentMap = serialized.contentMap;

        // ART-022: Stream section events ONLY when server-side access is unlocked
        if (isUnlocked && !streamClosed) {
          try {
            const sections = tailoredResume.split(/\n(?=#|\n)/);
            sections.forEach((section: string, index: number) => {
              if (section.trim() && !streamClosed) {
                sendSSE(controller, "section", {
                  index: index + 1,
                  total: sections.length,
                  content: section.trim(),
                  sectionName: section.split("\n")[0].replace(/^#+\s*/, ""),
                });
              }
            });
          } catch (e) {
            console.warn("[Stream API] Unlocked section streaming warning:", e);
          }
        }

        // Final completion event FIRST — consume guest preview quota ONLY if `complete` actually succeeded (ART-116)
        const deliveredComplete = sendSSE(controller, "complete", {
          tailoredResume: safeTailoredResume,
          obfuscatedResume: serialized.obfuscatedResume,
          segments: serialized.segments,
          sampleBullets: serialized.sampleBullets,
          suggestions: safeSuggestions,
          sectionGroups: safeSectionGroups,
          resumeAST: safeResumeAST,
          improvementMetrics: redactImprovementMetrics(
            {
              ...(agentResult.improvementMetrics || {}),
              scoreImprovement: finalAfterScore - finalBeforeScore,
              rubricVersion: RUBRIC_VERSION,
              modelVersion: resolvedModelVersion,
            },
            serialized,
            isUnlocked
          ),
          matchScore: finalAfterScore,
          beforeScore: finalBeforeScore,
          scoreIsProjected: !isUnlocked,
          scoreLabel: isUnlocked
            ? "Final tailored match score"
            : "Projected match score if you unlock all changes",
          keywordGap: finalKeywordGap,
          groundedKeywords: keywordGrounding.groundedKeywords,
          optionalIfTrueKeywords: keywordGrounding.optionalIfTrueKeywords,
          validationResult: null,
          contentMap: safeContentMap,
          freeReveal: serialized.freeReveal,
          resumeId: storedResumeId,
          isUnlocked,
          isGuestRun: !authenticatedUserId,
          guestExpiresAt: guestExpiresAtIso,
          remainingAudits: updatedRemainingAudits,
          rubricVersion: RUBRIC_VERSION,
          modelVersion: resolvedModelVersion,
          inputHash,
          reproducibilityReceipt: { inputHash, rubricVersion: RUBRIC_VERSION, modelVersion: resolvedModelVersion, cached: false },
          outputLanguage: effectiveOutputLanguage,
          tailoringPreferences: preferences,
          discoveredJobs: agentResult.discoveredJobs,
          progress: 100,
        });
        streamClosed = !deliveredComplete;

        if (deliveredComplete && !authenticatedUserId && anonymousHashedIP) {
          await recordAnonymousTailorUsage(anonymousHashedIP);
        }

        if (streamClosed) return;
        streamClosed = true;
        try {
          controller.close();
        } catch {}
      } catch (error: any) {
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        lsTraceError = error?.message || "unknown";
        console.error("[Stream API] ❌ Agent Graph Execution Error:", {
          message: error?.message,
          status: error?.status,
          stack: error?.stack,
        });
        if (!streamClosed) {
          streamClosed = true;
          const isRetryableError =
            error?.status === 429 ||
            // Token Pass hard stops (429 pacing / 403 monthly / quota) carry
            // a user-facing retry message; the user should be offered retry.
            error?.quotaExceeded === true ||
            /longer than expected|timed out|timeout|abort|temporarily|rate limit|429/i.test(
              error?.message || ""
            );
          sendSSE(controller, "error", {
            error: error?.message || "An error occurred during agent execution",
            canRetry: isRetryableError,
          });
          try {
            controller.close();
          } catch {}
        }
        await trackEventServer("resume_tailor_error", {
          endpoint: "humanize/stream/agent",
          error: error?.message || "Unknown error",
          canRetry:
            error?.status === 429 ||
            /longer than expected|timed out|timeout|abort|temporarily/i.test(error?.message || ""),
          userId: authenticatedUserId ?? "anonymous",
        });
      } finally {
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        // Telemetry MUST ship before this serverless invocation returns — a route handler that
        // exits first silently drops the batch, which reads as "tracing is broken".
        if (lsTraceId) {
          endLangfuseTrace(lsTraceId, {
            output: lsTraceOutput,
            status: lsTraceError ? "error" : "completed",
            error: lsTraceError || undefined,
          });
          setCurrentLangfuseTrace(null);
        }
        await flushLangfuse();
      }
    },
  });

  const response = new NextResponse(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
  if (issuedGuestToken) {
    setGuestTokenCookie(response, issuedGuestToken);
  }
  return response;
}
