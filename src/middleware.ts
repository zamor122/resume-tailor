import { NextRequest, NextResponse } from "next/server";
import { extractRateLimitActorIp } from "@/app/utils/clientIp";
import { applyCorsHeaders } from "@/app/utils/cors";
import cspHashesJson from "@/generated/csp-hashes.json";

const STATIC_CSP_HASHES = cspHashesJson as Record<string, string[]>;

/**
 * Central abuse backstop for the API surface.
 *
 * ~30 routes (the free tools, the MCP helpers, and the agent/LLM routes) execute an LLM
 * but had NO auth and NO rate limit, so anyone could loop them and burn the shared
 * free-tier quota — taking paying customers down with it. Editing 30 handlers would miss
 * the next one someone adds, so the limit is enforced once, here, for the whole surface.
 *
 * Thresholds are deliberately generous: they stop a LOOP (thousands of requests a minute),
 * not legitimate use. The free-tool pipeline legitimately fires ~6 requests for one user
 * action, so a tight per-minute cap would break the product.
 *
 * Payments and cron are exempt: /api/stripe/webhook must never be throttled (Stripe retries,
 * and it is signature-verified) and /api/cron/* is secret-gated.
 *
 * KNOWN LIMITATION (stated, not hidden): this counter is in-process, so on serverless it is
 * per-instance and resets on cold start. It bounds ordinary abuse; it does NOT give a global
 * budget. A guaranteed global cap needs a shared store (Supabase/Redis) — that, and the
 * free-tier provider quota itself, is what actually sets the ceiling on traffic.
 */
// Only Stripe's signature-verified webhook and secret-gated cron/admin endpoints are exempt.
// Interactive Stripe endpoints (/api/stripe/verify-payment, create-checkout, create-portal-session)
// MUST remain rate-limited to prevent session-ID enumeration and Stripe API quota abuse.
const EXEMPT_PREFIXES = ["/api/stripe/webhook", "/api/cron/", "/api/admin/"];

// Unauthenticated LLM / scraping / AI-detection routes receive a tighter per-IP budget
// so a single IP cannot rapidly exhaust shared free-tier LLM quotas.
const TIGHT_LLM_PREFIXES = [
  "/api/tools/",
  "/api/mcp-tools/",
  "/api/futureproof/",
  "/api/fetch-job-url",
  "/api/ai-detection",
  "/api/elicitation/",
  "/api/research-company",
  "/api/tailor/job/title",
];

// Paths that should NOT be rewritten when visiting futureproof.airesumetailor.com
const SUBDOMAIN_PASSTHROUGH_PREFIXES = [
  "/api/",
  "/_next/",
  "/auth",
  "/pricing",
  "/success",
  "/privacy",
  "/terms",
  "/profile",
  "/futureproof",
];

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const MAX_PER_MINUTE = 120;
const MAX_PER_DAY = 2000;
const TIGHT_MAX_PER_MINUTE = 20;
const TIGHT_MAX_PER_DAY = 200;

const hits = new Map<string, number[]>();

function tooMany(bucketKey: string, maxPerMinute: number, maxPerDay: number): number | null {
  const now = Date.now();
  const recent = (hits.get(bucketKey) ?? []).filter((t) => t > now - DAY_MS);

  const lastMinute = recent.filter((t) => t > now - MINUTE_MS).length;
  if (lastMinute >= maxPerMinute) return 60;
  if (recent.length >= maxPerDay) return 3600;

  recent.push(now);
  hits.set(bucketKey, recent);
  if (hits.size > 10_000) hits.clear(); // crude bound on memory
  return null;
}

const DESIGN_INIT_SCRIPT_HASH = "'sha256-eef+WihCrdQVyv51AC0jJvH4nqt+3zJ60459wLB30TU='";
const NOINDEX_PREFIXES = ["/profile", "/resume", "/auth", "/success", "/tools/embed"];

function generateCspNonce(): string {
  try {
    return btoa(crypto.randomUUID()).replace(/=+$/, "");
  } catch {
    return btoa(`${Date.now()}-${Math.random()}`).replace(/=+$/, "");
  }
}

