import { timingSafeEqualString } from "@/app/utils/timingSafe";

/**
 * Client IP extraction with strict edge-trust boundaries (ART-062).
 *
 * ONLY headers overwritten by our trusted edge proxy (Cloudflare / Vercel) are read:
 *   1. `cf-connecting-ip` — ONLY when CLOUDFLARE_ORIGIN_SECRET is configured
 *      AND the request carries a matching `x-cf-origin-secret` header (set by
 *      a Cloudflare Transform Rule). Without that proof the header is
 *      client-spoofable whenever the origin is reachable directly, so it is
 *      ignored entirely (ART-062/035).
 *   2. `x-vercel-forwarded-for` (set by Vercel's edge router; clients cannot
 *      spoof it on Vercel)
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
  if (!req || !req.headers || typeof req.headers.get !== "function") {
    return "unknown";
  }
  const cfSecretExpected = process.env.CLOUDFLARE_ORIGIN_SECRET?.trim();
  const cfSecretActual = req.headers.get("x-cf-origin-secret");
  const cloudflareTrusted = Boolean(
    cfSecretExpected && timingSafeEqualString(cfSecretActual, cfSecretExpected)
  );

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

/**
 * Expand a canonical/compressed IPv6 address into 8 lowercase 4-hex-digit groups,
 * returning its canonical /48 network prefix (`xxxx:yyyy:zzzz::/48`).
 * Prevents connection-level IPv6 host rotation within the same /48 egress allocation
 * from bypassing distributed rate limits or anonymous free-tier caps (ART-034 / ART-062).
 */
export function normalizeIpForQuota(ip: string): string {
  if (!ip || ip === "unknown") return "unknown";
  const clean = ip.trim().toLowerCase();
  if (!clean.includes(":")) {
    return clean; // IPv4 exact address
  }

  // Handle IPv4-mapped IPv6 (e.g., ::ffff:192.0.2.1)
  if (clean.startsWith("::ffff:") && clean.slice(7).includes(".")) {
    return clean.slice(7);
  }

  // Expand compressed IPv6 "::" to 8 hextets
  const parts = clean.split("::");
  if (parts.length > 2) return clean;
  const left = parts[0] ? parts[0].split(":").filter(Boolean) : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(":").filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (parts.length === 2 && missing < 0) return clean;
  const expanded =
    parts.length === 2
      ? [...left, ...Array(missing).fill("0"), ...right]
      : left;
  if (expanded.length < 3) return clean;

  const prefix = expanded
    .slice(0, 3)
    .map((h) => h.padStart(4, "0"))
    .join(":");
  return `${prefix}::/48`;
}

export function extractRateLimitActorIp(req: HeaderCarrier): string {
  return normalizeIpForQuota(extractIPAddress(req));
}
