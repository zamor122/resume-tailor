/**
 * Evidence-stack event names — shared by the client wrapper
 * (services/posthog.ts) and the server capture path (Stripe webhook via
 * services/observability/posthogServer.ts). Kept dependency-free so
 * server code never imports posthog-js.
 */
export const EVIDENCE_EVENTS = {
  PAGEVIEW: "$pageview",
  AUDIT_STARTED: "audit_started",
  SCORE_VIEWED: "score_viewed",
  CHECKOUT_STARTED: "checkout_started",
  PASS_PURCHASED: "pass_purchased",
  SIGNUP_COMPLETED: "signup_completed",
} as const;
export type EvidenceEvent = (typeof EVIDENCE_EVENTS)[keyof typeof EVIDENCE_EVENTS];
