import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { getAccessInfoServer, isWithinFreeResumeLimitServer } from "@/app/utils/accessManagerServer";
import { requireAuth, verifyUserIdMatch } from "@/app/utils/auth";
import { getGuestTokenFromRequest } from "@/app/lib/authCookies";
import { getGuestPassFromRequest } from "@/app/lib/guestPass";
import {
  isGuestRunExpired,
  isValidGuestToken,
  verifyGuestTokenHash,
} from "@/app/utils/guestToken";
import { serializeResumeResult, redactFormatSpec, redactImprovementMetrics } from "@/app/utils/resultSerializer";
import type { ResumeSuggestion } from "@/app/types/humanize";
import type { ContentMapEntry } from "@/app/utils/resumeObfuscator";

export const runtime = "nodejs";
export const preferredRegion = "auto";
export const maxDuration = 30;

function uniformNotFound() {
  return NextResponse.json(
    { error: "Resume not found", code: "NOT_FOUND" },
    { status: 404 }
  );
}

export async function POST(req: NextRequest) {
  try {
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { error: "Malformed JSON request body", code: "INVALID_JSON" },
        { status: 400 }
      );
    }

    const email = typeof body.email === "string" ? body.email : undefined;
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : undefined;
    const resumeId = typeof body.resumeId === "string" ? body.resumeId : undefined;
    const claimedUserId = typeof body.userId === "string" ? body.userId : undefined;
    const accessToken = typeof body.accessToken === "string" ? body.accessToken : undefined;
    const bodyGuestToken = typeof body.guestToken === "string" ? body.guestToken : undefined;

    if (!resumeId && !email) {
      return NextResponse.json(
        { error: "Missing required fields: either resumeId or email must be provided" },
        { status: 400 }
      );
    }

    // Resolve authenticated user (either explicit claimedUserId or HttpOnly cookie/Bearer session)
    let authenticatedUserId: string | undefined;
    if (claimedUserId) {
      const authResult = await requireAuth(req, { accessToken });
      if ("error" in authResult) return authResult.error;
      const verifyResult = verifyUserIdMatch(authResult.userId, claimedUserId);
      if ("error" in verifyResult) return verifyResult.error;
      authenticatedUserId = authResult.userId;
    } else if (
      accessToken ||
      req.headers.get("authorization") ||
      req.cookies?.get?.("art_access_token")
    ) {
      const passiveAuth = await requireAuth(req, { accessToken });
      if (!("error" in passiveAuth)) {
        authenticatedUserId = passiveAuth.userId;
      }
    }

    const presentedGuestToken = getGuestTokenFromRequest(
      req,
      bodyGuestToken ?? sessionId
    );

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let resume: any = null;

    if (resumeId) {
      const { data: resumeById, error: resumeError } = await supabaseAdmin
        .from("resumes")
        .select("*")
        .eq("id", resumeId)
        .single();

      if (!resumeError && resumeById) {
        resume = resumeById;
      }
    }

    if (!resume) {
      return uniformNotFound();
    }

    // Uniform 404 ownership + TTL gate (ART-001, ART-025, ART-027, ART-033):
    // Malformed UUID, missing row, foreign account row, invalid/legacy guest token, and expired
    // guest runs all produce the identical 404 response.
    const guestPass = getGuestPassFromRequest(req);
    if (resume.user_id) {
      if (
        (!authenticatedUserId || authenticatedUserId !== resume.user_id) &&
        guestPass?.userId !== resume.user_id
      ) {
        return uniformNotFound();
      }
    } else {
      if (
        isGuestRunExpired({
          userId: resume.user_id,
          guestExpiresAt: resume.guest_expires_at,
          createdAt: resume.created_at,
        })
      ) {
        return uniformNotFound();
      }

      if (resume.guest_token_hash) {
        if (!verifyGuestTokenHash(presentedGuestToken, resume.guest_token_hash)) {
          return uniformNotFound();
        }
      } else if (resume.session_id) {
        // Legacy fallback strictly requires high-entropy non-timestamp session match
        if (
          !isValidGuestToken(presentedGuestToken) ||
          presentedGuestToken !== resume.session_id
        ) {
          return uniformNotFound();
        }
      } else {
        return uniformNotFound();
      }
    }

    // Server-resolved entitlement check (only authenticated owners can unlock paid passes)
    let hasAccess = false;
    let accessInfo = null;
    if (authenticatedUserId && resume.user_id === authenticatedUserId) {
      accessInfo = await getAccessInfoServer(authenticatedUserId);
      const paidAccess = Boolean(accessInfo?.hasAccess && !accessInfo.isExpired);
      const freeAccess = await isWithinFreeResumeLimitServer(resume.id, authenticatedUserId);
      hasAccess = paidAccess || freeAccess;
    } else if (guestPass && (!resume.user_id || resume.user_id === guestPass.userId)) {
      // Paid guest checkout in this browser: unlock the guest result (and
      // runs stored under the pass account) after re-verifying the grant.
      accessInfo = await getAccessInfoServer(guestPass.userId);
      hasAccess = Boolean(accessInfo?.hasAccess && !accessInfo.isExpired);
    }

    const ms = resume.match_score as {
      before?: number;
      after?: number;
      afterMetrics?: unknown;
      keywordGap?: { missingKeywords: string[]; foundInResume: string[] };
    } | null;

    const rawSuggestions = (
      resume.format_spec?.suggestions ||
      resume.improvement_metrics?.suggestions ||
      []
    ) as ResumeSuggestion[];
    const rawSectionGroups =
      resume.format_spec?.sectionGroups ||
      resume.improvement_metrics?.sectionGroups ||
      undefined;
    const rawResumeAST =
      resume.format_spec?.resumeAST ||
      resume.improvement_metrics?.resumeAST ||
      undefined;

    const serialized = serializeResumeResult(
      {
        originalResume: resume.original_content || "",
        tailoredResume: resume.tailored_content || "",
        obfuscatedResume: resume.obfuscated_content || "",
        contentMap: (resume.content_map as ContentMapEntry[] | null) ?? null,
        suggestions: rawSuggestions,
        sectionGroups: rawSectionGroups,
        resumeAST: rawResumeAST,
        freeReveal: resume.free_reveal ?? null,
      },
      hasAccess
    );

    // ART-127 / Rule 4: Enforce paywall redaction at the shared data layer
    const safeFormatSpec = redactFormatSpec(resume.format_spec, serialized, hasAccess);
    const safeImprovementMetrics = redactImprovementMetrics(
      resume.improvement_metrics,
      serialized,
      hasAccess
    );

    return NextResponse.json({
      success: true,
      originalResume: resume.original_content,
      tailoredResume: serialized.tailoredResume,
      obfuscatedResume: serialized.obfuscatedResume,
      segments: serialized.segments,
      sampleBullets: serialized.sampleBullets,
      contentMap: serialized.contentMap,
      jobDescription: resume.job_description,
      jobTitle: resume.job_title ?? null,
      beforeScore: typeof ms?.before === "number" ? ms.before : null,
      matchScore: ms?.after ?? ms?.before ?? 0,
      scoreIsProjected: !hasAccess,
      scoreLabel: hasAccess
        ? "Final tailored match score"
        : "Projected match score if you unlock all changes",
      metrics: ms?.afterMetrics ?? undefined,
      keywordGap: ms?.keywordGap ?? undefined,
      suggestions: serialized.suggestions,
      sectionGroups: serialized.sectionGroups,
      resumeAST: hasAccess ? rawResumeAST : undefined,
      improvementMetrics: safeImprovementMetrics,
      freeReveal: serialized.freeReveal,
      formatSpec: safeFormatSpec,
      resumeId: resume.id,
      isUnlocked: hasAccess,
      isGuestRun: !resume.user_id,
      guestExpiresAt: resume.guest_expires_at ?? null,
      accessInfo:
        hasAccess && accessInfo
          ? {
              tier: accessInfo.tier,
              tierLabel: accessInfo.tierLabel,
              expiresAt: accessInfo.expiresAt?.toISOString() || null,
              remainingTime: accessInfo.remainingTime,
              isExpired: accessInfo.isExpired,
            }
          : null,
      appliedWithResume: resume.applied_with_resume ?? null,
      feedbackComment: resume.feedback_comment ?? null,
    });
  } catch (error) {
    console.error("Error in resume retrieve API:", error);
    return NextResponse.json(
      { error: "Failed to retrieve resume", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
