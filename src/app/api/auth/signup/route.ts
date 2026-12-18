import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  setAuthCookies,
  validatePasswordPolicy,
  verifyTurnstileToken,
} from "@/app/lib/authCookies";
import {
  apiErrorResponse,
  enforceDistributedRateLimit,
  parseJsonBodyWithCap,
} from "@/app/utils/apiSecurity";
import { extractIPAddress } from "@/app/utils/clientIp";
import { getURL } from "@/app/utils/siteUrl";

export const runtime = "nodejs";
export const maxDuration = 20;

const SignUpSchema = z.object({
  email: z.string().email("Please enter a valid email address.").max(320),
  password: z.string().min(1, "Password is required.").max(256),
  captchaToken: z.string().max(4096).optional(),
  redirectTo: z.string().max(512).optional(),
});

const UNIFORM_SIGNUP_MESSAGE =
  "Check your email to confirm your account and continue.";

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBodyWithCap(req, SignUpSchema, { maxBytes: 16 * 1024 });
  if (!parsed.ok) return parsed.response;

  const { email, password, captchaToken, redirectTo } = parsed.data;
  const ip = extractIPAddress(req);

  const rate = await enforceDistributedRateLimit({
    req,
    endpoint: "auth-signup",
    maxPerMinute: 6,
    maxPerHour: 25,
    consumeGlobalBudget: false,
  });
  if (!rate.allowed) return rate.response;

  const captcha = await verifyTurnstileToken(captchaToken, ip);
  if (!captcha.ok) {
    return apiErrorResponse({
      code: "CAPTCHA_REQUIRED",
      message: captcha.error || "Human verification failed.",
      status: 400,
      requestId: parsed.requestId,
    });
  }

  const pwCheck = validatePasswordPolicy(password);
  if (!pwCheck.valid) {
    return apiErrorResponse({
      code: "WEAK_PASSWORD",
      message: pwCheck.error || "Password does not meet security requirements.",
      status: 400,
      fields: { password: pwCheck.error || "Weak password" },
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

  const baseUrl = getURL().replace(/\/$/, "");
  let safeRedirect = `${baseUrl}/auth/callback`;
  if (redirectTo) {
    try {
      const parsedUrl = new URL(redirectTo, baseUrl);
      if (parsedUrl.origin === new URL(baseUrl).origin) {
        safeRedirect = parsedUrl.toString();
      }
    } catch {
      // ignore invalid redirect
    }
  }

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await client.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: { emailRedirectTo: safeRedirect },
  });

  // Non-enumerating signup response (ART-026):
  // Never reveal whether the email is already registered ("User already registered").
  if (error) {
    const lower = (error.message || "").toLowerCase();
    if (lower.includes("already") || lower.includes("registered") || lower.includes("exists")) {
      return NextResponse.json(
        { ok: true, requiresConfirmation: true, message: UNIFORM_SIGNUP_MESSAGE },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }
    return apiErrorResponse({
      code: "SIGNUP_FAILED",
      message: "Unable to complete sign up right now. Please try again.",
      status: 400,
      requestId: parsed.requestId,
    });
  }

  // If Supabase returned an active session (e.g. local/test autoconfirm), reflect true state
  // so copy never contradicts requiresConfirmation (ART-087); otherwise user must verify email first (ART-035).
  const requiresConfirmation = !data.session;
  const responseMessage = requiresConfirmation
    ? UNIFORM_SIGNUP_MESSAGE
    : "Account created and signed in!";

  const res = NextResponse.json(
    {
      ok: true,
      requiresConfirmation,
      message: responseMessage,
      ...(data.session && data.user
        ? {
            authenticated: true,
            user: {
              id: data.user.id,
              email: data.user.email ?? undefined,
              emailConfirmed: Boolean(data.user.email_confirmed_at),
              createdAt: data.user.created_at,
            },
          }
        : {}),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );

  if (data.session) {
    setAuthCookies(
      res,
      data.session.access_token,
      data.session.refresh_token,
      data.session.expires_in || 3600
    );
  }

  return res;
}
