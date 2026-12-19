#!/usr/bin/env bash
# Every media host rejects uploads until the recovery queue gives up, then uploads work again.
# Usage: REPO=<checkout> run-long-outage.sh NAME BASEPORT cron|send|recovers
#   cron      scheduled announcement, outage outlasts the retries
#   send      `openclaw message send`, outage outlasts the retries
#   recovers  control: scheduled announcement, uploads work again before the last retry
# OUTAGE_SECONDS=900 ends a cron or send outage after that long, whatever the queue did, then
# watches WATCH_SECONDS (default 720, longer than one 10-minute retry wait) for a late send.
set -uo pipefail
NAME=$1; P=$2; MODE=$3
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$("$HERE/start-stack.sh" "$NAME" "$P") || exit 1
trap 'kill $(cat "$ROOT/pids") 2>/dev/null' EXIT
export OPENCLAW_HOME=$ROOT/home HOME=$ROOT/home
CTL=http://127.0.0.1:$((P+3))
oc() { (cd "$REPO" && timeout 600 node scripts/run-node.mjs "$@"); }
note() { echo "$(date -u +%T) $*" | tee -a "$ROOT/timeline.txt"; }
wait_for() { for ((i = 0; i < $1; i++)); do rg -q -- "$2" "$3" 2>/dev/null && return 0; sleep 1; done; note "timed out waiting for: $2"; return 1; }
wait_for 300 '"event":"login"' "$ROOT/fake-wa.log" && wait_for 120 'Listening for WhatsApp inbound' "$ROOT/gateway.log" || exit 1
if [ "$MODE" != send ]; then
  oc automations create "0 0 1 1 *" --name "Daily report" \
    --command "printf 'Daily report\nMEDIA:$ROOT/workspace/report.png\n'" \
    --announce --channel whatsapp --to "+15550000002" --json > "$ROOT/create.json" 2> "$ROOT/create.err"
  ID=$(jq -r .id "$ROOT/create.json")
fi
curl -s "$CTL/upload-mode?mode=reject" > /dev/null; note "outage starts: every media host rejects uploads"; OUTAGE_START=$SECONDS
if [ "$MODE" = send ]; then
  oc message send --channel whatsapp --target "+15550000002" --message "Daily report" --media "$ROOT/workspace/report.png" > "$ROOT/send.out" 2>&1
  note "message send exit $?"
else
  oc automations run "$ID" --wait > "$ROOT/run.json" 2>&1
  note "run finished"
fi
if [ "$MODE" = recovers ]; then
  curl -s "$CTL/upload-mode?mode=accept" > /dev/null; note "outage ends"
  wait_for 900 '"event":"relay"' "$ROOT/fake-wa.log"; sleep 10
elif [ -n "${OUTAGE_SECONDS:-}" ]; then
  LEFT=$((OUTAGE_SECONDS - (SECONDS - OUTAGE_START))); sleep $((LEFT > 0 ? LEFT : 0))
  note "queue gave up during the outage: $(rg -q 'moved to failed/|moving to failed/' "$ROOT/gateway.log" && echo yes || echo no)"
  curl -s "$CTL/upload-mode?mode=accept" > /dev/null; note "outage ends"
  sleep "${WATCH_SECONDS:-720}"
else
  wait_for 1200 'moved to failed/|moving to failed/' "$ROOT/gateway.log"; note "recovery queue gave up"
  curl -s "$CTL/upload-mode?mode=accept" > /dev/null; note "outage ends"
  sleep "${WATCH_SECONDS:-60}" # the queue is scanned every 5 s
fi
note "relays=$(rg -c '"event":"relay"' "$ROOT/fake-wa.log" || echo 0) upload requests=$(rg -c '"event":"upload"' "$ROOT/fake-wa.log")"
[ "$MODE" = send ] || oc automations runs --id "$ID" --json 2> /dev/null | jq -c '(.entries // .runs)[0] | {status, completionStatus, deliveryStatus, deliveryError}' | tee -a "$ROOT/timeline.txt"
oc health --json 2> /dev/null | jq -c '{deliveryQueues}' | tee -a "$ROOT/timeline.txt"
