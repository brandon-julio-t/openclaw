#!/usr/bin/env bash
# Not for merge. 3 runs per revision and case, each on a fresh Gateway.
# Usage: OPENAI_API_KEY=... matrix.sh <base-checkout> <head-checkout> <runs-dir>
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; base="$1"; head="$2"; runs="$3"
for rev in ${REVS:-base head}; do for kase in ${CASES:-confirm correct}; do
  ( repo=$base; [ $rev = head ] && repo=$head
    for i in 1 2 3; do "$here/run-case.sh" "$repo" "$runs/$rev-$kase-$i" "$kase" 120 | sed "s/^/$rev #$i /"; done ) &
done; done; wait
