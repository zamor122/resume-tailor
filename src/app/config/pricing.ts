/**
 * Client-safe Pricing & Access Configuration (ART-134, ART-135, ART-136)
 * Supports active one-time access passes: $9 Sprint (7 days), 14D ($19), 30D ($29),
 * 90D ($49 Season Pass), BUNDLE ($79). Everything-included pricing (Dec 26, 2026):
 * cover letter + LinkedIn Review are included with ANY active pass — there is no
 * checkout add-on. The Career Bundle's differentiator is 90 days plus the
 * Post-Pass Interview Pack.
 *
 * Tier-code note (Dec 26, 2026 pricing decision): the $9 pass was extended from
 * 2 days to 7 days. Its internal tier code stays "2D" on purpose — it is a stable
 * opaque SKU id baked into the access_grants/payments CHECK constraints, Stripe
 * Price ID env vars, webhook metadata, and existing customers' grant rows.
 * Renaming it would need a DB migration ordered before deploy or paid checkouts
 * would fail to grant. Duration is driven by durationDays below, and access is
 * governed by each grant's stored expires_at, so existing holders keep exactly
 * the expiry they bought. Do NOT reuse "7D" for this tier: "7D" is the legacy
 * $19 grandfathered pass, retained in getTierConfig() read-only for existing
 * holders' labels and in-flight webhook fulfilment; it is not purchasable
 * (excluded from ALL_VALID_CHECKOUT_TIERS, ART-136).
 * Stripe Price IDs and secret-mode env detection live strictly in pricingServer.ts.
 */

export const FREE_RESUME_LIMIT: number = 0;
export const FREE_AUDIT_LIMIT: number = 2;

export type AccessTierCode = "2D" | "7D" | "14D" | "30D" | "90D" | "BUNDLE";

export interface TimeBasedTier {
  tier: AccessTierCode;
  priceId?: string;
  price: number;
  label: string;
  description: string;
  durationDays: number;
  durationLabel: string;
  popular?: boolean;
  includesCoverLetter?: boolean;
  includesLinkedInReview?: boolean;
  includesInterviewPack?: boolean;
  badge?: string;
}

export const LEGACY_7D_TIER: TimeBasedTier = {
  tier: "7D",
  price: 19.0,
  label: "7-Day All-Access Pass (Legacy)",
  description: "Unlimited Tailor + Futureproof AI, cover letter & LinkedIn Review included, for 7 days",
  durationDays: 7,
  durationLabel: "1 week",
  includesCoverLetter: true,
  includesLinkedInReview: true,
};

export const TIME_BASED_TIERS: TimeBasedTier[] = [
  {
    // Tier code "2D" is a stable opaque SKU id (see header note); the pass itself is 7 days.
    tier: "2D",
    price: 9.0,
    label: "7-Day Sprint Pass",
    description: "Unlimited Resume Tailor, Futureproof AI, cover letter, LinkedIn Review & PDF/DOCX exports for a full week of applications (7 days)",
    durationDays: 7,
    durationLabel: "7 days",
    includesCoverLetter: true,
    includesLinkedInReview: true,
  },
  {
    tier: "14D",
    price: 19.0,
    label: "14-Day Job Hunt Pass",
    description: "Unlimited Tailor, Futureproof AI, cover letter, LinkedIn Review & PDF/DOCX exports for 2 full weeks",
    durationDays: 14,
    includesCoverLetter: true,
    includesLinkedInReview: true,
    durationLabel: "14 days",
    popular: true,
    badge: "MOST POPULAR",
  },
  {
    tier: "30D",
    price: 29.0,
    label: "30-Day Full Access",
    description: "Unlimited Tailor, Futureproof AI, cover letter, LinkedIn Review & PDF/DOCX exports for a full month-long search",
    durationDays: 30,
    includesCoverLetter: true,
    includesLinkedInReview: true,
    durationLabel: "30 days",
  },
  {
    tier: "90D",
    price: 49.0,
    label: "90-Day Job Search Season Pass",
    description: "Everything included for your entire hiring cycle — Tailor, Futureproof AI, cover letter, LinkedIn Review & exports; pay once, nothing to cancel",
    durationDays: 90,
    includesCoverLetter: true,
    includesLinkedInReview: true,
    durationLabel: "90 days",
    badge: "SEASON PASS",
  },
  {
    tier: "BUNDLE",
    price: 79.0,
    label: "Career Bundle (90 Days + Interview Pack)",
    description: "90 days of everything included (Tailor, Futureproof AI, cover letter, LinkedIn Review & exports) + Post-Pass Interview Pack",
    durationDays: 90,
    durationLabel: "90 days",
    includesCoverLetter: true,
    includesLinkedInReview: true,
    includesInterviewPack: true,
    badge: "COMPLETE BUNDLE",
  },
];

export const ALL_VALID_CHECKOUT_TIERS = new Set<string>([
  "2D",
  "14D",
  "30D",
  "90D",
  "BUNDLE",
]);

export function getTierConfig(tier: string): TimeBasedTier | undefined {
  if (tier === "7D") return LEGACY_7D_TIER;
  return TIME_BASED_TIERS.find((t) => t.tier === tier);
}

export function getAllTiers(): TimeBasedTier[] {
  return TIME_BASED_TIERS;
}

export function getDefaultTier(): TimeBasedTier {
  return TIME_BASED_TIERS.find((t) => t.popular) || TIME_BASED_TIERS[1];
}

export function formatPassExpiryDate(expiresAt: Date, timeZone?: string): string {
  const formatted = expiresAt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(timeZone ? { timeZone } : {}),
  });
  return `Ends ${formatted} — nothing to cancel, no auto-renew`;
}

export function formatPassEndDate(
  durationDays: number,
  fromDate: Date = new Date(),
  timeZone?: string
): string {
  const end = new Date(fromDate.getTime() + durationDays * 24 * 60 * 60 * 1000);
  return formatPassExpiryDate(end, timeZone);
}

export const MONEY_BACK_GUARANTEE_TEXT =
  "7-day money-back guarantee: if we fabricate experience or you are unsatisfied before meaningful export use, email support@airesumetailor.com within 7 days for a full refund.";

export const NON_SUBSCRIPTION_MESSAGE =
  "Every All-Access Pass ($9–$49) unlocks everything for your chosen period: unlimited Resume Tailor, Futureproof AI workflows, honest cover letter, LinkedIn Review, and PDF/DOCX exports — included, no add-ons. The $79 Career Bundle adds the Post-Pass Interview Pack on top of 90 days. Strictly one-time payment — never auto-renews.";

export const ALL_ACCESS_SERVICES_SUMMARY =
  "Every pass unlocks unlimited Resume Tailor, Futureproof AI workflows + interview scripts, honest cover letter, LinkedIn Review, PDF/DOCX exports, and My Resume Default Vault — all included with any pass; the Career Bundle adds the Post-Pass Interview Pack.";

export const TIME_BASED_VALUE_BULLETS = [
  "✓ 2-3 sample tailored bullets free first — pay only when you want full export & unlimited runs",
  "✓ Unlimited ATS Resume Tailoring with deterministic scoring & honesty verification",
  "✓ Full Futureproof AI workflows + interview scripts from your attested tools",
  "✓ Honest cover letter + LinkedIn Review included with every pass — no add-ons",
  "✓ Clean ATS-ready PDF & Microsoft Word (.docx) downloads",
  "✓ Strictly one-time payment with explicit calendar end date & 7-day money-back guarantee",
];
