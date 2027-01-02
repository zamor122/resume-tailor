import posthog from "posthog-js";
import { EVIDENCE_EVENTS, type EvidenceEvent } from "@/app/services/posthogEvents";

export { EVIDENCE_EVENTS };
export type { EvidenceEvent };

/**
 * Evidence-stack analytics (PostHog Cloud, cookieless).
 *
 * WHY: Umami/Vercel give pageview counts, but the funnel evidence Shayne
 * publishes (visit -> audit -> score -> checkout -> purchase) needs explicit
 * events with UTM attribution and an exportable history. PostHog is that
 * layer. It is an ADDITION, not a replacement — Umami wiring is untouched.
 *
 * PRIVACY POSTURE (hard rules, enforced by the sanitizer + init config):
 * - Cookieless: `cookieless_mode: "always"` + `persistence: "memory"` — no
 *   cookies, no localStorage identity, no cross-visit person profiles
 *   (`person_profiles: "never"`).
 * - Autocapture OFF, session recording OFF, surveys OFF. The ONLY events
 *   that exist are the explicit funnel events below plus a manual $pageview.
 * - Allowlisted properties only. Resume/JD content, names, and emails can
 *   never reach PostHog through this helper, even if a caller passes them —
 *   same contract as funnelAnalytics (ART-147).
 *
 * ENV GATING: initialized ONLY when NEXT_PUBLIC_POSTHOG_KEY is set. With no
 * key this module is a clean no-op, so local dev, previews, and tests behave
 * exactly as before (same pattern as Langfuse).
 */

const ALLOWED_PROPS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "score",
  "tier",
  "source",
  "path",
]);

/** Strings are length-capped and rejected if they look like an email address. */
export function sanitizeEvidenceProps(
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

export function posthogEnabled(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim());
}

export function posthogHost(): string {
  return (
    process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim().replace(/\/$/, "") ||
    "https://us.i.posthog.com"
  );
}

let initialized = false;

/** Idempotent. Returns true only when PostHog is live and capturing. */
export function initPosthog(): boolean {
  if (initialized) return true;
  if (typeof window === "undefined") return false;
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
  if (!key) return false;
  try {
    posthog.init(key, {
      api_host: posthogHost(),
      // Cookieless: events are counted without cookies or stored identity.
      cookieless_mode: "always",
      persistence: "memory",
      person_profiles: "never",
      // Nothing automatic: no autocapture (which could read form inputs /
      // resume text), no session recording, no surveys, no auto pageview —
      // pageviews are captured explicitly by PostHogProvider with UTMs.
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
      disable_surveys: true,
    });
    initialized = true;
    return true;
  } catch {
    return false;
  }
}

/** Fire one evidence event. Never throws; analytics never blocks the funnel. */
export function captureEvidence(
  event: EvidenceEvent,
  props: Record<string, unknown> = {}
): boolean {
  try {
    if (!initPosthog()) return false;
    posthog.capture(event, sanitizeEvidenceProps(props));
    return true;
  } catch {
    return false;
  }
}

/** Test helper. */
export function _resetPosthogForTests(): void {
  initialized = false;
}
