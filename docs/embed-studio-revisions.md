# Embed Studio: editing and revisions

## Edit the Discord preview

In **Compose** or a template using **Components V2**, click a preview block to open its settings, or grab its handle and drop it at the indicated position. A container can accept supported blocks; it cannot contain another container. The block editor's move controls are also available without dragging. **Clean view** hides the editing handles so you can inspect the Discord layout.

**Managed** is a directory, not a second editor. Search for the message you want to change and open its owning feature. Standalone drafts, templates, scheduled messages, and completed sends remain in their existing tabs.

## Personal template collections

In **Embed Studio > Templates**, choose **Template collections** to name a group and add templates from the current library. Use the collection filter together with the existing search, archive, and revision filters. Filtering leaves the open editor and unsaved changes intact, even if its template is outside the filtered list.

Collections store only a name and references to saved templates in this browser, separately per signed-in account, server, and fixture mode. You can keep up to eight collections and fifty references per collection. Renaming or removing a collection does not edit, duplicate, publish, send, or delete any template. Only templates returned by the current server workspace can appear.

An Embed Studio draft is separate from the saved draft and published revisions. In **Revisions**, **Load into editor** copies that revision’s message, format, and sample variables into the editor without saving or posting. Template metadata such as the edited name is not replaced.

When the editor contains unsaved message edits that would be lost, choose **Keep editing** to leave them intact or **Replace with revision** to load the selected revision. The safer option receives keyboard focus first. After loading, a status message identifies the revision and confirms that nothing was saved or published.

Reproduce in a fixture or mock with a template that has a published revision: edit the message, open Revisions, try loading a revision and cancel, then verify that the local draft is intact. Load again and confirm replacement. Verify no save or Discord publishing call. Also test loading with only an edited template name; it should not prompt if the message is unchanged.

## Move between templates without discarding edits

Selecting another template preserves independent in-memory draft text, formatting, metadata, and sample values while Embed Studio stays open. Return to the original template to continue editing. The editor labels an unsaved local draft separately from the saved version.

This is not browser storage or a successful save. Reloading or leaving the workspace can discard edits; save anything you want to keep. If the server presents a newer saved version, the old local edits are not applied over it. Separate server workspaces do not share a draft.

Reproduce using two fixture templates: edit A without saving, edit B, return to A and then B. Check both values and verify no save or publish was called. Replace the server-side baseline for A in the mock and verify that the older local edit is not substituted.

## Find and reuse a saved template

The message library searches the loaded server's saved names, descriptions,
categories, and formats. Filter by category, publication state, or format, and
sort by update time or name. Search and filters do not switch the open editor.

Choose **Use saved template in Compose** to copy the saved draft (not unsaved
edits or a published revision) into a one-time Compose message. If Compose
already contains a draft, Intendant asks before replacing it. The template is
not changed, nothing is sent, and the usual destination review still applies.

## Destination preflight

The Publish to Discord card describes the selected channel, the selected active
thread’s parent, bot permissions required by the selected published revision,
and the saved webhook’s channel and status. These are observations from the
loaded workspace, not a live Discord check or a delivery receipt. A bot’s
channel permissions do not determine webhook eligibility. Unavailable channel
or bot access is reported as unverified, not as permission denial.

The preflight does not switch channels or senders, save a draft, schedule a job,
or send a message. Existing publication controls and server-side verification
remain unchanged.

## Send results

A rejected or unconfirmed send is shown next to the send controls with the
original destination, revision, and test/live context. An uncertain response
or missing message ID does not prove that Discord rejected the message. Check
the Discord destination and Publication history before attempting another send.
The diagnostic distinguishes in-progress sends, rate-limit waits, and known
destination/sender blockers. It does not retry, modify drafts, or issue extra
requests.

## Publication history evidence

History labels test sends and live publishes separately and identifies the
recorded channel or thread. A sent or edited row gets a Discord message link
only when its stored message ID and the selected server destination are valid.
A manually reconciled row without a receipt is labeled **Recorded without
receipt**. It remains distinct from a Discord-confirmed post. Check the
destination before reconciling an ambiguous attempt; reconciliation does not
verify the message or resend it. Fixture history never links to a live Discord
destination.

The history filters combine send type (test or live) with outcome. **With
receipt** uses the same receipt evidence as message links. **Needs review**
includes ambiguous, failed, rate-limited, permission-blocked, and recorded
attempts without a receipt, not pending or deleted rows. Filters apply to the
workspace’s loaded publication window, not to all server history. **Show more
loaded records** reveals more of those results without a new request.

## Scheduled publication diagnostics

Use **Scheduled revision** to pin a published version. The default is
**Latest published**, resolved to an exact revision when the schedule is
created, or choose a specific older revision. Draft edits and the separate
send-now revision selector do not affect the schedule. An explicit older
choice stays selected while Studio is open; if it is no longer loaded, choose
another revision or refresh before scheduling. Later publishes do not change an
existing schedule. Choose a future **Run date** and **Run time** in the displayed
browser timezone. Studio converts that choice to UTC for storage and the server
rejects elapsed times. If the clocks skip the chosen time, choose a different
one; if the time occurs twice, choose its UTC offset. Daily and weekly jobs
advance by fixed 24-hour and seven-day intervals, so their local times can shift
when the clocks change. Existing schedule rows keep their stored times and
timezone labels.

**Review schedule** shows the channel or thread, sender, allowed role mentions (not guaranteed pings), pinned revision, first
run in local time and UTC, and the recurrence for both one-time and repeating
jobs. Nothing is created until **Confirm schedule**. Going back keeps the form
values. If a reviewed detail changes or the first run time passes, review the
inputs again before confirming. While saving, Studio prevents a second
confirmation. A rejected or unconfirmed request keeps the inputs; check saved
schedules before retrying.

