import { NextRequest, NextResponse } from "next/server";
import { stripe } from "@/app/lib/stripe";
import { fulfilPaidSession } from "@/app/lib/fulfillCheckout";
import { setGuestPassCookie } from "@/app/lib/guestPass";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const { sessionId } = await req.json().catch(() => ({}));
    if (typeof sessionId !== "string" || !sessionId.startsWith("cs_")) {
      return NextResponse.json({ error: "sessionId is required" }, { status: 400 });
    }
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== "paid") {
      return NextResponse.json({ paid: false, status: session.payment_status }, { status: 200 });
    }

    // Fulfil synchronously (idempotent) instead of waiting on the webhook,
    // and for guest checkout set the signed guest-pass cookie so this
    // browser is actually entitled — previously the pass was granted to a
    // webhook-created account the anonymous browser could never act as,
    // leaving every result locked after a confirmed payment.
    // Deliberately does NOT return customer_email (sessionless endpoint).
    const fulfilled = await fulfilPaidSession(session).catch((err) => {
      console.error("[verify-payment] fulfilment failed:", err);
      return null;
    });

    const res = NextResponse.json({
      paid: true,
      status: session.payment_status,
      metadata: { tier: session.metadata?.tier ?? null, durationDays: session.metadata?.durationDays ?? null, resumeId: session.metadata?.resumeId || null },
      accessActivated: Boolean(fulfilled),
      guestCheckout: Boolean(fulfilled?.guestCheckout),
      expiresAt: fulfilled?.expiresAt.toISOString() ?? null,
    });

    if (fulfilled?.guestCheckout) {
      setGuestPassCookie(res, {
        userId: fulfilled.userId,
        tier: fulfilled.tier,
        expiresAt: Math.floor(fulfilled.expiresAt.getTime() / 1000),
        stripeSessionId: session.id,
      });
    }
    return res;
  } catch (error) {
    console.error("Error verifying payment:", error);
    return NextResponse.json({ error: "Failed to verify payment" }, { status: 500 });
  }
}
