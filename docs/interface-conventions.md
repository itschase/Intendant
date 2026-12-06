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

- Use the shared shadcn select and field styles, with labels, keyboard access, and empty or unavailable states. Do not use native selects in the Announcements workspace except inside browser-provided controls. Where a font changes what users see, display a sample before selection.
- Use available width for side-by-side editing and preview, and show preview before its inspector on narrow screens. Put frequently adjusted controls first; group layout, text, images, and layers rather than hiding important options under a generic advanced list.
- Preserve the field and caret a user explicitly picked when they interact with a variable menu. Never overwrite unrelated fields when applying an insert. Distinguish instantaneous design preview from the downloadable attachment, with debounced exact rendering only when requested.
- Use plain English for built-in labels and examples. Display friendly event labels rather than raw event IDs. Keep user-authored text and server names unchanged.
- Use shadcn sliders with a labeled thumb, meaningful units, and a paired numeric input when exact values matter. Repeated changes during one slider movement should undo together.
