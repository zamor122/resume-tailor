import "server-only";
import type Stripe from "stripe";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { getTierConfig } from "@/app/config/pricing";

export interface FulfilledPass {
  userId: string;
  tier: string;
  expiresAt: Date;
  guestCheckout: boolean;
}

const ALLOWED_TIERS = new Set(["2D", "7D", "14D", "30D", "90D", "BUNDLE"]);

/**
 * Idempotently fulfil a paid checkout session: resolve the account (metadata
 * userId, or find-or-create by guest checkout email) and ensure the
 * access_grants row exists. Used by verify-payment so the success page does
 * not depend on webhook timing; the webhook remains the ledger/affiliate
 * writer and its duplicate grant insert is already handled (23505).
 * Returns null when the session cannot be fulfilled (bad tier / no email).
 */
export async function fulfilPaidSession(
  session: Stripe.Checkout.Session
): Promise<FulfilledPass | null> {
  const metadata = session.metadata || {};
  const tier = typeof metadata.tier === "string" ? metadata.tier : undefined;
  if (!tier || !ALLOWED_TIERS.has(tier)) return null;
  const tierConfig = getTierConfig(tier);
  if (!tierConfig) return null;

  const guestCheckout = metadata.guestCheckout === "true";
  const guestEmail =
    (typeof metadata.guestEmail === "string" && metadata.guestEmail) ||
    session.customer_details?.email ||
    session.customer_email ||
    undefined;

  let userId = typeof metadata.userId === "string" && metadata.userId.trim() ? metadata.userId.trim() : undefined;

  if (!userId && guestCheckout && guestEmail) {
    const email = guestEmail.trim().toLowerCase();
    const { data: created } = await supabaseAdmin.auth.admin.createUser({
      email,
      email_confirm: true,
    });
    if (created?.user?.id) {
      userId = created.user.id;
    } else {
      // Existing account (createUser errors): find it. Paginate defensively —
      // listUsers defaults to 50/page, which silently missed buyers once the
      // user base grew past one page.
      for (let page = 1; page <= 20 && !userId; page++) {
        const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
        const users = list?.users ?? [];
        const existing = users.find((u) => u.email?.toLowerCase() === email);
        if (existing?.id) userId = existing.id;
        if (users.length < 200) break;
      }
    }
  }
  if (!userId) return null;

  // Existing grant for this session wins — never extend expiry on re-verify.
  const { data: existingGrant } = await supabaseAdmin
    .from("access_grants")
    .select("user_id, tier_purchased, expires_at, is_active")
    .eq("stripe_session_id", session.id)
    .maybeSingle();
  if (existingGrant?.expires_at) {
    return {
      userId: existingGrant.user_id || userId,
      tier: existingGrant.tier_purchased || tier,
      expiresAt: new Date(existingGrant.expires_at),
      guestCheckout,
    };
  }

  const stamped = Number.parseInt(String(metadata.durationDays ?? ""), 10);
  const durationDays =
    Number.isInteger(stamped) && stamped > 0 && stamped <= 366 ? stamped : tierConfig.durationDays;
  const now = new Date();
  const expiresAt = new Date(now);
  expiresAt.setDate(expiresAt.getDate() + durationDays);

  const { error } = await supabaseAdmin.from("access_grants").insert({
    user_id: userId,
    stripe_session_id: session.id,
    payment_timestamp: now.toISOString(),
    expires_at: expiresAt.toISOString(),
    tier_purchased: tier,
    is_active: true,
    includes_cover_letter: true,
    includes_linkedin_review: true,
    ...(tier === "BUNDLE" ? { includes_interview_pack: true } : {}),
  });
  if (error && error.code !== "23505") {
    console.error("[fulfilPaidSession] grant insert failed:", error);
    return null;
  }
  if (error?.code === "23505") {
    // Webhook won the race; read back its expiry.
    const { data: grant } = await supabaseAdmin
      .from("access_grants")
      .select("user_id, tier_purchased, expires_at")
      .eq("stripe_session_id", session.id)
      .maybeSingle();
    if (grant?.expires_at) {
      return {
        userId: grant.user_id || userId,
        tier: grant.tier_purchased || tier,
        expiresAt: new Date(grant.expires_at),
        guestCheckout,
      };
    }
  }
  return { userId, tier, expiresAt, guestCheckout };
}
