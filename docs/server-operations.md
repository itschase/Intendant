# Server Operations

Open **Operations > Server Operations** after selecting a server.

| Tab or workspace | What it does |
| --- | --- |
| Bulk display edits | A verified owner selects up to ten roles, changes names or separate display, previews the exact changes, then confirms. It never changes privileges, hierarchy, or who holds the role. |
| Role order | Drag, use a target rank, or move roles with the keyboard. Compare before and after, then explicitly apply the reviewed order in Discord. |
| Compare servers | Select up to four managed servers and run one inventory check per server in sequence. Inaccessible or throttled servers are not treated as verified. |
| Roles & Permissions | Sort the list without moving roles in Discord. Save personal filter/search/sort views in this browser. |
| Members | Compare coverage for up to thirty selected members. Preview and confirm an add or remove for up to ten members at a time. |

The batch endpoint verifies the active Discord identity, current guild owner, bot role permissions and hierarchy, exact roles, and expected display fields. The endpoint rejects stale batches before writes and does not touch default, managed or bot-held roles. Applying uses sequential Discord requests; an early success can remain applied even if a later request fails. A refusal, Discord backoff or uncertain result stops the batch without automatic retry. Recheck the actual role list before preparing another batch. The Activity entry records outcome counts and IDs, not request headers or submitted role names.

## Who can move roles

Open **Roles & Permissions > Reorder Discord roles** or **Server Operations > Role order**. Owners can move eligible roles under Intendant’s highest role. Managers who already have dashboard access must also have Discord’s **Manage Roles** or Administrator permission. For managers the allowed area starts below both the manager’s highest role and Intendant’s highest role. Fixed/default/managed roles stay put. Positions Discord reports as tied are kept fixed when moving them could be ambiguous. Sorting the Roles & Permissions list still only changes how it is displayed in Intendant.

Preview never writes. Apply rechecks the current order and authority, sends one position update, and verifies the returned order before reporting success. A stale plan is rejected. If Discord’s reply is unclear, reload the role list before trying again. There is no automatic retry or background job.

**Saved orders** keeps up to eight named orders in this browser, scoped to the signed-in account and server. Save the current order before a cleanup or save a draft and return later. Load a saved order into the draft to preview its changes; Discord is never updated automatically. If role IDs or fixed positions changed, the saved order cannot be loaded. The usual live checks and confirmation still apply.

## Change role membership

Open **Members > Role coverage for selected members**. Select people across loaded pages or use **Select page**. After checking and choosing a role, select the missing members or current holders on a page without selecting everyone else. The coverage report does not call Discord on its own.

**Change role membership** previews the chosen action in Discord. Owners or managers with **Manage Roles** can apply a reviewed change if both the role and targets are below the applicable actor and bot limits. Default, integration, bot-held and permission-bearing roles outside the ordinary participation policy are excluded. A role with channel permission overrides is not eligible. Owners, bots, the actor and members still in screening cannot be targeted.

A preview is valid for five minutes. Apply rechecks the selection, the role and permissions; stale or blocked rows prevent any write. Discord changes only the selected role, not the member's other roles. No-op members are skipped. On a refusal, rate limit or unconfirmed result, the batch stops and shows per-member outcomes. Reload before trying again. Nothing retries automatically. The [Discord role assignment API](https://docs.discord.com/developers/resources/guild#add-guild-member-role) authorizes a distinct add and remove, both acknowledged with 204.

At the cap, a manager's preview makes up to 15 Discord requests; apply makes up to 25, including the fresh checks. Neither runs in the background. Each apply uses one aggregate Activity entry and no new Worker binding, migration or persistent connection.

## Compare role settings across servers

In **Server Operations > Compare servers**, check the servers you want to review. Open **Compare role settings** and choose the reference and target. Compare missing or extra roles, color, separate display, mentionability, direct permission bits, and relative rank among shared roles. Duplicate role names are flagged, not matched. Tied ranks are not compared. Managed roles and the default role are excluded. The report does not calculate channel permissions or member access.

Search or filter the result, or download the differences as a text report with no Discord IDs. The comparison stays in the browser and reuses the two checked inventories. Changing filters or downloading does not call Discord, store a server snapshot, or modify either server.

## Public references and decisions

- [Discord permissions and hierarchy](https://docs.discord.com/developers/topics/permissions#permission-hierarchy) and the [Guild API](https://docs.discord.com/developers/resources/guild#modify-guild-role) define the management ceiling and distinct display/position changes. Acceptance: do not let client-side sorting move roles; reject foreign, missing, default, bot-held, managed and out-of-hierarchy IDs in the write endpoint.
- [Discord rate limits](https://docs.discord.com/developers/topics/rate-limits) document provider backoff. Acceptance: a throttled or ambiguous write gets its own result, later targets remain unattempted, and the application does not auto-retry.
- [discord.js RoleManager](https://discord.js.org/docs/packages/discord.js/main/RoleManager%3AClass) distinguishes fetching, editing and changing positions. Use the separate position endpoint only after review, never as a side effect of changing the list sort.
- [Xenon's published backup implementation](https://github.com/Xenon-Bot/xenon/blob/master/xenon/utils/backups.py) models role structure separately from memberships and has a restoration path with destructive steps. The export here is a proposed order review only; it has no restore, deletion or assignment behavior.
- [Red's public repository](https://github.com/Cog-Creators/Red-DiscordBot) distinguishes admin automation and command permissions. Intendant keeps viewing, planning and applying separate and requires fresh operation-specific permissions for apply.

No third-party source or package is bundled by this work. No new scheduled job, gateway, migration or paid service is required. Cross-server mutation is not supported.
