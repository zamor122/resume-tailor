import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { obfuscateResume } from "@/app/utils/resumeObfuscator";
import { cleanJobDescription } from "@/app/utils/jobDescriptionCleaner";
import { requireAuth, verifyUserIdMatch } from "@/app/utils/auth";
import { getGuestTokenFromRequest, setGuestTokenCookie } from "@/app/lib/authCookies";
import {
  GUEST_RUN_TTL_MS,
  generateGuestToken,
  hashGuestToken,
  isValidGuestToken,
} from "@/app/utils/guestToken";
import { validateTextFieldCaps } from "@/app/utils/apiSecurity";

export const runtime = 'nodejs';
export const preferredRegion = 'auto';
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      originalResume,
      tailoredResume,
      jobDescription,
      sessionId,
      userId,
      customerEmail,
      matchScore,
      improvementMetrics,
      validationResult,
      accessToken,
      suggestions,
      formatSpec,
    } = body;

    if (!originalResume || !tailoredResume) {
      return NextResponse.json(
        { error: "Missing required fields: originalResume and tailoredResume" },
        { status: 400 }
      );
    }

    if (typeof originalResume !== "string" || typeof tailoredResume !== "string" || tailoredResume.length > 120000 || JSON.stringify(improvementMetrics ?? {}).length > 200000 || JSON.stringify(suggestions ?? []).length > 200000 || JSON.stringify(formatSpec ?? {}).length > 50000) {
      return NextResponse.json({ error: "Payload too large or invalid" }, { status: 413 });
    }
    const capError = validateTextFieldCaps({
      resume: originalResume,
      jobDescription: typeof jobDescription === "string" ? jobDescription : undefined,
    });
    if (capError) return capError;

    // When userId is provided, verify the caller is authenticated and matches
    if (userId) {
      const authResult = await requireAuth(req, { accessToken });
      if ("error" in authResult) return authResult.error;
      const verifyResult = verifyUserIdMatch(authResult.userId, userId);
      if ("error" in verifyResult) return verifyResult.error;
    }

    // Obfuscate the tailored resume
    const obfuscationResult = obfuscateResume(originalResume, tailoredResume);

    // Clean job description
    const cleanedJobDescription = jobDescription
      ? cleanJobDescription(jobDescription)
      : null;

    // Normalize match_score: accept number or { before, after }
    const matchScoreForDb =
      typeof matchScore === "number"
        ? { after: matchScore }
        : matchScore && typeof matchScore === "object"
          ? matchScore
          : {};

    let issuedGuestToken: string | null = null;
    let guestTokenHash: string | null = null;
    if (!userId) {
      const presented = getGuestTokenFromRequest(req, typeof sessionId === "string" ? sessionId : undefined);
      if (isValidGuestToken(presented)) {
        guestTokenHash = hashGuestToken(presented);
      } else {
        issuedGuestToken = generateGuestToken();
        guestTokenHash = hashGuestToken(issuedGuestToken);
      }
    }

    // Prepare insert data
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const insertData: any = {
      original_content: originalResume,
      tailored_content: tailoredResume,
      obfuscated_content: obfuscationResult.obfuscatedResume,
      content_map: obfuscationResult.contentMap,
      job_description: cleanedJobDescription,
      match_score: matchScoreForDb,
      improvement_metrics: {
        ...(improvementMetrics || {}),
        ...(suggestions ? { suggestions } : {}),
        ...(formatSpec ? { formatSpec } : {}),
      },
      free_reveal: obfuscationResult.freeReveal,
    };

    if (userId) {
      insertData.user_id = userId;
      insertData.counted_against_quota = true;
    } else if (guestTokenHash) {
      insertData.guest_token_hash = guestTokenHash;
      insertData.guest_expires_at = new Date(Date.now() + GUEST_RUN_TTL_MS).toISOString();
      insertData.is_guest_run = true;
      insertData.counted_against_quota = false;
    }

    // Create / upsert by verified guest_token_hash (never legacy session_id strings)
    let resumeId: string | null = null;
    if (guestTokenHash && !issuedGuestToken) {
      const { data: existing } = await supabaseAdmin
        .from('resumes')
        .select('id')
        .eq('guest_token_hash', guestTokenHash)
        .is('user_id', null)
        .single();

      if (existing) {
        const { data: updated, error: updateError } = await supabaseAdmin
          .from('resumes')
          .update(insertData)
          .eq('id', existing.id)
          .select('id')
          .single();

        if (updateError) {
          console.error('Error updating resume:', updateError);
          return NextResponse.json(
            { error: "Failed to update resume" },
            { status: 500 }
          );
        }

        resumeId = updated?.id || null;
      }
    }

    if (!resumeId) {
      const { data: resume, error: resumeError } = await supabaseAdmin
        .from('resumes')
        .insert(insertData)
        .select('id')
        .single();

      if (resumeError) {
        console.error('Error saving resume:', resumeError);
        return NextResponse.json(
          { error: "Failed to save resume" },
          { status: 500 }
        );
      }

      resumeId = resume?.id || null;
    }

    const response = NextResponse.json({
      success: true,
      resumeId,
    });
    if (issuedGuestToken) {
      setGuestTokenCookie(response, issuedGuestToken);
    }
    return response;

  } catch (error) {
    console.error("Error in resume save API:", error);
    return NextResponse.json(
      { error: "Failed to save resume" },
      { status: 500 }
    );
  }
}





