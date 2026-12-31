/**
 * ART-039: access token can expire between page load and buy click.
 * On a signed-in 401, hit /api/auth/session (server refreshes + sets cookies)
 * and retry checkout exactly once. Guest checkout never retries.
 */
export async function fetchCheckoutWithRefreshRetry(
  body: Record<string, unknown>,
  signedIn: boolean,
  fetchFn: typeof fetch = fetch
): Promise<Response> {
  const doFetch = () =>
    fetchFn("/api/stripe/create-checkout", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const res = await doFetch();
  if (res.status !== 401 || !signedIn) return res;
  try {
    const session = await fetchFn("/api/auth/session", {
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = await session.clone().json().catch(() => null);
    if (!session.ok || !data?.authenticated) return res;
  } catch {
    return res;
  }
  return doFetch();
}
