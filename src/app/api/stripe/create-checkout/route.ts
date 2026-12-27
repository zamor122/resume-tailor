import { NextRequest, NextResponse } from "next/server";
import type Stripe from "stripe";
import {
  ALL_VALID_CHECKOUT_TIERS,
  COVER_LETTER_BUMP,
  getTierConfig,
} from "@/app/config/pricing";
import {
  getCoverLetterPriceId,
  getStripePriceIdForTier,
} from "@/app/config/pricingServer";
import { requireAuth, verifyUserIdMatch } from "@/app/utils/auth";
import { getAccessInfoServer } from "@/app/utils/accessManagerServer";
import { getURL } from "@/app/utils/siteUrl";
import { stripe } from "@/app/lib/stripe";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Malformed JSON request body" }, { status: 400 });
    }

    const tier = typeof body.tier === "string" ? body.tier : undefined;
    const resumeId = typeof body.resumeId === "string" ? body.resumeId : undefined;
    const userId = typeof body.userId === "string" ? body.userId : undefined;
    const email = typeof body.email === "string" ? body.email : undefined;
    const accessToken = typeof body.accessToken === "string" ? body.accessToken : undefined;
    const returnUrl = typeof body.returnUrl === "string" ? body.returnUrl : undefined;
    const utm = body.utm as Record<string, unknown> | undefined;
    const allowExtend = Boolean(body.allowExtend);
    const guestCheckout = Boolean(body.guestCheckout);
    const includeCoverLetterBump = Boolean(body.includeCoverLetterBump);
    const rawAffiliateRef =
      (typeof body.affiliateRef === "string" ? body.affiliateRef : undefined) ||
      req.cookies?.get?.("art_ref")?.value;

    const isGuestEmailCheckout =
      guestCheckout && !userId && Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()));

    if (guestCheckout && !userId && !isGuestEmailCheckout) {
      return NextResponse.json(
        { error: "Enter a valid email address for instant guest checkout, or sign in." },
        { status: 400 }
      );
    }

    if (!userId && !isGuestEmailCheckout) {
      return NextResponse.json(
        { error: "Authentication required. Enter your email for instant guest checkout or sign in." },
        { status: 401 }
      );
    }

    let resolvedUserId = userId || "";
    if (userId) {
      const authResult = await requireAuth(req, { accessToken });
      if ("error" in authResult) return authResult.error;

      const verifyResult = verifyUserIdMatch(authResult.userId, userId);
      if ("error" in verifyResult) return verifyResult.error;
      resolvedUserId = authResult.userId;

      // Prevent double-charging: check if the authenticated user already has an active pass
      if (!allowExtend) {
        const accessInfo = await getAccessInfoServer(authResult.userId);
        if (accessInfo?.hasAccess && !accessInfo.isExpired) {
          return NextResponse.json(
            {
              alreadyHasAccess: true,
              tier: accessInfo.tier,
              tierLabel: accessInfo.tierLabel,
              expiresAt: accessInfo.expiresAt?.toISOString() ?? null,
              error: "You already have an active access pass. No purchase needed.",
            },
            { status: 409 }
          );
        }
      }
    }

    const validPublicTiers =
      ALL_VALID_CHECKOUT_TIERS ?? new Set(["2D", "14D", "30D", "90D", "BUNDLE"]);
    if (!tier || !validPublicTiers.has(tier)) {
      return NextResponse.json(
        { error: tier ? "Invalid tier or price not configured" : "tier is required (2D, 14D, 30D, 90D, or BUNDLE)" },
        { status: 400 }
      );
    }

    const tierConfig = getTierConfig(tier);
    const resolvedPriceId =
      (typeof getStripePriceIdForTier === "function" ? getStripePriceIdForTier(tier) : "") ||
      tierConfig?.priceId ||
      "";
    if (!tierConfig || (!resolvedPriceId && typeof tierConfig.price !== "number")) {
      return NextResponse.json(
        { error: "Invalid tier or price not configured" },
        { status: 400 }
      );
    }

    const baseUrl = getURL().replace(/\/$/, "");

    // Validate returnUrl is same-origin to prevent open redirect
    let cancelUrl = `${baseUrl}/`;
    if (returnUrl && typeof returnUrl === "string") {
      try {
        const parsed = new URL(returnUrl);
        const base = new URL(baseUrl);
        if (parsed.origin === base.origin) {
          cancelUrl = returnUrl;
        }
      } catch {
        // Invalid URL, use default
      }
    }

    const coverLetterPriceId =
      (typeof getCoverLetterPriceId === "function" ? getCoverLetterPriceId() : "") ||
      (COVER_LETTER_BUMP as { priceId?: string })?.priceId ||
      "";
    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
      resolvedPriceId && resolvedPriceId.startsWith("price_")
        ? {
            price: resolvedPriceId,
            quantity: 1,
          }
        : {
            price_data: {
              currency: "usd",
              unit_amount: Math.round(tierConfig.price * 100),
              product_data: {
                name: tierConfig.label,
                description: tierConfig.description,
              },
            },
            quantity: 1,
          },
    ];
    if (includeCoverLetterBump && tier !== "BUNDLE") {
      lineItems.push(
        coverLetterPriceId && coverLetterPriceId.startsWith("price_")
          ? {
              price: coverLetterPriceId,
              quantity: 1,
            }
          : {
              price_data: {
                currency: "usd",
                unit_amount: Math.round(COVER_LETTER_BUMP.price * 100),
                product_data: {
                  name: COVER_LETTER_BUMP.label,
                  description: COVER_LETTER_BUMP.description,
                },
              },
              quantity: 1,
            }
      );
    }

    // Block affiliate self-referrals (ART-073)
    const cleanEmail = email?.trim().toLowerCase();
    const validAffiliateRef =
      rawAffiliateRef &&
      rawAffiliateRef.trim().length > 0 &&
      rawAffiliateRef.trim().toLowerCase() !== cleanEmail
        ? rawAffiliateRef.trim().slice(0, 64)
        : undefined;

    const paymentMethodTypes: Array<"card" | "amazon_pay"> = ["card", "amazon_pay"];
    const utmObj =
      utm && typeof utm === "object"
        ? (utm as Record<string, unknown>)
        : undefined;
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: paymentMethodTypes,
      allow_promotion_codes: true,
      invoice_creation: { enabled: true },
      line_items: lineItems,
      metadata: {
        tier,
        resumeId: resumeId || "",
        userId: resolvedUserId || "",
        ...(isGuestEmailCheckout && cleanEmail ? { guestCheckout: "true", guestEmail: cleanEmail } : {}),
        ...(includeCoverLetterBump ? { includeCoverLetter: "true" } : {}),
        ...(validAffiliateRef ? { affiliateRef: validAffiliateRef } : {}),
        ...(typeof utmObj?.source === "string" && utmObj.source
          ? { utm_source: utmObj.source.slice(0, 100) }
          : {}),
        ...(typeof utmObj?.medium === "string" && utmObj.medium
          ? { utm_medium: utmObj.medium.slice(0, 100) }
          : {}),
        ...(typeof utmObj?.campaign === "string" && utmObj.campaign
          ? { utm_campaign: utmObj.campaign.slice(0, 100) }
          : {}),
        ...(typeof utmObj?.content === "string" && utmObj.content
          ? { utm_content: utmObj.content.slice(0, 100) }
          : {}),
        ...(typeof utmObj?.term === "string" && utmObj.term
          ? { utm_term: utmObj.term.slice(0, 100) }
          : {}),
      },
      success_url: `${baseUrl}/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: cancelUrl,
      ...(email && { customer_email: email }),
    });

    if (!session.url) {
      console.error("Stripe returned a checkout session without a URL:", session.id);
      return NextResponse.json(
        { error: "Checkout could not be started. Please try again — you have not been charged.", code: "CHECKOUT_NO_URL", retryable: true },
        { status: 502 }
      );
    }
    return NextResponse.json({ url: session.url, sessionId: session.id });
  } catch (error) {
    // Never leak Stripe/internal detail to the buyer; log server-side only.
    console.error("Error creating checkout session:", error);
    const type = (error as { type?: string })?.type;
    const retryable = type !== "StripeInvalidRequestError";
    return NextResponse.json(
      { error: "Checkout could not be started. Please try again — you have not been charged.", code: "CHECKOUT_FAILED", retryable },
      { status: 502 }
    );
  }
}
