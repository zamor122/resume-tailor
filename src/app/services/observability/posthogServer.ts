import "server-only";

/**
 * Server-side PostHog capture — dependency-free, Langfuse-style.
 *
 * Used by the Stripe webhook to record `pass_purchased` from the one place
 * that KNOWS a payment settled (the client success page only knows Stripe
 * redirected back). A plain fetch to the capture API works in the webhook's
 * nodejs runtime, adds no SDK weight, and is a silent no-op until a key is
 * configured — telemetry must never break fulfilment.
 *
 * Env: POSTHOG_API_KEY (server-only project key) wins; falls back to
 * NEXT_PUBLIC_POSTHOG_KEY (the PostHog project token is the same value).
 * Host: POSTHOG_HOST, else NEXT_PUBLIC_POSTHOG_HOST, else US cloud.
 *
 * Properties are allowlisted by the caller contract: tier + source only.
 * No emails, names, or resume data are ever sent; distinct_id is the
 * Supabase user UUID (or the Stripe session id for guest checkouts), never
 * an email address.
 */

function cfg() {
  const apiKey =
    process.env.POSTHOG_API_KEY?.trim() ||
    process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim() ||
    "";
  const host = (
    process.env.POSTHOG_HOST ||
    process.env.NEXT_PUBLIC_POSTHOG_HOST ||
    "https://us.i.posthog.com"
  )
    .trim()
    .replace(/\/$/, "");
  return { apiKey, host };
}

export function posthogServerEnabled(): boolean {
  return Boolean(cfg().apiKey);
}

/**
 * Capture one server event. Await it before returning from the webhook so
 * serverless teardown doesn't drop it; it resolves false (never throws)
 * when unconfigured or when PostHog is unreachable.
 */
export async function capturePosthogServerEvent(input: {
  event: string;
  distinctId: string;
  properties?: Record<string, string | number | boolean>;
}): Promise<boolean> {
  const { apiKey, host } = cfg();
  if (!apiKey) return false;
  try {
    const res = await fetch(`${host}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        event: input.event,
        distinct_id: input.distinctId,
        properties: input.properties ?? {},
        timestamp: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
