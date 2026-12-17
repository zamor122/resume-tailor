import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { requireAuth, verifyUserIdMatch } from "@/app/utils/auth";
import { getGuestTokenFromRequest } from "@/app/lib/authCookies";
import {
  hashGuestToken,
  isGuestRunExpired,
  isValidGuestToken,
  verifyGuestTokenHash,
} from "@/app/utils/guestToken";

export const runtime = "nodejs";
export const preferredRegion = "auto";
export const maxDuration = 30;

/**
 * Explicit user-initiated guest result claim ("Save this result to my account") (ART-001, ART-002, ART-025).
 * Never burns the user's 2 free audits (sets `counted_against_quota = false`).
 */
export async function POST(req: NextRequest) {
  try {
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { error: "Malformed JSON request body" },
        { status: 400 }
      );
    }

    const sessionId = typeof body.sessionId === "string" ? body.sessionId : undefined;
    const userId = typeof body.userId === "string" ? body.userId : undefined;
    const resumeId = typeof body.resumeId === "string" ? body.resumeId : undefined;
    const accessToken = typeof body.accessToken === "string" ? body.accessToken : undefined;
    const guestTokenBody = typeof body.guestToken === "string" ? body.guestToken : undefined;

    const authHeaderPresent = Boolean(req.headers.get("authorization") || req.cookies?.get?.("art_access_token"));
    if (!userId && !authHeaderPresent) {
      return NextResponse.json(
        { error: "Missing userId - authentication required" },
        { status: 401 }
      );
    }

    const authResult = await requireAuth(req, { accessToken });
    if ("error" in authResult) return authResult.error;
    const targetUserId = userId || authResult.userId;
    if (userId) {
      const verifyResult = verifyUserIdMatch(authResult.userId, userId);
      if ("error" in verifyResult) return verifyResult.error;
    }

    const guestToken = getGuestTokenFromRequest(req, guestTokenBody ?? sessionId);
    if (!resumeId && !guestToken) {
      return NextResponse.json(
        { error: "Missing guest token or resumeId" },
        { status: 400 }
      );
    }

    let query = supabaseAdmin
      .from("resumes")
      .select("id, user_id, session_id, guest_token_hash, guest_expires_at, created_at")
      .is("user_id", null);

    if (resumeId) {
      query = query.eq("id", resumeId);
    } else if (guestToken && isValidGuestToken(guestToken)) {
      query = query.eq("guest_token_hash", hashGuestToken(guestToken));
    } else {
      return NextResponse.json(
        { message: "No valid guest resumes found to claim", linked: 0 },
        { status: 200 }
      );
    }

    const { data: candidates, error: findError } = await query;
    if (findError) {
      console.error("Error finding guest resumes to claim:", findError);
      return NextResponse.json({ error: "Failed to locate guest resume" }, { status: 500 });
    }

    const claimableIds: string[] = [];
    for (const row of candidates || []) {
      if (
        isGuestRunExpired({
          userId: row.user_id,
          guestExpiresAt: row.guest_expires_at,
          createdAt: row.created_at,
        })
      ) {
        continue;
      }
      if (row.guest_token_hash) {
        if (verifyGuestTokenHash(guestToken, row.guest_token_hash)) {
          claimableIds.push(row.id);
        }
      } else if (row.session_id) {
        if (isValidGuestToken(guestToken) && guestToken === row.session_id) {
          claimableIds.push(row.id);
        }
      } else if (!resumeId && isValidGuestToken(guestToken)) {
        // Query already constrained by .eq('guest_token_hash', hashGuestToken(guestToken))
        claimableIds.push(row.id);
      }
    }

    if (claimableIds.length === 0) {
      return NextResponse.json(
        { message: "No active guest resumes matched your token", linked: 0 },
        { status: 200 }
      );
    }

    // ART-002: Claimed guest runs must NOT consume any of the 2 free signup audits
    const { data: updatedResumes, error: updateError } = await supabaseAdmin
      .from("resumes")
      .update({
        user_id: targetUserId,
        counted_against_quota: false,
        guest_expires_at: null,
      })
      .in("id", claimableIds)
      .select("id");

    if (updateError) {
      console.error("Error claiming guest resumes:", updateError);
      return NextResponse.json({ error: "Failed to claim resume" }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      linked: updatedResumes?.length || 0,
      resumeIds: updatedResumes?.map((r) => r.id) || [],
    });
  } catch (error) {
    console.error("Error in resume link API:", error);
    return NextResponse.json({ error: "Failed to claim guest resume" }, { status: 500 });
  }
}