export function buildContentSecurityPolicy(
  nonce: string,
  staticHashes: string[] = [],
  // ART-157: only the embed surface (/tools/embed/*) may be framed by
  // third-party blogs/coaches; every other route stays frame-ancestors 'none'.
  frameAncestors: string = "'none'"
): string {
  const scriptTokenDirective =
    staticHashes.length > 0
      ? staticHashes.join(" ")
      : `'nonce-${nonce}' ${DESIGN_INIT_SCRIPT_HASH}`;
  return [
    "default-src 'self'",
    // 'wasm-unsafe-eval' + connect-src data: are required by @react-pdf/renderer's
    // yoga-layout WASM (inlined as a data: URL) — without them PDF export dies
    // in-browser with a CSP CompileError (Dec 30 live failure). This is NOT
    // 'unsafe-eval': it permits WebAssembly compilation only, not JS eval.
    // PostHog (evidence stack): posthog-js is bundled by npm, but its lazy
    // chunks/config live on us-assets.i.posthog.com (script-src) and events
    // are POSTed to us.i.posthog.com (connect-src). Both are inert until
    // NEXT_PUBLIC_POSTHOG_KEY is set — CSP allowance alone enables nothing.
    `script-src 'self' 'wasm-unsafe-eval' ${scriptTokenDirective} https://js.stripe.com https://challenges.cloudflare.com https://static.cloudflareinsights.com https://cloud.umami.is https://analytics.umami.is https://us-assets.i.posthog.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://*.supabase.co https://*.stripe.com",
    "connect-src 'self' data: blob: https://*.supabase.co wss://*.supabase.co https://api.stripe.com https://challenges.cloudflare.com https://cloudflareinsights.com https://cloud.umami.is https://gateway.umami.is https://api-gateway.umami.is https://us.i.posthog.com https://us-assets.i.posthog.com",
    "frame-src https://js.stripe.com https://hooks.stripe.com https://challenges.cloudflare.com https://www.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://checkout.stripe.com",
    `frame-ancestors ${frameAncestors}`,
    "report-uri /api/csp-report",
  ].join("; ");
}

function resolveStaticHashesForPath(pathname: string): string[] {
  const normalized = pathname !== "/" ? pathname.replace(/\/+$/, "") : "/";
  return STATIC_CSP_HASHES[normalized] || [];
}

function finalizeResponse(
  req: NextRequest,
  res: NextResponse,
  csp: string,
  pathname: string
): NextResponse {
  res.headers.set("Content-Security-Policy", csp);
  if (pathname.startsWith("/tools/embed/")) {
    // ART-157 embed surface: CSP frame-ancestors https: governs framing;
    // drop X-Frame-Options so legacy browsers don't veto the embed.
    res.headers.delete("X-Frame-Options");
  }
  const isNoIndex = NOINDEX_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  if (isNoIndex) {
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    res.headers.set("Cache-Control", "private, no-cache, no-store, max-age=0, must-revalidate");
  } else if (pathname.startsWith("/api/")) {
    applyCorsHeaders(req, res, { allowCredentials: true });
  } else if (req.method === "GET") {
    const hasAuthCookie =
      Boolean(req.cookies.get("art_access_token")?.value) ||
      Boolean(req.cookies.get("art_refresh_token")?.value) ||
      Boolean(req.cookies.get("art_guest")?.value);
    if (!hasAuthCookie) {
      // Allow upstream CDN/Cloudflare edge caching of anonymous public HTML+CSP together (ART-058 / ART-093)
      res.headers.set(
        "Cache-Control",
        "public, max-age=0, s-maxage=300, stale-while-revalidate=3600"
      );
    } else {
      res.headers.set("Cache-Control", "private, no-cache, no-store, max-age=0, must-revalidate");
    }
  }
  return res;
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const nonce = generateCspNonce();
  const staticHashes = resolveStaticHashesForPath(pathname);
  const isEmbedSurface = pathname.startsWith("/tools/embed/");
  const csp = buildContentSecurityPolicy(
    nonce,
    staticHashes,
    isEmbedSurface ? "https:" : "'none'"
  );

  if (pathname.startsWith("/api/") && req.method === "OPTIONS") {
    const preflight = new NextResponse(null, { status: 204 });
    return finalizeResponse(req, preflight, csp, pathname);
  }

  return finalizeResponse(req, handleMiddlewareCore(req, csp, nonce), csp, pathname);
}

function handleMiddlewareCore(req: NextRequest, csp: string, nonce: string): NextResponse {
  const { pathname } = req.nextUrl;
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);

  // Subdomain routing: futureproof.airesumetailor.com (or futureproof.localhost) -> /futureproof
  const host = (req.headers.get("host") || req.nextUrl.hostname || "").toLowerCase();
  const isFutureproofSubdomain = host.startsWith("futureproof.");
  if (
    isFutureproofSubdomain &&
    !SUBDOMAIN_PASSTHROUGH_PREFIXES.some((p) => pathname.startsWith(p)) &&
    !/\.[a-z0-9]+$/i.test(pathname)
  ) {
    const rewriteUrl = req.nextUrl.clone();
    rewriteUrl.pathname = "/futureproof";
    return NextResponse.rewrite(rewriteUrl, { request: { headers: requestHeaders } });
  }

  // Only rate-limit API routes
  if (!pathname.startsWith("/api/")) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  if (EXEMPT_PREFIXES.some((p) => pathname.startsWith(p))) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  const ip = extractRateLimitActorIp(req);
  const isTightLlmRoute = TIGHT_LLM_PREFIXES.some((p) => pathname.startsWith(p));
  const retryAfter = isTightLlmRoute
    ? tooMany(`llm:${ip}`, TIGHT_MAX_PER_MINUTE, TIGHT_MAX_PER_DAY)
    : tooMany(`api:${ip}`, MAX_PER_MINUTE, MAX_PER_DAY);

  if (retryAfter !== null) {
    return NextResponse.json(
      { error: "Too many requests. Please slow down and try again shortly." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }

  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ["/api/:path*", "/((?!_next/static|_next/image|favicon.ico).*)"],
};
