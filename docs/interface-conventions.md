# Intendant interface and workflow conventions

- Sign-in opens **Your servers** with no default selection. Fast access lists verified installations among servers the account manages. Keep invite, install verification, and lookup separate; unavailable verification is not evidence of absence. Direct server links, browser Back/Forward, and the clickable Intendant wordmark must agree with the visible workspace.
- Use existing shadcn controls and neutral theme tokens. Align labels, fields, and actions; test narrow and wide layouts, focus behavior, and loading/error states. Build the shortest useful path, rather than a parallel workflow or decorative UI.
- Branding, breadcrumbs, navigation labels, and control text are chrome, not copy targets. Apply nonselectable styling to that chrome, not to the whole app. Keep form text, IDs, handles, URLs, message content, audit data, and errors selectable where users need to copy them.
- Show a content-shaped skeleton while a workspace is opening, including retries. Keep navigation usable. Back off on transient Discord read failures; never infer authorization or blindly retry Discord writes. After retries are exhausted, show a clear result and an actionable retry instead of an empty page.
- Review linked operations end to end: server state, history and refresh, alternate entry points, reloading after changes, and partial failures. Discord message deletion should preserve audit records while reflecting the current delivery state. Test bulk selection across history pages and keep unrelated messages untouched. Refresh shows progress and outcomes in each targeted row without reloading the history list.
- Use only profile fields Discord exposes through the application's authorized API. Missing banners or decoration are optional; never imitate decorations or effects Discord does not expose.

- Social rule cards identify the creator with the channel avatar, never a video cover. Keep video artwork inside the upload picker or Discord preview. Group maintenance and destructive commands separately from the day-to-day editing and publishing controls.
- For YouTube delivery, keep webhook identity separate from the message: a branded sender uses the channel avatar with YouTube or the channel name, while opening text, role mentions, and the alert card sit in that order. A historical edit or Refresh message action updates only that Discord message, keeps its saved layout, and never re-pings roles. A refresh must not downgrade a verified full-resolution YouTube cover.

## Editor workspaces

- Publishing destination search accepts channel names, channel IDs and message links, as well as category names when supplied by Discord. Do not reveal a category a viewer cannot see. Distinguish identical names by category, show sender restrictions without hiding valid webhook routes, and let failed lookups retry without leaving the editor.

- Use the shared shadcn select and field styles, with labels, keyboard access, and empty or unavailable states. Do not use native selects in the Announcements workspace except inside browser-provided controls. Where a font changes what users see, display a sample before selection.
- Use available width for side-by-side editing and preview, and show preview before its inspector on narrow screens. Put frequently adjusted controls first; group layout, text, images, and layers rather than hiding important options under a generic advanced list.
- Preserve the field and caret a user explicitly picked when they interact with a variable menu. Never overwrite unrelated fields when applying an insert. Distinguish instantaneous design preview from the downloadable attachment, with debounced exact rendering only when requested.
- Use plain English for built-in labels and examples. Display friendly event labels rather than raw event IDs. Keep user-authored text and server names unchanged.
- Use shadcn sliders with a labeled thumb, meaningful units, and a paired numeric input when exact values matter. Repeated changes during one slider movement should undo together.

## Organizing and linking workspaces

Use **Customize sidebar** to start from Publishing, Creators, Community management, or the full layout. Review the draft, then save. Up to five pinned workspaces stay at the top in your chosen order and share their list with Find. Hiding a workspace only removes its usual sidebar row; Find still searches it and the current workspace stays visible. Overview, Setup, Diagnostics, and Notifications cannot be hidden. Preferences belong to the account, server and browser, and fixture preferences never affect live ones.

The same workspace names and categories drive the sidebar, Finder and breadcrumbs. Configuration groups Setup, Appearance, Brand Kits, and Blueprints separately from daily operator activity. The **Related workspaces** menu offers direct task links: for example, Launch Desk to calendar conflicts, Social Alerts to overlaps, Roles & Permissions to the order tab, and Calendar to Studio’s Scheduled tab. These links preserve the dashboard’s unsaved-draft checks. Calendar and Creator Sources views use shareable, validated URLs; opening an exact view does not accelerate, send or enable anything.

This pass reviewed the workspace inventory and its navigation. It does not change Discord posting, provider credentials, cross-server approvals, or the contents of saved templates, campaigns or notices.

**Launch Desk steps** can point to exact sections instead of generic starting pages: Compose, Templates, Scheduled or Sent in Studio; schedule conflicts in Calendar; or problem and overlap views in Creator Sources. Channel Directory is also available when a plan needs a destination check. Saved plans, duplicates and portable playbooks preserve the selected section. They still do not carry Discord IDs, destination assignments, or delivery controls.

Find can search by task or show all starter tasks under **Tasks**. Actions such as **Reorder Discord roles**, **Find overlapping alerts**, and **Check which channels allow embeds** open the matching view, not just the workspace homepage. The same task catalog backs the related-workspaces links, selected Overview shortcuts and Launch Desk handoffs. These links do not post, change settings, or run a check. The Channel Directory waits for **Check channels** and then applies the requested permission filter to the verified results. Channel names, visible categories, links and IDs use the same search as the publishing picker, without rechecking Discord when the search changes.

**Announcement tests** keep their destination separate from the live settings. Use **Refresh channels** to find a newly created channel or recheck permissions after a refusal. Refresh reads only the server's channel resources; it never retries a send or reloads the draft. Test-channel permission links open the exact channel in Channel Directory in a new tab.
