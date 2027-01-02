import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import type Stripe from "stripe";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { getTierConfig } from "@/app/config/pricing";
import { getStripePriceIdForTier } from "@/app/config/pricingServer";
import { stripe } from "@/app/lib/stripe";
import { affiliatePayoutsActive } from "@/app/config/affiliate";
import { capturePosthogServerEvent } from "@/app/services/observability/posthogServer";
import { EVIDENCE_EVENTS } from "@/app/services/posthogEvents";

export const runtime = "nodejs";
export const maxDuration = 30;

/** GET: liveness probe only. Deliberately does NOT disclose whether the webhook secret
 *  is configured — that is configuration state and must not be readable by anyone who can
 *  reach this URL. */
export async function GET() {
  return NextResponse.json({
    ok: true,
    message: "Webhook endpoint is reachable. Use POST for Stripe events.",
  });
}

export async function POST(req: NextRequest) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret || !webhookSecret.startsWith("whsec_")) {
    console.error("[Webhook] STRIPE_WEBHOOK_SECRET not configured");
    return NextResponse.json(
      { error: "Webhook secret not configured" },
      { status: 500 }
    );
  }

  let event: Stripe.Event;
  try {
    const body = await req.text();
    const signature = req.headers.get("stripe-signature");
    if (!signature) {
      console.error("[Webhook] Missing stripe-signature header");
      return NextResponse.json(
        { error: "Missing signature" },
        { status: 400 }
      );
    }
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[Webhook] Signature verification failed:", message);
    return NextResponse.json(
      { error: `Webhook signature verification failed: ${message}` },
      { status: 400 }
    );
  }

  if (event.type === "checkout.session.completed") {
    return handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session);
  }

  // Refunds and chargebacks must revoke access, otherwise a refunded customer
  // keeps paid access until natural expiry (revenue leakage).
  if (event.type === "charge.refunded" || event.type === "charge.dispute.created") {
    return handleRevocation(event);
  }

  return NextResponse.json({ received: true }, { status: 200 });
}

// ---------------------------------------------------------------
// Fulfilment: checkout.session.completed
// ---------------------------------------------------------------

