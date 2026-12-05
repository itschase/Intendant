# Intendant interface and workflow conventions

- Sign-in opens **Your servers** with no default selection. Fast access lists verified installations among servers the account manages. Keep invite, install verification, and lookup separate; unavailable verification is not evidence of absence. Direct server links, browser Back/Forward, and the clickable Intendant wordmark must agree with the visible workspace.
- Use existing shadcn controls and neutral theme tokens. Align labels, fields, and actions; test narrow and wide layouts, focus behavior, and loading/error states. Build the shortest useful path, rather than a parallel workflow or decorative UI.
- Branding, breadcrumbs, navigation labels, and control text are chrome, not copy targets. Apply nonselectable styling to that chrome, not to the whole app. Keep form text, IDs, handles, URLs, message content, audit data, and errors selectable where users need to copy them.
- Show a content-shaped skeleton while a workspace is opening, including retries. Keep navigation usable. Back off on transient Discord read failures; never infer authorization or blindly retry Discord writes. After retries are exhausted, show a clear result and an actionable retry instead of an empty page.
- Review linked operations end to end: server state, history and refresh, alternate entry points, reloading after changes, and partial failures. Discord message deletion should preserve audit records while reflecting the current delivery state. Test bulk selection across history pages and keep unrelated messages untouched.
- Use only profile fields Discord exposes through the application's authorized API. Missing banners or decoration are optional; never imitate decorations or effects Discord does not expose.

