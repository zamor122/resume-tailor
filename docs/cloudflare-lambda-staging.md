# Cloudflare Pages + Lambda overflow — staging prep (ART-151 / ART-152)

**Status: prep only.** This PR adds config, overflow function code, and this
audit. It does **not** deploy anything, create a Pages project, change DNS,
or touch production (Vercel). Cutover happens only after every gate in
§7 passes on a staging hostname and Shayne approves.

Why: Vercel Hobby is non-commercial; Cloudflare Pages free tier allows
commercial use with unlimited static requests. The constraint is the
Workers/Pages Functions free tier: **10ms CPU per request** and
**100k Function requests/day**. Wall-clock time waiting on an LLM or
Supabase does not count as CPU; parsing, scoring, and rendering do.
Anything CPU-heavy overflows to Lambda (always-free: 1M requests +
400k GB-seconds/month, full Node, 15-min max timeout).

## 1. Route audit (2026-12-26, main @ f4d6c93)

72 API routes under `src/app/api`:

| Runtime declared | Count | Notes |
| --- | ---: | --- |
| `nodejs` | 47 | Needs `nodejs_compat` on Pages Functions |
| `edge` | 20 | Already edge-shaped; lowest migration risk |
| (unspecified) | 5 | Defaults to nodejs; declare explicitly at migration |

`maxDuration` distribution: 10s×6, 15s×3, 20s×15, 30s×19, 35s×1, 45s×3,
60s×21. Long durations here are almost entirely **LLM/API wait time**, not
CPU — they do not by themselves disqualify a route from the free tier,
but every route must be CPU-profiled on staging (§7) because 10ms CPU is
tight for JSON shaping + auth + scoring in one request.

Node-API surface: no `fs`/`path`/`child_process` in API routes. `Buffer`
is used in exactly one route (`src/app/api/leads/free-audit/route.ts`,
base64url + HMAC compare) — covered by `nodejs_compat`. Stripe SDK routes
(`stripe/webhook`, `create-checkout`, `create-portal-session`,
`verify-payment`, `receipts`) need webhook signature verification
re-tested under `nodejs_compat` (raw body handling differs from Vercel).

Already client-side (no server CPU, no migration work): PDF generation
(`jspdf`, `@react-pdf/renderer` via `src/app/utils/pdfGenerator.ts`,
`resumeDownload.ts`), DOCX generation (`docx` via `docxGenerator.ts`),
PDF text extraction (`pdfjs-dist` via `pdfExtractor.ts`). Keep them
client-side; do not move export rendering to the server.

Streaming routes: `humanize/stream`, `futureproof/generate`
(`ReadableStream`) — Workers support streaming responses, but buffering
behavior differs; verify time-to-first-byte and client abort on staging.

Crons (`vercel.json`): `/api/cron/generate-blog-post` 01:00 UTC,
`/api/cron/drip` 02:00 UTC. Pages has no cron; replace with a Workers
Cron Trigger fetching the route with `CRON_SECRET`, or EventBridge
Scheduler → Lambda. Never run both schedulers against production data.

## 2. CPU-risk tiers

