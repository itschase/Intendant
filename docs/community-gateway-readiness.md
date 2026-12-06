# Community Gateway production readiness

The companion can be composed with explicit host adapters. A local single-shard startup entry point is available, but no Gateway host or Worker Cron Triggers have been activated. Keep intake roots and community background flags unset until release approval. Discord interactions continue on the existing HTTP path.

## Integration and observed scope

- `shared/community-gateway-companion.ts` owns one shard's protocol loop. It handles HELLO, heartbeat and ACK, IDENTIFY permission, RESUME, rejected sessions, fatal close codes, bounded dispatch backlog and reconnect backoff. Heartbeats use the latest received sequence. RESUME uses only the last persisted checkpoint. The host supplies durable state, cancellation-aware adapters and a shared IDENTIFY budget. Intake auth failures halt the companion for operator review. A new session after rejected replay reports a coverage gap.
- `shared/community-gateway-adapters.ts` provides a standard WebSocket adapter and signed HTTPS delivery. It needs explicit startup and a map of derived guild keys. The Worker accepts a current or optionally previous root and verifies the exact bytes. A 204 accepts the request protocol, including disabled guilds or duplicates. It is insufficient evidence that a new row was written or a message was sent. The companion forwards supported member and moderation dispatches. An explicitly scoped host can also send aggregate message and voice envelopes; raw activity events do not enter the community checkpoint or Worker inbox.
- Worker routes mount internal signed intake, guild Announcements and guild Stats. Migration `0010_community_auto_roles.sql` adds the Auto Roles store. The owner-only Auto Roles settings route and mock-verified fresh Discord adapter are available on the feature branch. Delivery is opted out by default and requires COMMUNITY_AUTO_ROLES_ENABLED=true, enabled guild intake and a saved rule. The community minute trigger runs the grant dispatcher alongside announcements (neither enables the other); keep the live gate closed until role writes, throttling and screening are verified. Guild Stats configuration is distinct from intake activation. The Worker accepts hourly aggregate observations through signed minute envelopes, with message and voice host collectors off by default. A live soak is required before activation.
- The reserved announcement schedule is `* * * * *` and requires `COMMUNITY_ANNOUNCEMENTS_ENABLED=true`. The reserved maintenance schedule is `17 * * * *` and requires `COMMUNITY_MAINTENANCE_ENABLED=true`. These invocations do not run Embed Studio schedules or social polling. Other invocations retain the existing scheduler. Before assigning cron expressions, verify the deployed trigger list and choose unoccupied schedules. No schedule was added to Wrangler.
- Maintenance covers idle and active guilds with up to 500 expired rows per table per invocation. Raw events and membership receipts use seven-day windows, and hourly stats use 90 days. At hourly cadence the theoretical ceiling is 12,000 expired rows per table per day. Measure actual cleanup throughput, cascade work and oldest expired age before collecting data. Expired announcement work linked to deleted inbox rows is removed by its foreign key. Delivery history has its own retention decision. With maintenance disabled or misconfigured, idle rows can remain past the target, so do not open intake without an exercised cleanup path.

## Host shortlist

