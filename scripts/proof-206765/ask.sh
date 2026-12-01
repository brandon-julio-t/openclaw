#!/usr/bin/env bash
# Send one owner message (sender "alice", direct conversation) into the QA Lab bus.
set -euo pipefail
lab_port="${1:?lab port}"
text="${2:?message text}"
jq -n --arg text "$text" \
  '{conversation: {id: "alice", kind: "direct"}, senderId: "alice", senderName: "Alice", text: $text}' |
  curl -sf -X POST "http://127.0.0.1:$lab_port/v1/inbound/message" \
    -H 'content-type: application/json' --data-binary @- | jq -c '.message | {id, timestamp}'
