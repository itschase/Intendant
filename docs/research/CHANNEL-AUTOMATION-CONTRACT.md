# Channel automation event contract

The **Channel automations** and **Sticky messages** pilots use the explicitly scoped Node Gateway host. Operators configure them separately from Channel Directory. **Channel mirrors** offers a routing rehearsal.

## Channel automations pilot

- Apply migrations `0050_channel_automations.sql` and `0052_channel_reaction_sets.sql`. On the Worker, `COMMUNITY_CHANNEL_AUTOMATION_CHANNELS` accepts up to 12 explicit `guildId:channelId` pairs. Set the matching scope in the Node host through `INTENDANT_CHANNEL_AUTOMATION_CHANNELS`. Use that host's standard scoped intake credentials. The Windows announcement receiver keeps its existing scope. Empty scope blocks automation.
- A verified server Administrator checks Channel Directory, chooses an opted-in text or announcement channel, and saves up to five distinct Unicode or available unrestricted local emoji, a fixed thread name, or both. Pausing keeps the settings for review or removal. Saving does not react, start a thread, or replay existing posts.
- The host projects fresh ordinary posts from people into a signed, content-free envelope. The Worker checks the message snowflake time against the saved revision and claims one post per channel per configured interval. The minimum is 30 seconds for a single reaction or thread and five minutes for multiple reactions. The maximum is one hour. It stores one receipt per action before contacting Discord. Bursts can skip posts. The host bounds in-flight intake and drops excess wakes.
- Existing basic settings keep their original behavior and receipts. Advanced configurations disable the legacy enable field so a Worker rollback pauses them safely.
- The Worker verifies current bot access and exact channel ownership. A new settings revision invalidates unfinished actions after the next check. An existing thread is recorded independently of a reaction. A rate limit extends the channel's cooldown for future posts. Ambiguous actions remain unconfirmed and are left for inspection in Discord. There is no automatic retry or replay.
- Review recent outcomes in **Channel automations**. The dashboard shows up to 30 receipts from the last hour. Old receipts are pruned for each active channel as it claims new events. The saved cursor and message freshness protect against replay after pruning.

## Sticky messages pilot

- Apply migration 0047 and set the Worker variable `COMMUNITY_STICKY_MESSAGES_ENABLED=true` only for the pilot. A verified Administrator opens **Channel Directory → Check channels → Manage notices**, chooses an eligible text/announcement channel, writes the notice, sets a 60–3600 second interval and enables it. Saving alone never posts.
- Run an explicitly scoped Node Gateway with its existing standard community intake credential. Set `INTENDANT_STICKY_MESSAGE_CHANNELS` to a comma-separated list of up to 12 `guildId:channelId` pairs covered by its keys. This adds Discord's nonprivileged Guild Messages intent, never Message Content. If the intent set changes, archive the old Gateway checkpoint when the host is stopped, according to the existing host setup instructions. The paired Windows announcement-only credential is intentionally not enabled for this feature.
- For each opted-in channel the host sends at most one wake signal per minute. The signed envelope contains only three identifiers and a timestamp. The Worker claims the eligible wake with a conditional database update, suppresses all mentions, and only removes the previous tracked notice after confirming the new one. A disabled or cooling-down setting makes no Discord request.
- Failure to confirm a send or delete pauses further replacements. Verify a candidate by message ID. Recovery requires Discord to show the exact channel, bot author, content, timestamp and matching send nonce. If Discord omits the nonce, the candidate remains unconfirmed. The older notice's cleanup check requires Discord's exact unknown-message result. These recovery checks use readback only. Pausing before cleanup leaves the prior notice in place.

## What the planner handles

- Auto-reactions and optional per-post threads: produce independent actions for a recognized human-authored, ordinary message in the exact configured server and channel.
- Sticky messages: count only eligible posts, apply a configurable threshold and a quiet minimum interval, and plan a post with all mentions suppressed. When posting is unavailable the count saturates rather than creating a backlog.
- Guardrails: ignore bot, webhook, system, unknown, cross-channel and stale/repeated input; action IDs are deterministic per message and action, independent of a settings revision.

- Mirror routing rehearsal: the content-free planner requires live source and destination access, an equivalent-or-narrower audience, and explicit cross-server consent on a currently active link. An edit/delete can only target a confirmed receipt that matches the exact source and destination. No content or Discord I/O is implemented.

## Remaining gates

1. Prove the dual-scope Gateway pilot in an authorized disposable server. Verify present bot permissions, custom emoji availability, thread receipts, signed intake and pauses. The fixtures test Discord response contracts.
2. Mirror delivery requires approved Message Content access, explicit content consent from both endpoints, verified equivalent or narrower audience, and an exact destination receipt. Keep it unavailable until those prerequisites and a one-way create flow are independently verified. Archiving, bidirectional delivery, attachments, edits and deletions need their own acceptance checks.
