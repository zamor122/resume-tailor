import { timingSafeEqualString } from "@/app/utils/timingSafe";

/**
 * Client IP extraction with strict edge-trust boundaries (ART-062).
 *
 * ONLY headers overwritten by our trusted edge proxy (Cloudflare / Vercel) are read:
 *   1. `cf-connecting-ip` (when optional CLOUDFLARE_ORIGIN_SECRET matches if configured)
 *   2. `x-vercel-forwarded-for` (set by Vercel's edge router)
 *   3. `x-real-ip` (set by Vercel / reverse proxy)
 *
 * Client-supplied `x-forwarded-for` and `forwarded` headers are NEVER trusted or parsed,
 * so sending `X-Forwarded-For: 203.0.113.77` (single or chained) cannot spoof IP identity
 * or reset anonymous/rate limits.
 */

type HeaderCarrier = { headers: { get(name: string): string | null } };

function normalizeSingleIp(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return null;
  // Reject comma-separated spoofed chains in single-IP headers
  if (trimmed.includes(",")) return null;
  // Basic IPv4 / IPv6 character sanity check
  if (!/^[0-9a-fA-F:.]+$/.test(trimmed)) return null;
  return trimmed;
}

export function extractIPAddress(req: HeaderCarrier): string {
  const cfSecretExpected = process.env.CLOUDFLARE_ORIGIN_SECRET?.trim();
  const cfSecretActual = req.headers.get("x-cf-origin-secret");
  const cloudflareTrusted = !cfSecretExpected || timingSafeEqualString(cfSecretActual, cfSecretExpected);

  if (cloudflareTrusted) {
    const cfIP = normalizeSingleIp(req.headers.get("cf-connecting-ip"));
    if (cfIP) return cfIP;
  }

  const vercelIP = normalizeSingleIp(req.headers.get("x-vercel-forwarded-for"));
  if (vercelIP) return vercelIP;

  const realIP = normalizeSingleIp(req.headers.get("x-real-ip"));
  if (realIP) return realIP;

  return "unknown";
}
