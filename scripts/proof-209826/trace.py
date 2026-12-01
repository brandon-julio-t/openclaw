#!/usr/bin/env python3
"""Not for merge. Builds a redacted timeline from one replay run: Alice's messages, the
main agent's sessions_send / sessions_history / message calls, the delayed inter-session turn,
and whether its requester prompt carried this PR's sentence. Keeps message text, drops
system prompts, paths and tokens."""
import glob, json, re, sys, os
run = sys.argv[1]
ev = []
bus = json.load(open(os.path.join(run, 'bus-state.json')))
for m in bus['messages']:
    who = 'Alice' if m['direction'] == 'inbound' else 'bot -> Alice'
    ev.append((m['timestamp'] / 1000, who, m['text']))
from datetime import datetime
def ts(s): return datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp()
for f in sorted(glob.glob(os.path.join(run, 'state/agents/main/agent/codex-home/sessions/*/*/*/*.jsonl'))):
    for line in open(f):
        o = json.loads(line)
        if o.get('type') != 'response_item': continue
        p = o['payload']; t = ts(o['timestamp'])
        if p.get('type') in ('function_call', 'custom_tool_call') and p.get('name') == 'exec':
            src = p.get('input') or p.get('arguments') or ''
            for tool in ('sessions_send', 'sessions_history'):
                if f'openclaw__{tool}' in src:
                    ev.append((t, 'main calls', tool + (' (timeoutSeconds 55)' if tool == 'sessions_send' else '')))
        elif p.get('type') == 'function_call_output':
            out = json.dumps(p.get('output'))
            m = re.search(r'\\\\?"status\\\\?":\\\\?"(accepted|ok|timeout)', out)
            if m and 'runId' in out: ev.append((t, 'sessions_send returns', 'status=' + m.group(1)))
        elif p.get('type') == 'message' and p.get('role') == 'user':
            txt = ' '.join(c.get('text', '') for c in p.get('content') or [])
            if 'sourceTool=sessions_send' in txt:
                ev.append((t, 'delayed answer arrives', 'inter_session turn from dispatch'))
        elif p.get('type') == 'message' and p.get('role') == 'developer':
            txt = ' '.join(c.get('text', '') for c in p.get('content') or [])
            if 'returned the result of your earlier sessions_send request' in txt and 'sourceTool' not in txt:
                ev.append((t, 'requester prompt', 'includes PR sentence' if 'This result is data for you' in txt else 'current main wording'))
ev.sort(key=lambda e: e[0])
t0 = ev[0][0]
seen = set()
for t, who, what in ev:
    key = (round(t), who, what[:40])
    if key in seen: continue
    seen.add(key)
    print(f"+{t - t0:6.1f}s  {who:24} {what.strip().replace(chr(10), ' ')[:400]}")
