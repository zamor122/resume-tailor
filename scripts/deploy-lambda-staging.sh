#!/usr/bin/env bash
# Deploy the AWS Lambda STAGING stack (sst.config.ts, stage "staging").
#
# Why the config swap: SST/OpenNext resolve the OpenNext config by the
# fixed filename `open-next.config.ts`, but this repo's root config
# belongs to the Cloudflare adapter. For the duration of the SST run we
# swap in `open-next.aws.config.ts`, then restore the Cloudflare config
# byte-for-byte (trap runs on success, failure, and Ctrl-C).
#
# Credentials: none in this script. CI assumes
# arn:aws:iam::494168510482:role/muse-deployer via GitHub OIDC before
# calling this. Locally it uses whatever AWS credentials the caller has
# (Shayne's account) — there are no committed keys, ever.
#
# Usage: scripts/deploy-lambda-staging.sh [extra sst deploy args...]
set -euo pipefail
cd "$(dirname "$0")/.."

BACKUP="$(mktemp)"
cp open-next.config.ts "$BACKUP"
restore() {
  cp "$BACKUP" open-next.config.ts
  rm -f "$BACKUP"
}
trap restore EXIT

cp open-next.aws.config.ts open-next.config.ts
npx sst deploy --stage staging "$@"
