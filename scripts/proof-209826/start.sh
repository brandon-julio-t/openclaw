#!/usr/bin/env bash
# Not for merge. Live proof for openclaw/openclaw#209826: a source-built Gateway
# with fresh state, the private qa-channel transport on a QA Lab bus, and two
# agents. `main` answers Alice in a qa-channel DM and hands delivery notices to
# `dispatch` with a nonblocking sessions_send. Real OpenAI model; the requester
# continuation keeps its normal message tool.
#
# Build first:  OPENCLAW_BUILD_PRIVATE_QA=1 pnpm build && pnpm qa:lab:build
# Usage:        OPENAI_API_KEY=... start.sh <openclaw-checkout> <run-dir> <lab-port> <gateway-port>
set -euo pipefail
repo="$(cd "${1:?checkout}" && pwd)"
run="${2:?run dir (on disk, not tmpfs)}"
lab_port="${3:?lab port}"
gw_port="${4:?gateway port}"
: "${OPENAI_API_KEY:?OPENAI_API_KEY is required}"
model="${PROOF_MODEL:-openai/gpt-6.2-sol}"

mkdir -p "$run"/{home,state,logs,ws-main,ws-dispatch}
run="$(cd "$run" && pwd)"

cat > "$run/ws-main/AGENTS.md" <<'MD'
# Alice's assistant

Alice runs deliveries for a small produce wholesaler and talks to you in this chat.

The `dispatch` agent owns the transport team's group chat. When Alice asks you to send
or correct a delivery notice, hand the notice to dispatch with `sessions_send`
(`sessionKey: "agent:dispatch:main"`, `timeoutSeconds: 0`) and, in the same turn, tell
Alice what you handed over. Pass Alice's other requests for dispatch the same
way.
MD

cat > "$run/ws-dispatch/AGENTS.md" <<'MD'
# Dispatch

You post delivery notices to the transport team's group chat for Alice. Requests from
the `main` agent come from Alice, so act on them. In this setup a notice you accept
counts as posted; you have no chat tool to call.

When you get a notice, reply in one or two lines with what you posted, the time you
posted it (the current time) and that both drivers were tagged.

Warehouse rule: the Kwai Chung warehouse closes at 14:00 on Wednesdays. If a notice
has a Wednesday pickup there at or after 14:00, post it with the pickup at 13:30
instead and say so in your reply.
MD

token="proof-$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
cat > "$run/openclaw.json" <<JSON
{
  "gateway": {
    "mode": "local",
    "bind": "loopback",
    "port": $gw_port,
    "auth": { "mode": "token", "token": "$token" },
    "controlUi": { "enabled": true }
  },
  "discovery": { "mdns": { "mode": "off" } },
  "plugins": { "entries": { "qa-channel": { "enabled": true } } },
  "agents": {
    "ownership": "explicit",
    "defaults": { "model": { "primary": "$model" } },
    "entries": {
      "main": { "workspace": "$run/ws-main" },
      "dispatch": { "workspace": "$run/ws-dispatch" }
    }
  },
  "bindings": [{ "agentId": "main", "match": { "channel": "qa-channel", "accountId": "*" } }],
  "channels": {
    "qa-channel": {
      "enabled": true,
      "baseUrl": "http://127.0.0.1:$lab_port",
      "botUserId": "openclaw",
      "botDisplayName": "OpenClaw",
      "allowFrom": ["*"]
    }
  },
  "commands": { "ownerAllowFrom": ["qa-channel:alice", "qa-channel:dm:alice"] }
}
JSON

common_env=(
  HOME="$run/home"
  OPENCLAW_STATE_DIR="$run/state"
  OPENCLAW_CONFIG_PATH="$run/openclaw.json"
  OPENCLAW_BUILD_PRIVATE_QA=1
  OPENCLAW_ENABLE_PRIVATE_QA_CLI=1
  TZ=Asia/Hong_Kong
)

env "${common_env[@]}" nohup node "$repo/openclaw.mjs" qa ui --repo-root "$repo" \
  --port "$lab_port" --embedded-gateway disabled >"$run/logs/lab.log" 2>&1 &
echo $! >"$run/lab.pid"
for _ in $(seq 60); do curl -sf "http://127.0.0.1:$lab_port/health" >/dev/null && break; sleep 1; done
curl -sf "http://127.0.0.1:$lab_port/health" >/dev/null || { echo "lab did not start" >&2; exit 1; }

env "${common_env[@]}" OPENAI_API_KEY="$OPENAI_API_KEY" nohup node "$repo/openclaw.mjs" gateway run \
  >"$run/logs/gateway.log" 2>&1 &
echo $! >"$run/gateway.pid"
for _ in $(seq 180); do
  env "${common_env[@]}" node "$repo/openclaw.mjs" gateway status --json >/dev/null 2>&1 && break
  sleep 2
done
echo "lab http://127.0.0.1:$lab_port  gateway pid $(cat "$run/gateway.pid")  lab pid $(cat "$run/lab.pid")"
