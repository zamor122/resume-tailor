/**
 * ART-035 / ART-034 / ART-062 / ART-112 / ART-026 farming-gate tests (PR-1).
 * Turnstile fail-closed in production, cf-connecting-ip trust boundary,
 * confirm-email audit gate, and auth/audit throttling — all with synthetic
 * data and mocked live services.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// ---------------------------------------------------------------- mocks ---
const mockSignUp = vi.fn();
const mockSignIn = vi.fn();
const mockReset = vi.fn();
vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({
    auth: {
      signUp: mockSignUp,
      signInWithPassword: mockSignIn,
      resetPasswordForEmail: mockReset,
    },
  })),
}));

vi.mock("@/app/lib/supabase/server", () => ({
  supabaseAdmin: {
    rpc: vi.fn().mockResolvedValue({ data: [{ allowed: true }], error: null }),
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    from: vi.fn(() => {
      const builder: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "gt", "order", "insert", "update", "upsert"]) {
        builder[m] = vi.fn(() => builder);
      }
      builder.single = vi.fn().mockResolvedValue({ data: { id: "res-1" }, error: null });
      builder.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
      builder.limit = vi.fn().mockResolvedValue({ data: [], error: null });
      builder.then = (resolve: (v: unknown) => void) =>
        resolve({ data: [], error: null, count: 0 });
      return builder;
    }),
  },
}));

const mockDetailedUser = vi.fn();
vi.mock("@/app/utils/auth", () => ({
  requireAuth: vi.fn().mockResolvedValue({ userId: "user-123", emailConfirmed: false }),
  verifyUserIdMatch: vi.fn().mockReturnValue({ ok: true }),
  extractAuthToken: vi.fn((req: NextRequest) =>
    req.headers.get("authorization") ? "mock-token" : null
  ),
  getAuthenticatedUser: vi.fn(async () => ({ id: "user-123" })),
  getAuthenticatedUserDetailed: (...a: unknown[]) => mockDetailedUser(...a),
}));
vi.mock("@/app/agent/graph", () => ({
  buildResumeAgentGraph: () => ({ stream: vi.fn() }),
}));
vi.mock("@/app/utils/model-helper", () => ({
  getModelFromSession: vi.fn().mockResolvedValue({ modelKey: "test-model" }),
}));
vi.mock("@/app/utils/apiRateLimiter", () => ({
  checkApiRateLimit: vi.fn().mockResolvedValue({ allowed: true }),
  trackRateLimitHit: vi.fn().mockResolvedValue(undefined),
  estimateTokens: vi.fn().mockReturnValue(100),
  hashIPAddress: vi.fn(async (ip: string) => `hash_${ip}`),
  extractIPAddress: vi.fn().mockReturnValue("203.0.113.9"),
}));
vi.mock("@/app/utils/umamiServer", () => ({
  trackEventServer: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/app/services/observability/langfuse", () => ({
  startLangfuseTrace: vi.fn().mockReturnValue(null),
  endLangfuseTrace: vi.fn(),
  setCurrentLangfuseTrace: vi.fn(),
  flushLangfuse: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/app/services/reproducibilityCache", () => ({
  MODEL_VERSION: "test-model-v1",
  computeTailorInputHash: vi.fn().mockReturnValue("input-hash-1"),
  getCachedTailorWinner: vi.fn().mockResolvedValue(null),
  saveCachedTailorWinner: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/app/utils/accessManagerServer", () => ({
  getAccessInfoServer: vi.fn().mockResolvedValue({ hasAccess: false, isExpired: true }),
  getFreeResumeIdsServer: vi.fn().mockResolvedValue([]),
  isWithinFreeResumeLimitServer: vi.fn().mockResolvedValue(false),
}));
const mockAnonAllowed = vi.fn();
vi.mock("@/app/utils/anonymousTailorAllowance", () => ({
  checkAnonymousTailorAllowed: (...a: unknown[]) => mockAnonAllowed(...a),
  recordAnonymousTailorUsage: vi.fn().mockResolvedValue(undefined),
  recordExhaustedAccountSubnetLock: vi.fn().mockResolvedValue(undefined),
}));

import { verifyTurnstileToken } from "@/app/lib/authCookies";
import { extractIPAddress, extractRateLimitActorIp } from "@/app/utils/clientIp";
import { enforceDistributedRateLimit } from "@/app/utils/apiSecurity";
import { POST as signupPOST } from "@/app/api/auth/signup/route";
import { POST as signinPOST } from "@/app/api/auth/signin/route";
import { POST as resetPOST } from "@/app/api/auth/reset-password/route";
import { POST as streamPOST } from "@/app/api/humanize/stream/route";

const ENV_KEYS = [
  "NODE_ENV",
  "TURNSTILE_SECRET_KEY",
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
  "TURNSTILE_VERIFIED_BY_SUPABASE",
  "CLOUDFLARE_ORIGIN_SECRET",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
] as const;
const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  delete process.env.TURNSTILE_SECRET_KEY;
  delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  delete process.env.TURNSTILE_VERIFIED_BY_SUPABASE;
  delete process.env.CLOUDFLARE_ORIGIN_SECRET;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.SUPABASE_SECRET_KEY;
  process.env.NODE_ENV = "test";
  mockSignUp.mockResolvedValue({
    data: { user: { id: "u1", email_confirmed_at: null }, session: null },
    error: null,
  });
  mockSignIn.mockResolvedValue({
    data: {
      user: { id: "u1", email: "a@example.com", email_confirmed_at: "2026-01-01", created_at: "2026-01-01" },
      session: { access_token: "at", refresh_token: "rt", expires_in: 3600 },
    },
    error: null,
  });
  mockReset.mockResolvedValue({ data: {}, error: null });
  mockDetailedUser.mockResolvedValue({
    id: "user-123",
    email: "free@example.com",
    emailConfirmed: false,
  });
  mockAnonAllowed.mockResolvedValue({ allowed: true, hashedIP: "hash_x" });
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  vi.unstubAllGlobals();
});

const reqWith = (headers: Record<string, string>) => ({
  headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
});

describe("ART-112/026/035: Turnstile fail-closed in production, open only in dev/test", () => {
  it("production + keys unset → fails closed with clear code/status and loud log", async () => {
    process.env.NODE_ENV = "production";
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await verifyTurnstileToken(undefined, "203.0.113.1");
    expect(res.ok).toBe(false);
    expect(res.code).toBe("CAPTCHA_NOT_CONFIGURED");
    expect(res.status).toBe(503);
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it("production + only one key set → still fails closed", async () => {
    process.env.NODE_ENV = "production";
    process.env.TURNSTILE_SECRET_KEY = "secret-only";
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await verifyTurnstileToken("some-token", "203.0.113.1");
    expect(res.ok).toBe(false);
    expect(res.code).toBe("CAPTCHA_NOT_CONFIGURED");
    errSpy.mockRestore();
  });

  it("dev/test + keys unset → bypassed so local work keeps functioning", async () => {
    process.env.NODE_ENV = "development";
    const res = await verifyTurnstileToken(undefined, "203.0.113.1");
    expect(res.ok).toBe(true);
    expect(res.bypassed).toBe(true);
  });

  it("configured + missing token → CAPTCHA_REQUIRED (distinct from not-configured)", async () => {
    process.env.TURNSTILE_SECRET_KEY = "secret";
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "sitekey";
    const res = await verifyTurnstileToken(undefined, "203.0.113.1");
    expect(res.ok).toBe(false);
    expect(res.code).toBe("CAPTCHA_REQUIRED");
    expect(res.status).toBe(400);
  });

  it("configured + invalid token → siteverify failure rejects", async () => {
    process.env.TURNSTILE_SECRET_KEY = "secret";
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "sitekey";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ json: async () => ({ success: false }) })
    );
    const res = await verifyTurnstileToken("bad-token", "203.0.113.1");
    expect(res.ok).toBe(false);
  });

  it("auth routes surface 503 CAPTCHA_NOT_CONFIGURED in production without keys (no silent bypass)", async () => {
    process.env.NODE_ENV = "production";
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await signinPOST(
      new NextRequest("http://localhost:3000/api/auth/signin", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-vercel-forwarded-for": "203.0.113.41",
        },
        body: JSON.stringify({ email: "a@example.com", password: "correct horse battery" }),
      })
    );
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.errorDetail.code).toBe("CAPTCHA_NOT_CONFIGURED");
    expect(mockSignIn).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it("TURNSTILE_VERIFIED_BY_SUPABASE: token required but not double-verified; forwarded to Supabase auth calls", async () => {
    process.env.NODE_ENV = "production";
    process.env.TURNSTILE_SECRET_KEY = "secret";
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "sitekey";
    process.env.TURNSTILE_VERIFIED_BY_SUPABASE = "true";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "publishable";
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const missing = await verifyTurnstileToken(undefined, "203.0.113.1");
    expect(missing.ok).toBe(false);
    const present = await verifyTurnstileToken("tok-123", "203.0.113.1");
    expect(present.ok).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();

    const signupRes = await signupPOST(
      new NextRequest("http://localhost:3000/api/auth/signup", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-vercel-forwarded-for": "203.0.113.42",
        },
        body: JSON.stringify({
          email: "new@example.com",
          password: "correct horse battery staple",
          captchaToken: "tok-123",
        }),
      })
    );
    expect(signupRes.status).toBe(200);
    expect(mockSignUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({ captchaToken: "tok-123" }),
      })
    );

    const signinRes = await signinPOST(
      new NextRequest("http://localhost:3000/api/auth/signin", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-vercel-forwarded-for": "203.0.113.43",
        },
        body: JSON.stringify({
          email: "a@example.com",
          password: "correct horse battery",
          captchaToken: "tok-456",
        }),
      })
    );
    expect(signinRes.status).toBe(200);
    expect(mockSignIn).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({ captchaToken: "tok-456" }),
      })
    );

    const resetRes = await resetPOST(
      new NextRequest("http://localhost:3000/api/auth/reset-password", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-vercel-forwarded-for": "203.0.113.44",
        },
        body: JSON.stringify({ email: "a@example.com", captchaToken: "tok-789" }),
      })
    );
    expect(resetRes.status).toBe(200);
    expect(mockReset).toHaveBeenCalledWith(
      "a@example.com",
      expect.objectContaining({ captchaToken: "tok-789" })
    );
  });
});

describe("ART-062/035: cf-connecting-ip trusted only behind the origin secret", () => {
  it("no secret configured → cf-connecting-ip ignored, platform header wins (spoof-proof)", () => {
    expect(
      extractIPAddress(
        reqWith({
          "cf-connecting-ip": "198.51.100.99",
          "x-vercel-forwarded-for": "203.0.113.7",
          "x-forwarded-for": "192.0.2.1",
        })
      )
    ).toBe("203.0.113.7");
    expect(
      extractIPAddress(reqWith({ "cf-connecting-ip": "198.51.100.99" }))
    ).toBe("unknown");
  });

  it("secret configured but header missing/mismatched → cf-connecting-ip ignored", () => {
    process.env.CLOUDFLARE_ORIGIN_SECRET = "origin-secret-value";
    expect(
      extractIPAddress(
        reqWith({
          "cf-connecting-ip": "198.51.100.99",
          "x-vercel-forwarded-for": "203.0.113.7",
        })
      )
    ).toBe("203.0.113.7");
    expect(
      extractIPAddress(
        reqWith({
          "cf-connecting-ip": "198.51.100.99",
          "x-cf-origin-secret": "wrong-secret-value",
          "x-vercel-forwarded-for": "203.0.113.7",
        })
      )
    ).toBe("203.0.113.7");
  });

  it("secret configured and matching → cf-connecting-ip trusted", () => {
    process.env.CLOUDFLARE_ORIGIN_SECRET = "origin-secret-value";
    expect(
      extractIPAddress(
        reqWith({
          "cf-connecting-ip": "198.51.100.99",
          "x-cf-origin-secret": "origin-secret-value",
          "x-vercel-forwarded-for": "203.0.113.7",
        })
      )
    ).toBe("198.51.100.99");
  });

  it("x-forwarded-for never trusted; x-real-ip is the platform fallback", () => {
    expect(extractIPAddress(reqWith({ "x-forwarded-for": "192.0.2.1" }))).toBe(
      "unknown"
    );
    expect(
      extractIPAddress(
        reqWith({ "x-forwarded-for": "192.0.2.1", "x-real-ip": "203.0.113.8" })
      )
    ).toBe("203.0.113.8");
    expect(
      extractRateLimitActorIp(
        reqWith({ "x-vercel-forwarded-for": "2607:fb90:4a12:abcd::10" })
      )
    ).toBe("2607:fb90:4a12::/48");
  });
});

describe("ART-035: confirm-email gate blocks unverified audits", () => {
  const resume = [
    "Jordan Rivera",
    "jordan@example.com | Senior Operations Manager",
    "EXPERIENCE",
    "Senior Operations Manager, ExampleCo (2020 - Present)",
    "- Managed warehouse shelving for seasonal inventory across regional depots",
    "- Led a team of twelve operations associates through peak season cycles",
    "EDUCATION",
    "B.S. Business Administration, State University (2016)",
  ].join("\n");
  const jobDescription =
    "Senior Operations Manager role. Responsibilities include warehouse operations and team leadership. Requirements: 5 years operations experience.";

  it("unverified signed-in user → 403 EMAIL_UNVERIFIED before any tailoring", async () => {
    const res = await streamPOST(
      new NextRequest("http://localhost:3000/api/humanize/stream", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer mock",
          "x-vercel-forwarded-for": "203.0.113.51",
        },
        body: JSON.stringify({
          resume,
          jobDescription,
          userId: "user-123",
          accessToken: "mock",
        }),
      })
    );
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.errorDetail.code).toBe("EMAIL_UNVERIFIED");
  });

  it("guest whose preview is consumed → 401 GUEST_LIMIT_REACHED", async () => {
    mockAnonAllowed.mockResolvedValue({ allowed: false, hashedIP: "hash_x" });
    const res = await streamPOST(
      new NextRequest("http://localhost:3000/api/humanize/stream", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-vercel-forwarded-for": "203.0.113.52",
        },
        body: JSON.stringify({ resume, jobDescription }),
      })
    );
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.errorDetail.code).toBe("GUEST_LIMIT_REACHED");
  });
});

describe("ART-035/034: throttling on auth + audit endpoints", () => {
  it("distributed limiter returns 429 + Retry-After past the per-minute cap", async () => {
    const mkReq = () =>
      new NextRequest("http://localhost:3000/api/humanize/stream", {
        method: "POST",
        headers: { "x-vercel-forwarded-for": "203.0.113.61" },
      });
    const opts = {
      endpoint: "art035-test-audit",
      maxPerMinute: 2,
      maxPerHour: 100,
      consumeGlobalBudget: false,
    };
    expect((await enforceDistributedRateLimit({ req: mkReq(), ...opts })).allowed).toBe(true);
    expect((await enforceDistributedRateLimit({ req: mkReq(), ...opts })).allowed).toBe(true);
    const third = await enforceDistributedRateLimit({ req: mkReq(), ...opts });
    expect(third.allowed).toBe(false);
    if (!third.allowed) {
      expect(third.response.status).toBe(429);
      expect(third.response.headers.get("Retry-After")).toBeTruthy();
    }
  });

  it("canonical inbox bucket: +alias variants share one signup throttle", async () => {
    const signup = (email: string) =>
      signupPOST(
        new NextRequest("http://localhost:3000/api/auth/signup", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-vercel-forwarded-for": "203.0.113.62",
          },
          body: JSON.stringify({
            email,
            password: "correct horse battery staple",
          }),
        })
      );
    // Supabase env unset → 503 AUTH_UNAVAILABLE, but rate limits count first.
    expect((await signup("farmer+1@example.com")).status).not.toBe(429);
    expect((await signup("farmer+2@example.com")).status).not.toBe(429);
    expect((await signup("farmer+3@example.com")).status).toBe(429);
  });

  it("distinct inboxes from one IP are not blocked by the inbox bucket (only the IP cap)", async () => {
    const signup = (email: string) =>
      signupPOST(
        new NextRequest("http://localhost:3000/api/auth/signup", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-vercel-forwarded-for": "203.0.113.63",
          },
          body: JSON.stringify({
            email,
            password: "correct horse battery staple",
          }),
        })
      );
    for (let i = 1; i <= 6; i++) {
      expect((await signup(`person${i}@example.com`)).status).not.toBe(429);
    }
    // 7th from same IP hits the auth-signup IP cap (6/min).
    expect((await signup("person7@example.com")).status).toBe(429);
  });

  it("weak password '123456' is rejected before account creation (ART-035)", async () => {
    const res = await signupPOST(
      new NextRequest("http://localhost:3000/api/auth/signup", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-vercel-forwarded-for": "203.0.113.64",
        },
        body: JSON.stringify({ email: "weak@example.com", password: "123456" }),
      })
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.errorDetail.code).toBe("WEAK_PASSWORD");
    expect(mockSignUp).not.toHaveBeenCalled();
  });
});
