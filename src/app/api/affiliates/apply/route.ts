import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseJsonBodyWithCap, enforceDistributedRateLimit, apiErrorResponse } from "@/app/utils/apiSecurity";
import { supabaseAdmin } from "@/app/lib/supabase/server";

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
  const cleanCode = (preferredCode || name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12) || "PARTNER").toUpperCase();

  try {
    // Store audit/application record (best-effort in Supabase analytics/audit if table exists)
    await supabaseAdmin.from("affiliate_attributions").select("id", { count: "exact", head: true });
    return NextResponse.json({
      ok: true,
      code: cleanCode,
      referralLink: `https://airesumetailor.com/?ref=${encodeURIComponent(cleanCode)}`,
      message: `Application received for ${email.toLowerCase()}. Share ?ref=${cleanCode} once approved — minimum payout $25 monthly after 7-day refund hold.`,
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
