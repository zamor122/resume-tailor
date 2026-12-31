import { NextRequest, NextResponse } from "next/server";
import { getAccessInfoServer } from "@/app/utils/accessManagerServer";
import { extractAuthToken, getAuthenticatedUser } from "@/app/utils/auth";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { FREE_AUDIT_LIMIT } from "@/app/config/pricing";
import { getGuestPassFromRequest } from "@/app/lib/guestPass";

export const runtime = "nodejs";
export const maxDuration = 15;

export async function GET(req: NextRequest) {
  const token = extractAuthToken(req);
  const user = token ? await getAuthenticatedUser(token) : null;
  // Guest checkout: signed pass cookie names the granted account; the grant
  // row is still re-verified below, so expiry/revocation win over the cookie.
  const guestPass = !user ? getGuestPassFromRequest(req) : null;
  if (!user && !guestPass) {
    return NextResponse.json(
      { hasAccess: false, isExpired: true, remainingAudits: FREE_AUDIT_LIMIT },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
  const effectiveUserId = user?.id ?? guestPass!.userId;

  const accessInfo = await getAccessInfoServer(effectiveUserId);
  let remainingAudits = FREE_AUDIT_LIMIT;
  if (!accessInfo?.hasAccess || accessInfo.isExpired) {
    try {
      const { count } = await supabaseAdmin
        .from("resumes")
        .select("id", { count: "exact", head: true })
        .eq("user_id", effectiveUserId)
        .eq("counted_against_quota", true);
      remainingAudits = Math.max(0, FREE_AUDIT_LIMIT - (count ?? 0));
    } catch {
      // ignore
    }
  }

  return NextResponse.json(
    {
      hasAccess: Boolean(accessInfo?.hasAccess && !accessInfo.isExpired),
      tier: accessInfo?.tier ?? null,
      tierLabel: accessInfo?.tierLabel ?? null,
      expiresAt: accessInfo?.expiresAt?.toISOString() ?? null,
      remainingTime: accessInfo?.remainingTime ?? null,
      isExpired: accessInfo?.isExpired ?? true,
      remainingAudits,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
