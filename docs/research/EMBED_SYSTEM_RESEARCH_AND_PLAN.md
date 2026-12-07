# Embed and message design system: research and integration plan

Research date: December 4, 2026. Status: proposal for a new platform; this workspace contains planning documents, not an implemented bot. This extends `RESEARCH_AND_PLAN.md`. No production integration or live Discord tests have been performed.

## Product goal and scope

Provide one reusable message platform for server administrators and bot modules: a visual editor, reusable branded templates, safe publishing and editing, and a stable contract that features can use without implementing their own Discord rendering. Cover classic Discord embeds first while designing for Components V2 as a distinct format. Dashboard UI uses the existing plan's React/shadcn foundation; Discord message design tokens are a separate system because Discord controls message rendering.

Core scenarios: server rules and announcements; welcome/leave; moderation case notices and staff logs; ticket and role panels; scheduled updates; custom commands; external service notifications; and user-facing success/error responses. These differ in destinations, variable sensitivity, ownership, update semantics and whether interaction controls are required. Avoid treating all messages as public announcements.

## Verified platform constraints

- A bot can send up to 10 rich embeds per message. Each title is at most 256 characters, description 4,096, up to 25 fields, field names 256, values 1,024, footer 2,048, and author name 256; the combined counted text across all embeds in one message is at most 6,000. Leading/trailing whitespace is trimmed, and embeds with duplicate URLs are deduplicated. Message content is up to 2,000 characters. Test Unicode counting against Discord rather than assuming JavaScript string length precisely matches the API. [Message resource](https://docs.discord.com/developers/resources/message#embed-limits).
- Classic embeds can coexist with legacy action-row controls where Discord supports them. Components V2 uses `IS_COMPONENTS_V2`, replacing traditional content and embeds for that message; the flag cannot be unset after being set. Discord recommends V2 for new features, while legacy components remain supported. This is a format choice with migration implications, not a visual option inside a classic embed. [Components overview](https://docs.discord.com/developers/components/overview), [message edit](https://docs.discord.com/developers/resources/message#edit-message).
- Always specify `allowed_mentions` for sends **and edits**; edit defaults do not inherit a previous request's policy. Default to no parsed mentions, then explicitly permit selected IDs after authorization. [Message resource](https://docs.discord.com/developers/resources/message#edit-message).
- Sending/editing requires endpoint-specific access and permissions. Bot messages and webhook messages have different ownership and edit routes. Webhook tokens are credentials; if webhooks are enabled, use `wait=true` to obtain confirmed message IDs, retain tokens securely, and account for thread IDs and component restrictions. [Webhook resource](https://docs.discord.com/developers/resources/webhook#execute-webhook).
- Respect dynamic Discord rate-limit headers and 429 retry information; do not hardcode limits. A bot create-message nonce with `enforce_nonce` provides only a short deduplication window, not exactly-once delivery. [Rate limits](https://docs.discord.com/developers/topics/rate-limits), [create message](https://docs.discord.com/developers/resources/message#create-message).

## Proposed architecture

`feature event / dashboard action -> context + template binding -> renderer -> validation + policy -> delivery adapter -> Discord -> delivery record`

1. **Template registry:** versioned, tenant-scoped message definitions, presets and module-specific contracts. Each feature declares a stable key, supported formats, typed variables, sample data, destination rules, allowed actions, and a safe built-in fallback.
2. **Pure renderer:** resolve a pinned published version plus typed context into a canonical message specification. No network access or arbitrary code execution. Validate variable types, required values, output limits and format compatibility after substitution. Return field-specific errors and warnings, never silently truncate sensitive content.
3. **Policy layer:** authorize actor and guild; resolve destination; check bot/channel capabilities; constrain user-controlled content, links, attachments, and explicit mention allowlists. Differentiate the human who configures a template from the member whose event triggers it.
4. **Delivery adapters:** bot REST, interaction response/follow-up and optionally webhook, each exposing only supported operations, message lifetime and ownership. Do not expose credentials or accept arbitrary webhook URLs from untrusted clients. Discord interactions have their own response timing and ephemeral lifecycle; do not promise permanent editability. [Interactions](https://docs.discord.com/developers/interactions/receiving-and-responding).
5. **Delivery ledger and jobs:** persist intended action, destination, version, deduplication key, state and Discord message identifiers. Queue scheduled/bursty work; use Discord's rate-limit signals, bounded retries and dead-letter handling. A network timeout after Discord accepts a request is `uncertain`; reconcile where possible or require an operator decision, not blind retry. External sends cannot be made exactly once by a database transaction.
6. **Editor and preview:** same schema, renderer and validation as the server; local preview is an approximation and a test-send to an explicitly selected channel is the fidelity check. Include sample scenarios, limit counters, error locations and accessible text. Never embed server-only secrets into previews.

### Module integration contract

Illustrative TypeScript, not implementation:

```ts
type MessageUseCase<C> = {
  key: string; // e.g. 'tickets.panel.opened'
  contextSchema: Schema<C>; // runtime validated, versioned
  formats: ('classic' | 'components_v2')[];
  sampleContexts: Record<string, C>;
  defaultTemplate: TemplateRef;
  destinationPolicy: string;
  allowedActions: string[];
};
// feature: resolve binding -> render(useCase, version, context) -> authorize -> deliver
```

Variables are an allowlisted, documented vocabulary such as `guild.name`, `member.displayName`, `ticket.number`, or `case.reason`, registered per use case. Support explicit optional values and safe fallbacks. Unknown or unavailable variables are validation errors; do not permit property traversal into arbitrary objects, loops, code evaluation, or unrestricted helpers. Escape untrusted values for their destination context; preserve formatting only through deliberate author-controlled constructs. Define length/overflow policies per use case, including failure, explicit truncation with indicator, or multi-message splitting only when the module opts in. Validate the final rendered payload and mention policy after substitution.

For interactive templates, administrators configure semantic actions (e.g. `ticket.open`), never executable code, arbitrary custom IDs, or URLs containing secrets. The server generates opaque/versioned IDs tied to guild, message and action; enforce tenant, current authorization, expiry/replay rules and module state at click time. Link buttons have URL policy; interactive controls require a live owning handler. Validate stale/deleted panels and revoked users.

### Binding and version semantics

A module binding is `(guild, use-case, destination, template, version policy, format, options)`. Default to a pinned immutable published revision; draft changes never affect live messages. Explicitly publish a revision and opt a binding into it after showing the change. A built-in fallback applies only when the module has declared one safe for that use case; otherwise fail visibly. Theme changes are versioned too. A rollback creates a new active binding to an older immutable revision; it does not automatically modify previously sent messages. Existing messages update only via an explicit, authorized operation and compatible adapter.

## Design system and editor

- **Discord-facing tokens:** named color roles (info, success, warning, error, neutral), typography/Markdown guidelines, author/footer patterns, icon and asset references, spacing conventions and accessible text alternatives. Allow per-guild brand overrides and per-template choices; treat colors as accents, never the sole status indicator. Discord controls fonts, width and client layout, so preview desktop/mobile and avoid pixel-perfect promises.
- **Template layers:** platform defaults -> guild theme/preset -> use-case binding -> immutable revision. Specify precedence for each property, and offer a resolved view so changes are predictable. Never let a generic theme override a security-critical label, required field, or protected action.
- **Dashboard experience:** library with search, filters, thumbnails and usage; create/duplicate/import; editor with reorderable embeds/fields, structured controls, Markdown help, image URL/asset picker, accessible keyboard alternatives, live preview, variable picker and counters; draft autosave with conflict detection; compare revisions, publish, restore and archive; show all dependent bindings before changes. Expose send, schedule and update posted message only where authorized.
- **Preview and test:** sample contexts for long/missing values, mention text, unusual Unicode and private fields; explicit test destination and mention suppression by default. Surface unsaved/published state, errors and inaccessible or removed channels. Design for narrow screens, keyboard use, screen readers and contrast.
- **Optional asset service:** private R2 original uploads, server-side media validation and limits, metadata and retention, controlled Discord delivery URLs/attachments. Restrict image-proxy fetching against SSRF and private addresses, redirects, response sizes and decompression bombs; do not require backend fetches of arbitrary URLs. Specify whether externally hosted images leak recipient IPs or can disappear. No credential-bearing URLs in templates, logs or exports.

## Data and APIs

Every guild-owned table carries `guild_id` and tenant-scoped unique constraints/foreign keys; Discord snowflakes are strings. Candidate records:

- `message_templates` (identity, owner, guild, use-case compatibility, lifecycle), `template_revisions` (immutable schema version, format, payload, creator, hash, timestamp), `template_drafts` (editable payload, revision/concurrency token).
- `guild_themes` and `theme_revisions`; `message_bindings` (module/use-case, channel, template revision, mode and status). Guard references against cross-guild lookup.
- `message_assets` (owner, content metadata, storage key, status, retention); `message_schedules` (timezone, recurrence, next run, paused state, revision policy); `message_deliveries` and attempts (destination, transport, revision, message/thread IDs, state, error category, idempotency key); redacted `audit_events`.

Suggested API boundaries: list/create/clone/archive templates; save draft using an expected version; validate/render preview with synthetic context; publish revision; list/update bindings; submit test/send/schedule; inspect delivery and request an allowed edit/delete. API validates independently of UI and uses live authority checks for sensitive actions. Never return bot/webhook tokens. Import/export is versioned, size-limited, strips credentials and sensitive IDs by default, validates against a strict schema, and shows a diff before import. Third-party JSON import is a later explicit compatibility adapter, not an assumption that formats are interchangeable.

## Use-case integration matrix

| Feature | Context and destination | Controls / lifecycle | Privacy and behavior |
|---|---|---|---|
| Rules / announcements | Admin input; selected public channel | Manual or scheduled, optionally edit owned post | Explicit mention permissions; revision pinned at scheduling by default |
| Welcome / leave | Guild + member data; configured channel | Event-driven; Gateway required for join/leave | No sensitive account details by default; tolerate missing events |
| Moderation | Case + moderator + subject; staff channel or authorized interaction | New case notice, optional later update | Staff-only context; suppress private fields in public variants |
| Ticket panel | Guild + panel configuration; selected channel | Persistent semantic `ticket.open` control | Reauthorize each click; detect deleted/stale panel |
| Ticket updates | Ticket ID + status; private channel | Event-driven, owned message where applicable | Channel access and retention enforced; do not expose transcript URLs |
| Role panel | Roles from allowlisted config; selected channel | Button/select actions tied to handler | Enforce managed roles, hierarchy, and actor eligibility on every click |
| External notification | Validated upstream data; selected channel | Queued event, dedupe by source event ID | Untrusted text/links; no automatic broad mentions |
| Interaction response | Command context; ephemeral or public | Discord response/follow-up adapter | Timing and lifetime differ from durable channel posts |

## Security and operations

Enforce author permissions separately for template editing, publishing, scheduling and channel delivery. Revalidate administrator access, bot installation and channel permissions at execution; fail closed when authority is unavailable. Enforce guild isolation for assets, previews, variables, revisions, deliveries, and message IDs, including imports and interactions. Avoid exposing private member, case, ticket or token data in examples, audit logs and public renders. Store only needed event context, define retention/deletion per use case, and permit removal on guild uninstall subject to explicit policy.

Protect scheduler from unauthorized mention expansion, surprise replays and past-due floods. Specify timezone/DST behavior, missed-run handling and rate limits; pause schedules on permission loss or uninstall. Observe rendering failures, 400/403/404/429, queue age, uncertain sends and missing assets; alert without recording full sensitive payloads. Use bounded retention, backups and restoration procedures aligned with the platform plan.

## Phased delivery and acceptance gates

0. **Contracts and proof:** choose pilot scenarios, define schema/versioning and format support; build a small Discord sandbox proof for classic and V2, interaction ownership, permissions, Unicode/limit boundaries and edit behavior. Compare actual desktop/mobile output. No claims of fidelity until observed.
1. **Core:** pure renderer, validation, safe variables, tenant-scoped revisions, bot adapter, audit and built-in presets. Acceptance: two guilds isolated; required/missing variables and final payload limits enforced; mention injection suppressed on send and edit; Discord errors are understandable.
2. **Builder and management:** shadcn editor, live approximate preview, draft conflicts, publishing, revision compare, usage display, test send, owned-message edit. Acceptance: keyboard workflows, stale channel and permission removal, persisted message ownership, revision rollback and concurrent edit conflicts work.
3. **Two representative integrations:** a public announcement and a ticket or role panel, plus a staff-only moderation notice if capacity allows. Acceptance: each consumes the same registry/render/policy contract; no private variable appears in public output; actions enforce current permissions and stale controls fail safely.
4. **Scheduling and reliability:** queue, timing/DST and missed-run policy, rate limiting, durable status and uncertain-result reconciliation. Acceptance: duplicate jobs, 429, Discord outage, revocation after scheduling and crash after accepted send are handled without claiming exactly-once guarantees.
5. **Expansion:** Components V2 editor/renderer as a separate format, vetted import/export, optional assets/webhooks and additional integrations. Acceptance: format compatibility, V2 irreversible conversion, ownership and credential lifecycle verified in a real test guild before rollout.

Tests should include property/boundary tests for rendering and validation, malicious variables and mentions, API authorization and cross-tenant references, Discord contract tests in a disposable guild, rate-limit/timeout fault injection, and screenshot/manual checks across Discord clients. Verify token and content redaction in logs and exports.

## Research references and unresolved decisions

[Discohook](https://github.com/discohook/discohook) is a useful feature and workflow reference for visual authoring and webhook delivery; its repository declares AGPL-3.0. Treat as inspiration, not code to copy without license review, dependency/asset review and deliberate acceptance of obligations. The [Discord Cloudflare sample](https://github.com/discord/cloudflare-sample-app) is a candidate reference for interaction handling, not a complete message-management platform. Validate current dependencies, licenses and Workers compatibility before adopting anything.

Decisions for the owner: (1) first three use cases and their required actions; (2) whether server admins need webhooks/custom sender identity at launch; (3) who can edit, publish, send and manage assets in each guild; (4) initial classic vs V2 feature priority; (5) whether schedules follow pinned revisions or explicitly opt into published updates; (6) data retention and public/private asset policy; (7) whether cross-server shared templates are desired, and who may publish them. Until decided, use bot-owned sends, guild-private templates, pinned versions, no mentions and classic embeds for the first end-to-end pilot while prototyping V2 separately.
