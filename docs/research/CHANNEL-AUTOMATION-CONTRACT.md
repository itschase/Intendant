# Channel automation event contract

The channel planner is intentionally disconnected from production. The current Windows Gateway observes message creation for activity counts; Intendant does not expose an authenticated per-message automation ingress. This change does not subscribe to message content, send Discord requests, change existing Gateway behavior, or add settings that look operational before a delivery path exists.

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
