import { describe, it, expect } from "vitest";
import {
  ALL_VALID_CHECKOUT_TIERS,
  COVER_LETTER_BUMP,
  LEGACY_7D_TIER,
  NON_SUBSCRIPTION_MESSAGE,
  ALL_ACCESS_SERVICES_SUMMARY,
  TIME_BASED_TIERS,
  formatPassEndDate,
  formatPassExpiryDate,
  getTierConfig,
} from "@/app/config/pricing";

/**
 * Pricing ladder contract (Dec 26, 2026 decision): the $9 pass is 7 days
 * (was 2). Tier code "2D" is a stable opaque SKU id; durationDays is truth.
 */
describe("pricing config — $9 pass is 7 days", () => {
  it("entry tier is $9 for 7 days with truthful label/copy", () => {
    const entry = TIME_BASED_TIERS[0];
    expect(entry.price).toBe(9);
    expect(entry.durationDays).toBe(7);
    expect(entry.durationLabel).toBe("7 days");
    expect(entry.label).toContain("7-Day");
    expect(entry.description).toContain("7 days");
    expect(entry.label).not.toMatch(/2-day|48/i);
    expect(entry.description).not.toMatch(/2-day|48/i);
  });

  it("other tiers unchanged: $19/14d popular, $29/30d, $49/90d, $79 bundle, +$7 bump", () => {
    const byTier = Object.fromEntries(TIME_BASED_TIERS.map((t) => [t.tier, t]));
    expect(byTier["14D"]).toMatchObject({ price: 19, durationDays: 14, popular: true });
    expect(byTier["30D"]).toMatchObject({ price: 29, durationDays: 30 });
    expect(byTier["90D"]).toMatchObject({ price: 49, durationDays: 90 });
    expect(byTier["BUNDLE"]).toMatchObject({
      price: 79,
      durationDays: 90,
      includesCoverLetter: true,
      includesLinkedInReview: true,
    });
    expect(COVER_LETTER_BUMP.price).toBe(7);
    expect(TIME_BASED_TIERS).toHaveLength(5);
  });

  it("legacy 7D/$19 is read-only: resolvable for existing holders, not purchasable (ART-136)", () => {
    expect(LEGACY_7D_TIER).toMatchObject({ tier: "7D", price: 19, durationDays: 7 });
    expect(getTierConfig("7D")).toBe(LEGACY_7D_TIER);
    expect(TIME_BASED_TIERS.some((t) => t.tier === "7D")).toBe(false);
    expect(ALL_VALID_CHECKOUT_TIERS.has("7D")).toBe(false);
    expect([...ALL_VALID_CHECKOUT_TIERS].sort()).toEqual(
      ["14D", "2D", "30D", "90D", "BUNDLE"].sort()
    );
  });

  it("no tier copy claims 2-day/48-hour terms", () => {
    for (const tier of TIME_BASED_TIERS) {
      expect(`${tier.label} ${tier.description} ${tier.durationLabel}`).not.toMatch(
        /2-day|2 days|48 ?h/i
      );
    }
  });

  it("entitlement summaries qualify cover letter / LinkedIn (ART-135)", () => {
    for (const copy of [NON_SUBSCRIPTION_MESSAGE, ALL_ACCESS_SERVICES_SUMMARY]) {
      expect(copy).toContain("+$7");
      expect(copy).toMatch(/Bundle/);
      expect(copy.toLowerCase()).not.toContain("every service");
    }
  });

  it("pass end-date helpers agree (stored-expiry formatting for receipts)", () => {
    const from = new Date("2026-12-26T12:00:00Z");
    expect(formatPassEndDate(7, from, "UTC")).toContain("Jan 2, 2027");
    expect(formatPassExpiryDate(new Date("2026-12-28T12:00:00Z"), "UTC")).toContain(
      "Dec 28, 2026"
    );
  });
});
