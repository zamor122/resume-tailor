import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import { extractAuthToken, getAuthenticatedUser } from "@/app/utils/auth";
import {
  apiErrorResponse,
  enforceDistributedRateLimit,
  parseJsonBodyWithCap,
} from "@/app/utils/apiSecurity";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { TIME_BASED_TIERS } from "@/app/config/pricing";
import { getURL } from "@/app/utils/siteUrl";
import Stripe from "stripe";

export const runtime = "nodejs";
export const maxDuration = 20;

const BULK_TIERS: Record<10 | 25 | 100, { discountPercent: number }> = {
  10: { discountPercent: 40 },
  25: { discountPercent: 50 },
  100: { discountPercent: 60 },
};

const BulkPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_batch"),
    quantity: z.union([z.literal(10), z.literal(25), z.literal(100)]),
    email: z.string().email().optional(),
  }),
  z.object({
    action: z.literal("redeem"),
    code: z.string().min(6).max(64),
  }),
]);

export function computeBulkBatchTotalCents(quantity: 10 | 25 | 100): {
  quantity: number;
  discountPercent: number;
  unitPriceCents: number;
  totalCents: number;
} {
  const tier30 = TIME_BASED_TIERS.find((t) => t.tier === "30D");
  const baseUnitCents = Math.round((tier30?.price ?? 29) * 100);
  const { discountPercent } = BULK_TIERS[quantity];
  const unitPriceCents = Math.round(baseUnitCents * (1 - discountPercent / 100));
  return {
    quantity,
    discountPercent,
    unitPriceCents,
    totalCents: unitPriceCents * quantity,
  };
}

