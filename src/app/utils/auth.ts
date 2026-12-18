/**
 * Server-side auth utilities for API routes.
 * Verifies Supabase JWT from HttpOnly cookie, Authorization header, or body.accessToken.
 */

import "server-only";
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { ACCESS_TOKEN_COOKIE } from "@/app/lib/authCookies";
import { isTrustedSameOriginMutation } from "@/app/utils/apiSecurity";
import { supabaseAdmin } from "@/app/lib/supabase/server";

/**
 * Extract Bearer token from request.
 * Checks Authorization header first, then HttpOnly cookie (ART-024), then body.accessToken.
 */
export function extractAuthToken(req: NextRequest, body?: { accessToken?: string }): string | null {
  const header = req.headers.get("authorization");
  if (header?.startsWith("Bearer ")) {
    return header.slice(7).trim() || null;
  }
  const cookieToken = req.cookies?.get?.(ACCESS_TOKEN_COOKIE)?.value;
  if (cookieToken && cookieToken.trim()) {
    return cookieToken.trim();
  }
  if (body?.accessToken && typeof body.accessToken === "string") {
    return body.accessToken.trim() || null;
  }
  return null;
}

/**
 * Determine whether the request authenticated via cookie (requiring CSRF origin check on mutations).
 */
export function isCookieAuthenticatedMutation(req: NextRequest): boolean {
  const method = (req.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  const header = req.headers.get("authorization");
  if (header?.startsWith("Bearer ")) return false;
  return Boolean(req.cookies?.get?.(ACCESS_TOKEN_COOKIE)?.value);
}

/**
 * Get authenticated user from Supabase JWT.
 * Returns null if token is missing, invalid, or expired.
 */
export async function getAuthenticatedUser(
  token: string
): Promise<{ id: string; email?: string } | null> {
  const detailed = await getAuthenticatedUserDetailed(token);
  if (!detailed) return null;
  return { id: detailed.id, email: detailed.email };
}

export async function getAuthenticatedUserDetailed(
  token: string
): Promise<{ id: string; email?: string; emailConfirmed?: boolean; createdAt?: string } | null> {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "").trim();
  if (!rawUrl || !supabaseAnonKey || (!rawUrl.startsWith("http://") && !rawUrl.startsWith("https://"))) {
    return null;
  }

  try {
    // Reject tokens explicitly revoked via /api/auth/signout (ART-114)
    if (!rawUrl.includes("placeholder") && !rawUrl.includes("test.supabase.co")) {
      try {
        const digestBuf = await globalThis.crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(token)
        );
        const tokenHash = Array.from(new Uint8Array(digestBuf))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        const { data: revoked } = await supabaseAdmin.rpc("is_auth_token_revoked", {
          p_token_hash: tokenHash,
        });
        if (revoked === true) return null;
      } catch {
        // Non-fatal if revocation RPC unavailable
      }
    }

    const supabase = createClient(rawUrl, supabaseAnonKey);
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser(token);
    if (error || !user) return null;
    const confirmed = Boolean(user.email_confirmed_at || (user as { confirmed_at?: string }).confirmed_at);
    return {
      id: user.id,
      email: user.email ?? undefined,
      emailConfirmed: confirmed,
      createdAt: user.created_at,
    };
  } catch {
    return null;
  }
}

/**
 * Get authenticated user ID from Supabase JWT.
 * Returns null if token is missing, invalid, or expired.
 */
export async function getAuthenticatedUserId(token: string): Promise<string | null> {
  const user = await getAuthenticatedUserDetailed(token);
  return user?.id ?? null;
}

/**
 * Require authentication for a request.
 * Returns userId if valid, or an error Response (401/403) if not.
 */
export async function requireAuth(
  req: NextRequest,
  body?: { accessToken?: string }
): Promise<{ userId: string } | { error: Response }> {
  if (isCookieAuthenticatedMutation(req) && !isTrustedSameOriginMutation(req)) {
    return {
      error: Response.json(
        { error: "Cross-origin request rejected." },
        { status: 403 }
      ),
    };
  }

  const token = extractAuthToken(req, body);
  if (!token) {
    return {
      error: Response.json(
        { error: "Authentication required. Please sign in." },
        { status: 401 }
      ),
    };
  }

  const user = await getAuthenticatedUserDetailed(token);
  if (!user) {
    return {
      error: Response.json(
        { error: "Invalid or expired session. Please sign in again." },
        { status: 401 }
      ),
    };
  }

  return { userId: user.id };
}

/**
 * Require authentication and return user with email.
 * Use when the route needs the authenticated user's email (e.g. Stripe portal).
 */
export async function requireAuthWithEmail(
  req: NextRequest,
  body?: { accessToken?: string }
): Promise<{ userId: string; email?: string; emailConfirmed?: boolean } | { error: Response }> {
  if (isCookieAuthenticatedMutation(req) && !isTrustedSameOriginMutation(req)) {
    return {
      error: Response.json(
        { error: "Cross-origin request rejected." },
        { status: 403 }
      ),
    };
  }

  const token = extractAuthToken(req, body);
  if (!token) {
    return {
      error: Response.json(
        { error: "Authentication required. Please sign in." },
        { status: 401 }
      ),
    };
  }

  const user = await getAuthenticatedUserDetailed(token);
  if (!user) {
    return {
      error: Response.json(
        { error: "Invalid or expired session. Please sign in again." },
        { status: 401 }
      ),
    };
  }

  return { userId: user.id, email: user.email, emailConfirmed: user.emailConfirmed };
}

/**
 * Verify that the authenticated user matches the claimed userId.
 * Use when the client sends userId and we must ensure it's not spoofed.
 */
export function verifyUserIdMatch(
  authenticatedUserId: string,
  claimedUserId: string
): { ok: true } | { error: Response } {
  if (authenticatedUserId !== claimedUserId) {
    return {
      error: Response.json(
        { error: "User ID does not match authenticated session." },
        { status: 403 }
      ),
    };
  }
  return { ok: true };
}
