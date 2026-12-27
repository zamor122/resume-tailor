/**
 * Affiliate payout guard (owner decision Dec 26, 2026): payouts are INACTIVE
 * until explicitly enabled. Attribution may be recorded, but no commission is
 * payable and no payout schedule may be promised while inactive.
 * Enable only by setting AFFILIATE_PAYOUTS_ACTIVE=true in the server env.
 */
export function affiliatePayoutsActive(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.AFFILIATE_PAYOUTS_ACTIVE === "true";
}
export const AFFILIATE_PAYOUTS_INACTIVE_MESSAGE =
  "Affiliate payouts are not yet active. Applications are recorded for review; no commission is payable and no payout schedule applies until the program is formally activated.";
