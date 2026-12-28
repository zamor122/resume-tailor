import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { extractIPAddress, extractRateLimitActorIp } from "@/app/utils/clientIp";
import { checkRateLimit } from "@/app/utils/rateLimiter";
import { setTokenPassActor } from "@/app/services/tokenPass";

// ============================================================================
// Shared Limits & Constants (ART-063, ART-034, ART-029)
// ============================================================================
export const MAX_RESUME_CHARS = 50_000;
export const MAX_JD_CHARS = 30_000;
export const MAX_COMBINED_CHARS = 85_000;
export const MAX_RAW_JSON_BYTES = 256 * 1024; // 256 KB raw JSON body ceiling
export const DEFAULT_GLOBAL_DAILY_REQUEST_CAP = parseInt(
  process.env.GLOBAL_DAILY_INFERENCE_REQUEST_CAP || "25000",
  10
);
export const DEFAULT_GLOBAL_DAILY_TOKEN_CAP = parseInt(
  process.env.GLOBAL_DAILY_INFERENCE_TOKEN_CAP || "50000000",
  10
);

// ============================================================================
// Shared Error Envelope (ART-037, ART-066, ART-068)
// Never leaks stack traces, SQL errors, or internal table names.
// ============================================================================
export function createRequestId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `req-${Date.now()}`;
  }
}

export function apiErrorResponse(params: {
  code: string;
  message: string;
  status: number;
  fields?: Record<string, string>;
  extra?: Record<string, unknown>;
  requestId?: string;
  headers?: Record<string, string>;
}): NextResponse {
  const requestId = params.requestId || createRequestId();
  return NextResponse.json(
    {
      error: params.message,
      errorDetail: {
        code: params.code,
        message: params.message,
        requestId,
        ...(params.fields ? { fields: params.fields } : {}),
      },
      ...(params.extra || {}),
    },
    { status: params.status, headers: params.headers }
  );
}

/**
 * Consistent HTTP 405 response with Allow header & JSON error envelope (ART-142).
 */
export function methodNotAllowed(allowedMethods: string[] = ["POST"]): NextResponse {
  const allowValue = allowedMethods.join(", ");
  return apiErrorResponse({
    code: "METHOD_NOT_ALLOWED",
    message: `Method not allowed. Use ${allowValue}.`,
    status: 405,
    headers: { Allow: allowValue },
  });
}

// ============================================================================
// Shared JSON Parse + Size Cap + Zod Validation Guard (ART-063, ART-066, ART-068)
// ============================================================================
export async function parseJsonBodyWithCap<T extends z.ZodTypeAny>(
  req: NextRequest,
  schema: T,
  options?: { maxBytes?: number; requireJsonContentType?: boolean }
): Promise<
  | { ok: true; data: z.infer<T>; rawSize: number; requestId: string }
  | { ok: false; response: NextResponse }
> {
  const requestId = createRequestId();
  const maxBytes = options?.maxBytes ?? MAX_RAW_JSON_BYTES;

  const contentType = (req.headers.get("content-type") || "").toLowerCase();
  if (
    options?.requireJsonContentType !== false &&
    contentType &&
    !contentType.includes("application/json") &&
    !contentType.includes("text/plain")
  ) {
    return {
      ok: false,
      response: apiErrorResponse({
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "Request Content-Type must be application/json.",
        status: 400,
        requestId,
      }),
    };
  }

  let rawText = "";
  try {
    rawText = await req.text();
  } catch {
    return {
      ok: false,
      response: apiErrorResponse({
        code: "INVALID_BODY",
        message: "Unable to read request body.",
        status: 400,
        requestId,
      }),
    };
  }

  const byteLen = new TextEncoder().encode(rawText).byteLength;
  if (byteLen > maxBytes) {
    return {
      ok: false,
      response: apiErrorResponse({
        code: "PAYLOAD_TOO_LARGE",
        message: `Request body exceeds the maximum allowed size of ${Math.round(maxBytes / 1024)} KB.`,
        status: 413,
        extra: { field: "body", limit: maxBytes, actual: byteLen },
        requestId,
      }),
    };
  }

  if (!rawText.trim()) {
    return {
      ok: false,
      response: apiErrorResponse({
        code: "EMPTY_BODY",
        message: "Request body is required and must be a JSON object.",
        status: 400,
        requestId,
      }),
    };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      response: apiErrorResponse({
        code: "MALFORMED_JSON",
        message: "Malformed JSON in request body.",
        status: 400,
        requestId,
      }),
    };
  }

  if (!parsedRaw || typeof parsedRaw !== "object" || Array.isArray(parsedRaw)) {
    return {
      ok: false,
      response: apiErrorResponse({
        code: "INVALID_JSON_OBJECT",
        message: "Request body must be a JSON object.",
        status: 400,
        requestId,
      }),
    };
  }

  const result = schema.safeParse(parsedRaw);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const path = issue.path.join(".") || "body";
      if (!fields[path]) fields[path] = issue.message;
    }
    const firstMsg = Object.values(fields)[0] || "Invalid request parameters.";
    return {
      ok: false,
      response: apiErrorResponse({
        code: "VALIDATION_ERROR",
        message: firstMsg,
        status: 400,
        fields,
        requestId,
      }),
    };
  }

  return { ok: true, data: result.data, rawSize: byteLen, requestId };
}

