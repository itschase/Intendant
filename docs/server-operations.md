# Server Operations

Open **Operations > Server Operations** after selecting a server.

| Tab or workspace | What it does |
| --- | --- |
| Bulk display edits | A verified owner selects up to ten roles, changes names or separate display, previews the exact changes, then confirms. It never changes privileges, hierarchy, or who holds the role. |
| Role order | Organize roles between protected positions, compare before and after, and download the review. This is a draft, not an apply control. |
| Compare servers | Select up to four managed servers and run one inventory check per server in sequence. Inaccessible or throttled servers are not treated as verified. |
| Roles & Permissions | Sort the list without moving roles in Discord. Save personal filter/search/sort views in this browser. |
| Members | Select up to thirty members from the loaded roster and review who has or lacks a verified ordinary role. It does not assign or remove roles. |

The batch endpoint verifies the active Discord identity, current guild owner, bot role permissions and hierarchy, exact roles, and expected display fields. The endpoint rejects stale batches before writes and does not touch default, managed or bot-held roles. Applying uses sequential Discord requests; an early success can remain applied even if a later request fails. A refusal, Discord backoff or uncertain result stops the batch without automatic retry. Recheck the actual role list before preparing another batch. The Activity entry records outcome counts and IDs, not request headers or submitted role names.

## Public references and decisions

- [Discord permissions and hierarchy](https://docs.discord.com/developers/topics/permissions#permission-hierarchy) and the [Guild API](https://docs.discord.com/developers/resources/guild#modify-guild-role) define the management ceiling and distinct display/position changes. Acceptance: do not let client-side sorting move roles; reject foreign, missing, default, bot-held, managed and out-of-hierarchy IDs in the write endpoint.
- [Discord rate limits](https://docs.discord.com/developers/topics/rate-limits) document provider backoff. Acceptance: a throttled or ambiguous write gets its own result, later targets remain unattempted, and the application does not auto-retry.
- [discord.js RoleManager](https://discord.js.org/docs/packages/discord.js/main/RoleManager%3AClass) distinguishes fetching, editing and changing positions. The order planner keeps these distinct; it does not call the position endpoint.
- [Xenon's published backup implementation](https://github.com/Xenon-Bot/xenon/blob/master/xenon/utils/backups.py) models role structure separately from memberships and has a restoration path with destructive steps. The export here is a proposed order review only; it has no restore, deletion or assignment behavior.
- [Red's public repository](https://github.com/Cog-Creators/Red-DiscordBot) distinguishes admin automation and command permissions. Intendant keeps viewing, planning and applying separate and requires fresh owner evidence for apply.

No third-party source or package is bundled by this work. No new scheduled job, gateway, migration or paid service is required. Cross-server mutation, role membership changes, and production role reorder are not part of this release.
