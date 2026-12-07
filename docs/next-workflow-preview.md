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

## Operator Workbench follow-up

The `review/intendant-operator-workbench` fixture starts at port 4180. The five changes below use existing authorized workspace state or browser-only preferences. None enables delivery, changes Discord, or adds polling.

- **Find:** Pin up to five workspaces per account and server. An empty search places those shortcuts first. Unpin from the same toolbar; the normal draft guard still applies when opening a result.
- **Review Queue:** Filter by Diagnostics or Campaign Briefs. Due work is grouped using the operator's local calendar; stale findings ask for verification. Switching filters never changes what is parked.
- **Creator Hub:** In Curate posts, select the exact rows, then preview and apply hide/show, unpin, or reset. Review the visible before and after; undo affects the draft only, until it is saved separately.
- **Studio Templates:** Organize existing templates into personal collections. Removing a template from a collection leaves that template and open drafts alone.
- **Delivery Desk:** Record a structured personal observation and return to the exact record after refresh. A note does not confirm delivery, remove an uncertain item from Verify first, or authorize another send.

## Creator Operations follow-up

Run the fixture on port 4181 with `npm run dev -- --host 127.0.0.1 --port 4181 --strictPort`.

| Workflow | Verify before release |
| --- | --- |
| Blueprint import | Add multiple files. Invalid entries stay separate, and selecting a file opens its own preview without applying it. |
| Campaign agenda | Check the overdue, today, upcoming, and undated groups. Opening a different brief still protects an unsaved draft. |
| Creator Sources | Compare a shared source across Hub and Alerts. Only equivalent enabled alert destinations and events count as overlaps, and opening either editor does not save anything. |
| Role panel publication | Confirm the title, labels, and destination before publishing. A missing destination blocks publication; viewing the review does not publish. |
| Studio navigation | Search Find for Sent receipts from an open Studio draft. The exact section opens and the draft stays intact. |

The Network Console hotfix is tracked separately in [PR #25](https://github.com/itschase/Intendant/pull/25) and the [Workers compatibility repair](https://github.com/itschase/Intendant/pull/26). Use **Check installations** to verify access without creating a server link. Connecting servers remains a separate action.

The release guard rejects unsupported Workers fetch redirect options. Authenticated requests using manual redirect handling still refuse redirects. This guard is local to the review stack.