export function validateTextFieldCaps(params: {
  resume?: string;
  jobDescription?: string;
  requestId?: string;
}): NextResponse | null {
  const { resume, jobDescription, requestId } = params;
  if (resume !== undefined && resume.length > MAX_RESUME_CHARS) {
    return apiErrorResponse({
      code: "PAYLOAD_TOO_LARGE",
      message: `Resume text exceeds the ${MAX_RESUME_CHARS.toLocaleString()}-character maximum (${resume.length.toLocaleString()} characters provided). Please trim extra pages and try again.`,
      status: 413,
      extra: { field: "resume", limit: MAX_RESUME_CHARS, actual: resume.length },
      requestId,
    });
  }
  if (jobDescription !== undefined && jobDescription.length > MAX_JD_CHARS) {
    return apiErrorResponse({
      code: "PAYLOAD_TOO_LARGE",
      message: `Job description exceeds the ${MAX_JD_CHARS.toLocaleString()}-character maximum (${jobDescription.length.toLocaleString()} characters provided). Please trim extraneous company boilerplate and try again.`,
      status: 413,
      extra: { field: "jobDescription", limit: MAX_JD_CHARS, actual: jobDescription.length },
      requestId,
    });
  }
  const combined = (resume?.length || 0) + (jobDescription?.length || 0);
  if (combined > MAX_COMBINED_CHARS) {
    return apiErrorResponse({
      code: "PAYLOAD_TOO_LARGE",
      message: `Combined resume and job description length exceeds ${MAX_COMBINED_CHARS.toLocaleString()} characters.`,
      status: 413,
      extra: { field: "combined", limit: MAX_COMBINED_CHARS, actual: combined },
      requestId,
    });
  }
  return null;
}

// ============================================================================
// CORS Explicit Origin Allowlist (ART-031, ART-038)
// ============================================================================
export function getAllowedOrigins(): Set<string> {
  const allowed = new Set<string>([
    "https://airesumetailor.com",
    "https://www.airesumetailor.com",
    "https://futureproof.airesumetailor.com",
  ]);
  if (process.env.NODE_ENV !== "production") {
    allowed.add("http://localhost:3000");
    allowed.add("http://127.0.0.1:3000");
  }
  const extra = process.env.ALLOWED_CORS_ORIGINS;
  if (extra) {
    for (const o of extra.split(",").map((s) => s.trim()).filter(Boolean)) {
      allowed.add(o);
    }
  }
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    allowed.add(`https://${vercelUrl}`);
  }
  return allowed;
}

export function applyCorsHeaders(
  req: NextRequest,
  res: NextResponse,
  options?: { allowPublicRead?: boolean; allowCredentials?: boolean }
): NextResponse {
  const origin = req.headers.get("origin");
  if (!origin) return res;

  const allowed = getAllowedOrigins();
  if (allowed.has(origin)) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.set("Vary", "Origin");
    if (options?.allowCredentials !== false) {
      res.headers.set("Access-Control-Allow-Credentials", "true");
    }
    res.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");
  } else if (options?.allowPublicRead) {
    // Public credential-free APIs may only be read without credentials
    res.headers.set("Access-Control-Allow-Origin", "*");
  }
  return res;
}

