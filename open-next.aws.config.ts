import type { OpenNextConfig } from "@opennextjs/aws/types/open-next";

// OpenNext config for the AWS (Lambda) target — STAGING ONLY (ART-151
// follow-on, Jan 2027 hosting decision: Lambda is the primary target host;
// Cloudflare Workers is the fallback; production stays on Vercel until
// Shayne approves a cutover).
//
// This file is NOT the default config. The repo-root `open-next.config.ts`
// belongs to the Cloudflare adapter (`@opennextjs/cloudflare`) and is left
// untouched so `npm run cf:build` keeps working. The two adapters share
// the `.open-next/` output directory name, so never run both builds into
// the same checkout state without a clean in between.
//
// Local AWS build check (no deploy, no AWS credentials needed):
//   npm run aws:build:staging
// which runs: open-next build --config-path ./open-next.aws.config.ts
//
// Deploys go through SST (sst.config.ts), which drives this same
// OpenNext build. scripts/deploy-lambda-staging.sh swaps this file into
// the default `open-next.config.ts` path for the duration of the SST
// run, because SST/OpenNext resolve the config by that fixed filename.
//
// Defaults are deliberate: the default (buffered) Lambda wrapper and the
// standard S3/DynamoDB/SQS ISR plumbing that SST provisions. Streaming
// routes (humanize/stream, futureproof/generate) are a staging
// verification item — see docs/lambda-staging.md §5 — before any
// wrapper override is considered.
const config = {
  default: {},
} satisfies OpenNextConfig;

export default config;
