import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { timingSafeEqualString } from "@/app/utils/timingSafe";
import { getAccessInfoServer } from "@/app/utils/accessManagerServer";
import { parseOwnerGrantRequest, buildOwnerGrantRow, isOwnerGrantSessionId } from "@/app/utils/ownerPassGrant";

export const runtime = "nodejs";
export const maxDuration = 15;

/**
 * POST /api/admin/owner-pass — owner-only paid-tier verification grant.
 * Fail-closed: requires OWNER_PASS_GRANT_SECRET (dedicated env secret) as
 * `Authorization: Bearer <secret>`. No secret configured => always 401.
 * Body: {action:"grant"|"revoke"|"status", userId?|email?, tier?, durationDays?, grantId?, reason?}
 * Grant inserts an everything-included access_grants row (same table paid
 * checkout uses, so every paid gate unlocks identically); revoke deactivates
 * it with revoked_at/reason; status reports getAccessInfoServer for the user.
 */
function authorized(req: NextRequest): boolean {
  const secret = process.env.OWNER_PASS_GRANT_SECRET;
  if (!secret) return false;
  return timingSafeEqualString(req.headers.get("authorization"), `Bearer ${secret}`);
}

async function resolveUserId(userId?: string, email?: string): Promise<string | null> {
  if (userId) {
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
    return data?.user?.id ?? null;
  }
  if (!email) return null;
  const { data } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
  return data?.users?.find((u) => u.email?.toLowerCase() === email)?.id ?? null;
}

export async function POST(req: NextRequest) {
  if (!authorized(req))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "Malformed JSON request body" }, { status: 400 }); }
  const parsed = parseOwnerGrantRequest(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { action, tier, durationDays, grantId, reason } = parsed;

  try {
    if (action === "revoke" && grantId) {
      if (!isOwnerGrantSessionId(grantId))
        return NextResponse.json({ error: "grantId must be an owner grant id" }, { status: 400 });
      const { data, error } = await supabaseAdmin.from("access_grants")
        .update({ is_active: false, revoked_at: new Date().toISOString(), revoked_reason: reason || "owner_revoked" })
        .eq("stripe_session_id", grantId).eq("is_active", true).select("user_id, expires_at").maybeSingle();
      if (error) return NextResponse.json({ error: "Failed to revoke grant" }, { status: 500 });
      if (!data) return NextResponse.json({ error: "No active owner grant with that grantId" }, { status: 404 });
      return NextResponse.json({ ok: true, action, grantId, userId: data.user_id, revoked: true });
    }

    const userId = await resolveUserId(parsed.userId, parsed.email);
    if (!userId) return NextResponse.json({ error: "User not found" }, { status: 404 });

    if (action === "status") {
      const info = await getAccessInfoServer(userId);
      return NextResponse.json({ ok: true, action, userId, hasAccess: Boolean(info?.hasAccess && !info.isExpired),
        tier: info?.tier ?? null, tierLabel: info?.tierLabel ?? null,
        expiresAt: info?.expiresAt?.toISOString() ?? null, isExpired: info?.isExpired ?? true });
    }
    if (action === "revoke") {
      const { data, error } = await supabaseAdmin.from("access_grants")
        .update({ is_active: false, revoked_at: new Date().toISOString(), revoked_reason: reason || "owner_revoked" })
        .eq("user_id", userId).eq("is_active", true).like("stripe_session_id", "owner_grant_%")
        .select("stripe_session_id");
      if (error) return NextResponse.json({ error: "Failed to revoke grant" }, { status: 500 });
      return NextResponse.json({ ok: true, action, userId, revokedGrantIds: (data ?? []).map((r) => r.stripe_session_id) });
    }
    // grant
    const row = buildOwnerGrantRow(userId, tier, durationDays);
    const { error } = await supabaseAdmin.from("access_grants").insert(row);
    if (error) return NextResponse.json({ error: "Failed to create owner grant" }, { status: 500 });
    const info = await getAccessInfoServer(userId);
    return NextResponse.json({ ok: true, action, userId, grantId: row.stripe_session_id, tier,
      expiresAt: row.expires_at, hasAccess: Boolean(info?.hasAccess && !info.isExpired),
      tierLabel: info?.tierLabel ?? null }, { status: 201 });
  } catch (err) {
    console.error("[OwnerPass] failed:", err);
    return NextResponse.json({ error: "Owner pass operation failed" }, { status: 500 });
  }
}
