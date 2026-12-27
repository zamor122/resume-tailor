import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ALL_VALID_CHECKOUT_TIERS,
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

  it("other tiers unchanged: $19/14d popular, $29/30d, $49/90d, $79 bundle (no add-on)", () => {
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

  it("entitlement summaries state everything-included cover letter / LinkedIn", () => {
    for (const copy of [NON_SUBSCRIPTION_MESSAGE, ALL_ACCESS_SERVICES_SUMMARY]) {
      expect(copy).not.toContain("+$7");
      expect(copy.toLowerCase()).toContain("cover letter");
      expect(copy).toContain("LinkedIn Review");
      expect(copy.toLowerCase()).toMatch(/included with (every|any) pass|included, no add-ons|all included/);
      expect(copy).toMatch(/Bundle/);
      expect(copy).toContain("Interview Pack");
    }
  });

  it("every pass includes cover letter + LinkedIn; bundle adds Interview Pack", () => {
    for (const tier of TIME_BASED_TIERS) {
      expect(tier.includesCoverLetter, tier.tier).toBe(true);
      expect(tier.includesLinkedInReview, tier.tier).toBe(true);
    }
    expect(LEGACY_7D_TIER.includesCoverLetter).toBe(true);
    expect(LEGACY_7D_TIER.includesLinkedInReview).toBe(true);
    const bundle = TIME_BASED_TIERS.find((t) => t.tier === "BUNDLE")!;
    expect(bundle).toMatchObject({ price: 79, durationDays: 90, includesInterviewPack: true });
    expect(bundle.description).toContain("Interview Pack");
    for (const tier of TIME_BASED_TIERS.filter((t) => t.tier !== "BUNDLE")) {
      expect(tier.includesInterviewPack ?? false, tier.tier).toBe(false);
    }
  });

  it("grep audit: no +$7 / bump / cover-letter add-on references on copy surfaces", () => {
    const surfaces = [
      "src/app/config/pricing.ts",
      "src/app/pricing/page.tsx",
      "src/app/pricing/layout.tsx",
      "src/app/components/TierSelectionModal.tsx",
      "src/app/components/PaymentGate.tsx",
      "src/app/components/HomepageSEOSection.tsx",
      "src/app/agents/page.tsx",
      "src/app/cover-letter/page.tsx",
      "src/app/linkedin/page.tsx",
      "src/app/success/page.tsx",
      "public/llms.txt",
      "public/llms-full.txt",
      "public/openapi.json",
      "public/.well-known/agent.json",
    ];
    for (const rel of surfaces) {
      const copy = readFileSync(join(process.cwd(), rel), "utf8");
      expect(copy, rel).not.toMatch(/\+\$7|\bbump\b|\$7 add-on|Cover Letter Add-On/i);
    }
    // Entitlement is explicit where buyers/agents read pricing.
    for (const rel of [
      "src/app/pricing/page.tsx",
      "src/app/components/TierSelectionModal.tsx",
      "public/llms.txt",
      "public/llms-full.txt",
    ]) {
      const copy = readFileSync(join(process.cwd(), rel), "utf8");
      expect(copy, rel).toMatch(/cover letter/i);
      expect(copy, rel).toMatch(/LinkedIn Review/);
      expect(copy, rel).toMatch(/included with (every|any) pass|everything included|all included/i);
    }
    const agent = JSON.parse(
      readFileSync(join(process.cwd(), "public/.well-known/agent.json"), "utf8")
    );
    expect(agent.pricing.everythingIncluded).toBe(true);
    expect(agent.pricing.addOns).toEqual([]);
    for (const tier of agent.pricing.tiers) {
      expect(tier.includesCoverLetter, tier.id).toBe(true);
      expect(tier.includesLinkedInReview, tier.id).toBe(true);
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
