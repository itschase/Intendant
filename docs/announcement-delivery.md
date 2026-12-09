# Announcement delivery

**Production activation:** Automatic Welcome, Goodbye, Boost, and Ban posts are off unless the operator enables delivery after verifying the receiver. Keep COMMUNITY_ANNOUNCEMENTS_ENABLED as a dashboard-managed Worker variable; future code releases must not overwrite it. Saving enabled settings and rendering a preview still work; neither sends anything. A Discord channel webhook is an outbound sender, not a receiver for member events. Turning on a Discord intent alone does not start the receiver. The EF Limited Windows tray app is not Intendant's receiver.

## What must be working

| Check | Meaning |
| --- | --- |
| **Receiver** | An approved external Intendant companion holds the Discord Gateway connection, observes the appropriate events and resumes from saved checkpoints. Credentials configured in the dashboard do not prove the companion is connected. |
| **Server intake** | The companion has that server's scoped signing credentials; the Worker accepts and stores its signed events only after explicit guild intake opt-in. |
| **Delivery** (dispatcher) | The Worker only sends when enabled, the server is explicitly in scope, the event setting is on, and the bot can send to the saved channel. “Outside scope” means the server is absent from the Worker allowlist, not a Discord channel permission error. |
| **Receipt** | Review **Announcements > Delivery history** for the Discord message ID. An accepted intake, queued item, or unconfirmed attempt is not a sent post. Check the destination before retrying an uncertain outcome. |

Welcome, Boost, and Ban are event-driven when enabled and eligible; they should not wait for a recurring schedule. Goodbye has a deliberate 30-second correlation window so a confirmed ban does not also produce an ordinary Goodbye. The external receiver's delayed wake and recovery path must be proven before enabling it. Scheduled Embed Studio posts are a separate feature.

## Optional banner fallback

In **Announcements → Banner → Canvas**, enable **Send the message if the banner fails** for that event, then save. **Preview without banner** shows the fallback without posting. If a required image is missing or rendering fails, Intendant sends only the still-valid content to the saved destination. An image-only draft cannot post without its image. A Discord receipt still links to the message and delivery history labels it **Sent without banner**. Test sends always require the banner and report the error if it cannot be rendered. The switch is off by default and does not change Discord permission checks.

## Safe activation sequence

1. Leave production delivery off while validating the external companion with mock transport and an approved test server. Confirm the Discord intents, per-server intake, separate host and scoped credentials, one owner per shard, restart checkpoints, and bounded reconnects.
2. Verify the Worker is allowed to dispatch for that server and each enabled event has its intended destination. Ban destinations must stay private. Prove recovery of delayed Goodbye and distinguish definite rate limits from uncertain sends. Do not add back the outbound Cloudflare Gateway or the retired minute trigger.
3. When expressly approved for a live pilot, test an actual join, leave, boost and ban in the approved guild. Record the elapsed time and one Discord receipt for each eligible event; verify a ban does not also produce an ordinary Goodbye. Confirm no cross-server posts. If anything fails, stop the pilot and diagnose the specific step before expanding.

### Offline release check

Run `npm test -- tests/member-announcement-delivery.test.ts tests/community-gateway-host.test.ts --hookTimeout=45000`. The signed-host fixture sends Goodbye and Welcome to **different** configured destinations, using the real intake signing adapter and departure scheduler with local D1 and mocked Discord. It confirms no Discord calls during the Goodbye hold, the exact message IDs returned by mocked Discord, and no duplicate post from a repeated wake or join event. This does not connect a Gateway, test a deployed configuration, or activate announcements.

Use the [event intake contract](community-events.md), [Gateway implementation notes](community-gateway-readiness.md), and [Cloudflare usage gate](cloudflare-usage-release-gate.md). For editing settings and artwork, see [Announcements and Banner Studio](announcement-banner-studio.md).
