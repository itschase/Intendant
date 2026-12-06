# Intendant Durable Objects incident

## December 6, 2026 (ET)

Production held an outgoing Discord socket in Intendant's AnnouncementGateway Durable Object. Normal 10-minute rotations scheduled another alarm one second later. Opening the editor and the minute trigger could also wake it. Rotating a continuous outbound socket did not materially reduce metered duration.

Cloudflare GraphQL observations since 00:00 UTC were about 5,924 GB-seconds for Intendant AnnouncementGateway and 7,795 for Everfall RichPresenceGateway. Everfall's other two classes used about 31 combined. The account total was about 13,750 GB-seconds. Invocation counts were 811 for Intendant and 5,300 for Everfall. The invocation dataset reported 15 Intendant and 16 Everfall errors, but the available classifications do not identify each exception's cause. The 13,000 GB-second Workers Free daily threshold is separate from requests. Daily free limits reset at midnight UTC (7 p.m. ET on this date). Account analytics can lag, and containment cannot restore consumed capacity. [Cloudflare billing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [Durable Object metrics](https://developers.cloudflare.com/durable-objects/observability/metrics-and-analytics/).

Containment set only Intendant's announcement enable flag to false, preserved all other bindings, and removed its sole minute trigger. The configuration-only Worker version was 1d1cf3c0-d7d6-4ffa-a883-d75d68ab52fd. This paused automatic community announcements. Everfall and billing were untouched.

## Operator safeguards

- Keep the old class and binding for compatibility. The deployed replacement does not open sockets or schedule alarms. Existing alarm callbacks only clear the alarm. Dashboard reads and rule saves do not call the old receiver. The source config keeps announcement dispatch disabled and defines no triggers.
- Keep Discord event receipt, signed Worker intake, and delivery separate. Before opting a server into an external Node pilot, verify an existing approved host, private scoped credentials, a single shard owner and durable state, a persisted reconnect budget and manual stop, valid intents, account quota headroom, intake retention, and a bounded delivery/replay drill. Leave automatic delivery off until these gates pass. No account subscription changes are part of recovery.
- During a recurrence, read script and namespace request/duration metrics and verify active build, flags and triggers before editing. Compare periodic duration after containment and after the next provider reset. Check the affected bot's legitimate workflow separately. Do not infer recovery from a successful deployment. Do not replay ambiguous or expired delivery work.
