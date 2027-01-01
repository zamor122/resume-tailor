# ART-058 — TTFB / anonymous-HTML caching & fonts

## Done in code (this PR)
- `next.config.ts` sends `Cache-Control: public, s-maxage=300, stale-while-revalidate=86400`
  plus `Vary: Cookie` for anonymous marketing/content routes only:
  `/`, `/pricing`, `/blog*`, `/keywords*`, `/futureproof*`, `/alternatives*`, `/vs/*`,
  `/templates`, `/ats-format-guide`, `/cover-letter`, `/linkedin`, `/sample-result`,
  `/faq`, `/agents`, `/tools*`, `/resume-checker`, `/resume-optimizer`, `/free-audit`.
  Auth/account/API routes (`/profile`, `/resume`, `/auth/*`, `/success`, `/api/*`)
  are NOT listed and get no shared-cache header.
- Fonts (`src/app/layout.tsx`): every `next/font/google` family sets
  `display: "swap"` (Geist Sans now explicitly). Only Geist Sans — the primary
  body font — is preloaded; Geist Mono, Fredoka, Plus Jakarta Sans and Fraunces
  all set `preload: false`, so at most one font file is preloaded (was: an
  unaudited set; the old 6-file preload is gone).

## Owner/dashboard steps that cannot be done in code ($0, no plan change)
1. Cloudflare (if the zone fronts the site): add a Cache Rule matching the
   routes above with "Eligible for cache", Edge TTL 300s, and a bypass when
   any auth/session cookie is present (e.g. `http.cookie contains "sb-"` or the
   Supabase auth cookie name). Never cache `/profile`, `/resume`, `/api/*`.
2. Vercel: nothing to enable — the `s-maxage` header above is honoured by the
   Vercel Edge Network automatically. Purge on deploy is automatic because a
   new deployment replaces the cached HTML for the new build id.
3. Verify after deploy: `curl -sI https://airesumetailor.com/` twice — second
   response should show a cache HIT (cf-cache-status / x-vercel-cache) and
   TTFB < 300ms; a request carrying an auth cookie must not be served the
   shared-cached personalised page (account data is client-fetched, so the
   HTML itself contains no per-user data).

## Not done / not claimed
- No live TTFB measurement was taken from this environment; the <300ms target
  is verified only after the dashboard rule + deploy above.
- Font weights were not cut: Plus Jakarta Sans (400–800) and Fraunces are used
  by the two design themes; cutting weights is a visual decision for the owner.
  Preload count — the FOIT/TTFB-relevant part — is fixed in code.
