# Next Intendant workflow preview

This is a local development stack after [the live release](status.md), not another production deployment. Start the fixture with `npm run dev -- --host 127.0.0.1 --port 4179 --strictPort`. Work through a sample server, not through live Discord.

| Workspace | Improvement | Acceptance check |
| --- | --- | --- |
| Header > Find | Pin the current workspace for fast access from an empty search. | Open Find in a different server or browser account. Pins stay local to the original server/account; opening a result still uses the existing draft guard. |
| Operations > Review Queue | Pick up the selected server’s already loaded Diagnostics and local Campaign Briefs without polling. | Move a finding to Later, reopen the exact Diagnostics record, and switch server. Later is personal and does not acknowledge an issue. A reopened finding returns to Review. |
| Operations > Diagnostics > Delivery Desk | Filter the existing snapshot and work through unconfirmed delivery separately from confirmed failures and receipts. | Review an ambiguous send without issuing another one. Confirm that moving filters or marking a row never calls Discord. |
| Operations > Setup | Return to the same goal and personal checklist. | Reload, then switch account or server. Saved progress is not readiness, and failed authority hides controls. |
| Operations > Blueprints | Expand the before/after details and download a destination review without applying changes. | Export a blocked or ready preview. Destination, reason, and skipped items are clear; raw links and Discord IDs are omitted. |
| Creators > Campaign Briefs | Duplicate a saved or archived brief into a clean starting point. | Verify message copy and primary link carried over; date, private notes, and review checks did not. Original stays unchanged. |
| Creators > Creator Hub | Review what the current draft would show across all profiles. | Find repeated posts, hidden or overflow cards and removed profiles, then jump to their editor. The comparison is not a live message scan. |
| Networks > Network Console | Retain visible role history while a refresh is pending or temporarily unavailable. | Keep the active filter and last-loaded time; expiration, access loss, and a server change must remove prior results. |
| Community > Role Panels or Fan Subscriptions | Rehearse member-facing choices and see the planned role changes before publishing. | Simulate eligibility and prior grants. No Discord calls or role changes occur during rehearsal. |

The added reviews are on demand or browser-local. They do not introduce a cron, migration, Durable Object, polling loop, provider connector, or automatic publication. See [workflow conventions](interface-conventions.md) for accessibility and error handling.

## Browser fixture evidence

- Campaign Briefs: duplicating a saved brief copied the message text, cleared the private note, left one original in the saved list, and enabled Save for the unsaved copy.
- Review Queue: Later kept a Diagnostics finding visible in the deferred list; Open navigated to the exact issue instead of acknowledging it or jumping to a generic view.
- Role Panels: selecting a synthetic role in rehearsal produced a named “Would add” result before a destination was selected. Nothing was saved or posted.