export function isTrustedSameOriginMutation(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const allowed = getAllowedOrigins();
  const requestOrigin = req.nextUrl.origin;
  allowed.add(requestOrigin);

  if (origin) {
    return allowed.has(origin);
  }
  if (referer) {
    try {
      return allowed.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }
  // Allow non-browser / server-to-server calls without Origin/Referer when not cookie-authenticated
  return true;
}

// ============================================================================
// Distributed Rate Limiter + Global Daily Inference Budget (ART-034, ART-029)
// ============================================================================
export async function enforceDistributedRateLimit(params: {
  req: NextRequest;
  endpoint: string;
  userId?: string | null;
  maxPerMinute?: number;
  maxPerHour?: number;
  estimatedTokens?: number;
  consumeGlobalBudget?: boolean;
}): Promise<{ allowed: true } | { allowed: false; response: NextResponse }> {
  const {
    req,
    endpoint,
    userId,
    maxPerMinute = 20,
    maxPerHour = 60,
    estimatedTokens = 1500,
    consumeGlobalBudget = true,
  } = params;

  const ip = extractRateLimitActorIp(req);
  const actorKey = userId ? `user:${userId}` : `ip:${ip}`;

  // Token Pass per-user/IP quota identity for downstream generate calls in
  // this request (ART-149). Paid tier is not resolved here; routes that know
  // it can pass options.quotaActor explicitly to override.
  setTokenPassActor({ id: actorKey, tier: userId ? "free" : "guest" });

  // 1. Fast local backstop (works even in unit tests or without Supabase).
  // Keyed by actor (user/inbox bucket when provided, else IP) so per-account
  // and canonical-inbox buckets throttle independently of the per-IP cap —
  // keying by IP alone made the inbox bucket a second, tighter IP limit.
  const local = checkRateLimit(actorKey, endpoint, undefined, estimatedTokens, {
    perMinute: maxPerMinute,
    perHour: maxPerHour,
  });
  if (!local.allowed) {
    return {
      allowed: false,
      response: apiErrorResponse({
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many requests. Please slow down and try again shortly.",
        status: 429,
        extra: { retryAfter: local.retryAfter || 60, quotaExceeded: true },
        headers: { "Retry-After": String(local.retryAfter || 60) },
      }),
    };
  }

  // 2. Shared Postgres atomic token-bucket across serverless instances (when Supabase configured)
  const hasRealSupabase =
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    !String(process.env.NEXT_PUBLIC_SUPABASE_URL).includes("placeholder") &&
    Boolean(process.env.SUPABASE_SECRET_KEY);

  if (hasRealSupabase && typeof supabaseAdmin.rpc === "function") {
    try {
      const minuteRes = await supabaseAdmin.rpc("check_and_increment_rate_limit", {
        p_bucket_key: `${endpoint}:m:${actorKey}`,
        p_window_seconds: 60,
        p_max_hits: maxPerMinute,
      });
      if (minuteRes.error) {
        console.error("[RateLimit] Minute RPC error:", minuteRes.error);
        if (!userId && process.env.VITEST !== "true") {
          return {
            allowed: false,
            response: apiErrorResponse({
              code: "RATE_LIMIT_UNAVAILABLE",
              message: "Rate limiting check failed temporarily. Please try again in a moment.",
              status: 429,
              extra: { retryAfter: 30, quotaExceeded: true },
              headers: { "Retry-After": "30" },
            }),
          };
        }
      }
      const minuteRow = Array.isArray(minuteRes.data) ? minuteRes.data[0] : minuteRes.data;
      if (minuteRow && minuteRow.allowed === false) {
        const retry = Number(minuteRow.retry_after_seconds || 60);
        return {
          allowed: false,
          response: apiErrorResponse({
            code: "RATE_LIMIT_EXCEEDED",
            message: "Too many requests. Please wait a moment and try again.",
            status: 429,
            extra: { retryAfter: retry, quotaExceeded: true },
            headers: { "Retry-After": String(retry) },
          }),
        };
      }

      const hourRes = await supabaseAdmin.rpc("check_and_increment_rate_limit", {
        p_bucket_key: `${endpoint}:h:${actorKey}`,
        p_window_seconds: 3600,
        p_max_hits: maxPerHour,
      });
      if (hourRes.error) {
        console.error("[RateLimit] Hour RPC error:", hourRes.error);
        if (!userId && process.env.VITEST !== "true") {
          return {
            allowed: false,
            response: apiErrorResponse({
              code: "RATE_LIMIT_UNAVAILABLE",
              message: "Rate limiting check failed temporarily. Please try again in a moment.",
              status: 429,
              extra: { retryAfter: 60, quotaExceeded: true },
              headers: { "Retry-After": "60" },
            }),
          };
        }
      }
      const hourRow = Array.isArray(hourRes.data) ? hourRes.data[0] : hourRes.data;
      if (hourRow && hourRow.allowed === false) {
        const retry = Number(hourRow.retry_after_seconds || 300);
        return {
          allowed: false,
          response: apiErrorResponse({
            code: "RATE_LIMIT_EXCEEDED",
            message: "Hourly request limit reached. Please try again later.",
            status: 429,
            extra: { retryAfter: retry, quotaExceeded: true },
            headers: { "Retry-After": String(retry) },
          }),
        };
      }

      if (consumeGlobalBudget) {
        const budgetRes = await supabaseAdmin.rpc("check_and_increment_daily_budget", {
          p_max_requests: DEFAULT_GLOBAL_DAILY_REQUEST_CAP,
          p_max_tokens: DEFAULT_GLOBAL_DAILY_TOKEN_CAP,
          p_estimated_tokens: Math.max(100, estimatedTokens || 500),
        });
        const budgetRow = Array.isArray(budgetRes.data) ? budgetRes.data[0] : budgetRes.data;
        if (budgetRow && budgetRow.allowed === false) {
          console.error("[GlobalBudgetAlert] Daily inference budget cap reached!", {
            requestCount: budgetRow.request_count,
            estimatedTokens: budgetRow.estimated_tokens,
          });
          return {
            allowed: false,
            response: apiErrorResponse({
              code: "GLOBAL_INFERENCE_CAP",
              message: "Service is experiencing high demand. Please try again shortly.",
              status: 429,
              extra: { retryAfter: 300, quotaExceeded: true },
              headers: { "Retry-After": "300" },
            }),
          };
        }
      }
    } catch (err) {
      console.warn("[RateLimit] Shared RPC check error:", err);
      if (!userId && process.env.VITEST !== "true") {
        return {
          allowed: false,
          response: apiErrorResponse({
            code: "RATE_LIMIT_UNAVAILABLE",
            message: "Rate limiting check failed temporarily. Please try again shortly.",
            status: 429,
            extra: { retryAfter: 30, quotaExceeded: true },
            headers: { "Retry-After": "30" },
          }),
        };
      }
    }
  }

  return { allowed: true };
}

// ============================================================================
// Resume-Likeness & JD-Likeness Gate (ART-065)
// Deterministic pre-inference structural check: catches gibberish, repeated-char
// padding, cover letters, and job postings pasted into the resume box.
// ============================================================================
export interface ResumeLikenessResult {
  status: "accept" | "warn" | "reject";
  detectedType: "resume" | "gibberish" | "cover_letter" | "job_posting" | "unknown";
  reason?: string;
}

const RESUME_SECTION_RE =
  /^\s*(?:#+\s*)?(?:experience|work history|work experience|professional experience|employment|employment history|education|skills|core competencies|summary|professional summary|objective|projects|certifications|experiencia|educación|habilidades|resumen|berufserfahrung|ausbildung|fähigkeiten)\s*(?::|\n|$)/im;
const DATE_RANGE_OR_YEAR_RE = /\b(19\d{2}|20[0-2]\d|present|current|actualidad|gegenwart)\b/i;
const ROLE_TITLE_RE =
  /\b(engineer|developer|manager|director|lead|analyst|consultant|designer|coordinator|supervisor|specialist|administrator|nurse|physician|teacher|representative|associate|assistant|architect|technician|accountant|intern|gerente|ingeniero|desarrollador|enfermer[oa]|profesor)\b/i;
const CONTACT_RE = /(@[\w.-]+\.[a-z]{2,}|\+?\d[\d\s().-]{7,}\d|linkedin\.com)/i;

export function checkResumeLikeness(rawText: string): ResumeLikenessResult {
  const text = (rawText || "").trim();
  if (text.length < 50) {
    return {
      status: "reject",
      detectedType: "unknown",
      reason: "That looks too short to be a resume. Please paste your full resume text.",
    };
  }

  // Repeated character / zero-entropy gibberish (e.g. "xxxxxx...", "aaaa...")
  const uniqueChars = new Set(text.toLowerCase().replace(/\s+/g, "")).size;
  if (uniqueChars < 10) {
    return {
      status: "reject",
      detectedType: "gibberish",
      reason: "That doesn't look like a resume — please paste or upload your actual resume text.",
    };
  }

  // Lorem ipsum gibberish
  if (/\b(lorem ipsum|dolor sit amet|consectetur adipiscing|sed do eiusmod)\b/i.test(text)) {
    return {
      status: "reject",
      detectedType: "gibberish",
      reason: "That looks like placeholder (Lorem Ipsum) text rather than a real resume.",
    };
  }

  const words = text.split(/\s+/).filter(Boolean);
  const uniqueWordRatio = words.length > 0 ? new Set(words.map((w) => w.toLowerCase())).size / words.length : 0;
  if (words.length >= 20 && uniqueWordRatio < 0.12) {
    return {
      status: "reject",
      detectedType: "gibberish",
      reason: "That text looks repetitive and doesn't resemble a resume.",
    };
  }

  const hasSection = RESUME_SECTION_RE.test(text);
  const hasBulletList = /(?:^|\n)\s*[-*•●○▪]\s+\S+/m.test(text);
  const hasDates = DATE_RANGE_OR_YEAR_RE.test(text);
  const hasRole = ROLE_TITLE_RE.test(text);
  const hasContact = CONTACT_RE.test(text);

  // Cover letter detection (ART-065 regression): catch salutations, closings, and first-person
  // application prose even when repeated/duplicated or when casual words like "experience" appear inside prose.
  const coverSalutationOrClosing =
    /\b(dear\s+(?:hiring\s+manager|hiring\s+team|recruiter|recruiters|sir|madam|talent\s+team|[\w.\s]{1,24}\s+team)|to\s+whom\s+it\s+may\s+concern|sincerely|respectfully|warm\s+regards|best\s+regards|kind\s+regards)\b/i.test(
      text
    );
  const coverBodySignals = (
    text.match(
      /\b(i\s+am\s+writing\s+to\s+(?:express|apply)|excited\s+to\s+apply|please\s+accept\s+my\s+application|attached\s+(?:please\s+find|is)\s+my\s+resume|thank\s+you\s+for\s+(?:your\s+)?time\s+and\s+consideration|position\s+(?:of|at)|make\s+me\s+a\s+strong\s+(?:fit|candidate))\b/gi
    ) || []
  ).length;
  const looksLikeCoverLetter =
    (coverSalutationOrClosing && !hasSection && !hasBulletList) ||
    (coverBodySignals >= 2 && !hasSection && !hasBulletList);

  if (looksLikeCoverLetter) {
    return {
      status: "reject",
      detectedType: "cover_letter",
      reason:
        "That looks like a cover letter rather than a resume. Please paste your resume (work history, skills, and dates).",
    };
  }

  // Job posting pasted as resume: hiring language without personal contact/dates
  const jdSignals = (
    text.match(
      /\b(we are seeking|we are looking for|we're hiring|about the role|minimum qualifications|equal opportunity employer|apply now|compensation range|benefits include)\b/gi
    ) || []
  ).length;
  if (jdSignals >= 2 && !hasContact && !hasSection) {
    return {
      status: "reject",
      detectedType: "job_posting",
      reason:
        "That looks like a job posting rather than a resume. Paste your resume in Step 1 and the job posting in Step 2.",
    };
  }

  const signalCount = [hasSection, hasDates, hasRole, hasContact].filter(Boolean).length;
  if (signalCount === 0 && words.length >= 15) {
    return {
      status: "reject",
      detectedType: "gibberish",
      reason:
        "That doesn't look like a resume (no roles, dates, or resume sections detected). Please check what you pasted.",
    };
  }

  if (signalCount === 1 && words.length < 35) {
    return {
      status: "warn",
      detectedType: "resume",
      reason: "Your resume looks brief or lightly structured — review parsed fields before tailoring.",
    };
  }

  return { status: "accept", detectedType: "resume" };
}

/**
 * Inverse gate for the Job Description field (ART-065):
 * rejects pasted URLs, gibberish, or personal resumes pasted into the JD box.
 */
export function checkJobDescriptionLikeness(rawText: string): ResumeLikenessResult {
  const text = (rawText || "").trim();
  if (text.length < 30 || text.split(/\s+/).length < 5) {
    return {
      status: "reject",
      detectedType: "unknown",
      reason: "Job description is too short. Paste the full job posting (at least a few sentences of responsibilities or requirements).",
    };
  }
  if (/^https?:\/\/\S+$/i.test(text)) {
    return {
      status: "reject",
      detectedType: "unknown",
      reason: "That's a URL rather than the job description text. Use 'Import from URL' (signed in) or paste the job posting text.",
    };
  }
  const uniqueChars = new Set(text.toLowerCase().replace(/\s+/g, "")).size;
  if (uniqueChars < 10) {
    return {
      status: "reject",
      detectedType: "gibberish",
      reason: "That doesn't look like a real job description.",
    };
  }
  const hasPersonalContact = CONTACT_RE.test(text);
  const hasResumeOnlyHeaders = /\b(work history|career objective|education)\b/i.test(text);
  const hasHiringSignals =
    /\b(responsibilities|requirements|qualifications|experience with|we are looking|about the role|you will|what you'll do|salary|compensation|equal opportunity)\b/i.test(
      text
    );
  if (hasPersonalContact && hasResumeOnlyHeaders && !hasHiringSignals) {
    return {
      status: "reject",
      detectedType: "resume",
      reason: "This looks like a resume rather than a job description. Swap it into the Resume box!",
    };
  }
  return { status: "accept", detectedType: "unknown" };
}
