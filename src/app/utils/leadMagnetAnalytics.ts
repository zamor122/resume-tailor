/**
 * Lead-magnet funnel events (PostHog), following the evidence-stack
 * conventions established in PR #163 (src/app/services/posthog.ts):
 * manual events only, cookieless, allowlisted properties, and an email
 * can never reach PostHog through this helper — property strings that
 * contain "@" are rejected, exactly like #163's sanitizeEvidenceProps.
 *
 * PR #163 is not merged yet, so this helper fires through the global
 * posthog instance when one is live on the page (window.posthog, set by
 * posthog-js once #163's PostHogProvider initializes it) and is a clean
 * no-op otherwise. When #163 lands, the follow-up is mechanical: add
 * these two names to EVIDENCE_EVENTS and call captureEvidence instead.
 */

export const LEAD_MAGNET_EVENTS = {
  VIEWED: "lead_magnet_viewed",
  SUBMITTED: "lead_magnet_submitted",
} as const;

export type LeadMagnetEvent = (typeof LEAD_MAGNET_EVENTS)[keyof typeof LEAD_MAGNET_EVENTS];

const ALLOWED_PROPS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "source",
  "path",
]);

/** Same contract as #163's sanitizeEvidenceProps: allowlist + no email-shaped strings. */
export function sanitizeLeadMagnetProps(
  props: Record<string, unknown> = {}
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(props)) {
    if (!ALLOWED_PROPS.has(k)) continue;
    if (typeof v === "boolean") out[k] = v;
    else if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "string" && v.length <= 120 && !v.includes("@")) out[k] = v;
  }
  return out;
}

/** Pull only the allowlisted UTM params out of a query string. */
export function utmPropsFromSearch(search: string): Record<string, string> {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const out: Record<string, string> = {};
  for (const key of ALLOWED_PROPS) {
    if (!key.startsWith("utm_")) continue;
    const value = params.get(key);
    if (value) out[key] = value;
  }
  return out;
}

interface PosthogGlobal {
  capture?: (event: string, props?: Record<string, string | number | boolean>) => void;
}

/** Fire one lead-magnet event. Never throws; analytics never blocks the funnel. */
export function trackLeadMagnetEvent(
  event: LeadMagnetEvent,
  props: Record<string, unknown> = {}
): boolean {
  try {
    if (typeof window === "undefined") return false;
    const posthog = (window as unknown as { posthog?: PosthogGlobal }).posthog;
    if (!posthog || typeof posthog.capture !== "function") return false;
    posthog.capture(event, sanitizeLeadMagnetProps(props));
    return true;
  } catch {
    return false;
  }
}
