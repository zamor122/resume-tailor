import { NextRequest, NextResponse } from "next/server";
import { getAccessInfoServer } from "@/app/utils/accessManagerServer";
import { extractAuthToken, getAuthenticatedUser } from "@/app/utils/auth";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { FREE_AUDIT_LIMIT } from "@/app/config/pricing";

export const runtime = "nodejs";
export const maxDuration = 15;

export async function GET(req: NextRequest) {
  const token = extractAuthToken(req);
  if (!token) {
    return NextResponse.json(
      { hasAccess: false, isExpired: true, remainingAudits: FREE_AUDIT_LIMIT },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const user = await getAuthenticatedUser(token);
  if (!user) {
    return NextResponse.json(
      { hasAccess: false, isExpired: true, remainingAudits: FREE_AUDIT_LIMIT },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const accessInfo = await getAccessInfoServer(user.id);
  let remainingAudits = FREE_AUDIT_LIMIT;
  if (!accessInfo?.hasAccess || accessInfo.isExpired) {
    try {
      const { count } = await supabaseAdmin
        .from("resumes")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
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
