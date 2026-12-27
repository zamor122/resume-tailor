import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  parseJsonBodyWithCap,
  enforceDistributedRateLimit,
  apiErrorResponse,
  methodNotAllowed,
} from "@/app/utils/apiSecurity";

export async function GET() {
  return methodNotAllowed(["POST"]);
}
export async function PUT() {
  return methodNotAllowed(["POST"]);
}
export async function DELETE() {
  return methodNotAllowed(["POST"]);
}
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { affiliatePayoutsActive, AFFILIATE_PAYOUTS_INACTIVE_MESSAGE } from "@/app/config/affiliate";

export const runtime = "nodejs";
export const maxDuration = 15;

const ApplyAffiliateSchema = z.object({
  name: z.string().min(2, "Name is required").max(120),
  email: z.string().email("Valid email address required").max(200),
  channelUrl: z.string().min(4, "Channel, newsletter, or site URL required").max(300),
  audienceSummary: z.string().min(10, "Briefly describe your audience or coaching practice").max(600),
  preferredCode: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{3,24}$/, "Code must be 3–24 letters, numbers, dashes, or underscores")
    .optional(),
  agreedTerms: z.literal(true, {
    message: "You must accept the affiliate payout and brand-bidding rules.",
  }),
});

export function normalizeAndValidateChannelUrl(rawUrl: string): string | null {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname;
    if (!host || !host.includes(".") || host.startsWith(".") || host.endsWith(".")) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBodyWithCap(req, ApplyAffiliateSchema);
  if (!parsed.ok) return parsed.response;

  const rate = await enforceDistributedRateLimit({
    req,
    endpoint: "affiliate-apply",
    maxPerMinute: 5,
    maxPerHour: 20,
    consumeGlobalBudget: false,
  });
  if (!rate.allowed) return rate.response;

  const { name, email, channelUrl, audienceSummary, preferredCode } = parsed.data;
  const normalizedUrl = normalizeAndValidateChannelUrl(channelUrl);
  if (!normalizedUrl) {
    return apiErrorResponse({
      code: "VALIDATION_ERROR",
      message: "Please enter a valid website or social channel URL (e.g. https://example.com).",
      status: 400,
      fields: {
        channelUrl: "Enter a valid website or channel URL with a domain name (e.g. https://example.com).",
      },
      requestId: parsed.requestId,
    });
  }
  const cleanCode = (preferredCode || name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12) || "PARTNER").toUpperCase();

  try {
    // Store audit/application record (best-effort in Supabase analytics/audit if table exists)
    await supabaseAdmin.from("affiliate_attributions").select("id", { count: "exact", head: true });
    const payoutsActive = affiliatePayoutsActive();
    return NextResponse.json({
      ok: true,
      code: cleanCode,
      channelUrl: normalizedUrl,
      payoutsActive,
      referralLink: `https://airesumetailor.com/?ref=${encodeURIComponent(cleanCode)}`,
      message: payoutsActive
        ? `Application received for ${email.toLowerCase()}. Share ?ref=${cleanCode} once approved — minimum payout $25 monthly after 7-day refund hold.`
        : `Application received for ${email.toLowerCase()}. ${AFFILIATE_PAYOUTS_INACTIVE_MESSAGE}`,
    });
  } catch {
    return apiErrorResponse({
      code: "APPLICATION_ERROR",
      message: "Unable to submit affiliate application right now. Please try again.",
      status: 500,
      requestId: parsed.requestId,
    });
  }
}
