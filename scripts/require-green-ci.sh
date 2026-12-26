#!/usr/bin/env bash
# Passes when the ci workflow succeeded on this commit, on any branch; waits while a run is still going; fails when
# every run of it failed or there is none (ADR-0036). A commit tested on its branch deploys at once.
#   scripts/require-green-ci.sh <commit sha>
set -euo pipefail
SHA=${1:?commit sha}; REPO=${GITHUB_REPOSITORY:-Moda141/Repo.io}
WAIT=${WAIT:-5400}; EVERY=${EVERY:-30}; GRACE=${GRACE:-180}   # seconds; GRACE: a new run may take a moment to appear
start=$SECONDS
while :; do
  if runs=$(gh api "repos/$REPO/actions/workflows/ci.yml/runs?head_sha=$SHA&event=push&per_page=50" \
      --jq '.workflow_runs[] | "\(.status) \(.conclusion // "-") \(.head_branch) \(.html_url)"'); then
    if grep -m1 "^completed success " <<<"$runs"; then echo "CI passed on $SHA"; exit 0; fi
    if ! grep -qv "^completed " <<<"${runs:-completed none}" && [ $((SECONDS - start)) -ge "$GRACE" ]; then
      echo "${runs:-no CI run for this commit}"; echo "NOT DEPLOYED: CI has not passed on $SHA" >&2; exit 1
    fi
  fi
  if [ $((SECONDS - start)) -ge "$WAIT" ]; then echo "NOT DEPLOYED: CI did not finish in time on $SHA" >&2; exit 1; fi
  sleep "$EVERY"
done
