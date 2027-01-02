# AWS Lambda staging (ART-151 follow-on)

**Status: wired, not yet deployed.** This adds the SST config, the
OpenNext AWS build target, and the GitHub Actions deploy workflow for a
Lambda **staging** environment. Nothing here deploys production, moves
DNS, or changes the Vercel setup. The first deploy happens when the
`staging` branch is pushed to (or the workflow is dispatched) after
this lands on main.

Decision context (Shayne, Jan 2, 2027; spike in
`~/workspace/hosting-spike-jan2.md`): Lambda is the primary target host
($0 inside the always-free tier at current traffic, ~$0.51/mo at the
20K-user funnel target), Cloudflare Workers Paid is the fallback, and
the pointer moves only after staging passes the gates in §5. Earlier
analysis lives in `docs/hosting-decision-art151-152.md` and
`docs/cloudflare-lambda-staging.md`.

## 1. What gets deployed

`sst.config.ts` defines one component, `sst.aws.Nextjs "StagingSite"`,
stage `staging`, region `us-east-1`:

- CloudFront distribution on its **default domain** (no custom domain,
  no DNS change) → returned as the stack output `url`.
- S3 buckets for static assets + ISR cache, DynamoDB tag-cache table,
  SQS revalidation queue — all provisioned by SST/OpenNext.
- Lambda functions: server (SSR/API), image optimization, revalidation,
  warmer (provisioned but **warming is off** — see §6).
- Every taggable resource carries `project=airesumetailor` (plus
  `environment=staging`, `managedby=sst`) via the AWS provider's
  `defaultTags` in `sst.config.ts`. `project` is an activated
  cost-allocation tag in account 494168510482, so Cost Explorer splits
  this stack from the account's legacy workloads.

`sst.config.ts` **throws for any stage other than `staging`** — it
cannot deploy production. `removal: "remove"` makes staging fully
deletable with `npx sst remove --stage staging`.

### Why SST (least new machinery)

- The repo's existing Lambda groundwork (`infra/lambda-overflow/`) is a
  SAM template for **one standalone function**. The OpenNext topology
  (multi-function + CloudFront behaviors + ISR plumbing) would mean
  hand-writing and maintaining a very large CloudFormation template —
  the most machinery, and the most error-prone.
- SST's `Nextjs` component is the OpenNext project's own reference
  deploy path: one config file, one command, state managed in the
  account. It is the only new tool added.
- `infra/lambda-overflow/` stays as-is: its handler remains the escape
  hatch for targeted heavy-route offload, and its $1/mo budget-alarm
  pattern (§7) carries over.

### OpenNext version pin (read before bumping)

The pin is **@opennextjs/aws 3.9.11** — in `sst.config.ts`
(`openNextVersion`) and as an exact devDependency (so
`npm run aws:build:staging` verifies the exact build SST will run).
Why 3.9.11:

- Its peer range (`next: ^16.0.10` on the 16 line) accepts this repo's
  Next 16.1.1. SST's auto-detected 3.9.14 would also work at deploy
  time, but its peer floor is Next ^16.1.5, so it cannot be a direct
  devDependency here without npm rewriting the app's Next version.
- It is the exact OpenNext core the Cloudflare adapter
  (@opennextjs/cloudflare 1.15.0) already bundles — both deploy
  targets run the same core, which keeps dual-host behavior
  comparable.
