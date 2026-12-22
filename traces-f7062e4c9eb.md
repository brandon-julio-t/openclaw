# Recorded traces, 2026-12-22 (UTC), current main and rebased branch

Each upload attempt tries two media hosts. Account and recipient numbers are made up. IDs are shortened. Main is `f7062e4c9eb`; the branch is `5a640e33ee2`, one commit on top of it.

## main f7062e4c9eb, scheduled announcement, 15-minute outage

```text
driver   19:05:47 outage starts: every media host rejects uploads
driver   19:06:30 run finished
driver   19:20:47 queue gave up during the outage: yes
driver   19:20:47 outage ends
driver   19:32:48 relays=0 upload requests=10
driver   {"status":"ok","completionStatus":"failed","deliveryStatus":"not-delivered","deliveryError":"WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED"}
driver   {"deliveryQueues":{"failed":[{"queueName":"outbound-prepared-v1","count":1,"oldestFailedAt":1797966994929,"retainedCount":1}]}}
fake-wa  19:05:53 upload reject
fake-wa  19:05:53 upload reject
fake-wa  19:05:58 upload reject
fake-wa  19:05:58 upload reject
fake-wa  19:06:09 upload reject
fake-wa  19:06:09 upload reject
fake-wa  19:06:29 upload reject
fake-wa  19:06:29 upload reject
fake-wa  19:16:32 upload reject
fake-wa  19:16:32 upload reject
gateway  19:16:36 [delivery-recovery] Outbound delivery retry: entry cron-direct-delivery:v1:cron:<job>:<run>:whatsapp::%2B15550000002: exceeded max retries and was moved to failed/
```

## main f7062e4c9eb, message send, 15-minute outage

```text
driver   19:05:32 outage starts: every media host rejects uploads
driver   19:05:50 message send exit 0
driver   19:20:32 queue gave up during the outage: yes
driver   19:20:32 outage ends
driver   19:32:33 relays=0 upload requests=10
driver   {"deliveryQueues":{"failed":[{"queueName":"outbound-prepared-v1","count":1,"oldestFailedAt":1797967118652,"retainedCount":1}]}}
cli      Delivery is pending: WhatsApp Media upload failed on all hosts. Do not resend it.
fake-wa  19:05:50 upload reject
fake-wa  19:05:50 upload reject
fake-wa  19:06:00 upload reject
fake-wa  19:06:00 upload reject
fake-wa  19:06:25 upload reject
fake-wa  19:06:25 upload reject
fake-wa  19:08:28 upload reject
fake-wa  19:08:29 upload reject
fake-wa  19:18:33 upload reject
fake-wa  19:18:33 upload reject
gateway  19:06:00 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  19:06:25 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  19:08:29 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  19:18:33 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  19:18:39 [delivery-recovery] Outbound delivery retry: entry <entry> exceeded max retries and was moved to failed/
```

## main f7062e4c9eb, control, scheduled announcement, uploads back after the run

```text
driver   19:05:43 outage starts: every media host rejects uploads
driver   19:06:29 run finished
driver   19:06:29 outage ends
driver   19:16:42 relays=1 upload requests=9
driver   {"status":"ok","completionStatus":"failed","deliveryStatus":"not-delivered","deliveryError":"WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED"}
driver   {"deliveryQueues":null}
fake-wa  19:05:52 upload reject
fake-wa  19:05:52 upload reject
fake-wa  19:05:57 upload reject
fake-wa  19:05:57 upload reject
fake-wa  19:06:08 upload reject
fake-wa  19:06:08 upload reject
fake-wa  19:06:28 upload reject
fake-wa  19:06:28 upload reject
fake-wa  19:16:30 upload accept
fake-wa  19:16:30 relay to 15550000002@s.whatsapp.net
gateway  19:16:37 [delivery-recovery] Outbound delivery retry: drained delivery cron-direct-delivery:v1:cron:<job>:<run>:whatsapp::%2B15550000002: on whatsapp
```

## branch 5a640e33ee2, scheduled announcement, 15-minute outage

```text
driver   19:05:47 outage starts: every media host rejects uploads
driver   19:06:30 run finished
driver   19:20:47 queue gave up during the outage: no
driver   19:20:47 outage ends
driver   19:32:48 relays=1 upload requests=11
driver   {"status":"ok","completionStatus":"failed","deliveryStatus":"not-delivered","deliveryError":"WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED"}
driver   {"deliveryQueues":null}
fake-wa  19:05:53 upload reject
fake-wa  19:05:53 upload reject
fake-wa  19:05:58 upload reject
fake-wa  19:05:58 upload reject
fake-wa  19:06:08 upload reject
fake-wa  19:06:08 upload reject
fake-wa  19:06:28 upload reject
fake-wa  19:06:28 upload reject
fake-wa  19:16:31 upload reject
fake-wa  19:16:31 upload reject
fake-wa  19:26:37 upload accept
fake-wa  19:26:37 relay to 15550000002@s.whatsapp.net
gateway  19:26:42 [delivery-recovery] Outbound delivery retry: drained delivery cron-direct-delivery:v1:cron:<job>:<run>:whatsapp::%2B15550000002: on whatsapp
```

## branch 5a640e33ee2, message send, 15-minute outage

```text
driver   19:05:30 outage starts: every media host rejects uploads
driver   19:05:50 message send exit 0
driver   19:20:30 queue gave up during the outage: no
driver   19:20:30 outage ends
driver   19:32:30 relays=1 upload requests=11
driver   {"deliveryQueues":null}
cli      Delivery is pending: WhatsApp Media upload failed on all hosts. Do not resend it.
fake-wa  19:05:49 upload reject
fake-wa  19:05:49 upload reject
fake-wa  19:05:58 upload reject
fake-wa  19:05:58 upload reject
fake-wa  19:06:24 upload reject
fake-wa  19:06:24 upload reject
fake-wa  19:08:26 upload reject
fake-wa  19:08:26 upload reject
fake-wa  19:18:30 upload reject
fake-wa  19:18:30 upload reject
fake-wa  19:28:35 upload accept
fake-wa  19:28:35 relay to 15550000002@s.whatsapp.net
gateway  19:05:58 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  19:06:24 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  19:08:26 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  19:18:30 [delivery-recovery] Outbound delivery retry: retry failed for entry <entry>: WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED
gateway  19:28:39 [delivery-recovery] Outbound delivery retry: drained delivery <entry> on whatsapp
```

## branch 5a640e33ee2, control, scheduled announcement, uploads back after the run

```text
driver   19:05:47 outage starts: every media host rejects uploads
driver   19:06:30 run finished
driver   19:06:30 outage ends
driver   19:16:43 relays=1 upload requests=9
driver   {"status":"ok","completionStatus":"failed","deliveryStatus":"not-delivered","deliveryError":"WhatsApp Media upload failed on all hosts | OPENCLAW_PLATFORM_MESSAGE_NOT_DISPATCHED"}
driver   {"deliveryQueues":null}
fake-wa  19:05:53 upload reject
fake-wa  19:05:53 upload reject
fake-wa  19:05:58 upload reject
fake-wa  19:05:58 upload reject
fake-wa  19:06:09 upload reject
fake-wa  19:06:09 upload reject
fake-wa  19:06:29 upload reject
fake-wa  19:06:29 upload reject
fake-wa  19:16:32 upload accept
fake-wa  19:16:32 relay to 15550000002@s.whatsapp.net
gateway  19:16:39 [delivery-recovery] Outbound delivery retry: drained delivery cron-direct-delivery:v1:cron:<job>:<run>:whatsapp::%2B15550000002: on whatsapp
```
