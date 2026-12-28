import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { verifyTurnstileToken } from "@/app/lib/authCookies";
import {
  apiErrorResponse,
  enforceDistributedRateLimit,
  parseJsonBodyWithCap,
} from "@/app/utils/apiSecurity";
import { extractIPAddress } from "@/app/utils/clientIp";
import { getURL } from "@/app/utils/siteUrl";

export const runtime = "nodejs";
export const maxDuration = 20;

const ResetSchema = z.object({
  email: z.string().email("Please enter a valid email address.").max(320),
  captchaToken: z.string().max(4096).optional(),
});

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBodyWithCap(req, ResetSchema, { maxBytes: 16 * 1024 });
  if (!parsed.ok) return parsed.response;

  const { email, captchaToken } = parsed.data;
  const ip = extractIPAddress(req);

  const rate = await enforceDistributedRateLimit({
    req,
    endpoint: "auth-reset",
    maxPerMinute: 5,
    maxPerHour: 20,
    consumeGlobalBudget: false,
  });
  if (!rate.allowed) return rate.response;

  const captcha = await verifyTurnstileToken(captchaToken, ip);
  if (!captcha.ok) {
    return apiErrorResponse({
      code: captcha.code || "CAPTCHA_REQUIRED",
      message: captcha.error || "Human verification failed.",
      status: captcha.status || 400,
      requestId: parsed.requestId,
    });
  }

  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
    if (url && key && !url.includes("placeholder")) {
      const client = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: `${getURL().replace(/\/$/, "")}/auth/reset-password`,
        ...(captchaToken ? { captchaToken } : {}),
      });
    }
  } catch {
    // Generic response regardless
  }

  return NextResponse.json(
    {
      ok: true,
      message: "If an account exists for that email, we've sent a password reset link.",
    },
    { status: 200 }
  );
}
