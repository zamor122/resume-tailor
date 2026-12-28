import { describe, it, expect } from "vitest";
import { sanitizeFunnelProps, scoreBucket, FUNNEL_EVENTS } from "@/app/services/funnelAnalytics";
describe("funnel analytics privacy (ART-147)", () => {
  it("strips resume content, emails, and unknown props", () => {
    const out = sanitizeFunnelProps({ step: "free_run", tier: "7D", authenticated: true,
      resume: "Jane Doe led teams...", jobDescription: "secret JD", email: "a@b.com", source: "x".repeat(100) });
    expect(out).toEqual({ step: "free_run", tier: "7D", authenticated: true });
  });
  it("buckets scores without exact values", () => {
    expect(scoreBucket(42)).toBe("lt50"); expect(scoreBucket(91)).toBe("85plus"); expect(scoreBucket(null)).toBe("unknown");
  });
  it("covers visit->run->pricing->checkout->paid", () => {
    expect(Object.values(FUNNEL_EVENTS)).toEqual(expect.arrayContaining(
      ["funnel_visit","funnel_free_run_completed","funnel_pricing_viewed","funnel_checkout_started","funnel_paid"]));
  });
});
