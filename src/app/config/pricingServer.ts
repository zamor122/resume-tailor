import "server-only";
import type { AccessTierCode } from "@/app/config/pricing";

const IS_TEST_MODE = (process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_test_");

const STRIPE_PRICE_IDS: Record<AccessTierCode, { live: string; test: string }> = {
  "2D": {
    live: process.env.STRIPE_PRICE_ID_2D_LIVE || "price_1UWWMNC13jTu0IyNbytoqqBo",
    test: process.env.STRIPE_PRICE_ID_2D_TEST || "price_1UWWOoC13jTu0IyNgu19qjyC",
  },
  // Legacy 7D Stripe Price ID kept solely for existing/grandfathered DB grants & webhooks
  "7D": {
    live: "price_1UWWMNC13jTu0IyNBbYsFakA",
    test: "price_1UWWOpC13jTu0IyNTTflqNCC",
  },
  "14D": {
    live: process.env.STRIPE_PRICE_ID_14D_LIVE || "price_1UWWMNC13jTu0IyNBbYsFakA",
    test: process.env.STRIPE_PRICE_ID_14D_TEST || "price_1UWWOpC13jTu0IyNTTflqNCC",
  },
  "30D": {
    live: process.env.STRIPE_PRICE_ID_30D_LIVE || "price_1UWWMOC13jTu0IyNs5aTJlxJ",
    test: process.env.STRIPE_PRICE_ID_30D_TEST || "price_1UWWOpC13jTu0IyN3BNRH1hb",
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

/**
 * Server-only Stripe Price ID resolver (ART-134).
 * Keeps STRIPE_SECRET_KEY and STRIPE_PRICE_ID_* environment lookups out of client JS bundles.
 */
export function getStripePriceIdForTier(tier: AccessTierCode | string): string {
  const entry = STRIPE_PRICE_IDS[tier as AccessTierCode];
  if (!entry) return "";
  return IS_TEST_MODE ? entry.test : entry.live;
}

export function getCoverLetterPriceId(): string {
  return process.env.STRIPE_PRICE_ID_COVER_LETTER || "";
}
