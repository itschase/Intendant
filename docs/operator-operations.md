# Operating Roles, Discord audit, and announcement delivery

Start in the server workspace. In Setup, the bot permission breakdown describes server-wide grants and links to Roles & Permissions for the same server. A server-wide grant is not proof the bot can post in a specific channel. Each surface answers a different question: what Discord last let Intendant inspect, what Discord recorded, and what happened to an Intendant announcement.

Choose a setup goal to resume the same workspace and your checklist later. Setup saves only the selected goal and your check marks in this browser, separately for each signed-in account and server. Use **Clear setup progress** to reset the checklist. These marks are personal reminders, not evidence that Discord permissions or message delivery were verified.

| Where | What to look for | What it does not prove |
| --- | --- | --- |
| **Roles & Permissions** | The latest role observation, its time, and whether the channel check had full, partial, or unknown coverage. If a refresh is in flight or the bot lookup failed after human access was reconfirmed, any displayed role list is read-only last-known evidence. Refresh to verify again. | A past role list or partial coverage cannot authorize an edit or establish permissions in an unchecked channel. |
| **Activity → Discord native audit → Roles & channels** | Role creation, edits and deletions; changes to a member's roles; and creation, edits and removal of channel permission overrides in the loaded batch. Search by action, actor, target ID or reason. | The latest 25 mixed Discord entries are not a complete history, or proof that Intendant performed an action. Role reorders, general channel updates, and inferred role assignments are outside this filter. |
| **Announcements → Delivery history** | Filter the loaded page by member event (Welcome, Goodbye, Boost, or Ban), or combine an event with **Confirmed sent**, **Needs attention**, **Queued or sending**, or **Cancelled**. Use **All events** and **All** to remove the individual filters, or **Clear filter** to reset both when nothing matches. A confirmed send has a valid Discord message receipt ID; uncertain or missing receipts belong under **Needs attention**. | Counts apply only to the loaded page, not the server's full history. **Next** uses the last loaded row as a boundary, so newer arrivals do not push that row into the next page a second time. Refreshing the newest page can still show new entries. If loading fails, the last loaded page stays labeled and you can retry. A saved draft, preview, attempt or queued item is not a confirmed delivery. |

## Review delivery for one event

On a Welcome, Goodbye, Boost, or Ban editor tab, the delivery evidence card describes the newest record for that event in the currently loaded history page, when there is one. **Review [event] history** opens Delivery history filtered to that event, without changing the editor, saving the draft, requesting more records, or sending anything. No result on this page does not tell you whether Discord sent an event. A last successful or previous page is labeled separately from the current check. The evidence card shows the recorded destination, queue time and last attempt when available. It flags when the current saved destination differs and links to the recorded Discord message only when the live receipt and link IDs are valid. Discord may still restrict access or the message may have been deleted.
## Check a draft before enabling delivery

In **Announcements**, **announcement draft preflight** checks the current destination, message, and any banner settings. It distinguishes a draft that is off, a request to turn an existing announcement off, unavailable destination data, and a draft ready to save. **Draft ready to save** does not mean that the event receiver or dispatcher is ready.

If delivery is off, use the [announcement delivery runbook](announcement-delivery.md) to locate the failed step. A missing bot belongs in the selected server’s Setup; the Setup link can open separately without losing the draft. None of these checks save settings, post, or enable delivery.
## If a check fails

- If only the bot-side roles lookup fails and the dashboard can still verify the same person's server authority, prior role information can remain visible for reference; stale channel detail is not shown. Role editing is paused in the interface without altering saved settings. A successful eligible refresh restores the controls.
- If the human's access cannot be verified, or the result does not belong to the selected server, the old role list is not shown. Retry for the selected server. Actual access loss clears the workspace.
- If an announcement result is unknown, check the destination channel before considering any manual repost. Applying, clearing or changing an outcome filter never sends or retries a Discord message.

## Reproduce with test data

Run `npm run dev -- --host 127.0.0.1 --port 3000 --strictPort`. Confirm the fixture banner before opening Alder Community.

1. Open **Roles & Permissions**, refresh the check, and compare observed, loading and unavailable states. Existing browser fixtures cover unavailable access; the provider-versus-authority failure paths use mocked responses in `tests/roles-snapshot-workspace.test.tsx`.
2. Open **Activity → Discord native audit**, compare **All actions**, **Moderation**, and **Roles & channels**, then switch to Birch Workshop and verify the new server does not display Alder's results.
3. Open **Announcements → Delivery history**. The fixture uses **Sample sent** instead of live confirmations. Try a filter with no matches, clear it, and verify the draft remains intact.

See the [release record](archive/releases/operator-release-waves.md) for the check results and [staff-case decision gates](staff-case-visibility.md) for what remains out of production.

## Review workflow permissions

In **Roles & Permissions**, open **Review workflow permissions**. Select a visible text or announcement channel to check posting, embeds, attachments and webhook management. Select a role separately to check the bot's guild permission and hierarchy prerequisites for assigning that role. A blocked check lists the smallest relevant Discord setting to inspect; Intendant changes nothing and sends no test message. A passing check does not verify the target member, workflow activation, thread access, or a specific webhook. Recheck explicitly if visibility or the observation is unknown. Changing a selection uses the existing server check rather than fetching Discord again.

## Compare two roles

Open **Compare two roles** in Roles & Permissions and choose two roles from the loaded server. The comparison lists known direct grants unique to either role or shared by both. It is independent of role search, does not expand Administrator, and does not calculate effective member access or bot manageability. Previous observations are labeled and an unverified server shows no comparison. Selections do not follow you to another server. Neither selecting nor comparing roles refreshes Discord or changes any permissions.

In **Compare two roles**, choose **Channel to compare** to compare the named allow and deny entries Discord returned for the selected visible channel. The menu includes channels with an observed overwrite for either role, not every channel in the server. A role with no listed entry is not necessarily denied access. Channel comparisons are hidden when visibility is stale or unverified. They do not calculate effective member access or inheritance and do not make new Discord requests.

## Trace a Discord audit actor or target

In **Activity → Discord native audit**, use **Filter actor** or **Filter target** on a row to match the exact Discord ID. Use both to isolate a single actor's actions on a target. This combines with the action category and search; clear either ID using its chip. Target IDs identify the exact target recorded in the [Discord audit entry](https://docs.discord.com/developers/resources/audit-log#audit-log-entry-object) (for example, the member on a role-assignment action), not every role or channel mentioned by the entry. Filters apply only to the 25 loaded entries and clear on server change. No additional Discord requests or audit records are created.

From **Roles & Permissions**, select a role and choose **Review direct role changes** to open the current server’s Discord native audit log for that exact role. This shows only role creation, updates, and deletion among the latest 25 loaded entries. It does not show assignments or overwrite history. Discord audit access is checked as usual, and the role filter is not stored in the URL.

When Discord includes both permission values on a **Role updated** [audit entry](https://docs.discord.com/developers/resources/audit-log#audit-log-change-object), **Direct role permission changes** names known grants added and removed at that moment. Unlisted flags are called out without guessing their names. An entry with missing or ambiguous values is left unannotated, not treated as a zero mask. No extra Discord request, database storage, or permission calculation is performed. This is historical evidence, not the role's current grants or a member's effective access. The Alder fixture shows a synthetic **Manage Threads** grant and **Manage Messages** removal.
