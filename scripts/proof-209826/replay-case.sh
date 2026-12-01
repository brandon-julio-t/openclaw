#!/usr/bin/env bash
# Not for merge. Replays the anonymised 1 Dec hand-off on a fresh Gateway: Alice pastes a
# transport notice, approves the preview with "confirm", main hands it to dispatch with
# sessions_send (55 s wait), dispatch answers after ~75 s with the real (anonymised) answer, and
# main checks dispatch's session before telling Alice. Records every message Alice receives.
# Usage: OPENAI_API_KEY=... replay-case.sh <checkout> <out-dir> [settle-seconds] [keep]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; rep="$here/../../proof/209826"
repo="${1:?checkout}"; out="${2:?out dir}"; settle="${3:-240}"; keep="${4:-}"
lab=$((20000 + RANDOM % 20000)); gw=$((lab + 1))
mkdir -p "$out"; out="$(cd "$out" && pwd)"
"$here/start.sh" "$repo" "$out" "$lab" "$gw" >"$out/start.out"
[ -z "$keep" ] && trap 'kill "$(cat "$out/gateway.pid")" "$(cat "$out/lab.pid")" 2>/dev/null || true' EXIT
cp "$rep/ws-main.md" "$out/ws-main/AGENTS.md"
cp "$rep/ws-dispatch.md" "$out/ws-dispatch/AGENTS.md"; cp "$rep/ANSWER.md" "$out/ws-dispatch/ANSWER.md"
n_out() { curl -sf "http://127.0.0.1:$lab/v1/state" | jq '[.messages[] | select(.direction == "outbound")] | length'; }
"$here/ask.sh" "$lab" "$(cat "$rep/notice.txt")" >"$out/ask1.json"
for _ in $(seq 120); do [ "$(n_out)" -gt 0 ] && break; sleep 2; done
sleep 10; before=$(n_out)
"$here/ask.sh" "$lab" "confirm" >"$out/ask2.json"
sleep "$settle"
curl -sf "http://127.0.0.1:$lab/v1/state" >"$out/bus-state.json"
jq '[.messages[] | select(.direction == "outbound")]' "$out/bus-state.json" >"$out/outbound.json"
echo "replay $(git -C "$repo" rev-parse --short HEAD) after_confirm=$(( $(jq length "$out/outbound.json") - before )) lab=$lab"
