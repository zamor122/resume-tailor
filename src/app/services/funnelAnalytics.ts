import { analytics } from "@/app/services/analytics";

/**
 * Funnel instrumentation (ART-147): visit -> free_run -> pricing -> checkout -> paid.
 * Privacy: allowlisted props only — resume/JD content, names, and emails can
 * never reach analytics through this helper, even if a caller passes them.
 */
export const FUNNEL_EVENTS = {
  VISIT: "funnel_visit",
  FREE_RUN_STARTED: "funnel_free_run_started",
  FREE_RUN_COMPLETED: "funnel_free_run_completed",
  SAMPLE_VIEWED: "funnel_sample_viewed",
  PRICING_VIEWED: "funnel_pricing_viewed",
  CHECKOUT_STARTED: "funnel_checkout_started",
  PAID: "funnel_paid",
} as const;
export type FunnelEvent = (typeof FUNNEL_EVENTS)[keyof typeof FUNNEL_EVENTS];

const ALLOWED = new Set(["step", "source", "tier", "authenticated", "hasActivePass", "scoreBucket", "entryPrice"]);
export function sanitizeFunnelProps(props: Record<string, unknown> = {}): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(props)) {
    if (!ALLOWED.has(k)) continue;
    if (typeof v === "boolean" || typeof v === "number") out[k] = v;
    else if (typeof v === "string" && v.length <= 40 && !v.includes("@")) out[k] = v;
  }
  return out;
}
export function scoreBucket(score: unknown): string {
  if (typeof score !== "number" || !Number.isFinite(score)) return "unknown";
  return score < 50 ? "lt50" : score < 70 ? "50-69" : score < 85 ? "70-84" : "85plus";
}
export function trackFunnel(event: FunnelEvent, props: Record<string, unknown> = {}): void {
  try { void analytics.trackEvent(event, sanitizeFunnelProps(props)); } catch { /* analytics never blocks funnel */ }
}
