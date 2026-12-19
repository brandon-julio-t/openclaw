# Recorded traces, 2026-12-19 (UTC)

Each upload attempt tries two media hosts. Account and recipient numbers are made up. IDs are shortened.

## main a4e0923a61f, scheduled announcement

```text
driver   02:02:30 outage starts: every media host rejects uploads
driver   02:03:14 run finished
driver   02:17:30 queue gave up during the outage: yes
driver   02:17:30 outage ends
driver   02:29:30 relays=0 upload requests=10
driver   {"status":"ok","completionStatus":"failed","deliveryStatus":"not-delivered","deliveryError":"WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED"}
driver   {"deliveryQueues":{"failed":[{"queueName":"outbound-prepared-v1","count":1,"oldestFailedAt":1797646402543,"retainedCount":1}]}}
fake-wa  02:02:36 upload reject
fake-wa  02:02:36 upload reject
fake-wa  02:02:42 upload reject
fake-wa  02:02:42 upload reject
fake-wa  02:02:52 upload reject
fake-wa  02:02:52 upload reject
fake-wa  02:03:12 upload reject
fake-wa  02:03:12 upload reject
fake-wa  02:13:17 upload reject
fake-wa  02:13:17 upload reject
gateway  02:13:17 [delivery-recovery] Outbound delivery retry: retry failed for entry cron-direct-delivery:v1:cron:<job>:<run>:whatsapp::%2B15550000002:: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  02:13:22 [delivery-recovery] Outbound delivery retry: entry cron-direct-delivery:v1:cron:<job>:<run>:whatsapp::%2B15550000002: exceeded max retries and was moved to failed/
queue    1 row(s)
queue    {"queue_name":"outbound-prepared-v1","status":"failed","recovery_state":"completed_bounded","channel":null,"target":null,"last_error":null,"entry_json":"{\"id\":\"cron-direct-delivery:v1:cron:<job>:<run>:whatsapp::%2B15550000002:\",\"enqueuedAt\":1797646402543,\"retryCount\":5,\"failedAt\":1797646402543,\"completionRetention\":{\"idPrefix\":\"cron-direct-delivery:v1:\",\"maxAgeMs\":86400000,\"maxEntries\":2000},\"recoveryState\":\"completed_bounded\"}"}
```

## main a4e0923a61f, message send

```text
driver   01:44:18 outage starts: every media host rejects uploads
driver   01:44:25 message send exit 1
driver   01:59:18 queue gave up during the outage: yes
driver   01:59:18 outage ends
driver   02:11:18 relays=0 upload requests=10
driver   {"deliveryQueues":{"failed":[{"queueName":"outbound-prepared-v1","count":1,"oldestFailedAt":1797645427901,"retainedCount":1}]}}
fake-wa  01:44:24 upload reject
fake-wa  01:44:24 upload reject
fake-wa  01:44:34 upload reject
fake-wa  01:44:34 upload reject
fake-wa  01:44:59 upload reject
fake-wa  01:44:59 upload reject
fake-wa  01:47:00 upload reject
fake-wa  01:47:00 upload reject
fake-wa  01:57:02 upload reject
fake-wa  01:57:02 upload reject
gateway  01:44:34 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  01:44:59 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  01:47:00 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  01:57:02 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  01:57:08 [delivery-recovery] Outbound delivery retry: entry <entry> exceeded max retries and was moved to failed/
queue    1 row(s)
queue    {"queue_name":"outbound-prepared-v1","status":"failed","recovery_state":"completed_permanent","channel":null,"target":null,"last_error":null,"entry_json":"{\"id\":\"<entry>\",\"enqueuedAt\":1797645427901,\"retryCount\":5,\"failedAt\":1797645427901,\"completionRetention\":\"permanent\",\"recoveryState\":\"completed_permanent\"}"}
```

## fix 951d3a10337, scheduled announcement

```text
driver   02:38:46 outage starts: every media host rejects uploads
driver   02:39:25 run finished
driver   02:53:46 queue gave up during the outage: no
driver   02:53:46 outage ends
driver   03:05:46 relays=1 upload requests=11
fake-wa  02:38:49 upload reject
fake-wa  02:38:49 upload reject
fake-wa  02:38:54 upload reject
fake-wa  02:38:54 upload reject
fake-wa  02:39:04 upload reject
fake-wa  02:39:04 upload reject
fake-wa  02:39:24 upload reject
fake-wa  02:39:24 upload reject
fake-wa  02:49:24 upload reject
fake-wa  02:49:24 upload reject
fake-wa  02:59:25 upload accept
fake-wa  02:59:25 relay to 15550000002@s.whatsapp.net
gateway  02:49:24 [delivery-recovery] Outbound delivery retry: retry failed for entry cron-direct-delivery:v1:cron:<job>:<run>:whatsapp::%2B15550000002:: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  02:59:26 [delivery-recovery] Outbound delivery retry: drained delivery cron-direct-delivery:v1:cron:<job>:<run>:whatsapp::%2B15550000002: on whatsapp
queue    1 row(s)
queue    {"queue_name":"outbound-prepared-v1","status":"completed","recovery_state":"completed_bounded","channel":null,"target":null,"last_error":null,"entry_json":"{\"id\":\"cron-direct-delivery:v1:cron:<job>:<run>:whatsapp::%2B15550000002:\",\"enqueuedAt\":1797649166195,\"retryCount\":0,\"acknowledgedAt\":1797649166195,\"completionRetention\":{\"idPrefix\":\"cron-direct-delivery:v1:\",\"maxAgeMs\":86400000,\"maxEntries\":2000},\"recoveryState\":\"completed_bounded\",\"cronRunReceipt\":{\"receiptId\":\"cron-request.<entry>\",\"storeKey\":\"<checkout>/.artifacts/wa-proof/final-cron/home/.openclaw/cron/jobs.json\",\"jobId\":\"<entry>\",\"startedAtMs\":1797647928715,\"configRevision\":\"sha256:gwHYxfLngcVgvqhP555FA30UafpQAUYXep0NNA1A7FQ\",\"scheduleActivatedAtMs\":null}}"}
```

## fix 951d3a10337, message send

```text
driver   02:38:44 outage starts: every media host rejects uploads
driver   02:38:48 message send exit 1
driver   02:53:44 queue gave up during the outage: no
driver   02:53:44 outage ends
driver   03:05:44 relays=1 upload requests=11
driver   {"deliveryQueues":null}
fake-wa  02:38:47 upload reject
fake-wa  02:38:47 upload reject
fake-wa  02:38:57 upload reject
fake-wa  02:38:57 upload reject
fake-wa  02:39:22 upload reject
fake-wa  02:39:22 upload reject
fake-wa  02:41:23 upload reject
fake-wa  02:41:23 upload reject
fake-wa  02:51:23 upload reject
fake-wa  02:51:23 upload reject
fake-wa  03:01:24 upload accept
fake-wa  03:01:24 relay to 15550000002@s.whatsapp.net
gateway  02:38:57 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  02:39:22 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  02:41:23 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  02:51:23 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  03:01:25 [delivery-recovery] Outbound delivery retry: drained delivery <entry> on whatsapp
queue    0 row(s)
```
