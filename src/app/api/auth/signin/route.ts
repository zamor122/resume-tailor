import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { setAuthCookies, verifyTurnstileToken } from "@/app/lib/authCookies";
import {
  apiErrorResponse,
  enforceDistributedRateLimit,
  parseJsonBodyWithCap,
} from "@/app/utils/apiSecurity";
import { extractIPAddress } from "@/app/utils/clientIp";

export const runtime = "nodejs";
export const maxDuration = 20;

const SignInSchema = z.object({
  email: z.string().email("Please enter a valid email address.").max(320),
  password: z.string().min(1, "Password is required.").max(256),
  captchaToken: z.string().max(4096).optional(),
});

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBodyWithCap(req, SignInSchema, { maxBytes: 16 * 1024 });
  if (!parsed.ok) return parsed.response;

  const { email, password, captchaToken } = parsed.data;
  const ip = extractIPAddress(req);

  const rate = await enforceDistributedRateLimit({
    req,
    endpoint: "auth-signin",
    maxPerMinute: 10,
    maxPerHour: 60,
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

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key || url.includes("placeholder")) {
    return apiErrorResponse({
      code: "AUTH_UNAVAILABLE",
      message: "Authentication service unavailable.",
      status: 503,
      requestId: parsed.requestId,
    });
  }

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
    ...(captchaToken ? { options: { captchaToken } } : {}),
  });

  if (error || !data.session || !data.user) {
    return apiErrorResponse({
      code: "INVALID_CREDENTIALS",
      message: "Invalid login credentials.",
      status: 401,
      requestId: parsed.requestId,
    });
  }

  const confirmed = Boolean(
    data.user.email_confirmed_at || (data.user as { confirmed_at?: string }).confirmed_at
  );

  const res = NextResponse.json(
    {
      authenticated: true,
      user: {
        id: data.user.id,
        email: data.user.email ?? undefined,
        emailConfirmed: confirmed,
        createdAt: data.user.created_at,
      },
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );

  setAuthCookies(
    res,
    data.session.access_token,
    data.session.refresh_token,
    data.session.expires_in || 3600
  );
  return res;
}
