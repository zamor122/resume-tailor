/**
 * Futureproof free-tier limits — SINGLE SOURCE OF TRUTH (ART-097).
 *
 * Server enforcement (api/futureproof/generate), server error copy, and
 * client copy all derive from these constants so the three can never drift
 * apart again (previously: copy said "2 total", the gate error said "+1 more",
 * while the server actually allowed 1 guest + 2 account = 3 distinct runs).
 *
 * Semantics:
 * - A guest (no account) gets GUEST_FREE_FUTUREPROOF_LIMIT distinct runs.
 * - A free account gets ACCOUNT_FREE_FUTUREPROOF_LIMIT *additional* distinct
 *   runs, keyed to the account (separate from the guest/IP ledger).
 * - Identical reruns of an already-counted input are always free (cached).
 */
export const GUEST_FREE_FUTUREPROOF_LIMIT = 1;
export const ACCOUNT_FREE_FUTUREPROOF_LIMIT = 2;
export const TOTAL_FREE_FUTUREPROOF_LIMIT =
  GUEST_FREE_FUTUREPROOF_LIMIT + ACCOUNT_FREE_FUTUREPROOF_LIMIT;

/** Short copy for the guest-facing allowance line, derived from the limits above. */
export const FUTUREPROOF_GUEST_COPY = `${GUEST_FREE_FUTUREPROOF_LIMIT} free guest preview · ${ACCOUNT_FREE_FUTUREPROOF_LIMIT} more free previews with a free email account (${TOTAL_FREE_FUTUREPROOF_LIMIT} total)`;
