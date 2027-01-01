import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { extractAuthToken, getAuthenticatedUser } from "@/app/utils/auth";
import { getAccessInfoServer } from "@/app/utils/accessManagerServer";
import {
  UnknownFutureproofToolError,
  computeFutureproofHash,
  generateFutureproofUpgrades,
  VALID_FUTUREPROOF_INDUSTRIES,
} from "@/app/services/futureproofAgent";
import type { IndustryCategory } from "@/app/config/domainTaxonomy";
import { validateCatalogToolIds } from "@/app/config/aiToolRegistry";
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
import { extractIPAddress, extractRateLimitActorIp } from "@/app/utils/clientIp";
import { getGuestTokenFromRequest, setGuestTokenCookie } from "@/app/lib/authCookies";
import {
  generateGuestToken,
  hashGuestToken,
  isValidGuestToken,
} from "@/app/utils/guestToken";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { getSharedJsonCache, setSharedJsonCache } from "@/app/services/reproducibilityCache";

export const runtime = "nodejs";
export const maxDuration = 60;

// ART-097: limits live in one shared module (config/futureproofLimits) so
// server enforcement, error copy, and client copy cannot drift apart.
// Re-exported here for existing imports/tests.
export {
  GUEST_FREE_FUTUREPROOF_LIMIT,
  ACCOUNT_FREE_FUTUREPROOF_LIMIT,
  TOTAL_FREE_FUTUREPROOF_LIMIT,
} from "@/app/config/futureproofLimits";
import {
  GUEST_FREE_FUTUREPROOF_LIMIT,
  ACCOUNT_FREE_FUTUREPROOF_LIMIT,
} from "@/app/config/futureproofLimits";

// In-memory ledger backstop for tests & offline mode; authoritative store is Supabase `futureproof_usage`
const memoryUsageHashes = new Map<string, Set<string>>();

const AttestationItemSchema = z
  .object({
    id: z.string().min(1).max(80).optional(),
    toolId: z.string().min(1).max(80).optional(),
    name: z.string().max(100).optional(),
    status: z.enum(["used", "want_to_learn"]),
    evidenceNote: z.string().max(400).optional(),
    sinceYear: z.number().int().min(1980).max(2035).optional(),
    customTool: z.boolean().optional(),
  })
  .refine((v) => Boolean(v.id || v.toolId), {
    message: "Each attestation must include tool id.",
  })
  .transform((v) => ({
    ...v,
    id: (v.id || v.toolId) as string,
  }));

const GenerateFutureproofSchema = z.object({
  resumeText: z.string().min(1, "Resume text is required."),
  comfortLevel: z.enum(["everyday", "automator"]).optional().default("everyday"),
  useIndustryStandards: z.boolean().optional().default(false),
  selectedToolIds: z.array(z.string().max(80)).max(10).optional().default([]),
  attestations: z.array(AttestationItemSchema).max(12).optional(),
  industry: z.string().max(64).optional(),
  hasRecentRoles: z.boolean().optional(),
  detectedRoles: z
    .array(
      z.object({
        id: z.string().max(64).optional(),
        title: z.string().max(200).optional(),
        company: z.string().max(200).optional(),
        dateRange: z.string().max(100).optional(),
        isRecentForAi: z.boolean().optional(),
      })
    )
    .max(6)
    .optional(),
  calibrationNote: z.string().max(500).optional(),
  accessToken: z.string().max(4096).optional(),
  stream: z.boolean().optional(),
});

