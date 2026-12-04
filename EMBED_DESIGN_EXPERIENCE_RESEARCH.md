# Embed and message system: experience research and design direction

Research date: December 4, 2026. Companion to `EMBED_SYSTEM_RESEARCH_AND_PLAN.md`. This is a research-based proposal, not a tested interface or approved visual identity. The project has no running interface or established visual system in this workspace.

## Recommendation

Build a **Message Studio** that serves as both a stand-alone authoring tool and a shared design layer for bot features. Administrators should be able to create polished announcements and panels, while each feature can expose the same editor with the variables and actions appropriate to its purpose. Organize around the user's outcome—create, reuse, publish, and maintain a message—not Discord's raw JSON.

Support classic embeds and Components V2 as first-class format choices in the product model. Prioritize a real V2 prototype alongside classic in the first research/proof phase: V2 offers substantially more control over layout. This refines, rather than silently replaces, the earlier classic-first implementation proposal: final build order depends on pilot needs and proof results. Never promise lossless conversion between formats.

## What comparable tools show

These are vendor-described capabilities, checked December 4, not a hands-on assessment or endorsement.

| Reference | Observable product ideas | Implication for this system |
| --- | --- | --- |
| [Petto Embed Builder](https://petto.sbs/embed-builder) | Describes two editors, live preview, saved templates, message editing, and JSON import/export. | Both formats and continued management should be visible in the product model. It advertises exact rendering; treat our preview as an approximation until tested. |
| [Embed Generator / message.style](https://message.style/docs/features/components-v2) | Describes V2 building blocks, preview, saved/scheduled messages and command use. Its format switch clears editor data. | Provide block-based authoring and feature reuse. Preserve the original draft and warn about conversion loss instead of clearing content. |
| [02Sila Discord Embed Editor](https://github.com/02Sila/discord-embed-editor) | Describes editing directly in the preview, reordering, and multiple export forms. | Consider optional click-to-select in preview, backed by accessible form controls and an inspectable hierarchy. Assess license and code separately before reuse. |
| [Discohook](https://github.com/discohook/discohook) | Open-source webhook-oriented message-building reference; repository declares AGPL-3.0. | Review workflows for inspiration; do not incorporate code without license and dependency review. |

Research gap: no authenticated competitor workflow, reliability test, accessibility audit, license audit, or comparative user study was conducted. Claims above come from project documentation.

## Discord design capabilities

Classic supports an author, title/link, description, fields, color strip, thumbnail, image, footer and timestamp within Discord's prescribed rendering. V2 instead provides layout primitives such as containers, sections with an accessory, text displays, separators and media galleries, plus interactive controls. Nesting, counts, character limits and valid combinations are specific to each primitive and endpoint; implement against the current [official component reference](https://docs.discord.com/developers/components/reference) and verify real responses. Avoid presenting a free-form canvas where Discord does not allow free placement.

The formats cannot share classic embeds and V2 components in one message; enabling V2 is irreversible for an existing message. Legacy components remain available. Some interaction controls are subject to app ownership and transport restrictions. [Discord component overview](https://docs.discord.com/developers/components/overview), [message editing](https://docs.discord.com/developers/resources/message#edit-message), [webhooks](https://docs.discord.com/developers/resources/webhook#execute-webhook).

## Proposed experience

### 1. Message library

A searchable library organized around **Drafts**, **Published**, **Scheduled**, and **Sent**, with use-case and format filters. Each item shows a legible miniature, name, last edit, status, destination/usage count and permissions-appropriate actions. A first-run state offers useful examples (announcement, welcome, rules, ticket and role panel) and a blank message. Templates are starting points, not inaccessible locked styles. Distinguish a reusable template, a module binding, and an individual sent message in naming and actions.

### 2. Editor workspace

- **Top bar:** message name, draft/save status, revision history, undo/redo, validation indicator, and a clear Preview / Test / Publish action. A destructive format change is never hidden in a toggle.
- **Structure rail:** ordered message content and embeds, or V2 component tree; add, select, duplicate, remove, and reorder blocks. Provide buttons and keyboard movement alongside drag-and-drop. Clearly label nested/unsupported placements.
- **Inspector:** contextual controls for the selected item. Expose common properties first (content, color, image, action) and progressive disclosure for less common options. Group limitations and live counters alongside the relevant control. Use predictable labels and plain error messages.
- **Preview:** show a realistic Discord message in a channel-like frame with simulated sender, time, and example data. Select preview elements to focus their editor fields when practical. Offer desktop/narrow and light/dark views, long-data samples, and text-only inspection. Preview is approximate and cannot guarantee identical rendering across Discord clients.
- **Variable drawer:** searchable names, explanations, source, permitted use cases, sample data, visibility and fallback behavior. Insert at cursor. Show the rendered example and any missing or oversized value. A public template cannot use staff-only variables.
- **Delivery sheet:** choose bot identity/channel, view resolved permissions, configure explicit allowed mentions, test in a selected channel, and publish or schedule. Show effects on existing bindings and sent messages before changes.

On narrow screens, replace the simultaneous workspace with Editor, Structure, and Preview views; preserve focus and state. Avoid covering the message with a permanent floating toolbar. A single-screen layout should not force nested scrolling through a long editor.

### 3. Control without ambiguity

Support preset palettes and custom color input, per-guild themes, user-supplied images, ordered fields, optional timestamps, multiple embeds, and appropriate links/buttons. Let users duplicate, reorder, disable optional sections, restore previous revisions, and inspect what inherited from a theme. Preserve non-destructive editing history. Labels should describe Discord-visible outcomes: “Send test,” “Publish template,” “Update posted message,” and “Apply to feature” are separate operations.

Format changes create a separate draft or explicit conversion preview, show unsupported or changed items, and preserve the source revision. Existing posted messages should show whether they can be edited, why editing may be unavailable, and whether a new post is required. Message import should create a new draft with provenance and require the right channel access; reading a message does not imply permission or technical ownership to edit it.

## Discord-facing visual language

Build a **semantic system**, not a mandatory single look:

- Message purpose sets the hierarchy: one clear title or first text block, a short lead, supporting details, and one obvious next action when needed. Avoid turning each data point into its own decorative field.
- Define named semantic accents for neutral, information, success, warning and danger; allow guild brand overrides and direct choice within the format's capabilities. Status is communicated in words/icons as well as color.
- Ship a small set of editable recipes: concise announcement, structured event, rules/FAQ, welcome, actionable ticket panel, role picker, moderation case and staff log. Include both low-content and long-content examples. Each recipe declares eligible variables and actions.
- Use meaningful button labels such as “Open ticket” or “View rules”; avoid relying on emoji alone. Do not visually mimic security notices or moderation authority where the content does not warrant it.
- Support images sparingly and show how they crop on narrow screens. Describe expected accessibility tradeoffs and allow textual equivalents; verify attachment descriptions and any Discord-client constraints for each format.
- Default formatting should be readable without decorative Unicode, blank spacer fields or color alone. Discord decides layout, typography and client behavior; no fixed canvas guarantees.

A guild theme is a versioned collection of optional tokens and defaults. The hierarchy is platform default -> guild theme revision -> template overrides -> validated module-required content. An override should show its source and allow reset. A theme update should offer impact analysis and explicit adoption, rather than silently changing already-sent messages or pinned bindings.

## Feature integration and permission boundaries

| Surface | Editor entry point | Available content/actions | Output |
| --- | --- | --- | --- |
| Announcement | Library or channel setup | Admin text, images, approved role mentions, links | Manual or scheduled channel post |
| Welcome | Welcome module settings | Member/guild variables; no arbitrary staff data | Event-triggered channel message |
| Tickets | Ticket module settings | Panel copy, open-ticket action, approved destination | Persistent bot-handled panel |
| Roles | Role module settings | Approved role choices and role-toggle action | Persistent panel with click-time eligibility checks |
| Moderation | Moderation settings | Case variables appropriate to public or staff audience | Staff log or safe public response |
| Custom commands | Command settings | Explicit command variables and allowed actions | Interaction response with lifecycle constraints |

The embedded editor and library should share the same renderer, validation, theme controls and revision objects. Module contexts supply a declared variable schema, permitted actions, sample cases, supported message formats and destination rules. Modules should not construct arbitrary Discord payloads or run user-authored code. A published template can be reused only when its format, variables and actions are compatible with the target binding. Provide actionable explanations when it is not.

Current Discord/user authority, bot access, channel permissions, tenant ownership and action eligibility must be checked at the point of use; selecting a button in the editor does not grant the resulting capability. Mention permissions are deny-by-default on both sends and edits. Suppress mentions in tests unless explicitly authorized. Require sanitization and server-side validation for substitutions and user-provided URLs.

## Research and implementation gates

1. **Representative prototype:** render one announcement, one action panel and one staff notice in both formats where possible. Test long text, images, fields, mobile width and buttons in a disposable Discord server. Record differences and unsupported operations.
2. **Operator usability:** ask server administrators to create an announcement, alter a preset, connect a ticket action, test-send and find a previous revision. Measure completion and errors; observe keyboard-only use. Do not claim the layout is most pleasing until people have compared it.
3. **Preview fidelity:** maintain fixture messages and periodically compare with real Discord clients, including different themes. Label approximations; avoid relying on unlicensed Discord client assets. Test substitutions at limits, Unicode, malformed URLs and missing data.
4. **Reliability:** verify permissions disappearing between scheduling and sending, deleted channels/messages, duplicate jobs, uncertain API responses, rate limits, stale interactive controls, revision conflicts and rollback behavior.
5. **Product decisions:** confirm initial target users and pilot modules, classic/V2 launch priority, sender identity/webhook needs, cross-server sharing, per-role permissions and data retention. Keep all named examples provisional until these decisions are made.

The earlier engineering plan contains the underlying data model, delivery ledger, rate limiting, tenant isolation, lifecycle and acceptance criteria. This document adds experience and visual-system direction; it does not authorize deployment or assert that any feature has been built.

## Platform-wide framework: clarified scope

The owner clarified that both visual authoring and reusable integrations matter, and that the framework should support the entire site and its features. Accordingly, Message Studio is the first substantial consumer and reference implementation of a broader platform system, not a standalone subsystem. These layers have separate responsibilities:

1. **Product foundations:** shared concepts and vocabulary for guilds, modules, destinations, permissions, drafts, revisions, audit, status and actions. Define ownership and behavior once and apply them across modules.
2. **Dashboard design system:** shadcn/ui-based foundations, semantic design tokens, typography, spacing, focus, contrast and responsive behavior; shared primitives and composed patterns for navigation, tables, settings, editors, pickers, previews, empty/loading/error states, confirmation and activity history. The visual identity remains unselected; do not treat a proposed style as an approved brand.
3. **Feature framework:** typed module registry describing setup, settings schema, authorization, capabilities, events, routes, navigation, help, audit actions and health states. Each module owns its business rules while using shared UI and infrastructure. Version interfaces and configuration so modules can evolve independently.
4. **Message design and delivery:** Discord-specific formats, theme tokens, renderer, variable/action contracts, template lifecycle, preview and transport adapters described above. Discord-facing styling is related to guild branding but must not be conflated with dashboard tokens or imply control over Discord's client UI.
5. **Infrastructure services:** tenant isolation, identity, permission revalidation, assets, job scheduling, audit, observability and delivery reliability reused by all features. No UI component is an authorization boundary.

### Shared interaction patterns to specify

| Pattern | Common contract | Example consumers |
| --- | --- | --- |
| Guild and context selection | Show active server, role/access and availability; preserve context safely | Every dashboard feature |
| Module setup | Explain purpose and required permissions, configure, validate, test, enable; allow disable and diagnostics | Welcome, moderation, tickets, roles |
| Settings and change management | Draft/dirty state, validation, conflict handling, explicit save, audit and recovery where appropriate | Module configuration, themes, templates |
| Resource picker | Tenant-scoped search, current permission checks and deleted/inaccessible states | Channels, roles, users, assets |
| Preview and test | Representative sample data, explicit test scope, visible limitations, no accidental public effects | Messages, role panels, automations |
| Publishing and lifecycle | Clearly distinguish saving, publishing, enabling, scheduling and updating; communicate impact | Messages, panels, rules, workflows |
| Activity and diagnostics | Actor, outcome, timestamp, next step, redacted details and retry eligibility | Deliveries, moderation, integrations |
| Access and delegation | Consistent capability language, scoped controls and server-side checks | All modules and administration |

A design-system contribution must specify its intended use, anatomy, variants, content guidance, accessibility, responsiveness, loading/error/empty states and representative examples. Implement tokens and shared components in a versioned workspace package; publish documentation/examples alongside them, and test consumers for regressions. Keep Discord preview and message format rendering in a separate package from generic dashboard components. Shared patterns should offer extension points for real module differences instead of forcing every screen into a single generic form.

### Platform-level acceptance criteria

- A person can move between at least three different modules and recognize the same server context, access language, save states, errors and recovery actions.
- An integration can register its settings, permissions, status, audit actions and message use cases without copying the builder or bypassing authorization.
- Changing a shared component or token is checked against representative screens, keyboard navigation, contrast and narrow layouts; changes do not silently change Discord message templates or published revisions.
- Server administrators can distinguish a module being enabled from a draft being saved, a template being published and a message being sent. Permissions and state are enforced server-side.
- Documented extension points include a concrete example module and compatibility/version rules. No plugin marketplace, custom code execution, cross-server template sharing or public API is implied until separately designed.

The immediate next planning step is a platform-wide inventory and dependency map: identify the first modules, shared settings and lifecycle needs, then prototype the design system against Message Studio and two contrasting module surfaces (for example, ticket setup and moderation history). This checks that the framework serves both creative authoring and operational work before its APIs and visuals are locked.

## First build slice: three-surface contract (December 4, 2026)

**Planning status:** proposed, not implemented or validated in Discord. This section makes the initial scope concrete and takes precedence over earlier aspirational feature lists when planning the first slice. It proves a shared dashboard foundation through (1) a Message Studio announcement, (2) ticket setup, and (3) moderation history. It does not require building a complete ticket system or moderation engine. Use a disposable test guild and representative fixture cases; explicitly label fixtures. The application remains original, with shadcn/ui as editable primitives rather than a copied competitor design.

### First-slice user journeys

| Surface | Minimum usable journey | Authority and states | Shared patterns exercised |
| --- | --- | --- | --- |
| Announcement | Open a guild, create a classic announcement draft, edit title/body/accent, insert an allowed variable, preview with sample data, save, publish an immutable revision, test-send it to a chosen channel, and inspect the result. Publishing saves a revision; only test-send actually posts. | Separate view, edit, publish and test-send decisions; current user authority, installation, bot channel access and embed permission checked server-side at action time. Display draft conflict, validation error, inaccessible channel and failed/uncertain send. | Guild context, settings form, revision state, diagnostics, preview/test, activity. |
| Ticket setup | View a ticket configuration, select an eligible panel channel, choose a published compatible panel template, see its preview and save the configuration. Show a disabled-by-default enable control with readiness and permission diagnostics; do not claim actual ticket creation until implemented. | Separate configuration access and enable authority. Check selected resource belongs to the active guild; check installation and relevant channel/bot capabilities. Surface insufficient permission, missing channel, unsupported template and disabled states. | Context, resource picker, save/conflict feedback, permission-aware readiness, template binding and diagnostics. |
| Moderation history | Authorized staff view a paginated, filterable list and case details from test fixtures or a real existing case source if available. Show actor, action, subject, time and status, with explicit source and empty/error states. | Separate view-history and view-sensitive-detail capabilities; enforce on API and database reads, including direct case links. Display only fields authorized for the viewer. Avoid exposing private reasons or names in generic alerts/logs. | Context, access state, table/detail, diagnostics, consistent empty/loading/error feedback. |

First slice requires meaningful end-to-end functionality for the announcement; ticket configuration and history can use clearly marked test fixtures in an isolated prototype. Any production claim or acceptance for those surfaces requires their real persistent data and authorization. A ticket panel preview cannot be advertised as a working ticket action. Signed Discord interactions, bot installation and session authority are dependencies of real test-send, not replaced by the dashboard mock.

### Minimal shared contracts

The examples describe boundaries and observable behavior, not a required API or final TypeScript implementation. All server calls derive actor and guild from trusted session and route checks; client data is never proof of authorization.

1. **Active context and access:** `{ guildId, guildName, installation: installed | missing | unknown }`, plus per-action decisions `{ capability, allowed | denied | unknown, reasonCode, checkedAt }`. Unknown/stale access disables privileged operations; sensitive operations independently revalidate. Results never substitute for server-side authorization. Capabilities are named by action and resource: `announcement.view/edit/publish/test_send`, `tickets.configure/enable`, `moderation.history.view/details.view`. The exact mapping to Discord administrator permissions and product delegation is a policy decision; no delegation is implied by display of a button. Audit writes must include actor, guild, operation and outcome with sensitive fields redacted.
2. **Configuration:** `{ guildId, featureKey, schemaVersion, version, settings }` with a feature-owned validator and an expected version on save. Outcomes distinguish validation failure, permission denial, missing dependency, conflict and storage failure. Preserve the local unsaved draft on conflict; reload or compare before resubmitting. Ticket configuration owns its channel and published-template reference, not raw message JSON. Only an explicit enable action changes module status.
3. **Diagnostics:** list of `{ code, severity: info | warning | blocking, subject, explanation, suggestedAction, checkedAt }`, with stable reason codes and a separate unknown/unavailable result. Checks are scoped to the current guild, actor and selected resources; show which channel/permission is affected, why it matters and how to resolve it. Diagnostics are point-in-time guidance, never a guarantee of success or an authorization grant. A test or enable request rechecks independently. Do not report absence of a diagnostic as proof of bot access.
4. **Message use case:** `{ key, contractVersion, formats, variableDefinitions, actionDefinitions, sampleContexts, destinationPolicy }`. Variables declare key, type, required/optional, sensitivity, allowed output contexts, and example; actions are registered semantic operations, not arbitrary scripts or custom IDs. Compatibility checks include format, variables and actions, and return actionable failures. Module owners supply definitions; shared rendering owns substitution, validation and payload generation.
5. **Lifecycle:** an editable draft has an optimistic concurrency version; publishing creates an immutable validated revision with guild, actor, format and schema version. A ticket binding pins a compatible published revision. Changing a draft or publishing another revision does not silently update the binding or already-sent Discord messages. Saving settings, publishing a template, enabling a module and posting are four separate actions. Previous revisions remain inspectable; applying a prior revision requires explicit authorized selection. Use retention rules rather than promising unlimited history.
6. **Preview and delivery:** preview returns a locally or server-rendered **approximation**, validation diagnostics and the explicit synthetic context, with no Discord side effect. Test-send uses a separate authorized request with destination, published revision and sample context, confirmation of the selected channel, mentions suppressed and an auditable delivery record. Outcomes are `queued`, `sent` (with message ID), `failed` or `uncertain` when acceptance is unknown; do not blindly retry uncertain outcomes. Real Discord messages may differ from the preview. Test data is always labeled and must not contain production secrets or private moderation details.
7. **Read models:** moderation history returns tenant-scoped summaries and permission-filtered detail; pagination, filters and stable empty/error responses are part of the contract. Never make a generic shared table responsible for deciding which records or fields are visible.

### Typed variable example and format policy

The announcement contract can expose `guild.name: string` as required for an approved scenario and `event.title: string?` with an explicit author-supplied fallback only when an event context exists. Values come from validated trusted context or classified user input; no arbitrary object traversal or code evaluation. Check compatibility before publishing or binding and validate the fully rendered payload after substitution. Missing required variables fail with the field location, over-limit output follows an explicit per-use-case failure policy, and mention parsing defaults to none on sends **and edits**. Public announcement contracts cannot access private ticket or moderation variables. Test `@everyone`, role mention syntax, markdown, unusual Unicode, missing variables and long values.

Use a discriminated format model (`classic` or `components_v2`) with independent validators and transport capabilities. First implement a complete thin classic announcement; in parallel planning terms—not a commitment to parallel agents—prove a small V2 sample in a disposable guild before making the build-order decision. Validation must reject mixed V2 and classic content, unsupported component nesting/actions, message/field limits, and unsupported endpoint combinations using current Discord docs. A format switch creates a separate draft with a loss report; never erase the original. V2 flags on posted messages cannot be unset, so replacement or compatible conversion needs an explicit plan. Current [Discord message resource](https://docs.discord.com/developers/resources/message), [component reference](https://docs.discord.com/developers/components/reference), and [webhook resource](https://docs.discord.com/developers/resources/webhook) are the implementation authority; add versioned fixtures and recheck limits at build time.

### Minimal shadcn/ui foundation and diagnostics

Start with shared accessible primitives for navigation, labeled form fields, buttons, select/combobox, dialog, alert, status badge and table; compose server-context header, permission notice, settings footer, diagnostic list and resource picker from these. The dashboard chooses its own typography, colors and identity during design; reusable semantic tokens cover text, surface, border, focus and status without asserting a final palette. Do not force the Discord preview to use dashboard tokens. Document label/help/error associations, keyboard focus and restoration, non-color status signals, empty/loading/error/denied states and narrow-screen behavior. Shared controls expose behavior, not implicit business authority.

CloudMod's public [invite/setup guide](https://docs.cloudmod.io/invite-bot), [logging guide](https://docs.cloudmod.io/logging), and [changelog](https://cloudmod.io/changelog) describe grouping permissions by purpose, identifying missing permissions or role hierarchy, and showing failed log destinations. These are useful diagnostic patterns; this plan does not copy its interface or adopt its default permissions or product policies. CloudMod documentation is vendor-reported, not a hands-on test. Recheck its guidance before implementation.

### Dependencies and optional later work

**Build sequence:** (1) auth/session and tenant-scoped data plus a test Discord application; (2) shared context, authorization outcomes, settings concurrency and diagnostics; (3) message schema, typed variables, classic renderer/validation, revision storage and safe bot test-send; (4) compose the three surfaces and their feature-specific policies; (5) V2 proof and client checks; (6) run acceptance tests and document gaps. The V2 proof may inform architecture before classic UI is finished, but it is not a commitment to ship a complete V2 editor in this slice.

**Later:** full V2 visual editor, reusable guild themes, asset uploads, scheduling, webhooks/custom identities, import/export, interactive ticket creation, live moderation ingestion, bulk updating posted messages, cross-server sharing and broad template marketplaces. Add only after contracts, ownership, permissions and failure behavior are proven. An announcement test-send alone does not authorize production rollout.

### Acceptance criteria for the first slice

1. In two separate test guilds, unauthorized users cannot access another guild's templates, settings, case list/detail or assets through the UI or direct API; removed access is denied on a fresh sensitive request. Unknown authority fails closed.
2. A staff user can recognize the active guild, capability and denied state on all three surfaces. A missing bot/channel permission produces a specific scoped diagnostic and blocks the affected action, while unrelated accessible history remains readable. Revocation after an earlier readiness check is caught at action time.
3. A user can save an announcement draft, resolve a version conflict without losing local work, publish an immutable revision, preview synthetic data without network side effects, and explicitly test-send to a selected test channel. The outcome distinguishes sent, failure and uncertain. Test messages suppress mentions.
4. A ticket configuration accepts only same-guild, compatible published revisions; draft changes and later publishes do not mutate its pinned binding. Enabling is separate and stays blocked when readiness is missing. If ticket creation is unimplemented, the UI says so.
5. A moderation reader sees authorized, paginated case summaries and permitted details, with correct loading/empty/error states; direct URLs and API requests cannot bypass field restrictions. Fixtures are visibly marked.
6. Classic limits and V2 component/format rules are checked after variable substitution on the server. Boundary, malformed content, unauthorized variables, malicious mentions, invalid URL and over-limit inputs have actionable errors. No conversion silently discards a draft.
7. In a disposable Discord guild, compare actual classic and V2 representative messages against the preview in desktop and mobile clients, across available light/dark themes, including long text, Unicode, image, action and failure cases. Record observed differences and unsupported combinations; this is an explicit test gate, not completed research.
8. Keyboard users can navigate the three surfaces, edit and save, operate pickers and dialogs, and understand errors with focus restoration and non-color cues. Check responsive layout and status announcements with screen-reader testing. Automated tests support but do not replace these checks.
9. Verify redacted audit records, 403/404/429 handling, stale permissions, deleted resources, conflict recovery and uncertain delivery. Any missing or mocked dependency is documented; no unsupported claim of exactly-once delivery or production readiness.

