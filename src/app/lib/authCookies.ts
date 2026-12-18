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

export async function verifyTurnstileToken(
  captchaToken: string | undefined | null,
  remoteIp: string
): Promise<{ ok: boolean; error?: string; bypassed?: boolean }> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
  if (!secret || !siteKey) {
    // ART-112: When Turnstile keys are not both configured in the deployment env,
    // client browsers cannot render the widget — do not hard-brick email signup/signin/reset.
    // Enforce strictly as soon as TURNSTILE_SECRET_KEY + NEXT_PUBLIC_TURNSTILE_SITE_KEY are present.
    if (!loggedMissingTurnstileWarning && process.env.VITEST !== "true") {
      loggedMissingTurnstileWarning = true;
      console.warn(
        "[authCookies] Turnstile challenge bypassed because TURNSTILE_SECRET_KEY or NEXT_PUBLIC_TURNSTILE_SITE_KEY is unset."
      );
    }
    return { ok: true, bypassed: true };
  }

  if (!captchaToken || !captchaToken.trim()) {
    return { ok: false, error: "Please complete the human verification challenge." };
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
      return { ok: false, error: "Human verification failed. Please try again." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Unable to verify security check. Please retry." };
  }
}