- **Warning, learned in this PR's first attempt:** newer OpenNext
  lines raise the Next peer floor (3.10.x needs Next >=16.2.3; 4.x
  needs >=16.5.2). Installing one makes npm *silently upgrade the
  app's `next` package* to satisfy the peer (16.1.1 → 16.5.3 here),
  which changed app bundles, broke the Cloudflare build (Next 16.5's
  `@next/safe-image-optimization` wasm packages defeat the 3.9.11
  bundler; upstream opennextjs-aws#1383), and invalidated every other
  check. Bump OpenNext only as part of a deliberate, separately
  verified Next upgrade — never as a drive-by.

## 2. Dual-host coexistence (Cloudflare target untouched)

- Root `open-next.config.ts` still belongs to `@opennextjs/cloudflare`;
  `npm run cf:build` / `cf:deploy:staging` work exactly as before.
- The AWS config lives in `open-next.aws.config.ts`. Local check:
  `npm run aws:build:staging` (uses `--config-path`, no swap).
- SST resolves the config by the fixed filename `open-next.config.ts`,
  so `scripts/deploy-lambda-staging.sh` swaps the AWS config in for
  the duration of `sst deploy` and restores the Cloudflare file
  byte-for-byte on exit (trap). CI checkouts are ephemeral; the swap
  never reaches a commit.
- Both adapters emit into `.open-next/` — never mix outputs from both
  builds in one working tree without a clean (`rm -rf .open-next`).
- `sst.config.ts` is excluded from the app `tsconfig.json`: `next
  build` type-checks root TS files, and the SST globals only exist
  after `sst install` generates `.sst/platform/config.d.ts`. The AWS
  config file stays type-checked (it only imports a published type).

## 3. Env & secrets (staging values only — production cannot leak in)

Two channels, both **staging-scoped**:

- **Build-time (public)** — the workflow maps GitHub Environment
  (`aws-staging`) secrets `STAGING_NEXT_PUBLIC_*` → `NEXT_PUBLIC_*`
  for the build step only: `NEXT_PUBLIC_SITE_URL`,
  `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
  `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NEXT_PUBLIC_POSTHOG_KEY`
  (evidence stack, PR #163 — inert until that merges).
- **Runtime** — `sst.config.ts` reads **only** variables named
  `STAGING_<NAME>` from the deploy environment and sets them on the
  Lambda functions under their real names (`RUNTIME_ENV_NAMES` in
  `sst.config.ts`; the workflow's env block mirrors it 1:1). An unset
  `STAGING_` variable is omitted entirely — the feature runs
  unconfigured, never with a production fallback. Unprefixed/production
  secret names are never referenced by the workflow or the config.

Workflow guards (deploy fails before touching AWS if either trips):
`STAGING_STRIPE_SECRET_KEY`, when set, must be a `sk_test_` key;
`NEXT_PUBLIC_SITE_URL` must not be the production domain.

### What staging still lacks (as of Jan 2, 2027)

Same gaps as the Cloudflare staging inventory
(`docs/cloudflare-lambda-staging.md` §4), plus AWS-specific notes:

- **Staging Supabase project does not exist.** Until it does, auth and
  persistence on Lambda staging are non-functional (public pages and
  the deterministic scorer work; they don't need it). Never point
  staging at the production Supabase project. When created: set the
  three `STAGING_NEXT_PUBLIC_SUPABASE_*` / `STAGING_SUPABASE_SECRET_KEY`
  values and add the CloudFront staging origin to its redirect URLs.
- **Stripe test mode**: `STAGING_STRIPE_SECRET_KEY` (test),
  `STAGING_STRIPE_WEBHOOK_SECRET` (create a test endpoint for
  `https://<staging-cloudfront-domain>/api/stripe/webhook` after the
  first deploy), and test price IDs — 2D/14D/30D have code fallbacks;
  **90D and Bundle test prices do not exist yet** and must be created
  in the Stripe dashboard (test mode) before checkout verification.
- **Model key**: a staging-scoped Token Pass key as
  `STAGING_AI_GATEWAY_API_KEY` (+ `STAGING_TOKEN_PASS_ENABLED=1`), or
  direct provider keys. Without one, tailoring/scoring-with-LLM routes
  fail closed.
- **Turnstile**: the production widget is hostname-locked; create a
  staging widget for the CloudFront domain or staging runs fail-open
  (bot protection off) — fine for a non-public staging URL, called out
  so it is never mistaken for verified.
- **`NEXT_PUBLIC_SITE_URL` two-pass note**: the CloudFront domain is
  only known after the first deploy. First deploy: leave
  `STAGING_NEXT_PUBLIC_SITE_URL` unset (app falls back to relative
  URLs for most things; canonical/OG URLs will be wrong). After the
  first deploy, set it to the returned `url` and redeploy.
- Also unset until created: staging `CRON_SECRET`, `BLOG_ADMIN_SECRET`,
  `IP_HASH_SALT`, `GUEST_PASS_SECRET`, `OWNER_PASS_GRANT_SECRET`,
  email provider keys, `UMAMI_API_KEY`. The 4 fresh app secrets set on
  the Cloudflare staging Worker are NOT reused here — generate fresh
  values for AWS staging so the two stagings can't impersonate each
  other.

## 4. Deploy mechanics

1. Merge to `main` as usual (Shayne approves merges). **Merging does
   not deploy.**
2. Promote: push `main` to the `staging` branch (or run the
   "Deploy Lambda staging" workflow manually via workflow_dispatch).
