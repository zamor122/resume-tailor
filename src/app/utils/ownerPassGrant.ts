import "server-only";
import { randomUUID } from "crypto";

/** Owner pass grant (paid-tier verification without a coupon/checkout). */
export const OWNER_GRANT_TIERS = ["2D", "7D", "14D", "30D", "90D", "BUNDLE"] as const;
export type OwnerGrantTier = (typeof OWNER_GRANT_TIERS)[number];
export const OWNER_GRANT_DEFAULT_TIER: OwnerGrantTier = "7D"; // $9/7-day everything-included decision
export const OWNER_GRANT_DEFAULT_DAYS = 7;
export const OWNER_GRANT_MAX_DAYS = 90;

export function parseOwnerGrantRequest(body: Record<string, unknown>):
  | { ok: true; action: "grant" | "revoke" | "status"; userId?: string; email?: string; tier: OwnerGrantTier; durationDays: number; grantId?: string; reason?: string }
  | { ok: false; error: string } {
  const action = body.action;
  if (action !== "grant" && action !== "revoke" && action !== "status")
    return { ok: false, error: "action must be grant, revoke, or status" };
  const userId = typeof body.userId === "string" && body.userId.trim() ? body.userId.trim() : undefined;
  const email = typeof body.email === "string" && body.email.trim() ? body.email.trim().toLowerCase() : undefined;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "email is invalid" };
  const grantId = typeof body.grantId === "string" && body.grantId.trim() ? body.grantId.trim() : undefined;
  if (!userId && !email && !(action === "revoke" && grantId))
    return { ok: false, error: "userId or email is required" };
  const tierRaw = typeof body.tier === "string" ? body.tier : OWNER_GRANT_DEFAULT_TIER;
  if (!(OWNER_GRANT_TIERS as readonly string[]).includes(tierRaw))
    return { ok: false, error: `tier must be one of ${OWNER_GRANT_TIERS.join(", ")}` };
  const daysRaw = body.durationDays === undefined ? OWNER_GRANT_DEFAULT_DAYS : Number(body.durationDays);
  if (!Number.isInteger(daysRaw) || daysRaw < 1 || daysRaw > OWNER_GRANT_MAX_DAYS)
    return { ok: false, error: `durationDays must be an integer 1-${OWNER_GRANT_MAX_DAYS}` };
  const reason = typeof body.reason === "string" ? body.reason.slice(0, 200) : undefined;
  return { ok: true, action, userId, email, tier: tierRaw as OwnerGrantTier, durationDays: daysRaw, grantId, reason };
}

/** access_grants row for an owner grant: everything included, $0, no Stripe session. */
export function buildOwnerGrantRow(userId: string, tier: OwnerGrantTier, durationDays: number, now = new Date(), id: string = randomUUID()) {
  const expiresAt = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);
  return {
    user_id: userId,
    stripe_session_id: `owner_grant_${id}`,
    payment_timestamp: now.toISOString(),
    expires_at: expiresAt.toISOString(),
    tier_purchased: tier,
    is_active: true,
    includes_cover_letter: true,
    includes_linkedin_review: true,
    includes_interview_pack: true,
  };
}
export function isOwnerGrantSessionId(v: unknown): v is string {
  return typeof v === "string" && v.startsWith("owner_grant_");
}