**Tier A — stays on Pages Functions (profile to confirm):** auth/session
routes, access/status, affiliates, account/delete, csp-report,
resume CRUD (`save/list/retrieve/link`, versions), my-resume CRUD,
stripe checkout/portal/verify/receipts, mcp-tools (edge), tools/* (edge),
validate-resume, ai-detection (edge), research-company (edge). Mostly
I/O-bound: Supabase/Stripe/LLM waits with light JSON shaping.

**Tier B — borderline, measure first:** `tailor`, `agent/tailor-chunk`,
`agent/synthesize-summary`, `pipeline`, `cover-letter/generate`,
`elicitation/questions`, `futureproof/analyze|generate`,
`humanize/stream`, `linkedin/review|sync`, `fetch-job-url` (HTML
parsing), `upload/validate` (file inspection), `resume/score`
(deterministic scorer over full resume+JD text), `leads/free-audit`
(scoring + HMAC). The deterministic scorer and keyword panel are pure
CPU over up to ~40k chars of text — the single most likely 10ms
violator. Mitigations in order: (1) profile; (2) move scoring
client-side where the UX allows (micro-tools already prove this works);
(3) overflow to Lambda.

**Tier C — Lambda overflow by design:** large-text parsing/section
splitting and server-side text/markdown export rendering
(`infra/lambda-overflow/`), plus any Tier B route that profiles over
budget, plus future PDF/DOCX server rendering if it ever exists.
Long tailor jobs that outgrow request/response belong here as async
jobs with polling, not as longer Functions.

## 3. What this PR adds

- `wrangler.toml` — Pages staging project scaffold, `nodejs_compat`,
  non-secret vars only. The Next adapter (`@cloudflare/next-on-pages`
  or OpenNext) is **not** installed here: it changes the build pipeline
  and lockfile, so it lands with the staging-deploy PR after approval.
- `cloudflare/_routes.json` — excludes static assets (`/_next/static/*`,
  images, `llms.txt`, `openapi.json`, …) from Function invocation so
  static stays unlimited and the 100k/day quota is spent only on
  `/api/*` and dynamic pages. At staging-build time it must land at the
  output root; if the adapter generates its own `_routes.json`, merge
  these excludes into the generated file instead.
- `cloudflare/_headers` — mirrors `next.config.ts` security headers for
  static responses + immutable caching for `/_next/static/*`. Dynamic
  responses still get CSP from `src/middleware.ts`. `X-Frame-Options`
  is deliberately omitted (middleware CSP `frame-ancestors` governs;
  a blanket DENY would veto the `/tools/embed/*` surface).
- `infra/lambda-overflow/handler.mjs` — zero-dependency Function URL
  handler: `GET /health`, `POST /parse/sections`, `POST /export/text`.
  Shared-secret header (constant-time compare), CORS locked to one
  origin, 1MB body cap, idempotency-key echo.
- `infra/lambda-overflow/template.yaml` — SAM template: nodejs20.x,
  512MB, 60s timeout, **reserved concurrency 5** (hard cost ceiling),
  Function URL (no API Gateway charges), **$1/month AWS Budget** with
  email alerts at 50%/100%.

## 4. Env & secrets inventory (set per-environment, never committed)

From `process.env` usage in API routes/middleware/utils. Staging needs
its own values (test-mode Stripe, staging Supabase project or at minimum
staging redirect URLs) — never point staging at production data.

- Public: `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`NEXT_PUBLIC_VERCEL_URL` /
  `VERCEL_URL` are Vercel-only; replace with `NEXT_PUBLIC_SITE_URL`).
- Secrets: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  `SUPABASE_SECRET_KEY`, `CRON_SECRET`, `BLOG_ADMIN_SECRET`,
  `IP_HASH_SALT`, `CLOUDFLARE_ORIGIN_SECRET`, `UMAMI_API_KEY`,
  model/provider keys, `OVERFLOW_SHARED_SECRET` +
  `OVERFLOW_FUNCTION_URL` (new, staging only).
- Tuning: `ALLOWED_CORS_ORIGINS`, `RATE_LIMIT_*`,
  `GLOBAL_DAILY_INFERENCE_*`, `CEREBRAS_GLOBAL_LIMIT_*`,
  `DEFAULT_MODEL_KEY`, `UMAMI_API_URL`, `UMAMI_WEBSITE_ID`.
- Set with `wrangler pages secret put <NAME> --project-name …` or the
  dashboard, separately for preview vs production environments.

## 5. Budget alarm & cost ceilings

1. Lambda: reserved concurrency 5 + $1/month budget alarm (template).
   Expected spend $0 inside always-free tier; any alarm = investigate,
   do not raise limits reflexively.
2. Cloudflare free tier hard-stops at quota (no surprise bill) — the
   risk is availability (100k Function requests/day), not cost. The
   `_routes.json` static excludes are the main defense; monitor
   Function invocation counts on staging under realistic traffic.
3. Inference stays on the $5 Token Pass scoped key (hard stop) from any
   host; hosting migration must not reintroduce pay-as-you-go keys.

## 6. Verification checklist (staging hostname, before any DNS change)

- [ ] Full funnel: landing → free audit → tailor → pricing → checkout
      (Stripe **test mode**) → webhook → pass granted → export download.
- [ ] Auth: signup/signin/reset, Supabase redirect URLs include the
      staging origin, session cookies survive reload.
- [ ] Stripe webhook signature verification under `nodejs_compat`
      (raw body), replay + duplicate-event handling.
- [ ] Turnstile renders and verifies on staging origin.
- [ ] Streaming routes: first byte latency, abort, completion.
- [ ] CPU profile per Tier A/B route (Workers logs / `wrangler tail`);
      every route ≤10ms CPU or moved to Tier C / client-side.
- [ ] Lambda overflow: health, auth rejection, CORS, 413 cap,
      parse/export contract tests, budget alarm test notification.
- [ ] Cron replacement fires once, with secret, against staging only.
- [ ] Headers parity: CSP, HSTS, frame-ancestors (incl. embed surface),
      cache headers on static vs dynamic.
- [ ] Rate limiting + `cf-connecting-ip` trust (`CLOUDFLARE_ORIGIN_SECRET`)
      behaves as on Vercel.
- [ ] Rollback rehearsed: DNS TTL lowered in advance, Vercel deployment
      kept warm, revert = DNS flip back.

## 7. Cutover gates (all required; none done in this PR)

1. Adapter chosen/installed and staging build green in CI.
2. §6 checklist fully passing on the staging hostname.
3. CPU budget proven per route or overflow wired for violators.
4. Shayne approves DNS cutover explicitly. Until then: **no DNS
   changes, no production Pages project, Vercel remains production.**

## 8. Staging build (Dec 30, 2026, ART-151)
OpenNext adapter `@opennextjs/cloudflare@1.15.0` (compatible with
Next 16.1.1; newer adapters need Next >=16.2) + wrangler devDeps,
`open-next.config.ts`, `wrangler.jsonc` (Workers, name
`airesumetailor-staging`, nodejs_compat, ASSETS binding, no custom
domain/DNS). Scripts: `cf:build`, `cf:preview`,
`cf:deploy:staging`. CI job `cloudflare-staging-build` builds the
Worker on every PR (no deploy, no secrets).
Deploy needs Shayne's Cloudflare login (`wrangler login`) once, then
`npm run cf:deploy:staging` -> https://airesumetailor-staging.<account>.workers.dev
Secrets via `wrangler secret put` (Stripe TEST keys first).
