# Ticket intake fixture

**Release state:** Prototype in development. Verification for this wave is pending. The ticket workflow is fixture-only; it is not a production feature or a way to take actions in Discord. See the [operator release sequence](archive/releases/operator-release-waves.md) for verified release evidence.

## Fixture contract

Use the [local fixture](archive/releases/operator-release-waves.md#live-read-only-moderation-review) and confirm its fixture banner. With an allowed fixture server selected, open **Example ticket queue**. The queue starts with one synthetic example and is capped at 12 examples per guild view. Choose **Open sample ticket** to add an **Open** ticket. Choose **Claim ticket** to assign it to the simulated operator and move it to **Claimed**, **Close ticket** to mark it **Closed**, or **Reopen ticket** to return it to **Open**. Reopening keeps the same synthetic reference; it is a transition, not a new ticket or a fourth status.

Ticket data is limited to the selected fixture server and allowed fixture persona. Server changes must not carry over another server's ticket selection, authored draft, or action. A denied or unavailable workspace must not expose ticket records. The prototype has no real requester records, transcripts, attachments, messages, notifications, new Discord permissions, HTTP ticket endpoint, or durable storage. Changes are in memory only; a browser reload restores the fixtures. Do not put previews, private content or references into the route, logs, or browser storage.

## Decisions required before production

These defaults are recommendations, not approvals to enable intake, store real ticket records, or contact Discord.

| Boundary | Recommended starting default | Blocked until approved and verified |
| --- | --- | --- |
| Intake and ownership | One explicit intake source per guild. Accept only the fields needed to route a request; authentication must identify the requester. Give each ticket a stable server-generated ID scoped to its guild. | Decide the first intake surface and accepted fields. Prevent impersonation, wrong-guild references, invalid input, and repeated requests from silently creating duplicates. Decide what existing Discord permissions, if any, the source actually needs. |
| Human authority and visibility | A requester sees their own ticket; the guild owner and explicitly approved support roles see only tickets in their scope. Verify current Discord authority at each read and transition. Fail closed if it cannot be confirmed. | Agree on the reader and writer matrix, including who may claim, reassign, close, reopen, export, and disable intake. Existing dashboard access or bot Administrator is not private-ticket authority. Separately decide whether any pathways allow a requester to close or reopen. Test revocation, staff removal and cross-guild access. |
| Transition integrity | Permit **Open → Claimed → Closed → Open**, and consider direct close only if explicitly approved. Reopen the same ticket and clear the old assignee, rather than silently reassigning it. Use a conditional state update and idempotency for retries. | Approve exactly who may make each transition and which exceptions exist. Test simultaneous claims, repeated submissions, stale updates, and wrong-guild forged IDs. Record attributable state transitions; never copy private content into generic logs. |
| Data handling | Start with routing metadata and minimal request text only. Default to no transcript, attachments, private notes, full channel mirroring or search indexing. Separate summary metadata from sensitive content. | Approve retention by field and lifecycle state, deletion/export access, idle-guild expiry, backup expiry and deletion verification. Decide whether any transcript can be produced at all, who may see it, and where it can be shared. Do not assume provider retention is the app's retention policy. |
| Discord side effects | Start without creating channels/threads, adjusting roles, pinging staff, or sending requester messages. A local ticket transition is not evidence of a successful Discord effect. | For each future effect, approve its destination, permissions, operator authorization and what confirms success. Treat a timeout after a possible write as **Unconfirmed** until reconciled against the intended guild and provider evidence; do not blindly resend. |
| Activation and rollback | Keep production off until the contract is approved. If enabled later, use a narrowly scoped opt-in and stop new intake without silently losing existing records. | Verify isolation and rollout compatibility with mocked Discord and two guilds, choose the operating owner and rollback procedure, and get separate approval before accepting real ticket data or making Discord changes. |

## Verification to record

- Follow the supported lifecycle in one allowed fixture server. Confirm the same reference, correct status, cleared assignment on reopen, no duplicate from a repeated transition, and reset on reload.
- Switch servers and test denied/unavailable authority. Confirm another guild's records and in-flight selection are not displayed. On mobile and keyboard, verify the transition controls remain available only for the current allowed state.
- Confirm no new off-origin ticket requests, persistence writes, or production ticket UI/bundle. Do not open a real ticket or send a real Discord message as a test.
