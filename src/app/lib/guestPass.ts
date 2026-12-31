import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";

/**
 * Guest-checkout pass cookie.
 *
 * Root cause of the Dec 30 paid-test failure: guest checkout's webhook
 * creates/locates a Supabase account by email and grants the pass to it, but
 * the buyer's browser stays anonymous — no auth session is ever established,
 * so every entitlement check (which keyed on the signed-in user) failed and
 * the success page spun on "SYNCING PERMISSIONS" forever (it only polled
 * when metadata carried a userId, which guest checkout never does).
 *
 * Fix: after verify-payment confirms a paid guest session and fulfils the
 * grant synchronously, it sets this signed, httpOnly cookie naming the
 * account the pass was granted to. Entitlement checks accept it alongside a
 * real auth session, but always re-verify the grant row in the database —
 * the cookie alone never grants anything, so revocation/expiry still win.
 * It is NOT an auth session: it cannot read account data, only unlock pass
 * features in this browser until the pass expires. The account itself is
 * claimable later via password reset / magic link to the checkout email.
 */
export const GUEST_PASS_COOKIE = "art_guest_pass";

export interface GuestPassPayload {
  userId: string;
  tier: string;
  /** Unix seconds. */
  expiresAt: number;
  stripeSessionId: string;
}

function signingSecret(): string | null {
  const secret =
    process.env.GUEST_PASS_SECRET?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.STRIPE_WEBHOOK_SECRET?.trim();
  return secret && secret.length >= 16 ? secret : null;
}

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function mintGuestPassToken(payload: GuestPassPayload): string | null {
  const secret = signingSecret();
  if (!secret) return null;
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

export function verifyGuestPassToken(
  token: string | null | undefined,
  nowMs: number = Date.now()
): GuestPassPayload | null {
  if (!token || typeof token !== "string") return null;
  const secret = signingSecret();
  if (!secret) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;
  const expected = sign(body, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as GuestPassPayload;
    if (
      typeof payload.userId !== "string" ||
      !payload.userId ||
      typeof payload.tier !== "string" ||
      typeof payload.expiresAt !== "number" ||
      payload.expiresAt * 1000 <= nowMs
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function getGuestPassFromRequest(req: NextRequest): GuestPassPayload | null {
  return verifyGuestPassToken(req.cookies?.get?.(GUEST_PASS_COOKIE)?.value);
}

export function setGuestPassCookie(res: NextResponse, payload: GuestPassPayload): boolean {
  const token = mintGuestPassToken(payload);
  if (!token) return false;
  const maxAge = Math.max(0, payload.expiresAt - Math.floor(Date.now() / 1000));
  res.cookies.set(GUEST_PASS_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge,
  });
  return true;
}
