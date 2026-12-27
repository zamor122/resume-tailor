# Token Pass conversion (ART-148 / ART-149 / ART-150)

Product inference runs on the Vercel AI Gateway with a Token Pass **scoped**
key. A scoped key hard-stops instead of billing pay-as-you-go:

- **429** — 5-hour pacing window exhausted
- **403** — monthly allowance exhausted

Both surface as a user-facing "try again later" message
(`TokenPassLimitError`). While the flag is on there is **no fallback** to
legacy or pay-as-you-go providers. Existing providers are the fallback only
when the flag is off. A caller supplying its own API keys (BYO) keeps the
legacy path on its own dime.

## Routing (featured models only)

| Task | Model | Why |
| --- | --- | --- |
| audit / score / general | `deepseek/deepseek-v4.1-flash` | cheap featured |
| tailor | `zai/glm-5.3` | stronger, paid tailoring quality |
| fast | `zai/glm-5.3-flash` | cheap extraction/classification |

`moonshotai/kimi-k3` is allowlisted as an eval candidate. Any non-featured
model is refused before a request is made, so the scoped key can never bill
outside the Token Pass allowance. Model ids are env-overridable
(`TOKEN_PASS_MODEL_*`, e.g. to pin a dated snapshot) but still validated
against the featured allowlist.

## Guards

- **Response cache** by SHA-256 input hash (model + task + sampling options
  + cache version + prompt), in-memory, bounded, TTL
  `TOKEN_PASS_CACHE_TTL_SECONDS` (default 24h). Prompt content is never
  stored or logged — only its hash.
- **Per-user/IP quotas** per generate call, by tier (guest/free/paid),
  env-overridable (`TOKEN_PASS_QUOTA_*`). Actor identity comes from
  `enforceDistributedRateLimit` (user id or quota-normalized IP) or an
  explicit `options.quotaActor`.
- **Usage logging**: one structured `token_pass_usage` JSON line per call —
  model, task, tier, hashed actor fingerprint, token counts, estimated
  allowance burn, cache hit/miss, latency, status. No resume content.
- **Quality eval**: `npm run eval:token-pass` compares DeepSeek vs GLM 5.3
  on synthetic fixtures (mocked by default; `TOKEN_PASS_EVAL_LIVE=1` + key
  runs live). Scoring penalizes invented numbers hardest.

## Separate pools (ART-150)

- `airesumetailor-production` scoped key → product inference only, via
  `AI_GATEWAY_API_KEY` in the deployed app.
- `airesumetailor-agents` key → coding agents only. Never set it as
  `AI_GATEWAY_API_KEY`; development must not drain the product allowance.

## Enabling (Shayne)

1. In the Vercel dashboard (team **Quickly**) → AI Gateway / Token Pass,
   **recreate the `airesumetailor-production` scoped key** (its value was
   not captured when first created) and copy it once.
2. In the **domain-owning** Vercel project (Settings → Domains lists
   `airesumetailor.com` — not the other project attached to this repo),
   set env vars for Production:
   - `AI_GATEWAY_API_KEY` = the recreated scoped production key
   - `TOKEN_PASS_ENABLED` = `1`
3. Redeploy (env changes apply to new deployments only).
4. Verify: run one free audit (DeepSeek) and one tailoring (GLM 5.3);
   check `token_pass_usage` log lines show the expected models and no
   legacy provider calls. Optionally run `TOKEN_PASS_EVAL_LIVE=1
   npm run eval:token-pass` locally with the key to compare quality.
5. Rollback: set `TOKEN_PASS_ENABLED=0` (or remove it) and redeploy —
   existing providers resume immediately.

Until step 2, the flag defaults off and nothing changes in production.
