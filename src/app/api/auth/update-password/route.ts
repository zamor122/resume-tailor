import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  ACCESS_TOKEN_COOKIE,
  setAuthCookies,
  validatePasswordPolicy,
} from "@/app/lib/authCookies";
import {
  apiErrorResponse,
  isTrustedSameOriginMutation,
  parseJsonBodyWithCap,
} from "@/app/utils/apiSecurity";

export const runtime = "nodejs";
export const maxDuration = 20;

const UpdatePasswordSchema = z.object({
  password: z.string().min(1, "Password is required.").max(256),
  accessToken: z.string().max(4096).optional(),
  refreshToken: z.string().max(4096).optional(),
});

/**
 * Updates the user's password using either the active HttpOnly session cookie
 * or a one-time recovery token from the email reset hash fragment.
 */
export async function POST(req: NextRequest) {
  if (!isTrustedSameOriginMutation(req)) {
    return apiErrorResponse({
      code: "CSRF_FORBIDDEN",
      message: "Cross-origin state-changing request rejected.",
      status: 403,
    });
  }

  const parsed = await parseJsonBodyWithCap(req, UpdatePasswordSchema, { maxBytes: 16 * 1024 });
  if (!parsed.ok) return parsed.response;

  const { password, accessToken: recoveryAccessToken, refreshToken: recoveryRefreshToken } =
    parsed.data;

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

  const token = recoveryAccessToken?.trim() || req.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  if (!token) {
    return apiErrorResponse({
      code: "UNAUTHORIZED",
      message: "Your reset session has expired. Please request a new password reset link.",
      status: 401,
      requestId: parsed.requestId,
    });
  }

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (recoveryAccessToken && recoveryRefreshToken) {
    const { error: setErr } = await client.auth.setSession({
      access_token: recoveryAccessToken,
      refresh_token: recoveryRefreshToken,
    });
    if (setErr) {
      return apiErrorResponse({
        code: "INVALID_RECOVERY_TOKEN",
        message: "Your reset link has expired. Please request a new password reset link.",
        status: 401,
        requestId: parsed.requestId,
      });
    }
  }

  const { data: userCheck, error: userErr } = await client.auth.getUser(token);
  if (userErr || !userCheck?.user) {
    return apiErrorResponse({
      code: "UNAUTHORIZED",
      message: "Your reset session has expired. Please request a new password reset link.",
      status: 401,
      requestId: parsed.requestId,
    });
  }

  // Update via admin API when needed or authed client session
  const serviceKey = process.env.SUPABASE_SECRET_KEY?.trim();
  if (serviceKey && !serviceKey.includes("placeholder")) {
    const adminClient = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: updateErr } = await adminClient.auth.admin.updateUserById(userCheck.user.id, {
      password,
    });
    if (updateErr) {
      return apiErrorResponse({
        code: "PASSWORD_UPDATE_FAILED",
        message: updateErr.message || "Could not update password.",
        status: 400,
        requestId: parsed.requestId,
      });
    }
  } else {
    const { error: updateErr } = await client.auth.updateUser({ password });
    if (updateErr) {
      return apiErrorResponse({
        code: "PASSWORD_UPDATE_FAILED",
        message: updateErr.message || "Could not update password.",
        status: 400,
        requestId: parsed.requestId,
      });
    }
  }

  const res = NextResponse.json({ ok: true });
  if (recoveryAccessToken && recoveryRefreshToken) {
    setAuthCookies(res, recoveryAccessToken, recoveryRefreshToken, 3600);
  }
  return res;
}