async function handleCheckoutCompleted(
  session: Stripe.Checkout.Session
): Promise<NextResponse> {
  if (session.payment_status !== "paid") {
    return NextResponse.json({ received: true }, { status: 200 });
  }

  const metadata = session.metadata || {};

  // Handle Coach / University Bulk Pass Batch fulfilment (ART-074)
  if (metadata.checkoutType === "bulk_batch") {
    const qty = Math.min(200, Math.max(1, Number(metadata.quantity || 10)));
    const discountPct = Number(metadata.discountPercent || 0);
    const buyerEmail =
      String(metadata.buyerEmail || session.customer_details?.email || "").trim().toLowerCase() ||
      "buyer@airesumetailor.com";
    const batchTier = String(metadata.tier || "30D");

    const { data: batchRow, error: batchErr } = await supabaseAdmin
      .from("bulk_pass_batches")
      .upsert(
        {
          buyer_user_id: metadata.buyerUserId || null,
          buyer_email: buyerEmail,
          tier: batchTier,
          quantity: qty,
          discount_percent: discountPct,
          stripe_session_id: session.id,
        },
        { onConflict: "stripe_session_id" }
      )
      .select("id")
      .maybeSingle();

    if (batchErr || !batchRow?.id) {
      return NextResponse.json({ error: "Bulk batch insert failed" }, { status: 500 });
    }

    const { count: existingCodes } = await supabaseAdmin.from("bulk_pass_codes").select("id", { count: "exact", head: true }).eq("batch_id", batchRow.id);
    if ((existingCodes ?? 0) >= qty) return NextResponse.json({ received: true, bulkBatchId: batchRow.id, duplicate: true }, { status: 200 });
    const codeExpiry = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    const generatedCodes = Array.from({ length: qty - (existingCodes ?? 0) }, () => ({
      batch_id: batchRow.id,
      code: `ART-${randomBytes(4).toString("hex").toUpperCase()}`,
      tier: batchTier,
      expires_at: codeExpiry,
    }));

    await supabaseAdmin
      .from("bulk_pass_codes")
      .upsert(generatedCodes, { onConflict: "code", ignoreDuplicates: true });

    return NextResponse.json({ received: true, bulkBatchId: batchRow.id }, { status: 200 });
  }

  const tier = metadata.tier as string | undefined;
  let userId = metadata.userId as string | undefined;
  const resumeId = metadata.resumeId as string | undefined;
  const isGuestCheckout = metadata.guestCheckout === "true";
  const guestEmail =
    (typeof metadata.guestEmail === "string" && metadata.guestEmail) ||
    session.customer_details?.email ||
    session.customer_email ||
    undefined;

  const ALLOWED_WEBHOOK_TIERS = new Set(["2D", "7D", "14D", "30D", "90D", "BUNDLE"]);
  if (!tier || !ALLOWED_WEBHOOK_TIERS.has(tier)) {
    console.error("[Webhook] Invalid or missing tier in metadata:", tier);
    return NextResponse.json({ received: true }, { status: 200 });
  }

  const tierConfig = getTierConfig(tier);
  if (!tierConfig) {
    console.error("[Webhook] Unknown tier:", tier);
    return NextResponse.json({ received: true }, { status: 200 });
  }

  // What was actually paid vs the tier's configured price. The amount is set server-side
  // (the client cannot choose it) and promotion codes legitimately reduce it, so this must
  // NOT block a discounted sale — its job is to make an unexpected free/deep-discount grant
  // visible instead of silent, since the grant below is keyed on metadata.tier alone.
  const expectedCents = Math.round(tierConfig.price * 100);
  const paidCents = session.amount_total ?? 0;
  const discountCents = session.total_details?.amount_discount ?? 0;
  if (paidCents + discountCents < expectedCents) {
    console.warn("[Webhook] Amount paid is BELOW the tier list price — granting, but flagged:", {
      session: session.id,
      tier,
      expectedCents,
      paidCents,
      discountCents,
    });
  }

  const now = new Date();
  const expiresAt = new Date(now);
  const stampedDurationDays = Number.parseInt(String(metadata.durationDays ?? ""), 10);
  const grantDurationDays =
    Number.isInteger(stampedDurationDays) && stampedDurationDays > 0 && stampedDurationDays <= 366
      ? stampedDurationDays
      : tierConfig.durationDays;
  expiresAt.setDate(expiresAt.getDate() + grantDurationDays);

  // If guest inline checkout (ART-077), find or create Supabase account by customer email
  if (!userId && isGuestCheckout && guestEmail) {
    try {
      const { data: created } = await supabaseAdmin.auth.admin.createUser({
        email: guestEmail.trim().toLowerCase(),
        email_confirm: true,
      });
      if (created?.user?.id) {
        userId = created.user.id;
      } else {
        // Paginate: listUsers defaults to 50/page and silently missed
        // existing buyers past page 1.
        for (let page = 1; page <= 20 && !userId; page++) {
          const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
          const users = list?.users ?? [];
          const existing = users.find(
            (u) => u.email?.toLowerCase() === guestEmail.trim().toLowerCase()
          );
          if (existing?.id) userId = existing.id;
          if (users.length < 200) break;
        }
      }
    } catch (guestErr) {
      console.warn("[Webhook] Guest checkout user resolution error:", guestErr);
    }
  }

  // A paid session with no resolved user cannot be fulfilled. Fail loudly so Stripe retries.
  if (!userId) {
    console.error(
      "[Webhook] Paid session missing userId — cannot fulfil:",
      session.id
    );
    return NextResponse.json(
      { error: "Paid session missing userId" },
      { status: 500 }
    );
  }

  // Everything-included pricing: cover letter + LinkedIn Review come with any
  // pass. Legacy sessions created before the old checkout extra was dropped
  // may carry its metadata flag (and a higher amount_total); that
  // is tolerated and simply grants the same now-universal entitlements.
  let grantWasDuplicate = false;
  try {
    const grantPayload: Record<string, unknown> = {
      user_id: userId,
      stripe_session_id: session.id,
      payment_timestamp: now.toISOString(),
      expires_at: expiresAt.toISOString(),
      tier_purchased: tier,
      is_active: true,
    };
    grantPayload.includes_cover_letter = true;
    grantPayload.includes_linkedin_review = true;
    if (tier === "BUNDLE") {
      grantPayload.includes_interview_pack = true;
    }
    const { error: grantError } = await supabaseAdmin.from("access_grants").insert(grantPayload);

    if (grantError) {
      if (grantError.code === "23505") {
        // Idempotency: this session was already fulfilled by an earlier delivery.
        grantWasDuplicate = true;
        console.warn("[Webhook] Duplicate session, skipping:", session.id);
      } else {
        // Transient infrastructure failure — return 5xx so Stripe retries
        // instead of leaving a paying customer with no access.
        console.error("[Webhook] Failed to insert access_grants:", grantError);
        return NextResponse.json(
          { error: "Failed to grant access" },
          { status: 500 }
        );
      }
    }
  } catch (err) {
    console.error("[Webhook] Error inserting access_grants:", err);
    return NextResponse.json(
      { error: "Failed to grant access" },
      { status: 500 }
    );
  }

  try {
    // Fetch the price id defensively. This is a LIVE Stripe API call, and its failure must
    // not abort the ledger write, nor 500 a webhook that has already granted access —
    // Stripe would then retry for days over a bookkeeping detail. Observed in testing: a
    // session Stripe could not resolve ("No such checkout session", 404) killed the whole
    // payment record. Fall back to the tier's configured price id, which we always know.
    let priceId = "";
    try {
      const lineItems = await stripe.checkout.sessions.listLineItems(session.id);
      priceId = lineItems.data[0]?.price?.id || "";
    } catch (lineItemErr) {
      console.error("[Webhook] listLineItems failed; using the configured price id:", lineItemErr);
      priceId = getStripePriceIdForTier(tier) || "";
    }
    const amountTotal = session.amount_total ?? 0;
    const amountDiscount = session.total_details?.amount_discount ?? 0;

    const { error: paymentError } = await supabaseAdmin.from("payments").insert({
      user_id: userId,
      resume_id: resumeId && resumeId.trim() ? resumeId.trim() : null,
      stripe_session_id: session.id,
      stripe_payment_intent_id:
        typeof session.payment_intent === "string" ? session.payment_intent : null,
      stripe_price_id: priceId,
      amount_cents: amountTotal,
      currency: "usd",
      status: "completed",
      // `tier_purchased` is NOT NULL in the live payments table but was missing from this
      // insert, so EVERY payments row failed — which the old warn-and-continue code hid
      // (the F4 fail-loud change is what surfaced it). The column exists in the database
      // but was never declared in scripts/supabase-schema.sql, so it was added directly
      // and the code was never updated. It is declared there now.
      tier_purchased: tier,
      metadata: { tier, source: "access_grant", amount_discount: amountDiscount },
    });

    if (paymentError && paymentError.code !== "23505") {
      console.error("[Webhook] Failed to insert payment record:", paymentError);
      return NextResponse.json({ error: "Failed to record payment" }, { status: 500 });
    }

    // Evidence stack: record the purchase server-side, where payment is
    // proven — not on the client success page. Skipped on duplicate webhook
    // deliveries so one purchase counts once. No-op until a PostHog key is
    // configured; never fails fulfilment (capture resolves false on error).
    if (!grantWasDuplicate) {
      await capturePosthogServerEvent({
        event: EVIDENCE_EVENTS.PASS_PURCHASED,
        distinctId: userId,
        properties: { tier, source: "stripe_webhook" },
      });
    }

    // Record affiliate commission attribution held through 7-day refund window (ART-073)
    const affiliateCode = typeof metadata.affiliateRef === "string" ? metadata.affiliateRef.trim() : "";
    if (affiliateCode && amountTotal > 0) {
      const { error: affErr } = await supabaseAdmin.from("affiliate_attributions").upsert({
        affiliate_code: affiliateCode,
        user_id: userId,
        stripe_session_id: session.id,
        source_type: "link",
        commission_cents: affiliatePayoutsActive() ? Math.round(amountTotal * 0.5) : 0,
        status: "pending",
      }, { onConflict: "stripe_session_id", ignoreDuplicates: true });
      if (affErr) console.error("[Webhook] Affiliate attribution failed:", affErr);
    }
  } catch (err) {
    console.error("[Webhook] Error inserting payment record:", err);
    return NextResponse.json(
      { error: "Failed to record payment" },
      { status: 500 }
    );
  }

  return NextResponse.json({ received: true }, { status: 200 });
}

