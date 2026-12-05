# Stats integration handoff

## Dashboard

`CommunityStatsView` (**Stats**) and `StatisticsChannelsView` (**Statistics Channels**) are mounted in the explicit guild workspace; both are owner-only. Both take `{ guildId, client }`. The app supplies a stable authenticated client in live mode and an in-memory client in fixtures; fixture mode never contacts the production API. The token is the current authenticated session’s CSRF token. Scope both views to the current server owner. The API also checks current authority on every request.

The client targets `/api/guilds/:guildId/stats`. GET accepts `days` or explicit UTC hour boundaries. GET with `counter=1` returns the saved counter configuration, or null. Each metric has its own opt-in. PATCH changes one metric, saves up to 50 excluded channel IDs, or performs a counter preview/apply. DELETE requires the exact guild ID and disables private collection and removes private history. The separate public counter binding is outside that purge.

## Intake and coverage

Guild intake comes from `community_event_intake`. An accepted signed member event contributes one deduplicated hourly observation after membership collection is enabled, with no historical backfill. Missing membership data has unknown coverage. The dashboard shows observed joins and leaves and leaves other periods unobserved. Its intake label describes configuration, and does not measure connection health.

`/api/internal/community/events` accepts an additional signed `StatsMinuteEnvelope` from `shared/community-stats.ts`. Use the same guild-scoped signing and delivery adapter as member events. Feed only finalized one-minute UTC windows. Each envelope is one guild and one metric. The in-memory source summarizes by channel. Message totals count eligible messages and voice totals are participant milliseconds. An empty list reports a fully observed zero. Omit a whole minute when observation was incomplete or over quota. The worker rejects malformed envelopes and only stores hourly totals, coverage and receipt freshness. It does not write activity payloads into the member inbox.

Exclusions apply to new minutes at the next full minute covered by that settings version. The worker filters by exact channel ID before saving the aggregate. Historical contributions cannot be recomputed because observations discard channel IDs. One collector must own a guild’s minute. Retries use the same complete payload and are deduplicated at the UTC minute. The runtime integration still needs to opt in to the appropriate Gateway intents, schedule finalization, wire availability signals, and set the voice snapshot from trusted state before reporting complete data after a gap. Disable or invalidate the partial minute on disconnect, and leave it out even when an event arrives later. Apply local migrations 0006, 0007 and 0009 before exercising the shared intake. The existing maintenance integration includes expiration for stats rows and is controlled by the maintenance flag.

## Statistics Channels

The pilot adopts one existing public, dedicated locked voice channel per guild. The dry run performs reads and shows the current and proposed names. Apply rechecks the channel and the member-count sample before changing the name. Discord supplies an approximate member count. The route refuses missing permission, unsafe overwrites and stale previews. It limits writes, stores an uncertain outcome when Discord does not confirm a rename, and requires a fresh preview before any new attempt. Preview/apply actions use the owner’s session and CSRF checks. Fixture tests use mocked Discord requests.

Next slice after mount and membership verification is wiring the activity producer to the Gateway companion and checking observation gaps through controlled reconnects. Scheduled counter renames can follow after the team verifies a policy for freshness, external name edits, retry-after behavior and operator recovery.
