/**
 * remainingAudits payload contract for tailor responses (ART-131).
 *
 * Every tailor response for a signed-in free user must report the SAME
 * numeric remainingAudits the session endpoint reports — including cached
 * reruns. The cached path previously reported `remainingAudits: null`
 * whenever the pre-flight count was unavailable, and reported one-less
 * even when the cache-hit row failed to persist (nothing was consumed).
 */

/**
 * Remaining audits to report on a cache-hit response.
 *
 * - `before === null` (paid/unlimited or count genuinely unavailable):
 *   pass null through — the session endpoint reports null for paid users too.
 * - Identical rerun of a run the user already owns: nothing new is consumed,
 *   so the count is unchanged.
 * - Cache hit that persisted a NEW counted row for this user: exactly one
 *   audit was consumed, so report one less (never below 0).
 * - Cache hit whose row FAILED to persist: nothing was consumed (the session
 *   count will not move), so report the pre-run count unchanged.
 */
export function remainingAuditsAfterCachedRun(
  before: number | null,
  opts: { isExistingOwnerRerun: boolean; newCountedRowPersisted: boolean }
): number | null {
  if (before === null) return null;
  if (opts.isExistingOwnerRerun) return before;
  if (opts.newCountedRowPersisted) return Math.max(0, before - 1);
  return before;
}
