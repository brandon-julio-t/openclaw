#!/usr/bin/env bash
# Starts an isolated proof stack: fake WhatsApp servers, alert receiver and the real Gateway
# from this checkout, all on loopback with a private OPENCLAW_HOME. Usage: start-stack.sh NAME BASEPORT
set -euo pipefail
NAME=$1; P=$2
HERE=$(cd "$(dirname "$0")" && pwd); REPO=${REPO:-$(cd "$HERE/../.." && pwd)}
ROOT=$HERE/$NAME; rm -rf "$ROOT"; mkdir -p "$ROOT/workspace"
export OPENCLAW_HOME=$ROOT/home HOME=$ROOT/home
STATE=$OPENCLAW_HOME/.openclaw; mkdir -p "$STATE"
node "$HERE/setup.mjs" "$ROOT/fake" "$STATE/credentials/whatsapp/default" >/dev/null
cat > "$STATE/openclaw.json" <<JSON
{
  "gateway": { "mode": "local", "port": $P, "bind": "loopback", "auth": { "mode": "token", "token": "proof-token" } },
  "agents": { "defaults": { "workspace": "$ROOT/workspace" } },
  "channels": { "whatsapp": { "allowFrom": ["+15550000002"] } },
  "cron": {
    "failureAlert": { "mode": "webhook", "to": "http://127.0.0.1:$((P+4))/alert" },
    "webhookSsrfPolicy": { "allowedHostnames": ["127.0.0.1"] }
  }
}
JSON
python3 - "$ROOT/workspace/report.png" <<'PY'
import sys,zlib,struct
def c(t,d): return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
raw=b''.join(b'\x00'+b'\x20\x80\xc0'*16 for _ in range(16))
open(sys.argv[1],'wb').write(b'\x89PNG\r\n\x1a\n'+c(b'IHDR',struct.pack('>IIBBBBB',16,16,8,2,0,0,0))+c(b'IDAT',zlib.compress(raw))+c(b'IEND',b''))
PY
export FAKE_WA_BAILEYS=$(readlink -f "$REPO/extensions/whatsapp/node_modules/baileys") FAKE_WA_DIR=$ROOT/fake FAKE_WA_WS_PORT=$((P+1)) FAKE_WA_MEDIA_PORT=$((P+2)) FAKE_WA_CONTROL_PORT=$((P+3))
node "$HERE/fake-wa-server.mjs" > "$ROOT/fake-wa.log" 2>&1 & echo $! > "$ROOT/pids"
ALERT_PORT=$((P+4)) node "$HERE/alert-receiver.mjs" > "$ROOT/alerts.log" 2>&1 & echo $! >> "$ROOT/pids"
sleep 1
cd "$REPO"
OPENCLAW_WHATSAPP_WEB_SOCKET_URL=ws://127.0.0.1:$((P+1))/ws/chat NODE_EXTRA_CA_CERTS=$ROOT/fake/media.crt \
  NODE_OPTIONS="--import $HERE/trust-fake-wa.mjs" \
  node scripts/run-node.mjs gateway run > "$ROOT/gateway.log" 2>&1 & echo $! >> "$ROOT/pids"
echo "$ROOT"
