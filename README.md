# WhatsApp upload outage replay for openclaw/openclaw#227624

Runs the real Gateway, cron service, delivery queue and Baileys client from a checkout, on loopback, against a fake WhatsApp server whose media hosts can be told to reject uploads. Nothing reaches WhatsApp. The account and recipient numbers are made up.

## Run

Needs `jq`, `rg`, `curl`, `python3` and `openssl`. In a built OpenClaw checkout, copy these files to `.artifacts/wa-proof/`, then:

```bash
export REPO=$PWD
OUTAGE_SECONDS=900 .artifacts/wa-proof/run-long-outage.sh cron 43100 cron   # scheduled announcement, 15 min outage
OUTAGE_SECONDS=900 .artifacts/wa-proof/run-long-outage.sh send 43200 send   # openclaw message send --media
.artifacts/wa-proof/run-long-outage.sh short 43300 recovers                 # control: uploads back after 40 s
```

Each 15-minute case takes about 28 minutes. Without `OUTAGE_SECONDS`, the outage lasts until the queue gives up, as in the issue.

## Result

| Case, 15-minute outage | main `a4e0923a61f` | Branch `fix/delivery-recovery-outage-age` (`951d3a10337`) |
| --- | --- | --- |
| Scheduled announcement with an image | given up during the outage, 0 sent | sent once |
| `message send` with an image | given up during the outage, 0 sent | sent once |

[traces.md](traces.md) has the recorded traces. `trust-fake-wa.mjs` swaps the pinned WhatsApp root key for the fake server's; no send, upload or queue code is changed. `rows.mjs` prints the queue rows of a stopped run.

## No build or network needed

The queue behavior is also covered by a test on that branch:

```bash
pnpm test src/infra/outbound/delivery-queue.recovery-backoff.test.ts --maxWorkers=1
```

A rerun on main `f7062e4c9eb` and the rebased branch `5a640e33ee2` gave the same result: [traces-f7062e4c9eb.md](traces-f7062e4c9eb.md).