async function checkAndConsumeFutureproofQuota(params: {
  actorKey: string;
  limit: number;
  runSignatureHash: string;
  userId?: string;
}): Promise<{ allowed: boolean; remaining: number; isRerunCache: boolean }> {
  const { actorKey, limit, runSignatureHash, userId } = params;
  const memSet = memoryUsageHashes.get(actorKey) || new Set<string>();
  if (memSet.has(runSignatureHash)) {
    return {
      allowed: true,
      remaining: Math.max(0, limit - memSet.size),
      isRerunCache: true,
    };
  }

  const hasRealSupabase =
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    !String(process.env.NEXT_PUBLIC_SUPABASE_URL).includes("placeholder") &&
    !String(process.env.NEXT_PUBLIC_SUPABASE_URL).includes("test.supabase.co");

  if (hasRealSupabase) {
    try {
    const query = userId
      ? supabaseAdmin
          .from("futureproof_usage")
          .select("id, resume_hash")
          .eq("user_id", userId)
      : supabaseAdmin
          .from("futureproof_usage")
          .select("id, resume_hash")
          .eq("actor_key", actorKey);

    const { data, error } = await query;
    if (!error && Array.isArray(data)) {
      const existingHit = data.some((row) => row.resume_hash === runSignatureHash);
      if (existingHit) {
        return {
          allowed: true,
          remaining: Math.max(0, limit - data.length),
          isRerunCache: true,
        };
      }
      if (data.length >= limit) {
        return { allowed: false, remaining: 0, isRerunCache: false };
      }
      const { error: insertErr } = await supabaseAdmin.from("futureproof_usage").insert({
        actor_key: actorKey,
        ...(userId ? { user_id: userId } : {}),
        resume_hash: runSignatureHash,
      });
      if (insertErr) {
        console.error("[futureproof/generate] quota insert error:", insertErr.message);
      }
      memSet.add(runSignatureHash);
      memoryUsageHashes.set(actorKey, memSet);
      return {
        allowed: true,
        remaining: Math.max(0, limit - (data.length + 1)),
        isRerunCache: false,
      };
    }
    if (error) {
      console.error("[futureproof/generate] quota lookup error:", error.message);
    }
    } catch {
      // Fallback cleanly to in-memory counter when Supabase is unavailable (e.g. unit tests)
    }
  }

  if (memSet.size >= limit) {
    return { allowed: false, remaining: 0, isRerunCache: false };
  }
  memSet.add(runSignatureHash);
  memoryUsageHashes.set(actorKey, memSet);
  return {
    allowed: true,
    remaining: Math.max(0, limit - memSet.size),
    isRerunCache: false,
  };
}

