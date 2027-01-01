# Hosting decision — ART-151 (Vercel Hobby) & ART-152 (Lambda overflow)

Status: **OWNER DECISION — not implemented.** No hosting, DNS, or production
change is made by this document. Production stays on Vercel until Shayne
approves a cutover in plain words.

## The problem (ART-151)

Vercel Hobby terms are non-commercial, but the site sells passes. That is a
terms risk on the current production host, independent of how well the code
works. Staging on Cloudflare Workers is already deployed and verified at
https://airesumetailor-staging.10and10solutions.workers.dev (same commit as
production, `c7a30ab`).

## Verified staging facts (Jan 1, 2027)

- Account plan confirmed **Free** (not Workers Paid).
- 4 fresh staging secrets set (CRON_SECRET, BLOG_ADMIN_SECRET, IP_HASH_SALT,
  GUEST_PASS_SECRET). Still missing: Stripe **test** keys/prices/webhook,
  staging Supabase project, model key, Turnstile keys. Checkout/auth/PDF
  flows on staging cannot be fully verified until those exist.
- Measured staging CPU per request (homepage ~44ms, score API ~186-244ms)
  is far above the documented 10ms free-tier CPU limit, yet requests
  succeed. Why the limit is not being enforced as documented is
  **unexplained** — do not build a production plan on unenforced limits.

## Options

| Option | Cost | Commercially clean | Risk |
|---|---|---|---|
| A. Stay on Vercel Hobby | $0 | **No** — terms risk remains | Account/project action by Vercel possible; risk grows with revenue |
| B. Vercel Pro | ~$20/mo/user | Yes | Violates the $0 constraint; simplest, no migration risk |
| C. Cloudflare Workers Paid | $5/mo | Yes | CPU limits become real (measured routes exceed free assumptions; paid raises CPU allowance substantially); migration already staged, but checkout/auth unverified on staging until test secrets exist |
| D. Cloudflare free tier as-is | $0 | Yes (commercial use allowed) | CPU enforcement unexplained; 100k req/day cap; a limit that starts being enforced takes the site down |
| E. AWS Lambda overflow (ART-152) for heavy routes + Cloudflare free for the rest | $0 within always-free Lambda tier (1M req + 400k GB-s/mo) | Yes | Most engineering; handler + SAM template already in repo (`infra/lambda-overflow/`) with reserved-concurrency 5 and a $1 budget alarm; not deployed |

## Recommendation shape (owner picks)

- Cheapest compliant: **D now, E for heavy routes**, accepting the
  unexplained-CPU risk with monitoring and a one-command rollback to Vercel.
- Safest cheap: **C ($5/mo)** once staging checkout/auth verify with Stripe
  test keys — the $5 Token Pass precedent shows small fixed costs are
  acceptable when they remove a hard blocker.
- Do nothing (A) is a decision too, but it should be a conscious one.

## ART-152 status

Overflow handler code and SAM template exist in `infra/lambda-overflow/`
(zero-dependency Function URL handler: /health, /parse/sections,
/export/text; shared-secret, 1MB cap, reserved concurrency 5, $1/mo budget
alarm). **Not deployed** — deploying needs an AWS account decision and is
only worth it paired with option D/E above. PDF/DOCX generation is already
client-side, so the overflow surface is small (large-text parsing, scoring).

## Cutover gates (any option that moves production)

1. Staging secrets complete (Stripe test mode end-to-end $0 checkout,
   staging Supabase, model key, Turnstile).
2. Funnel + PDF + streaming verified on staging.
3. CPU profile per route documented; heavy routes on Lambda if free tier.
4. Rollback = DNS back to Vercel, rehearsed.
5. Shayne's explicit approval naming the option and the date.
