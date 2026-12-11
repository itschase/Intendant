# Role Panels

The server owner can save a draft, pick a Discord text or announcement channel, then publish an Intendant message with buttons or a dropdown. Panels support one choice or multiple choices, custom labels, and an optional required role. An existing panel is updated in place. Disable removes its controls when Discord is reachable and invalidates the revision immediately. Disabling does not change member roles. Existing Reaction Roles settings are separate.

Multi-choice panels can cap the roles a member holds from that panel. Existing roles count toward the cap even if another source assigned them. Turn off **Allow members to deselect roles** to keep held roles in multi-choice panels or require a replacement choice in a single-choice dropdown. A panel still needs to verify its own grant before switching a member away from a held role. Existing panel settings retain their previous behavior. Controls using the new restrictions fail closed on older Workers.

## Setup

- Apply D1 migration `0025_role_panels.sql`. It is additive; previous Worker versions do not use these tables.
- Configure the Discord applications interaction endpoint to the Worker's `/interactions` and configure its public key. No Gateway, alarm, cron, or Durable Object is required.
- Give Intendant Send Messages and Embed Links in the destination, and Manage Roles and View Audit Log in the server. Keep its highest role above the roles in the panel and participating members. For existing message edits it must also be able to read its own posted message.

## Rehearse a panel

In **Message preview**, try the draft’s buttons or dropdown before posting. Use **Set example member** to test the required role and whether each role is absent, held with a verified grant from this panel, or held without a verified panel grant. The preview describes roles the selection would add, remove or preserve, or why it would be blocked. The draft can be rehearsed without a channel. It uses the current role inventory and example holdings only; the actual interaction still rechecks the current member, channel, hierarchy and Discord audit log. The rehearsal makes no Discord or storage changes.

## Review before publishing

Use **Review publication** to check the exact draft and target channel before posting, updating, or enabling a panel. The review separates missing settings or permissions from unavailable Discord verification and points back to the setting to change. It does not refresh access, post a message, or grant roles. The Worker rechecks Discord interaction setup and current access on confirmation; for an update it also verifies the existing message.

## Style buttons and require a role for just one choice

In button layouts, choose a label and a Discord button style for each option. Dropdown choices do not use button styling.

In **Role options**, use **Required to choose option** to limit a specific button or dropdown choice to members who already hold another role. Other choices work as before. A requirement cannot be one of the roles the same panel grants. Discord still shows the choice to everyone who can see the message; Intendant denies a new grant privately when the member lacks the required role. That rejection leaves the rest of the selection untouched. A member who loses the required role can still remove a grant that Intendant can verify.

Choose **Set example member** in rehearsal to test with and without the choice requirement. On publish and on each real interaction, Intendant evaluates live role information. Existing panels without per-choice requirements remain compatible. If the Worker is rolled back to a version before per-choice restrictions, published restricted controls stop working rather than dropping the requirement.

## Safety and limits

- Only ordinary non-managed roles are offered. Intendant rechecks role hierarchy, permissions, panel revision, message, guild, member, and prerequisite immediately before handling selections. It uses individual role operations, not a full member role overwrite.
- Intendant never claims a role the member already had at grant time. Before removing a role, it verifies that the newest relevant Discord audit entry is the panel's own grant from the current membership. A missing audit entry, a later external grant, or insufficient permission preserves the role. Discord stores audit entries for 45 days; a busy server can push older grants out of the latest 100 role updates sooner. Ask a moderator to switch any role whose provenance cannot be verified. A moderator editing roles concurrently is outside the guarantees of Discord's separate read and write APIs.
- Up to 25 panels per guild, five buttons or ten dropdown options per panel. Discord rate limits and uncertain responses stop the selection with a private result. There is no automatic re-send or retry. A timed-out initial post may leave inert controls; inspect the target channel before manually retrying.

Discord references: [interaction responses](https://docs.discord.com/developers/interactions/receiving-and-responding), [audit log](https://docs.discord.com/developers/resources/audit-log).