3. The workflow (`.github/workflows/deploy-lambda-staging.yml`):
   checkout → Node 24 → `npm ci` → staging env audit (names only,
   present/MISSING + the §3 guards) → `aws-actions/configure-aws-
   credentials` assumes `arn:aws:iam::494168510482:role/muse-deployer`
   via GitHub OIDC (`id-token: write`; **no AWS keys exist**) →
   `scripts/deploy-lambda-staging.sh` → `sst deploy --stage staging`.
4. Output: the CloudFront `url` in the SST output. Deploys are
   serialized by a concurrency group; a failed deploy leaves the
   previous staging version serving.

## 5. Staging verification gates (before any cutover talk)

Mirror of the Cloudflare checklist, AWS edition — all on the
CloudFront staging domain, all with staging data only:

- [ ] Public pages 200; `/api/resume/score` returns real deterministic
      scores (no model key needed).
- [ ] Full funnel with Stripe **test** checkout → webhook → pass
      granted → export download (needs §3 gaps closed first).
- [ ] Auth end-to-end against the **staging** Supabase project.
- [ ] Streaming routes (`humanize/stream`, `futureproof/generate`):
      first-byte latency, abort, completion — the OpenNext-on-Lambda
      runtime check this pin depends on.
- [ ] Headers parity with production (CSP incl. hashes, HSTS,
      frame-ancestors/embed surface, cache headers static vs dynamic).
- [ ] Cron routes fail closed unauthenticated (401) — and stay
      unscheduled (§7).
- [ ] Cold-start numbers recorded per §6.
- [ ] Rollback rehearsed (§8).

## 6. Cold-start measurement plan (once staging is live)

Warming is deliberately **off** so the numbers are honest.

1. Let the stack idle ≥30 minutes (Lambda containers recycle; also
   measure first-hit after a fresh deploy, which is guaranteed cold).
2. From a fixed external vantage, time TTFB + total for `/`,
   `/pricing`, and `/api/resume/score` (POST, synthetic resume/JD),
   5 cold samples each, then 20 warm samples. A tiny shell loop with
   `curl -w` is enough; record median/p95 for cold vs warm.
3. Cross-check with CloudWatch Logs: the server function's `REPORT`
   lines carry `Init Duration` (cold) vs `Duration` (warm) and billed
   GB-seconds — feed the real numbers back into the hosting spike
   model (`~/workspace/hosting-spike-jan2.md` assumptions: ~0.7 GB-s
   per render, ~90 GB-s per tailoring run).
4. Decision rule: if cold p95 on public pages is ≳2.5s, evaluate (a)
   SST `warm` count > 0 for the server function (costs a small,
   bounded amount — re-run the spike math first), (b) larger Lambda
   memory (more CPU per GB), or (c) fall back to the Cloudflare plan.
   No cutover conversation happens before these numbers exist.

## 7. Cron parity — staging fires NOTHING

The app has two Vercel Cron routes (`vercel.json`): `/api/cron/
generate-blog-post` (01:00 UTC) and `/api/cron/drip` (02:00 UTC). Both
require `Authorization: Bearer <CRON_SECRET>` and fail closed (401)
when it is unset.

- **Staging: no scheduler is created.** `sst.config.ts` defines no
  cron resources, and staging's `CRON_SECRET` (when set) is a fresh
  staging-only value. Staging can never fire against production data.
- **Production cutover (later, separate approval):** create two
  EventBridge Scheduler schedules with the same UTC times, each
  invoking a small invoker Lambda (Scheduler has no direct HTTPS
  target) that POSTs the route on the production domain with the
  production `Authorization: Bearer <CRON_SECRET>` header. The
  invoker and schedules get the `project=airesumetailor` tag.
- **Hard rule (same as the Cloudflare plan):** never run two
  schedulers at once. Vercel Cron is disabled in the same change
  window that enables EventBridge, or blog/drip double-fire.

## 8. Cost, budget alarm, rollback

- Expected staging cost: $0 inside Lambda's always-free tier (1M
  requests + 400K GB-s/mo — the account's existing Lambda usage is a
  few hundred requests/mo) plus pennies of CloudFront/S3/DynamoDB at
  staging traffic levels.
- Carry over the `infra/lambda-overflow/template.yaml` pattern: a
  $1/month AWS Budget on the `project=airesumetailor` cost-allocation
  tag with email alerts at 50%/100%. Create it once in the Billing
  console (it is account-level, not stack-level, so it is deliberately
  not in `sst.config.ts`).
- **Rollback = delete staging**: `npx sst remove --stage staging`
  (or the AWS console) removes the whole stack. Production is
  untouched throughout — it stays on Vercel, DNS never changes, and
  the Cloudflare staging Worker remains as the fallback target.
