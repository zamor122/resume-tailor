import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { setAuthCookies } from "@/app/lib/authCookies";
import { apiErrorResponse, parseJsonBodyWithCap } from "@/app/utils/apiSecurity";

export const runtime = "nodejs";
export const maxDuration = 20;

const ExchangeSchema = z.object({
  code: z.string().max(1024).optional(),
  accessToken: z.string().max(4096).optional(),
  refreshToken: z.string().max(4096).optional(),
});

/**
 * Exchanges an OAuth / email-confirmation code or callback tokens for HttpOnly cookies
 * so session tokens never remain in browser localStorage (ART-024).
 */
export async function POST(req: NextRequest) {
  const parsed = await parseJsonBodyWithCap(req, ExchangeSchema, { maxBytes: 16 * 1024 });
  if (!parsed.ok) return parsed.response;

  const { code, accessToken, refreshToken } = parsed.data;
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

  if (code) {
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error || !data.session || !data.user) {
      return apiErrorResponse({
        code: "EXCHANGE_FAILED",
        message: "Verification link expired or invalid. Please sign in again.",
        status: 400,
        requestId: parsed.requestId,
      });
    }
    const res = NextResponse.json({
      authenticated: true,
      user: {
        id: data.user.id,
        email: data.user.email ?? undefined,
        emailConfirmed: true,
      },
    });
    setAuthCookies(
      res,
      data.session.access_token,
      data.session.refresh_token,
      data.session.expires_in || 3600
    );
    return res;
  }

  if (accessToken && refreshToken) {
    const { data, error } = await client.auth.getUser(accessToken);
    if (error || !data.user) {
      return apiErrorResponse({
        code: "INVALID_TOKEN",
        message: "Invalid verification token.",
        status: 401,
        requestId: parsed.requestId,
      });
    }
    const res = NextResponse.json({
      authenticated: true,
      user: {
        id: data.user.id,
        email: data.user.email ?? undefined,
        emailConfirmed: true,
      },
    });
    setAuthCookies(res, accessToken, refreshToken, 3600);
    return res;
  }

  return apiErrorResponse({
    code: "MISSING_CODE",
    message: "Missing verification code.",
    status: 400,
    requestId: parsed.requestId,
  });
}