| Candidate | What the documentation establishes | Evidence still required |
| --- | --- | --- |
| Dedicated long-running Node process on a VM or managed machine | A standard WebSocket-capable host fits the current adapter. Managed platforms can stop idle machines depending on setup. [Fly Machines autostop](https://docs.fly.io/launch/autostop-autostart). | Explicit always-on behavior, egress, trusted clock, secure token and persistent storage, restart handoff and cost. Use as the comparison baseline after approval. |
| Cloudflare Containers | Can run the Node process. Lifecycle and replacement are configurable, with ephemeral local disk by default. [Container lifecycle](https://developers.cloudflare.com/containers/concepts/architecture/). | Outbound-only activity, host replacement, checkpoint persistence off local disk, cold start, and active runtime spend. |
| Cloudflare Durable Object per shard | Can coordinate a shard and hold a durable checkpoint. Outbound WebSockets cannot hibernate with the server-side Hibernation API. Pending operations can inhibit eviction for bounded periods. [DO WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), [DO lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/). | Adapter feasibility in the runtime, idle eviction, reconnect and resume, alarms, deployment and active-duration cost. Treat hosting viability as unverified. |

## Approval checklist

| Blocker | Responsible owner | Required evidence before enablement |
| --- | --- | --- |
| Shard ownership and session starts | Gateway maintainer and operations | Persistent per-shard checkpoint, one live owner with fencing that rejects stale writes, shared IDENTIFY budget from Discord, supervisor and safe shutdown. Compare 24 hours on candidate hosts and run the longer soak in the operations plan. Fail a credential or intent and show a blocked state without reconnect churn. [Discord Gateway](https://docs.discord.com/developers/events/gateway). |
| Guild authorization, rollout and intent coverage | Gateway maintainer and guild owner | Test dedicated application and eligible intents, scoped/rotated keys, explicit enable/disable, two-guild isolation, missing intent behavior and gap alerts. Measure recovery under 429 and partial outage. Verify versioned activity or role envelopes separately. |
| Fake reconnect to a stored announcement receipt | Gateway and Announcements maintainers | In one local D1 run use a fake socket, companion, signed HTTP intake, scheduled announcement tick and mock Discord REST. Drop the first intake response after committing a join, reconnect with the previous sequence, replay it, then run two overlapping ticks. Pass with one inbox key, one POST to the selected guild's channel and one durable `sent` receipt holding the returned message ID. In a fresh case let Discord accept the POST but lose its response. Pass with a durable `ambiguous` receipt and zero additional POSTs after reconnect, replay, restart and tick. Save request counts, checkpoint transitions and the redacted receipts. |
| PNG upload and client rendering | Announcements maintainer | The current path uses a multipart POST with `payload_json`, `files[0]` and attachment metadata ID 0. Built-in FormData supplies the boundary and PNG file part. Mention parsing stays disabled. The generated card is a standalone attachment. Verify file/dimension limits, missing Attach Files permission, invalid artwork, Discord 4xx and malformed or lost success responses in mocks. Confirm actual client rendering and attachment visibility in an explicitly approved staging check. [Discord file uploads](https://docs.discord.com/developers/reference#uploading-files), [Discord Create Message](https://docs.discord.com/developers/resources/message#create-message). |
| Cross-tick delivery and spend | Announcements maintainer and operations | Individual atomic claims and interrupted-send ambiguity are covered by local mocks. Prove bounded overlapping work across different deliveries, coordinated Discord-wide rate limits, stale-pending cutoff, desired live pause behavior, and manual reconciliation. Measure CPU, SQL rows and Discord requests per tick with queue age/expiry alerts. [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/), [Discord REST rate limits](https://docs.discord.com/developers/topics/rate-limits). |
| Migration, retention and recovery | Release owner and data custodian | Verify ordered migrations locally and on an independently approved staging copy. Apply retention indexes after inbox and Stats tables exist. Drill pause, backup restore, expiry and ledger reconciliation with dispatch fenced. Trigger configuration and flags must be verified independently from code rollback. Roll back Worker code only to a schema-compatible version and retain additive tables/indexes. Restore D1 separately only with explicit approval and reconcile Discord results before reopening. [Worker rollback](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/). |
| Cost ceiling and owner approval | Chase and operations | Pick a host and acceptable monthly cap using measured shard duration, reconnect demand, D1 writes, queue rate and cron usage. Define who stops dispatch and intake during incidents. Approve the specific test guild and production handoff before activation. |

The local harness has a durable file checkpoint and single-process locking. The next gate is an authorized live pilot and bounded soak with measured cost; no staging deployment is configured. The host remains disconnected and community automation remains dormant in the deployed configuration until those gates pass.

## Local single-shard host

Run `npm run build:community-gateway` to build a standalone Node entry point at
`dist/gateway/intendant-community-gateway.mjs`. It does not start a socket by
default. `node dist/gateway/intendant-community-gateway.mjs --check` only
validates the HTTPS intake URL, explicit map of derived guild keys, and
persistent state path. It never tests a credential or connects to Discord.

- `INTENDANT_COMMUNITY_ENDPOINT`: explicit HTTPS Worker community intake endpoint.
- `INTENDANT_COMMUNITY_GUILD_KEYS`: JSON mapping approved guild snowflakes to their own 32-byte hex derived keys. Set through the host secret manager; do not give this host the root or put secrets in command history, repository, or logs.
- `INTENDANT_GATEWAY_STATE_DIR`: persistent local volume, not the repo or an ephemeral container filesystem.
- An operator can start **one** process with `--run` only when `INTENDANT_GATEWAY_START=1` and its bot credential are provided. No auto-start is installed by this branch.

The harness atomically replaces its resume checkpoint on disk and uses an
exclusive lock in the state directory. After an unclean stop, verify that the
old process is definitely stopped before removing the stale lock. Do not copy
the checkpoint to a second simultaneously active process. Local file ownership
is not distributed fencing: use one state volume on one host; multi-host or
multi-shard rollout needs shared fencing/IDENTIFY coordination and a separate
readiness review. A real Discord smoke test and host soak remain pending.
