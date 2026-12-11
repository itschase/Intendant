# Channel automation event contract

The generic automation and mirror planners are not wired to Discord. This branch also implements an opt-in **Sticky messages** path for the separately scoped Node Gateway host. It is disabled by default and does not configure any existing server or credential.

## Sticky messages pilot

- Apply migration 0047 and set the Worker variable `COMMUNITY_STICKY_MESSAGES_ENABLED=true` only for the pilot. A verified Administrator opens **Channel Directory → Check channels → Manage notices**, chooses an eligible text/announcement channel, writes the notice, sets a 60–3600 second interval and enables it. Saving alone never posts.
- Run an explicitly scoped Node Gateway with its existing standard community intake credential. Set `INTENDANT_STICKY_MESSAGE_CHANNELS` to a comma-separated list of up to 12 `guildId:channelId` pairs covered by its keys. This adds Discord's nonprivileged Guild Messages intent, never Message Content. If the intent set changes, archive the old Gateway checkpoint when the host is stopped, according to the existing host setup instructions. The paired Windows announcement-only credential is intentionally not enabled for this feature.
- For each opted-in channel the host sends at most one wake signal per minute. The signed envelope contains only three identifiers and a timestamp. The Worker claims the eligible wake with a conditional database update, suppresses all mentions, and only removes the previous tracked notice after confirming the new one. A disabled or cooling-down setting makes no Discord request.
- Failure to confirm a send or delete pauses further replacements. Inspect the exact Discord channel. Verify the new notice by message ID if it exists or verify the previous notice is gone. These actions read back exact receipts; they do not send or delete anything. If the status remains unknown, leave the notice paused. Do not turn it on for a large network until the first installation is rehearsed. No additional Cloudflare storage or schedules are required.

## What the planner handles

- Auto-reactions and optional per-post threads: produce independent actions for a recognized human-authored, ordinary message in the exact configured server and channel.
- Sticky messages: count only eligible posts, apply a configurable threshold and a quiet minimum interval, and plan a post with all mentions suppressed. When posting is unavailable the count saturates rather than creating a backlog.
- Guardrails: ignore bot, webhook, system, unknown, cross-channel and stale/repeated input; action IDs are deterministic per message and action, independent of a settings revision.

- Mirror routing rehearsal: the content-free planner requires live source and destination access, an equivalent-or-narrower audience, and explicit cross-server consent on a currently active link. An edit/delete can only target a confirmed receipt that matches the exact source and destination. No content or Discord I/O is implemented.

## Integration gates

1. Use opt-in signed Gateway intake with a server/channel allowlist. Send only identifiers and author classification for the above actions, with no message body, attachments or message-content intent. Use durable, bounded intake with a valid bot and channel permission check both when configuring and just before mutation. Treat source outage or capacity exhaustion as unavailable, not as an instruction to backfill.
2. Persist the source cursor and pending action identifiers atomically; scope cursor to the exact guild and channel and do not reset it on an edit. Pause cancels unsent work. A config revision or permission change invalidates queued actions. Reject an old pending receipt after timeout unless provider readback confirms what happened.
3. Advance sticky rotation only after Discord gives back the new message ID. Delete only the prior message recorded by this automation in the same channel, and only after the replacement succeeds. If send is uncertain, reconcile before retry. This avoids losing the previous notice and prevents repeated posts on reconnect.
4. Mirror is a separate data-sharing feature, not a variant of auto-reaction. Start disabled; only use explicitly configured endpoints with current destination authority, reject private-to-public routing by default, and suppress mentions. Require explicit separate consent for cross-server content. Track the original and exact destination message IDs for edits/deletes, prevent loops and bot/webhook relay, and do not acquire message content under this planner.
