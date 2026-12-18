/**
 * Pricing & Access Configuration
 * Supports expanding access passes: 2D ($9), 14D ($19), 30D ($29), 90D ($49 Season Pass), BUNDLE ($79),
 * plus legacy grandfathered 7D lookups and Cover Letter checkout bump (+$7).
 */

export const FREE_RESUME_LIMIT: number = 0;
export const FREE_AUDIT_LIMIT: number = 2;

export type AccessTierCode = "2D" | "7D" | "14D" | "30D" | "90D" | "BUNDLE";

export interface TimeBasedTier {
  tier: AccessTierCode;
  priceId: string;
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

const IS_TEST_MODE = (process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_test_");

const STRIPE_PRICE_IDS: Record<AccessTierCode, { live: string; test: string }> = {
  "2D": {
    live: "price_1UWWMNC13jTu0IyNbytoqqBo",
    test: "price_1UWWOoC13jTu0IyNgu19qjyC",
  },
  // Legacy 7D Stripe Price ID kept for existing/grandfathered DB grants & webhooks
  "7D": {
    live: "price_1UWWMNC13jTu0IyNBbYsFakA",
    test: "price_1UWWOpC13jTu0IyNTTflqNCC",
  },
  // 14-Day Job Hunt Pass ($19, reframed from 7D per ART-072 — owner creates dedicated Stripe Price or reuses env)
  "14D": {
    live: process.env.STRIPE_PRICE_ID_14D_LIVE || "price_1UWWMNC13jTu0IyNBbYsFakA",
    test: process.env.STRIPE_PRICE_ID_14D_TEST || "price_1UWWOpC13jTu0IyNTTflqNCC",
  },
  "30D": {
    live: "price_1UWWMOC13jTu0IyNs5aTJlxJ",
    test: "price_1UWWOpC13jTu0IyN3BNRH1hb",
  },
  "90D": {
    live: process.env.STRIPE_PRICE_ID_90D_LIVE || "",
    test: process.env.STRIPE_PRICE_ID_90D_TEST || "",
  },
  BUNDLE: {
    live: process.env.STRIPE_PRICE_ID_BUNDLE_LIVE || "",
    test: process.env.STRIPE_PRICE_ID_BUNDLE_TEST || "",
  },
};

export const COVER_LETTER_BUMP = {
  tier: "COVER_LETTER" as const,
  price: 7.0,
  priceId: process.env.STRIPE_PRICE_ID_COVER_LETTER || "",
  label: "AI Cover Letter Add-On (+$7)",
  description: "Honest, source-grounded cover letter tailored from the same resume, JD, and calibration answers.",
};

const priceIdFor = (tier: AccessTierCode): string =>
  IS_TEST_MODE ? STRIPE_PRICE_IDS[tier].test : STRIPE_PRICE_IDS[tier].live;

export const LEGACY_7D_TIER: TimeBasedTier = {
  tier: "7D",
  priceId: priceIdFor("7D"),
  price: 19.0,
  label: "7-Day All-Access Pass (Legacy)",
  description: "Unlimited Tailor + Futureproof AI for 7 days",
  durationDays: 7,
  durationLabel: "1 week",
};

export const TIME_BASED_TIERS: TimeBasedTier[] = [
  {
    tier: "2D",
    priceId: priceIdFor("2D"),
    price: 9.0,
    label: "2-Day Sprint Pass",
    description: "Every service unlocked for urgent applications (48 hrs)",
    durationDays: 2,
    durationLabel: "2 days",
  },
  {
    tier: "14D",
    priceId: priceIdFor("14D"),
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
    priceId: priceIdFor("30D"),
    price: 29.0,
    label: "30-Day Full Access",
    description: "All core services unlocked for a full month-long search",
    durationDays: 30,
    durationLabel: "30 days",
  },
  {
    tier: "90D",
    priceId: priceIdFor("90D"),
    price: 49.0,
    label: "90-Day Job Search Season Pass",
    description: "Built for your entire hiring cycle — pay once, nothing to cancel",
    durationDays: 90,
    durationLabel: "90 days",
    badge: "SEASON PASS",
  },
  {
    tier: "BUNDLE",
    priceId: priceIdFor("BUNDLE"),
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
  "7D",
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
  "Every pass is an All-Access Pass — unlocking every service we offer for your entire chosen period. Strictly one-time payment, never a subscription, and never auto-renews.";

export const ALL_ACCESS_SERVICES_SUMMARY =
  "One All-Access Pass unlocks unlimited Resume Tailor, Futureproof AI workflows + interview scripts, PDF/DOCX exports, and My Resume Default Vault.";

export const TIME_BASED_VALUE_BULLETS = [
  "✓ 2-3 sample tailored bullets free first — pay only when you want full export & unlimited runs",
  "✓ Unlimited ATS Resume Tailoring with deterministic scoring & honesty verification",
  "✓ Full Futureproof AI workflows + interview scripts from your attested tools",
  "✓ Clean ATS-ready PDF & Microsoft Word (.docx) downloads",
  "✓ Strictly one-time payment with explicit calendar end date & 7-day money-back guarantee",
];
