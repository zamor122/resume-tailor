import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { requireAuth } from "@/app/utils/auth";
import { getTierConfig, formatPassEndDate, formatPassExpiryDate } from "@/app/config/pricing";

export const runtime = "nodejs";
export const maxDuration = 20;

/**
 * In-app order receipt history for the authenticated user (ART-046).
 * Includes $0 100%-off coupon checkouts mirrored from webhook/payments ledger even if Stripe portal hides $0 invoices.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("error" in auth) return auth.error;

  try {
    const [{ data: payments }, { data: grants }] = await Promise.all([
      supabaseAdmin
        .from("payments")
        .select("id, created_at, amount_cents, currency, status, tier_purchased, stripe_session_id, metadata")
        .eq("user_id", auth.userId)
        .order("created_at", { ascending: false })
        .limit(50),
      supabaseAdmin
        .from("access_grants")
        .select("id, stripe_session_id, payment_timestamp, expires_at, tier_purchased, is_active")
        .eq("user_id", auth.userId)
        .order("payment_timestamp", { ascending: false })
        .limit(20),
    ]);

    const grantBySession = new Map(
      (grants || []).map((g) => [g.stripe_session_id, g])
    );

    const receipts = (payments || []).map((p) => {
      const grant = grantBySession.get(p.stripe_session_id);
      const tierCfg = getTierConfig(p.tier_purchased);
      const expiresAt = grant?.expires_at ?? null;
      return {
        id: p.id,
        date: p.created_at,
        createdAt: p.created_at,
        paymentMethod: "card",
        receiptUrl: null,
        isCouponZeroDollar: (p.amount_cents ?? 0) === 0,
        tier: p.tier_purchased,
        tierLabel: tierCfg?.label || `${p.tier_purchased} Pass`,
        amountCents: p.amount_cents ?? 0,
        currency: (p.currency || "usd").toUpperCase(),
        status: p.status,
        expiresAt,
        // Prefer the grant's stored expiry: recomputing from today's tier duration
        // would misstate passes bought under older terms (e.g. pre-Dec-26 $9/2-day).
        endSummary: expiresAt
          ? formatPassExpiryDate(new Date(expiresAt))
          : tierCfg
            ? formatPassEndDate(tierCfg.durationDays, new Date(p.created_at))
            : null,
        isZeroDollarCouponOrder: (p.amount_cents ?? 0) === 0,
        receiptNumber: `ART-${p.id.slice(0, 8).toUpperCase()}`,
      };
    });

    // Grant-only passes (owner verification grants, bulk codes) have no
    // payments row; surface them so profile pass status and receipts agree.
    const paidSessions = new Set((payments || []).map((p) => p.stripe_session_id));
    for (const g of grants || []) {
      if (!g.stripe_session_id || paidSessions.has(g.stripe_session_id)) continue;
      const tierCfg = getTierConfig(g.tier_purchased);
      const isOwnerGrant = g.stripe_session_id.startsWith("owner_grant_");
      receipts.push({
        id: g.id, date: g.payment_timestamp, createdAt: g.payment_timestamp,
        paymentMethod: isOwnerGrant ? "owner_grant" : "pass_code", receiptUrl: null,
        isCouponZeroDollar: true, tier: g.tier_purchased,
        tierLabel: tierCfg?.label || `${g.tier_purchased} Pass`, amountCents: 0,
        currency: "USD", status: g.is_active ? "active" : "inactive",
        expiresAt: g.expires_at,
        endSummary: tierCfg && g.payment_timestamp ? formatPassEndDate(tierCfg.durationDays, new Date(g.payment_timestamp)) : null,
        isZeroDollarCouponOrder: true,
        receiptNumber: `ART-${String(g.id).slice(0, 8).toUpperCase()}`,
      } as (typeof receipts)[number]);
    }
    receipts.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return NextResponse.json({ receipts });
  } catch (err) {
    console.error("[Receipts] Fetch failed:", err);
    return NextResponse.json({ error: "Failed to load receipts" }, { status: 500 });
  }
}
