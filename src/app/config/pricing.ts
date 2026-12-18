/**
 * Client-safe Pricing & Access Configuration (ART-134, ART-135, ART-136)
 * Supports active one-time access passes: 2D ($9), 14D ($19), 30D ($29), 90D ($49 Season Pass),
 * BUNDLE ($79), plus Cover Letter checkout add-on (+$7).
 * Note: Legacy 7D is retained in getTierConfig() read-only for grandfathered pass labels;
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

export const COVER_LETTER_BUMP = {
  tier: "COVER_LETTER" as const,
  price: 7.0,
  label: "AI Cover Letter Add-On (+$7)",
  description: "Honest, source-grounded cover letter tailored from the same resume, JD, and calibration answers.",
};

export const LEGACY_7D_TIER: TimeBasedTier = {
  tier: "7D",
  price: 19.0,
  label: "7-Day All-Access Pass (Legacy)",
  description: "Unlimited Tailor + Futureproof AI for 7 days",
  durationDays: 7,
  durationLabel: "1 week",
};

export const TIME_BASED_TIERS: TimeBasedTier[] = [
  {
    tier: "2D",
    price: 9.0,
    label: "2-Day Sprint Pass",
    description: "Unlimited Resume Tailor, Futureproof AI & PDF/DOCX exports for urgent applications (48 hrs)",
    durationDays: 2,
    durationLabel: "2 days",
  },
  {
    tier: "14D",
    price: 19.0,
    label: "14-Day Job Hunt Pass",
    description: "Unlimited Tailor, Futureproof AI & PDF/DOCX exports for 2 full weeks",
    durationDays: 14,
    durationLabel: "14 days",
    popular: true,
    badge: "MOST POPULAR",
  },
  {
    tier: "30D",
    price: 29.0,
    label: "30-Day Full Access",
    description: "Unlimited Tailor, Futureproof AI & PDF/DOCX exports for a full month-long search",
    durationDays: 30,
    durationLabel: "30 days",
  },
  {
    tier: "90D",
    price: 49.0,
    label: "90-Day Job Search Season Pass",
    description: "Built for your entire hiring cycle — pay once, nothing to cancel",
    durationDays: 90,
    durationLabel: "90 days",
    badge: "SEASON PASS",
  },
  {
    tier: "BUNDLE",
    price: 79.0,
    label: "Career Bundle (90 Days + Extras)",
    description: "90-Day Pass + AI Cover Letter + LinkedIn Profile Review + Post-Pass Interview Pack",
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

export function formatPassEndDate(
  durationDays: number,
  fromDate: Date = new Date(),
  timeZone?: string
): string {
  const end = new Date(fromDate.getTime() + durationDays * 24 * 60 * 60 * 1000);
  const formatted = end.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(timeZone ? { timeZone } : {}),
  });
  return `Ends ${formatted} — nothing to cancel, no auto-renew`;
}

export const MONEY_BACK_GUARANTEE_TEXT =
  "7-day money-back guarantee: if we fabricate experience or you are unsatisfied before meaningful export use, email support@airesumetailor.com within 7 days for a full refund.";

export const NON_SUBSCRIPTION_MESSAGE =
  "Core passes ($9–$49) unlock unlimited Resume Tailor, Futureproof AI workflows, and PDF/DOCX exports for your chosen period. Add Cover Letter for +$7, or get everything including LinkedIn Review & Post-Pass Interview Pack in the $79 Career Bundle. Strictly one-time payment — never auto-renews.";

export const ALL_ACCESS_SERVICES_SUMMARY =
  "Core passes unlock unlimited Resume Tailor, Futureproof AI workflows + interview scripts, PDF/DOCX exports, and My Resume Default Vault (Cover Letter +$7 add-on; LinkedIn Review & Interview Pack included in Career Bundle).";

export const TIME_BASED_VALUE_BULLETS = [
  "✓ 2-3 sample tailored bullets free first — pay only when you want full export & unlimited runs",
  "✓ Unlimited ATS Resume Tailoring with deterministic scoring & honesty verification",
  "✓ Full Futureproof AI workflows + interview scripts from your attested tools",
  "✓ Clean ATS-ready PDF & Microsoft Word (.docx) downloads",
  "✓ Strictly one-time payment with explicit calendar end date & 7-day money-back guarantee",
];
