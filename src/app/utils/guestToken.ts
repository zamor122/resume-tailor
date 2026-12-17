import { createHash, randomBytes } from "node:crypto";
import { timingSafeEqualString } from "@/app/utils/timingSafe";

export const GUEST_RUN_TTL_HOURS = 24;
export const GUEST_RUN_TTL_MS = GUEST_RUN_TTL_HOURS * 60 * 60 * 1000;

/**
 * Generate a 256-bit cryptographic unguessable guest run token (ART-001 / ART-033).
 */
export function generateGuestToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Reject enumerable legacy timestamp session IDs such as `session-1760000000000-abc`.
 */
export function isLegacyTimestampSessionId(value: string | null | undefined): boolean {
  if (!value || typeof value !== "string") return true;
  const trimmed = value.trim();
  if (trimmed.length < 24) return true;
  if (/^session-\d{10,}/i.test(trimmed)) return true;
  return false;
}

/**
 * Validate format for high-entropy guest tokens.
 */
export function isValidGuestToken(token: string | null | undefined): token is string {
  if (!token || typeof token !== "string") return false;
  if (isLegacyTimestampSessionId(token)) return false;
  return /^[A-Za-z0-9_-]{24,128}$/.test(token.trim());
}

/**
 * One-way SHA-256 hash stored server-side so raw guest tokens are never persisted at rest.
 */
export function hashGuestToken(token: string): string {
  return createHash("sha256").update(token.trim(), "utf8").digest("hex");
}

/**
 * Constant-time check comparing a presented guest token against a stored SHA-256 hex digest.
 */
export function verifyGuestTokenHash(
  presentedToken: string | null | undefined,
  storedHash: string | null | undefined
): boolean {
  if (!isValidGuestToken(presentedToken) || !storedHash) return false;
  const candidateHash = hashGuestToken(presentedToken);
  return timingSafeEqualString(candidateHash, storedHash);
}

/**
 * Check whether an unclaimed guest run is still within its 24h TTL window (ART-025).
 */
export function isGuestRunExpired(params: {
  userId: string | null | undefined;
  guestExpiresAt?: string | null;
  createdAt?: string | null;
  nowMs?: number;
}): boolean {
  if (params.userId) return false; // claimed runs do not auto-expire
  const now = params.nowMs ?? Date.now();
  if (params.guestExpiresAt) {
    const exp = Date.parse(params.guestExpiresAt);
    if (!Number.isNaN(exp)) return exp <= now;
  }
  if (params.createdAt) {
    const created = Date.parse(params.createdAt);
    if (!Number.isNaN(created)) return created + GUEST_RUN_TTL_MS <= now;
  }
  return false;
}
