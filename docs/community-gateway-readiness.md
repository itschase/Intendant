
### Reaction Roles pilot gate

The host may opt in a comma-separated subset of already keyed guilds via INTENDANT_REACTION_ROLE_GUILDS. This enables GUILD_MESSAGE_REACTIONS without requesting Message Content; the Worker separately needs COMMUNITY_REACTION_ROLES_ENABLED=true and guild intake opt-in. Sign and persist the normal reaction grant before checkpointing only for a configured guild. Do not store unconfigured reactions. Single removals and both bulk removal variants cancel pending grants without guessing individual actors or taking roles away. Before applying a grant the Worker rechecks the member, bot-authored message, live reaction, current rule and role safety. A definite 429 returns the item to the queue after the shared backoff; an ambiguous mutation is not replayed. Confirm custom/Unicode paths and the exact-member reaction cursor in an approved live test before enabling delivery.

References: [Gateway reaction events](https://docs.discord.com/developers/events/gateway-events#message-reaction-add), [Get Reactions](https://docs.discord.com/developers/resources/message#get-reactions).

### Statistics Channel refresh

Saved counters may be scheduled separately from private stats collection or Gateway intake. The existing minute tick does not rename them unless COMMUNITY_COUNTER_REFRESH_ENABLED=true and the owner has saved an interval. Confirm the first name manually and use dedicated public voice channels. The scheduler revalidates owner and channel, does nothing for unchanged counts, and pauses instead of overwriting an outside name change. A definite 429 uses the shared Discord backoff; an unconfirmed write needs manual reconciliation.


### Production: the Cloudflare-hosted receiver is retired

Production retains the old SQLite Durable Object only to clear legacy alarms. It does not connect to Discord or schedule announcement polling. Announcement delivery remains off until an approved external Gateway companion is live and verified. An outbound connection cannot hibernate on Cloudflare, so putting one back would repeat the shared duration-quota failure. See the [Cloudflare usage release gate](cloudflare-usage-release-gate.md).

Use one external receiver with durable event checkpoints, bounded reconnects, and explicitly managed guilds. Prove immediate Welcome, Boost, and Ban dispatch and a bounded Goodbye correlation and recovery path on the approved test server before enabling live delivery. A heartbeat proves connection, not a delivered message; verify the saved Discord message receipt.

### Reading the workspace status

Keep the receiver, intake, dispatcher, and saved announcement settings distinct. Managed receiver health reflects the connection check for the configured guild. External intake credentials only prove that the endpoint is configured; the owner workspace cannot confirm an external listener is connected. A configured receiver cannot dispatch for a guild outside the deployment scope. The preview and save actions do not post to Discord. An attempted send, including one with an unconfirmed outcome, is not a delivery receipt: use the recorded Discord message ID as the confirmation signal.

## Historical managed-receiver fixtures: staggered departures

The behavior below documents the retired receiver and local fixture evidence, not active production behavior. The external companion must satisfy the same timing and recovery requirements.

The managed Gateway gives each eligible departure its own 30-second window to pair it with a ban. It groups wake-ups that fall in the same 100 ms slot but does not collapse different due times into a single wake. For example, departures 15 seconds apart wake the dispatcher at approximately +30.1 and +45.1 seconds. The second departure no longer depends on the periodic recovery check solely because it followed the first. Welcome, Boost, and Ban retain their immediate dispatch wake after durable intake.

The in-memory wake is an optimization, not a receipt or a retry guarantee. Durable due times stay in D1, and periodic recovery still handles restarts, interrupted timers, bounded queue backlogs, and provider retry timing.

Reproduce locally with `npm test -- tests/announcement-departure-wake.test.ts`. No Discord post or rollout change is required.
## Retry evidence

When Discord explicitly returns HTTP 429, Intendant measures the wait from receipt of the response. Its per-delivery retry and guild cooldown use the same deadline. Work caused by a different member event cannot bypass an active cooldown. A timeout or a response that leaves acceptance uncertain is not a 429 and is not treated as permission to retry. See the [Discord rate-limit contract](https://docs.discord.com/developers/topics/rate-limits#exceeding-a-rate-limit).

The local member-announcement test uses a mock response arriving 2.5 seconds into a delivery attempt with a 1-second Retry-After. The expected deadline is 3.5 seconds from the start, and a new event cannot dispatch before that deadline. No live Discord message is needed.

## Historical managed-receiver fixtures: same-slot backlog recovery

A managed wake can run a second bounded pass if the first fills its planning or delivery batch. Eleven Goodbyes due in the same slot can now post in that wake rather than leaving the eleventh to the minute recovery schedule. Backlog alone earns at most two passes; excess work remains durable. If a new wake signal arrives during the second pass, it gets one final pass, without overlapping the current send. Signals during that final pass rely on the next wake or periodic recovery. Due-time, cooldown, intake, destination, and uncertain-send checks still apply.

The isolated D1 and mocked Discord cases in `tests/member-announcement-delivery.test.ts` verify eleven same-slot departures and a 21-departure backlog, with no real posts.

## Historical managed-receiver fixtures: reconnect catch-up

On a successful [Discord Gateway resume](https://docs.discord.com/developers/events/gateway#resuming), the managed receiver wakes dispatch once for a replay containing timestamped Welcome or Boost candidates, but only after the replay and the RESUMED checkpoint are durable. The usual freshness, screening, current rule, and later departure checks still apply. Untimestamped replayed departures and bans do not post. The periodic check remains the recovery path if the replay or wake is interrupted.

The companion transport fixture delays checkpoint persistence to prove the wake is not signaled early. The local D1 fixture verifies that eligible Welcome and Boost can post but a replayed join followed by a departure does not. Both use mocked transport only.

Delivery history and the selected event distinguish normal queueing, a Discord rate-limit retry, and exhausted retries. A pending rate-limited item can show its stored lower bound, not a promise that it will post at that time. A terminal failure shows no retry deadline. This uses existing history data and does not trigger a new attempt.

A terminal destination failure identifies what was observed at send time: changed owner, missing or unsupported destination, a Ban channel whose privacy could no longer be confirmed, or missing send or attachment capability. The selected event and history show the associated repair action. Older records retain their original generic reason. Review and save the settings for future events; repairing the destination does not resend an old failed announcement.

### Look up a recent announcement receipt

In a server owner's **Announcements → Delivery history**, open **Find a recent
message receipt** and paste the Discord message ID. A lookup checks only the
newest 100 recorded delivery entries for that server. It returns an exact
match only for a recorded sent receipt; a miss does not mean Discord never
received the message. The ID goes in the authenticated request header, not
the URL. The lookup uses the existing server and queue-time index, does not
advance history pages, and does not verify or send anything on Discord.
Fixture lookup uses loaded sample data only.

### If Announcements can no longer verify owner access

An explicit session or owner denial closes the editor and delivery history,
including any open receipt lookup. Unsaved edits from that open workspace are
cleared; saved settings are not modified. Sign in again if prompted, then use
**Retry access check** to load a fresh workspace. Temporary history errors
still label the previous result rather than clearing a valid draft, and a
destination-specific save error stays in the editor for correction. The access
check itself does not send, retry, or change any Discord message.

### Where to check delivery

**Announcements** is for settings, previews, and delivery history. Use **Issues**
to check the Discord connection, whether Intendant is listening and can post,
and the next action without closing any unsaved
edits. The Issues check is owner-only and reads only delivery status. It
does not modify settings or fetch message history. History and receipt lookup
remain available in Announcements. An off Welcome setting and a server being
outside the delivery rollout are separate blockers.