export async function GET(req: NextRequest) {
  const token = extractAuthToken(req);
  const user = token ? await getAuthenticatedUser(token) : null;
  if (!user) {
    return apiErrorResponse({
      code: "UNAUTHORIZED",
      message: "Sign in to view your bulk pass batches.",
      status: 401,
    });
  }

  const { data: batches, error } = await supabaseAdmin
    .from("bulk_pass_batches")
    .select("id, tier, quantity, discount_percent, created_at")
    .eq("buyer_user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ batches: [], codes: [] });
  }

  const batchIds = (batches || []).map((b: { id: string }) => b.id);
  let codes: unknown[] = [];
  if (batchIds.length > 0) {
    const { data: codeRows } = await supabaseAdmin
      .from("bulk_pass_codes")
      .select("id, batch_id, code, tier, expires_at, redeemed_at, revoked")
      .in("batch_id", batchIds)
      .order("created_at", { ascending: true });
    codes = codeRows || [];
  }

  return NextResponse.json({ batches: batches || [], codes });
}

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBodyWithCap(req, BulkPostSchema);
  if (!parsed.ok) return parsed.response;

  const token = extractAuthToken(req);
  const user = token ? await getAuthenticatedUser(token) : null;

  const rl = await enforceDistributedRateLimit({
    req,
    endpoint: "b2b-bulk-codes",
    userId: user?.id,
    maxPerMinute: 10,
    maxPerHour: 30,
    consumeGlobalBudget: false,
  });
  if (!rl.allowed) return rl.response;

  if (parsed.data.action === "redeem") {
    if (!user) {
      return apiErrorResponse({
        code: "UNAUTHORIZED",
        message: "Sign in to redeem your pass code.",
        status: 401,
        requestId: parsed.requestId,
      });
    }

    const normalizedCode = parsed.data.code.trim().toUpperCase();
    const { data: codeRow, error } = await supabaseAdmin
      .from("bulk_pass_codes")
      .select("id, tier, expires_at, redeemed_by_user_id, revoked")
      .eq("code", normalizedCode)
      .maybeSingle();

    if (error || !codeRow) {
      return apiErrorResponse({
        code: "CODE_NOT_FOUND",
        message: "That pass code is invalid.",
        status: 404,
        requestId: parsed.requestId,
      });
    }
    if (codeRow.revoked) {
      return apiErrorResponse({
        code: "CODE_REVOKED",
        message: "This pass code has been revoked by the issuing organization.",
        status: 410,
        requestId: parsed.requestId,
      });
    }
    if (codeRow.redeemed_by_user_id) {
      return apiErrorResponse({
        code: "CODE_ALREADY_REDEEMED",
        message: "This single-use pass code has already been redeemed.",
        status: 409,
        requestId: parsed.requestId,
      });
    }
    if (new Date(codeRow.expires_at) <= new Date()) {
      return apiErrorResponse({
        code: "CODE_EXPIRED",
        message: "This redemption code has expired.",
        status: 410,
        requestId: parsed.requestId,
      });
    }

    const now = new Date();
    const passExpiry = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const { data: claimedRow } = await supabaseAdmin
      .from("bulk_pass_codes")
      .update({
        redeemed_by_user_id: user.id,
        redeemed_at: now.toISOString(),
      })
      .eq("id", codeRow.id)
      .is("redeemed_by_user_id", null)
      .select("id")
      .maybeSingle();

    if (!claimedRow) {
      return apiErrorResponse({
        code: "CODE_ALREADY_REDEEMED",
        message: "This single-use pass code has already been redeemed.",
        status: 409,
        requestId: parsed.requestId,
      });
    }

    const { error: grantError } = await supabaseAdmin.from("access_grants").insert({
      user_id: user.id,
      tier_purchased: codeRow.tier || "30D",
      payment_timestamp: now.toISOString(),
      expires_at: passExpiry.toISOString(),
      is_active: true,
      stripe_session_id: `bulk_${codeRow.id}_${randomBytes(4).toString("hex")}`,
      includes_cover_letter: true,
      includes_linkedin_review: true,
      includes_interview_pack: true,
    });
    if (grantError) {
      await supabaseAdmin.from("bulk_pass_codes").update({ redeemed_by_user_id: null, redeemed_at: null }).eq("id", codeRow.id);
      return apiErrorResponse({ code: "GRANT_FAILED", message: "Could not activate your pass. Your code was not consumed; please try again.", status: 500, requestId: parsed.requestId });
    }

    return NextResponse.json({
      success: true,
      tier: codeRow.tier || "30D",
      expiresAt: passExpiry.toISOString(),
    });
  }

  // action === "create_batch"
  const buyerEmail = user?.email || parsed.data.email;
  if (!buyerEmail) {
    return apiErrorResponse({
      code: "EMAIL_REQUIRED",
      message: "Enter your work or coach email to purchase a bulk pass batch.",
      status: 400,
      requestId: parsed.requestId,
    });
  }

  const pricing = computeBulkBatchTotalCents(parsed.data.quantity);
  if (!process.env.STRIPE_SECRET_KEY) {
    return apiErrorResponse({
      code: "STRIPE_UNAVAILABLE",
      message: "Bulk checkout is not configured in this environment.",
      status: 503,
      requestId: parsed.requestId,
    });
  }

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const siteUrl = getURL();
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: buyerEmail,
    line_items: [
      {
        price_data: {
          currency: "usd",
          unit_amount: pricing.unitPriceCents,
          product_data: {
            name: `Career Coach Bulk Pack (${pricing.quantity} × 30-Day All-Access Passes)`,
            description: `${pricing.discountPercent}% bulk discount · Single-use access codes delivered via dashboard`,
          },
        },
        quantity: pricing.quantity,
      },
    ],
    metadata: {
      checkoutType: "bulk_batch",
      buyerUserId: user?.id || "",
      buyerEmail,
      quantity: String(pricing.quantity),
      discountPercent: String(pricing.discountPercent),
      tier: "30D",
    },
    success_url: `${siteUrl}coaches?bulkSuccess=1`,
    cancel_url: `${siteUrl}coaches`,
  });

  return NextResponse.json({
    url: session.url,
    sessionId: session.id,
    pricing,
  });
}