export async function POST(req: NextRequest) {
  const parsedBody = await parseJsonBodyWithCap(req, GenerateFutureproofSchema);
  if (!parsedBody.ok) return parsedBody.response;

  const {
    resumeText: rawResume,
    comfortLevel,
    useIndustryStandards,
    selectedToolIds,
    attestations,
    industry: industryHint,
    hasRecentRoles,
    detectedRoles: rawRoles,
    calibrationNote,
    accessToken,
    stream: wantStreamParam,
  } = parsedBody.data;

  const resumeText = rawResume.trim();
  if (resumeText.length < 80) {
    return apiErrorResponse({
      code: "INSUFFICIENT_INPUT",
      message: "Resume text is required (minimum 80 characters).",
      status: 400,
      fields: { resumeText: "Minimum 80 characters required." },
      requestId: parsedBody.requestId,
    });
  }

  const capErr = validateTextFieldCaps({ resume: resumeText, requestId: parsedBody.requestId });
  if (capErr) return capErr;

  const likeness = checkResumeLikeness(resumeText);
  if (likeness.status === "reject") {
    return apiErrorResponse({
      code: "NON_RESUME_INPUT",
      message: likeness.reason || "That does not look like a resume.",
      status: 422,
      fields: { resumeText: likeness.reason || "Please paste a valid resume." },
      requestId: parsedBody.requestId,
    });
  }

  if (
    industryHint &&
    !VALID_FUTUREPROOF_INDUSTRIES.has(industryHint as IndustryCategory)
  ) {
    return apiErrorResponse({
      code: "INVALID_INDUSTRY",
      message: `Unknown industry '${industryHint}'.`,
      status: 400,
      fields: { industry: `Invalid industry value '${industryHint}'.` },
      requestId: parsedBody.requestId,
    });
  }

  // Strict catalog validation (ART-066): reject unknown IDs explicitly with field errors
  if (selectedToolIds.length > 0) {
    const { unknownToolIds } = validateCatalogToolIds(selectedToolIds);
    if (unknownToolIds.length > 0) {
      return apiErrorResponse({
        code: "UNKNOWN_TOOL_ID",
        message: `Unknown tool ID(s): ${unknownToolIds.join(", ")}`,
        status: 400,
        fields: {
          selectedToolIds: `Unknown tool ID(s): ${unknownToolIds.join(", ")}`,
        },
        requestId: parsedBody.requestId,
      });
    }
  }
  if (attestations) {
    const nonCustom = attestations.filter((a) => !a.customTool).map((a) => a.id);
    if (nonCustom.length > 0) {
      const { unknownToolIds } = validateCatalogToolIds(nonCustom);
      if (unknownToolIds.length > 0) {
        return apiErrorResponse({
          code: "UNKNOWN_TOOL_ID",
          message: `Unknown tool ID(s): ${unknownToolIds.join(", ")}`,
          status: 400,
          fields: {
            attestations: `Unknown tool ID(s): ${unknownToolIds.join(", ")}`,
          },
          requestId: parsedBody.requestId,
        });
      }
    }
  }

  const detectedRoles = rawRoles?.map((r, idx) => ({
    id: r.id || `role-${idx}`,
    title: r.title || "",
    company: r.company || "",
    dateRange: r.dateRange || "",
    isRecentForAi: Boolean(r.isRecentForAi),
  }));

  // Server-side entitlement & auth check (never trust client flags)
  let isUnlocked = false;
  let userId: string | undefined;
  const token = extractAuthToken(req, { accessToken });
  if (token) {
    const user = await getAuthenticatedUser(token);
    if (user?.id) {
      userId = user.id;
      const accessInfo = await getAccessInfoServer(user.id);
      isUnlocked = Boolean(accessInfo?.hasAccess && !accessInfo.isExpired);
    }
  }

  const rate = await enforceDistributedRateLimit({
    req,
    endpoint: "futureproof-generate",
    userId: userId ?? null,
    maxPerMinute: 8,
    maxPerHour: 35,
    estimatedTokens: 2500,
  });
  if (!rate.allowed) return rate.response;

  // Enforce ART-017/ART-097: GUEST_FREE_FUTUREPROOF_LIMIT free guest runs, plus
  // ACCOUNT_FREE_FUTUREPROOF_LIMIT additional runs for a free account (identical
  // reruns cached/free), unlimited for active pass. Constants: config/futureproofLimits.
  let issuedGuestToken: string | null = null;
  let remainingGenerations: number | null = null;

  const runSignatureHash = computeFutureproofHash({
    resume: resumeText.replace(/\s+/g, " "),
    comfortLevel,
    industryHint,
    selectedToolIds,
    attestations,
    useIndustryStandards,
    hasRecentRoles,
    detectedRoles,
    calibrationNote,
  });

  if (!isUnlocked) {
    if (userId) {
      const quota = await checkAndConsumeFutureproofQuota({
        actorKey: `user:${userId}`,
        limit: ACCOUNT_FREE_FUTUREPROOF_LIMIT,
        runSignatureHash,
        userId,
      });
      remainingGenerations = quota.remaining;
      if (!quota.allowed) {
        return apiErrorResponse({
          code: "FUTUREPROOF_LIMIT_REACHED",
          message:
            "You've used your free Futureproof preview runs. Unlock unlimited Futureproof runs & full exports with an active pass.",
          status: 402,
          extra: { requireUpgrade: true, remaining: 0 },
          requestId: parsedBody.requestId,
        });
      }
    } else {
      // Unify guest key onto normalized IP/subnet (ART-017 + ART-062) so dropping cookies never resets quota.
      const existingToken = getGuestTokenFromRequest(req);
      if (!isValidGuestToken(existingToken)) {
        issuedGuestToken = generateGuestToken();
      }
      const actorIp = extractRateLimitActorIp(req);
      const guestActorKey = `ip:${hashGuestToken(actorIp !== "unknown" ? actorIp : existingToken || issuedGuestToken || "anon")}`;

      const quota = await checkAndConsumeFutureproofQuota({
        actorKey: guestActorKey,
        limit: GUEST_FREE_FUTUREPROOF_LIMIT,
        runSignatureHash,
      });
      remainingGenerations = quota.remaining;
      if (!quota.allowed) {
        return apiErrorResponse({
          code: "GUEST_FUTUREPROOF_LIMIT",
          message:
            `You've used your ${GUEST_FREE_FUTUREPROOF_LIMIT} free guest Futureproof generation. Sign up or sign in (free!) to get ${ACCOUNT_FREE_FUTUREPROOF_LIMIT} more generations and save your work.`,
          status: 401,
          extra: { requireAuth: true, remaining: 0 },
          requestId: parsedBody.requestId,
        });
      }
    }
  }

  const acceptHeader = req.headers.get("accept") || "";
  const isVitestDefaultJson =
    process.env.VITEST === "true" &&
    wantStreamParam === undefined &&
    !acceptHeader.includes("text/event-stream");
  const wantsSSE =
    wantStreamParam === true ||
    acceptHeader.includes("text/event-stream") ||
    (!isVitestDefaultJson && wantStreamParam !== false && acceptHeader !== "application/json");

  const fpCacheKey = `fp:gen:${isUnlocked ? "unlocked" : "locked"}:${runSignatureHash}`;
  const getOrGenerateFutureproof = async (
    onProgress?: (stage: "analyzing" | "generating" | "finalizing", message: string) => void
  ) => {
    const cached = await getSharedJsonCache<Record<string, unknown>>(fpCacheKey);
    if (cached) {
      return { ...cached, cached: true, remainingGenerations };
    }
    const generated = await generateFutureproofUpgrades({
      resumeText,
      comfortLevel,
      useIndustryStandards,
      selectedToolIds,
      attestations,
      industry: industryHint as IndustryCategory | undefined,
      hasRecentRoles,
      detectedRoles,
      calibrationNote,
      isUnlocked,
      onProgress,
    });
    await setSharedJsonCache(fpCacheKey, generated);
    return { ...generated, remainingGenerations };
  };

  if (wantsSSE) {
    const encoder = new TextEncoder();
    const sseStream = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          try {
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
            );
          } catch {}
        };
        const flushChunk = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
        const heartbeat = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(": keepalive\n\n"));
          } catch {}
        }, 4000);

        try {
          send("progress", {
            stage: "started",
            message: "Checking tool attestations and resume timeline...",
          });
          await flushChunk();

          send("progress", {
            stage: "analyzing",
            message: "Mapping your attested workflows to your actual duties...",
          });
          await flushChunk();

          let lastEmittedStage: string = "analyzing";
          const safeResponse = await getOrGenerateFutureproof((stage, message) => {
            if (stage !== lastEmittedStage) {
              lastEmittedStage = stage;
              send("progress", { stage, message });
            }
          });

          if (lastEmittedStage !== "finalizing") {
            send("progress", {
              stage: "finalizing",
              message: "Verifying timeline alignment and privacy guardrails...",
            });
            await flushChunk();
          }
          send("complete", safeResponse);
        } catch (error) {
          const msg =
            error instanceof UnknownFutureproofToolError
              ? error.message
              : "Failed to generate Futureproof upgrades. Please try again.";
          send("error", {
            error: msg,
            errorDetail: {
              code:
                error instanceof UnknownFutureproofToolError
                  ? "UNKNOWN_TOOL_ID"
                  : "GENERATE_FAILED",
              message: msg,
              requestId: parsedBody.requestId,
            },
          });
        } finally {
          clearInterval(heartbeat);
          try {
            controller.close();
          } catch {}
        }
      },
    });

    const res = new NextResponse(sseStream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
        "Content-Encoding": "none",
        Connection: "keep-alive",
      },
    });
    if (issuedGuestToken) setGuestTokenCookie(res, issuedGuestToken);
    return res;
  }

  try {
    const safeResponse = await getOrGenerateFutureproof();

    // ART-067: accented names/text must never mojibake — declare UTF-8
    const res = NextResponse.json(safeResponse, {
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
    if (issuedGuestToken) setGuestTokenCookie(res, issuedGuestToken);
    return res;
  } catch (error) {
    if (error instanceof UnknownFutureproofToolError) {
      return apiErrorResponse({
        code: "UNKNOWN_TOOL_ID",
        message: error.message,
        status: 400,
        fields: { selectedToolIds: error.message },
        requestId: parsedBody.requestId,
      });
    }
    console.error("[futureproof/generate] Error:", error);
    return apiErrorResponse({
      code: "GENERATE_FAILED",
      message: "Failed to generate AI experience upgrades. Please try again in a moment.",
      status: 500,
      requestId: parsedBody.requestId,
    });
  }
}
