#!/usr/bin/env bash
# Not for merge. Live proof for openclaw/openclaw#206765: a source-built Gateway
# with the private qa-channel transport attached to a QA Lab bus/UI, Knowledge as
# the memory slot and a real OpenAI model. The agent's exec tool finds this
# checkout's CLI as `openclaw` on PATH, so the knowledge-automation skill can run
# `openclaw automations add` against this Gateway.
#
# Build first:  OPENCLAW_BUILD_PRIVATE_QA=1 pnpm build && pnpm qa:lab:build
# Usage:        OPENAI_API_KEY=... scripts/proof-206765/start.sh <run-dir> <lab-port> <gateway-port>
# Then:         scripts/proof-206765/ask.sh <lab-port> "<request>"
set -euo pipefail

repo="$(cd "$(dirname "$0")/../.." && pwd)"
run="${1:?run dir (on disk, not tmpfs)}"
lab_port="${2:?lab port}"
gw_port="${3:?gateway port}"
: "${OPENAI_API_KEY:?OPENAI_API_KEY is required}"
model="${PROOF_MODEL:-openai/gpt-6-astra}"

mkdir -p "$run"/{home,state,bin,workspace,logs}
run="$(cd "$run" && pwd)"

# Synthetic source: one Markdown meeting note.
mkdir -p "$run/home/notes-export"
cat > "$run/home/notes-export/2026-11-28-supplier-sync.md" <<'EOF'
# Supplier sync, 28 Nov 2026

- Attendees: Dana (ops), Rui (purchasing)
- Decision: move the weekly produce order cut-off from Thursday 16:00 to Wednesday 18:00.
- Action: Rui sends the new cut-off to all growers by 2 Dec.
EOF

# The CLI the agent's shell finds. It talks to this Gateway through the
# inherited OPENCLAW_STATE_DIR / OPENCLAW_CONFIG_PATH.
cat > "$run/bin/openclaw" <<EOF
#!/usr/bin/env bash
exec node "$repo/openclaw.mjs" "\$@"
EOF
chmod +x "$run/bin/openclaw"

token="proof-$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
cat > "$run/openclaw.json" <<EOF
{
  "gateway": {
    "mode": "local",
    "bind": "loopback",
    "port": $gw_port,
    "auth": { "mode": "token", "token": "$token" },
    "controlUi": { "enabled": true }
  },
  "discovery": { "mdns": { "mode": "off" } },
  "plugins": {
    "slots": { "memory": "knowledge" },
    "entries": { "knowledge": { "enabled": true }, "qa-channel": { "enabled": true } }
  },
  "agents": {
    "defaults": { "workspace": "$run/workspace", "model": { "primary": "$model" } }
  },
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
EOF

common_env=(
  HOME="$run/home"
  OPENCLAW_STATE_DIR="$run/state"
  OPENCLAW_CONFIG_PATH="$run/openclaw.json"
  OPENCLAW_BUILD_PRIVATE_QA=1
  OPENCLAW_ENABLE_PRIVATE_QA_CLI=1
  PATH="$run/bin:$PATH"
  TZ=UTC
)

# QA Lab: bus + chat UI, no embedded gateway.
env "${common_env[@]}" nohup node "$repo/openclaw.mjs" qa ui --repo-root "$repo" \
  --port "$lab_port" --embedded-gateway disabled >"$run/logs/lab.log" 2>&1 &
echo $! >"$run/lab.pid"

for _ in $(seq 60); do curl -sf "http://127.0.0.1:$lab_port/health" >/dev/null && break; sleep 1; done
curl -sf "http://127.0.0.1:$lab_port/health" >/dev/null || { echo "lab did not start" >&2; exit 1; }

env "${common_env[@]}" OPENAI_API_KEY="$OPENAI_API_KEY" nohup node "$repo/openclaw.mjs" gateway run \
  >"$run/logs/gateway.log" 2>&1 &
echo $! >"$run/gateway.pid"

for _ in $(seq 180); do
  env "${common_env[@]}" openclaw gateway status --json >/dev/null 2>&1 && break
  sleep 2
done
echo "lab http://127.0.0.1:$lab_port  gateway pid $(cat "$run/gateway.pid")  lab pid $(cat "$run/lab.pid")"
