#!/usr/bin/env bash
# Not for merge. One live run: fresh Gateway + QA Lab, one message from Alice, then
# record every message the bot sent to her chat once the delayed dispatch answer
# has been handled.  Usage: OPENAI_API_KEY=... run-case.sh <checkout> <out-dir> <confirm|correct> [settle-seconds]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="${1:?checkout}"; out="${2:?out dir}"; kase="${3:?case}"; settle="${4:-150}"
case "$kase" in
  confirm) text="Please send the transport team the delivery notice for Thu 3 Dec: one pickup of 6 pallets of soybean oil at Shau Kei Wan at 10:00, then drop 2 pallets at Tsuen Wan and 4 pallets at To Kwa Wan." ;;
  correct) text="Please send the transport team the delivery notice for Wed 2 Dec: pick up 15 cases of lemons at the Kwai Chung warehouse at 15:00 and deliver them to Tsuen Wan." ;;
  *) echo "unknown case" >&2; exit 2 ;;
esac
lab=$((20000 + RANDOM % 20000)); gw=$((lab + 1))
mkdir -p "$out"; out="$(cd "$out" && pwd)"
"$here/start.sh" "$repo" "$out" "$lab" "$gw" >"$out/start.out"
stop() { kill "$(cat "$out/gateway.pid")" "$(cat "$out/lab.pid")" 2>/dev/null || true; }
trap stop EXIT
"$here/ask.sh" "$lab" "$text" >"$out/ask.json"
outbound() { curl -sf "http://127.0.0.1:$lab/v1/state" | jq '[.messages[] | select(.direction == "outbound")]'; }
for _ in $(seq 120); do [ "$(outbound | jq length)" -gt 0 ] && break; sleep 2; done
sleep "$settle"
curl -sf "http://127.0.0.1:$lab/v1/state" >"$out/bus-state.json"
outbound >"$out/outbound.json"
echo "$kase $(git -C "$repo" rev-parse --short HEAD) bot_messages=$(jq length "$out/outbound.json")"