// ---------------------------------------------------------------
// Revocation: charge.refunded / charge.dispute.created
// ---------------------------------------------------------------

/** Extract the payment intent id from a Charge or Dispute event object. */
function paymentIntentIdOf(obj: unknown): string | undefined {
  const value = (obj as { payment_intent?: unknown })?.payment_intent;
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "id" in value) {
    const id = (value as { id?: unknown }).id;
    return typeof id === "string" ? id : undefined;
  }
  return undefined;
}

async function handleRevocation(event: Stripe.Event): Promise<NextResponse> {
  const reason = event.type === "charge.refunded" ? "refunded" : "disputed";
  const paymentIntentId = paymentIntentIdOf(event.data.object);

  if (!paymentIntentId) {
    console.error("[Webhook] Revocation event missing payment_intent:", event.id);
    return NextResponse.json({ received: true }, { status: 200 });
  }

  try {
    // access_grants is keyed by checkout session id, so resolve it via the
    // payment ledger (payments carries both ids).
    const { data: payment, error: lookupError } = await supabaseAdmin
      .from("payments")
      .select("stripe_session_id")
      .eq("stripe_payment_intent_id", paymentIntentId)
      .maybeSingle();

    if (lookupError) {
      console.error("[Webhook] Revocation lookup failed:", lookupError);
      return NextResponse.json(
        { error: "Revocation lookup failed" },
        { status: 500 }
      );
    }

    const sessionId = payment?.stripe_session_id;
    if (!sessionId) {
      console.warn(
        "[Webhook] No payment record for revoked intent; nothing to revoke:",
        paymentIntentId
      );
      return NextResponse.json({ received: true }, { status: 200 });
    }

    const { error: revokeError } = await supabaseAdmin
      .from("access_grants")
      .update({
        is_active: false,
        revoked_at: new Date().toISOString(),
        revoked_reason: reason,
      })
      .eq("stripe_session_id", sessionId);

    if (revokeError) {
      console.error("[Webhook] Failed to revoke access grant:", revokeError);
      return NextResponse.json(
        { error: "Failed to revoke access" },
        { status: 500 }
      );
    }

    console.warn(
      `[Webhook] Revoked access (${reason}) for session:`,
      sessionId
    );
  } catch (err) {
    console.error("[Webhook] Error handling revocation:", err);
    return NextResponse.json({ error: "Revocation error" }, { status: 500 });
  }

  return NextResponse.json({ received: true }, { status: 200 });
}
