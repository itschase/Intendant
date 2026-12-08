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

## Operations Reliability follow-up

Use the same fixture on port 4182 to review the combined branch. No production writes are needed.

| Workflow | Verify before release |
| --- | --- |
| Setup | Open the first unresolved step. It should focus the actual next control, and a failed recheck must not promote old permissions. |
| Creator Hub | Preview replacing a profile or upgrading a link-only source. Do not apply until the preview matches the intended account; applying changes only the draft and saving remains separate. |
| Content Bundles | Preview an incomplete draft, correct the highlighted fields, reorder alternate links, and confirm the outgoing order. Switching bundles must protect unsaved work. |
| Campaign Briefs | Open Month, change months, and export an .ics with the visible active titles and all-day dates only. Export does not schedule anything. |
| Delivery Desk | Run two manual checks and inspect what changed. An aged-out row is not a deleted Discord message, and a failed check must not be presented as current evidence. |
| Workspace recovery | A render failure offers one local retry without reloading the whole dashboard. A failed module load asks for a manual refresh and warns about unsaved edits. |

No new background jobs, Discord delivery actions, or Durable Object bindings were added.

## Operator tools follow-up

Run the fixture on port 4183. Use the synthetic server to check each flow without a live Discord write.

| Workflow | Check |
| --- | --- |
| Review Queue > Runbooks | Start from a template or add your own steps. Check off steps, reload, and start another run. Progress stays in this browser, for this account and server. |
| Campaign Briefs | Export one saved brief. Notes are off by default. Import a file to review it, then open a new draft without overwriting anything. |
| Brand Kits | Change draft colors and compare with the saved kit. Inspect the effective colors for a placement; the preview does not fetch remote artwork. |
| Announcements | Copy a saved message into another event. Review the draft; its destination, enabled setting, and banner should not change. |
| Network Console | Filter and search connections. Details explain directory sharing and role sync without changing either setting. |
| Your servers and Find | Star a server to put it first. Open another workspace and check that Find shows recently visited pages after pins; clear that history without removing pins. |

No new jobs, Worker bindings, migrations, or polling.

## Workspace workflows follow-up

This batch stacks on `review/intendant-operator-tools`. Run the fixture on port 4184. Use Alder or Birch test data; no Discord sends or production changes are required.

| Workspace | Try it |
| --- | --- |
| Embed Studio > Compose > Draft shelf | Save two drafts. Change the current message and try opening the other draft; confirm or cancel the replacement. Reload and reopen a saved draft. Pick the destination and sender again before sending. |
| Creator Hub > Build bundle | Select posts from more than one profile and choose which opens first. Review in Content Bundles and load into a blank draft. Edit, save, and send remain separate actions. |
| Network Console > Connection plan | Shortlist servers you manage. Review an unverified or uninstalled server and one with an existing link. Check an eligible pair in the regular connection form before choosing to connect or request approval. |
| Setup > Setup plan | Add and prioritize goals. Follow an actionable step and check the exported handoff. Completing a personal checklist does not verify the bot or delivery. |
| Blueprints > Export | Add a saved Brand Kit and Content Bundle to one pack. Stage it in another server; preview and apply one item at a time. An invalid or oversized pack does not leave half its items staged. |
| Diagnostics > Prepare report | Filter the loaded checks, pick the findings, and preview the file. Names, IDs, audit evidence, raw errors, and message content are omitted. A report is not a Discord delivery test. |

Draft Shelf, Setup Plan, and Connection Plan use browser storage scoped to the account and server. The Creator Hub handoff is limited to the current tab and expires after 30 minutes. No new dependency, migration, polling, scheduled job, or Worker binding is needed.

## Site expansion follow-up

The next stack adds three separately addressable pages without a new Worker endpoint.

| Where | What to verify |
| --- | --- |
| Server > Channel Directory | Check channels, try a channel name/link/ID, and filter for missing permissions. No request runs on entry. An unavailable check must not present old permissions as current. |
| Creators > Launch Desk | Save a dated launch, reorder tasks, and jump to a linked workflow. Marking progress is personal, not Discord delivery evidence. Test canceling a navigation away from unsaved edits. |
| Messages > Publishing Calendar | Load saved Studio jobs; try Upcoming, Needs attention and History. Switch local time and UTC. Check overdue or paused entries without resuming or sending anything. |
| Header > Related workspaces | Open an adjacent workspace from a real link. A regular click uses the dashboard navigation guard; the link can also be opened in a separate tab. |
| Find and Sidebar | Browse by category; collapse inactive sections. An active workspace stays visible. |
| Overview and Activity | Follow an operator shortcut and filter loaded activity by action and outcome. No synthetic statistics are shown. |
| Roles & Permissions > Permission Atlas | Filter by direct grants and distinguish role manageability from what the role grants. Review changes without editing a member or a role. |

Channel Directory and Publishing Calendar make reads only when requested. Launch Desk is local to this browser, account and server. None adds polling, background jobs, a migration or a Discord write.

### Launch playbooks

In **Creators > Launch Desk**, pick a starter checklist for a creator launch, a network announcement, or an alert rollout. Review the steps and use them as a new draft. To reuse a saved launch on another server, choose **Export playbook**, review the file, and import it from the other server's Launch Desk. A playbook only carries the title, step names, and workspace types. Target dates, Discord receipt links, saved progress, server IDs, and delivery settings do not transfer. Always review free-text labels before sharing. Import is local and does not save or send anything until you explicitly save the resulting draft.

### Publishing Calendar conflict review

Load a server’s saved schedules, then open **Review conflicts**. Pick how far to look ahead and the minimum spacing you want between posts to the same channel or thread. The review groups nearby runs and labels projected daily or weekly repeats. Local time and UTC show the same underlying runs. Paused, late, ended, invalid, and other-server jobs are not projected. At most 250 eligible schedules are evaluated; a partial review is labeled.

**Review schedule** opens only that saved schedule in Embed Studio. You can return to all schedules without reloading. The calendar never pauses, resumes, sends, or modifies a job, and uses the Studio data already loaded for the current server.

### Creator source evidence

**Creator Sources** now shows the last saved Hub feed check next to the alert's provider, destination, and delivery evidence. **Needs attention** finds explicit problems, such as failed checks, a revoked connection, or a verified destination lacking permissions. A link-only profile, paused alert, missing thread observation, or missing delivery receipt is not treated as a confirmed failure. Check and delivery timestamps are separate; a previous receipt is not proof that today's alert will work.

**Reload source status** reads the two existing workspaces. Filters and evidence interactions do not call providers, retry alerts, or enable refresh. Open the relevant Hub or alert for any change.
