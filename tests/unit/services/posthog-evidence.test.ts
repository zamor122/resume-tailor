import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { initMock, captureMock } = vi.hoisted(() => ({
  initMock: vi.fn(),
  captureMock: vi.fn(),
}));
vi.mock("posthog-js", () => ({
  default: { init: initMock, capture: captureMock },
}));

import {
  sanitizeEvidenceProps,
  captureEvidence,
  posthogEnabled,
  EVIDENCE_EVENTS,
  _resetPosthogForTests,
} from "@/app/services/posthog";

describe("evidence stack — PostHog client (cookieless, env-gated)", () => {
  beforeEach(() => {
    initMock.mockReset();
    captureMock.mockReset();
    _resetPosthogForTests();
    vi.unstubAllEnvs();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sanitizer keeps only allowlisted props and strips PII-shaped values", () => {
    const out = sanitizeEvidenceProps({
      utm_source: "youtube",
      utm_campaign: "jan-blitz",
      score: 81,
      tier: "2D",
      source: "pricing_page",
      path: "/pricing",
      email: "a@b.com",
      resume: "Jane Doe led teams...",
      jobDescription: "secret JD",
      name: "Jane Doe",
      utm_medium: "x@y.com",
      scoreText: "81",
    });
    expect(out).toEqual({
      utm_source: "youtube",
      utm_campaign: "jan-blitz",
      score: 81,
      tier: "2D",
      source: "pricing_page",
      path: "/pricing",
    });
  });

  it("is a clean no-op when NEXT_PUBLIC_POSTHOG_KEY is unset", () => {
    expect(posthogEnabled()).toBe(false);
    expect(captureEvidence(EVIDENCE_EVENTS.AUDIT_STARTED, { source: "x" })).toBe(false);
    expect(initMock).not.toHaveBeenCalled();
    expect(captureMock).not.toHaveBeenCalled();
  });

  it("initializes cookieless with autocapture + recording OFF when the key is set", () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test_key");
    expect(posthogEnabled()).toBe(true);
    expect(captureEvidence(EVIDENCE_EVENTS.SCORE_VIEWED, { score: 81, resume: "nope" })).toBe(true);
    expect(initMock).toHaveBeenCalledTimes(1);
    const [key, config] = initMock.mock.calls[0];
    expect(key).toBe("phc_test_key");
    expect(config.api_host).toBe("https://us.i.posthog.com");
    expect(config.cookieless_mode).toBe("always");
    expect(config.persistence).toBe("memory");
    expect(config.person_profiles).toBe("never");
    expect(config.autocapture).toBe(false);
    expect(config.capture_pageview).toBe(false);
    expect(config.disable_session_recording).toBe(true);
    expect(captureMock).toHaveBeenCalledWith("score_viewed", { score: 81 });
  });

  it("CSP allows PostHog hosts without weakening the policy", async () => {
    const { buildContentSecurityPolicy } = await import("@/middleware");
    const csp = buildContentSecurityPolicy("nonce123", []);
    expect(csp).toMatch(/script-src[^;]*https:\/\/us-assets\.i\.posthog\.com/);
    expect(csp).toMatch(/connect-src[^;]*https:\/\/us\.i\.posthog\.com/);
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });

  it("event names cover the full evidence funnel", () => {
    expect(Object.values(EVIDENCE_EVENTS)).toEqual(
      expect.arrayContaining([
        "$pageview",
        "audit_started",
        "score_viewed",
        "checkout_started",
        "pass_purchased",
        "signup_completed",
      ])
    );
  });
});