Only scheduled and paused jobs have Pause or Resume controls and a planned
or stored run time. Completed, failed, and cancelled jobs do not have another
planned run. A recurring schedule can remain scheduled after a failed
attempt, so its last issue is shown separately. Last-publication evidence
comes only from the records loaded with Studio; when no receipt is available
in that window, the card does not infer delivery. Fixture cards do not link
to real messages.

## Reusing a published revision

**Duplicate saved draft** copies the template’s saved editable draft. To reuse
a specific historical version instead, open **Revisions** and choose **Copy
as new draft** on that version. Name the new draft and confirm. The copy uses
that revision’s message format, content and sample variables, not edits
currently open in the source editor. It retains the source template’s saved
category and description. It gets a new template ID with no published version,
schedules or publication history. Creating it does not send to Discord or
change the original. Same-server media references remain references; this
does not copy media files or move a template between servers.

## Copying the current editor draft

**Copy editor draft** names a separate unpublished template from what is open
in the editor, including unsaved content, formatting, description, category,
and sample variables. It keeps material from both message formats so you do not
lose content when switching modes. Same-server media attachments are retained
as references. The original template and its unsaved changes remain untouched.
Unlike **Duplicate saved draft**, this uses the current editor, and unlike
copying a revision, it does not use a historical published snapshot. It copies
no Discord destinations, sender choices, role mention settings, schedules, or
publication history, and sends nothing. Literal mention text stays as written.

## Review unsaved drafts before leaving

The message library lists all unsaved drafts in the open Studio, even if a
search or archive filter hides their saved templates. **Resume draft** returns
to an edited template. **Discard edits** asks first and clears only the chosen
local changes; the saved draft and published revisions are untouched.

While at least one current draft has edits, Studio requests the browser's
standard warning on reload or close. Browsers may suppress that warning. Studio does not put unsaved message content in persistent browser storage.

When navigating from Studio using the sidebar's server or section controls,
the Intendant wordmark, or the header Issues shortcut, Studio asks before
discarding local edits. **Keep editing** preserves the draft and route; **Leave
and discard edits** continues. Switching templates does not ask. Browser
Back/Forward, sign-out, and lost access or other automatic routing are not
intercepted. Save before leaving when you need to keep the edits.

## Reviewing a live send

**Publish to Discord** opens a review of the exact channel and optional
thread, sender, selected published revision, and allowed role mentions. It
does not send until **Publish now**. Unsaved editor changes are not sent. If
the loaded destination, revision, sender, or other send inputs change while
the review is open, close it and review the current values again. A missing
or unverified destination or sender must be resolved before live review.
Studio prevents a second confirmation while the first send is pending and
does not retry an unconfirmed send automatically. Discord authorization is
still checked at send time. **Send test** is a separate action.


## V2 Compose and message review

New Compose drafts open in **Components V2**. Use **Add text** to start from scratch or choose an announcement card, media showcase, or resource guide. The blocks remain editable. Cards can contain text, sections, galleries, dividers, and link rows. Use the move and duplicate controls to change layout without rewriting the message. Existing Classic templates, saved drafts, and published revisions keep their formats.

**Message review** shows the rendered component and text counts. Block links expand the relevant card and focus the affected block. Missing URLs in galleries and button rows no longer disappear from the previewed payload. A section needs at least one non-empty paragraph and a button or thumbnail. The Studio and Worker validate the same outgoing structure.

Use **Preview outgoing message** in send confirmation to check the actual selected revision or one-time message against the destination, sender, and allowed mentions. Content Bundles also show the Discord-style rendering alongside the ordered source links before saving or sending. The mock fixture can exercise these paths without contacting Discord. No new polling, storage, permissions, dependencies, or delivery jobs were added.

References: [Discord Components](https://docs.discord.com/developers/components/reference) for payload structure; [Discohook](https://github.com/discohook/discohook) for the pattern of editable components alongside a rendered preview. This implementation does not reuse Discohook code.

## Standalone and managed messages

Studio lists standalone drafts, templates, schedules, and sent receipts. Open **Managed** for the workspaces that own feature messages. Creator Hub continues to own its pinned message and automatic refresh; Social Alerts and Announcements retain their own event settings. Opening a workspace does not copy or send its message.

A saved Content Bundle can open a separate V2 working copy with **Customize in Studio**. Studio asks before loading the copy, never replaces an open draft, and does not inherit any destination. Editing the copy does not change the saved bundle. Use this for a one-off customized publication, not to edit the managed message.

Studio, Creator Hub, Social Alerts, and Content Bundles use the shared Discord render/validation contract and a read-only **Preview JSON** where available. The payload preview excludes transport configuration and does not send anything. New features should build their own typed message model and use the shared renderer without delegating feature ownership or scheduling to Studio.

Reviewed [Embed Generator](https://message.style/) for reusable visual drafts and distinct editing/delivery steps; [Discord Webhook Message Builder](https://discord-webhook.com/en/) for optional JSON inspection; and [DWEEB](https://dweeb.faizo.net/) for local-first working copies and V2-first layouts. Reimplemented relevant patterns using Intendant primitives. No third-party source, webhook tokens, hosted share URLs, or new services were brought into the application.

Publishing and scheduling show only active threads under the chosen channel. If the channel changes or a selected thread disappears, Studio keeps the prior target marked unavailable and blocks sending until you select a valid thread or choose **Post directly to channel**. It never silently switches a thread send to the parent channel.
