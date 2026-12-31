import "server-only";
import { NextRequest, NextResponse } from "next/server";

export const ACCESS_TOKEN_COOKIE = "art_access_token";
export const REFRESH_TOKEN_COOKIE = "art_refresh_token";
export const GUEST_TOKEN_COOKIE = "art_guest_token";
export const MIN_PASSWORD_LENGTH = 12;

const COMMON_WEAK_PASSWORDS = new Set([
  "123456789012",
  "1234567890123",
  "password1234",
  "password12345",
  "password123456",
  "qwerty123456",
  "letmein12345",
  "admin1234567",
  "welcome12345",
  "iloveyou1234",
  "aaaaaaaaaaaa",
  "000000000000",
]);

export function validatePasswordPolicy(password: string): { valid: boolean; error?: string } {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
    };
  }
  const lower = password.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower) || /^(.)\1+$/.test(password)) {
    return {
      valid: false,
      error: "Please choose a stronger, less common password.",
    };
  }
  return { valid: true };
}

function isSecureCookieContext(): boolean {
  return process.env.NODE_ENV === "production";
}

export function setAuthCookies(
  res: NextResponse,
  accessToken: string,
  refreshToken: string,
  expiresInSeconds: number = 3600
): void {
  const secure = isSecureCookieContext();
  res.cookies.set(ACCESS_TOKEN_COOKIE, accessToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: Math.max(300, expiresInSeconds),
  });
  res.cookies.set(REFRESH_TOKEN_COOKIE, refreshToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30, // 30 days
  });
}

export function clearAuthCookies(res: NextResponse): void {
  const secure = isSecureCookieContext();
  res.cookies.set(ACCESS_TOKEN_COOKIE, "", {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  res.cookies.set(REFRESH_TOKEN_COOKIE, "", {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export function setGuestTokenCookie(res: NextResponse, guestToken: string): void {
  res.cookies.set(GUEST_TOKEN_COOKIE, guestToken, {
    httpOnly: true,
    secure: isSecureCookieContext(),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24, // 24h TTL matching ART-025
  });
}

export function getGuestTokenFromRequest(req: NextRequest, fallbackToken?: string | null): string | null {
  const fromCookie = req.cookies?.get?.(GUEST_TOKEN_COOKIE)?.value;
  if (fromCookie && fromCookie.trim()) return fromCookie.trim();
  const fromHeader = req.headers.get("x-guest-token");
  if (fromHeader && fromHeader.trim()) return fromHeader.trim();
  if (fallbackToken && fallbackToken.trim()) return fallbackToken.trim();
  return null;
}

export function isTurnstileConfigured(): boolean {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
  return Boolean(secret && siteKey);
}

let loggedMissingTurnstileWarning = false;
let loggedMissingTurnstileError = false;

export interface TurnstileVerification {
  ok: boolean;
  error?: string;
  bypassed?: boolean;
  /** Machine-readable failure code surfaced by auth routes. */
  code?: "CAPTCHA_NOT_CONFIGURED" | "CAPTCHA_REQUIRED" | "CAPTCHA_FAILED" | "CAPTCHA_UNAVAILABLE";
  /** HTTP status auth routes should return for this failure. */
  status?: number;
}

/**
 * When Supabase Auth CAPTCHA protection is enabled in the dashboard, Supabase
 * verifies the Turnstile token itself (closing the direct-to-Supabase signup
 * bypass, ART-035). Turnstile tokens are single-use, so the app must NOT
 * siteverify first in that mode — it only requires the token to be present
 * and forwards it to the Supabase auth call. Owner flips
 * TURNSTILE_VERIFIED_BY_SUPABASE=true in the same change window as enabling
 * dashboard CAPTCHA (see owner dashboard actions doc).
 */
export function isTurnstileVerifiedBySupabase(): boolean {
  return process.env.TURNSTILE_VERIFIED_BY_SUPABASE?.trim().toLowerCase() === "true";
}

export async function verifyTurnstileToken(
  captchaToken: string | undefined | null,
  remoteIp: string
): Promise<TurnstileVerification> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
  if (!secret || !siteKey) {
    if (process.env.NODE_ENV === "production") {
      // ART-112/035: FAIL CLOSED in production. Silently bypassing bot
      // protection because env keys are missing reopens free-audit farming;
      // a loud, clear 503 forces the config fix instead. (This intentionally
      // reverses the earlier fail-open: keys must be set before deploy —
      // see owner dashboard actions doc, order of operations.)
      if (!loggedMissingTurnstileError) {
        loggedMissingTurnstileError = true;
        console.error(
          "[authCookies] FATAL CONFIG: TURNSTILE_SECRET_KEY and/or NEXT_PUBLIC_TURNSTILE_SITE_KEY is unset in production. " +
            "Auth endpoints are failing closed (503 CAPTCHA_NOT_CONFIGURED) until both are set in the domain-owning Vercel project and redeployed."
        );
      }
      return {
        ok: false,
        code: "CAPTCHA_NOT_CONFIGURED",
        status: 503,
        error:
          "Human verification is temporarily unavailable. Please try again shortly.",
      };
    }
    // Dev/test only: keep local work functioning without keys.
    if (!loggedMissingTurnstileWarning && process.env.VITEST !== "true") {
      loggedMissingTurnstileWarning = true;
      console.warn(
        "[authCookies] Turnstile challenge bypassed in non-production because TURNSTILE_SECRET_KEY or NEXT_PUBLIC_TURNSTILE_SITE_KEY is unset."
      );
    }
    return { ok: true, bypassed: true };
  }

  if (!captchaToken || !captchaToken.trim()) {
    return {
      ok: false,
      code: "CAPTCHA_REQUIRED",
      status: 400,
      error: "Please complete the human verification challenge.",
    };
  }

  if (isTurnstileVerifiedBySupabase()) {
    // Supabase verifies (and consumes) the token; do not double-verify.
    return { ok: true };
  }

  try {
    const form = new URLSearchParams();
    form.set("secret", secret);
    form.set("response", captchaToken.trim());
    if (remoteIp && remoteIp !== "unknown") {
      form.set("remoteip", remoteIp);
    }

    const verifyRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(5000),
    });

    const data = (await verifyRes.json().catch(() => null)) as { success?: boolean } | null;
    if (!data?.success) {
      return {
        ok: false,
        code: "CAPTCHA_FAILED",
        status: 400,
        error: "Human verification failed. Please try again.",
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      code: "CAPTCHA_UNAVAILABLE",
      status: 503,
      error: "Unable to verify security check. Please retry.",
    };
  }
}
