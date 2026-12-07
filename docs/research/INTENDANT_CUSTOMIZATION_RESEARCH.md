# Intendant customization research and plan

Research date: December 4, 2026. Planning only; no implementation, live account changes, Discord tests, or design approval. This is a companion to the existing platform and Message Studio plans. Intendant is the name of the bot, site and repository. The original visual identity remains open.

## Product direction

Intendant should let each server create a recognizable, consistent experience across its bot messages and feature panels, while giving its staff enough control to customize individual use cases. The dashboard itself should be coherent across all servers and modules. Build on editable [shadcn/ui components and semantic theming](https://ui.shadcn.com/docs/theming), with an original identity and reusable operating patterns; Discord-facing messages have a separate design system because Discord controls their layout and client appearance.

Proposed building blocks: server branding, a shared asset library, named style presets, reusable message/card patterns, a Message Studio, feature bindings and an explicit publishing workflow. A server can start from Intendant defaults, adapt them for its community, then override individual features without recreating every message. Protect critical text, permissions and action logic from appearance overrides.

## Who does what

| Person | Typical responsibilities | Proposed checks |
| --- | --- | --- |
| Intendant platform owner | Maintains platform components, system defaults, supported features and translations. | Platform administration is separate from authority over a Discord server. |
| Server owner or authorized administrator | Configures server branding, delegated permissions, feature settings, and destinations. | Check current server authority and any product-specific delegation server-side; fail closed if unknown. |
| Delegated designer/editor | Drafts templates, assets, translations or style changes within granted scope. | Editing does not automatically grant publication, sending, channel access, or module administration. |
| Publisher or feature manager | Reviews, publishes, binds or schedules approved revisions within granted scope. | Check action, guild, channel and feature access at execution; limits on mentions and high-impact actions apply separately. |
| Moderator or staff reader | Views authorized case history and diagnostics. | Apply record/field-level visibility; do not expose private moderation data to designers by default. |
| Community member | Reads messages or invokes buttons/menus. | Recheck eligibility and current module state for every interactive action. |

These are proposed capabilities, not an assertion that Discord exposes matching built-in roles. Define the exact owner/delegation model before implementation. Bot permissions, channel overwrites and role hierarchy apply independently from the human's product access. Record actor, target, decision and outcome in a redacted audit trail.

## What gets configured where

| Location | What operators manage | Result and boundary |
| --- | --- | --- |
| **Server settings → Brand** | Server display label, optional logo/banner, default accent and named message style presets. | Versioned guild-private branding. No implied bot username/avatar change or cross-server sharing. |
| **Server settings → Labels** | Human-friendly display names for configured roles/channels, descriptions, and locale-specific labels. | Labels affect Intendant UI and supported message variables only. They do not rename Discord resources or change their permissions. |
| **Asset library** | Upload, inspect, categorize and reuse approved images and files, with descriptions, usage and ownership. | Guild-scoped assets with controlled access and lifecycle. External links are optional, explicitly identified and validated. |
| **Message Studio** | Templates, card/section patterns, variables, classic/V2 formats, preview, draft/revision history and test sends. | Publishing makes a reusable revision; it does not post or change an existing binding. |
| **Feature settings** | Choose destination, compatible published template, feature-specific values, actions and overrides; inspect readiness. | Save configuration and enable feature separately. Pinned bindings do not silently change after later publication. |
| **Schedules** | One-time/recurring delivery, timezone, destination, pinned revision, status and failure history. | Authorized publication, test-send, schedule and send are distinct operations. |
| **Account preferences** | Personal dashboard language, time zone and light/dark preference. | A personal dashboard preference does not change a server's published message locale or schedule timezone. |
| **Activity and diagnostics** | Check permission/resource failures, delivery state, configuration changes and applicable remediation. | Indicate scope, reason, last check and next action; diagnostics are not authorization grants. |

Names are proposed information architecture, not final navigation. Show the active server and the scope of every setting before saving.

## Branding, styles, and reusable card layers

**Server brand** is a versioned set of allowed assets and semantic message defaults: brand name, approved logo, neutral/information/success/warning/danger accents, optional footer pattern, and default locale. Avoid implying that a bot-authored message can arbitrarily change sender identity. Webhook identity and secrets are a separate later capability governed by Discord's [webhook API](https://docs.discord.com/developers/resources/webhook).

**Dashboard tokens** belong to Intendant: semantic foreground, background, border, focus and status tokens, spacing, type and motion. A per-server accent or logo in the server context is optional and constrained by accessibility; it must not recolor critical controls, alter staff permission indicators, or impair legibility. The server cannot silently replace the full application identity. [shadcn/ui theming](https://ui.shadcn.com/docs/theming) explains its CSS-variable approach; copied components remain our responsibility to maintain and test.

**Reusable card layers** are composable, versioned content patterns rather than arbitrary visual layers. A proposed hierarchy: a message consists of ordered cards/sections, each composed of supported blocks such as heading, body, fields, media and approved actions. A card is an Intendant authoring concept, not necessarily one Discord embed or V2 component. Each format adapter maps only representable combinations and reports incompatibility; do not promise free positioning, overlapping layers or exact visual parity. A ticket panel, announcement or staff status can reuse a card definition with per-use-case data. Changes to a reusable card create a revision, show usages and require explicit adoption where bindings are pinned.

### Precedence and scope

Resolve **allowed presentation properties** in this order, with the rightmost applicable value winning: `Intendant defaults → published server brand/style revision → published template/card revision → explicit feature binding override → approved one-off delivery override`. Values are server-scoped and schema-validated. Missing values inherit; an explicit reset-to-default is distinguishable from an empty value. Each property in the inspector shows its source and offers “Use inherited value.” Example: default blue → server teal → announcement template gold → no feature override = gold. A later brand revision does not retroactively alter a pinned template/binding; adoption produces a new effective revision after impact review.

This ordering is limited to presentation and approved content. Feature-required labels, safety warnings, access rules, allowed variables, sensitive data restrictions, mention policy, destination rules and registered action handlers are enforced separately by the feature and server policy; no later override can relax them. A one-off send cannot create an unapproved action, expand its mention permissions or change the meaning of a button. The editor must explain a blocked override rather than quietly ignore it.

## Templates, drafts, publishing and binding

A template has identity and metadata; each draft has an expected version for conflict detection; a published revision is immutable and includes format, schema version, required variables, actions, asset references and the relevant pinned style/card versions. A feature binding points to one compatible published revision, destination and approved overrides. A sent message has its own Discord message ID and transport ownership.

1. The editor creates or duplicates a template and chooses its purpose and classic/V2 format.
2. The author configures structure and permitted variables, previews sample cases and saves a draft. Autosave must show state and preserve local edits on conflict.
3. The publisher reviews validation, assets, visible differences and affected bindings; publishing creates a revision without sending.
4. The feature manager explicitly selects a compatible revision, destination and overrides, checks permissions and saves; enabling is a separate action.
5. A test-send is deliberate and channel-scoped; scheduled or live publication to Discord is another separately authorized operation.
6. An update or rollback selects a previous immutable revision for a new binding; editing an existing Discord post is an explicit capability- and ownership-checked operation, never an automatic result of publishing.

Preserve a draft when switching formats; show a conversion preview with unsupported and changed blocks, and create a separate draft. Do not assume conversion is lossless or that previously sent posts can always be edited.

## Discord message formats and actions

- **Classic:** content and up to 10 rich embeds per message, with Discord limits including a 4,096-character description and 6,000 combined counted characters across embeds. Individual fields and total limits are in the [Discord message resource](https://docs.discord.com/developers/resources/message#embed-limits). Validate final substituted text, not only the draft. Display per-field and combined counters; verify Unicode behavior against Discord.
- **Components V2:** supports structured components such as containers, text displays, sections, media and actions, within documented nesting, count and endpoint rules. V2 cannot include classic message content and embeds in the same message, and its flag cannot be unset on an existing message. Validate against the [component reference](https://docs.discord.com/developers/components/reference), [overview](https://docs.discord.com/developers/components/overview), and relevant transport endpoint. Legacy controls and V2 support differ; do not present every action for every transport.
- **Interactions:** template authors select registered semantic actions such as `ticket.open`, not arbitrary code or trusted custom IDs. Intendant generates opaque scoped identifiers, verifies the guild, current user eligibility, message/action state and module permissions at click time, and handles stale or deleted panels safely. Link buttons use validated URLs.
- **Mentions:** default `allowed_mentions` to no parsing on both sends and edits. Grant specific permitted mentions only after explicit scoped authorization; never allow untrusted variable values to expand mention privileges. Editing does not automatically inherit the original mention policy. [Discord message resource](https://docs.discord.com/developers/resources/message#edit-message).

## Variables, labels and localization

Each feature registers a typed allowlist: name, description, source, sensitivity, supported output contexts, required/optional status, length constraints and realistic sample values. Examples: `guild.name`, `member.display_name`, `ticket.number`; moderation-only fields remain unavailable to public announcements. A custom variable is initially a server-defined, typed static value such as `community.support_name` or a vetted reference to a server resource, not arbitrary code, database queries, nested property access or raw HTML. Namespace and version definitions by guild and feature; validate server ownership, reserved names, size, type and allowed exposure.

For each field, authors may choose a documented fallback for an optional variable. Missing required or unauthorized values produce a clear field-level error; optional absence uses only an explicitly defined fallback or omission behavior. Validate after replacement, escape or constrain untrusted input for its exact context, and prevent unwanted links, markdown or mentions according to policy. Changing/deleting a variable shows consumers and prevents silently breaking published bindings. Sample data is synthetic and private data is never exposed to unauthorized previewers.

Labels map stable Discord role/channel IDs to Intendant display text; do not use labels as identity or as permission evidence. On rename, deletion, lost access or a stale ID, show the last-known label as stale and require an authorized replacement. A label does not grant permission, rename the role/channel in Discord, or guarantee that a channel mention is accessible to recipients. Resolve the current resource and permissions at action time.

Separate **dashboard language**, **guild default**, **template translations**, and **Discord user's interaction locale**. Dashboard UI strings should support translation, plurals, appropriate number/date formatting, right-to-left layouts and long strings. For a public scheduled message, use the binding's explicit locale, then the guild default, then the template's designated base language; display which fallback was used. Do not imply that one channel post will be personalized separately for every viewer. Interaction responses can choose an authorized supported user locale when available, otherwise use the documented fallback. Each translation is versioned, validated and reviewed for variable parity; missing sensitive/required content blocks publication rather than silently dropping it. A candidate library is [FormatJS](https://github.com/formatjs/formatjs); evaluate exact packages, licenses, bundle size and Workers/runtime support before adoption. It does not replace translation review.

## Preview, accessibility and asset safety

Preview has desktop/narrow and light/dark simulations, synthetic example data, selected locale, accessible text summary, visible validation and compatibility notices. It is an approximation. A test-send to a clearly named authorized test channel creates a real Discord message, suppresses mentions, records an outcome and can incur permissions/rate limits. Never imply a local preview confirms channel access or actual Discord appearance. Compare real test messages in desktop/mobile clients and available themes, document differences, and do not depend on copied Discord client assets.

Target WCAG 2.2 AA for Intendant's own interface; verify applicable criteria with the [W3C quick reference](https://www.w3.org/WAI/WCAG22/quickref/). Provide labels, logical focus and restoration, keyboard alternatives to drag-and-drop, meaningful errors, status text beyond color, contrast, reflow and reduced-motion support. Test with keyboard and screen readers as well as automated checks. Discord-client rendering is outside Intendant's control; provide readable content and appropriate image descriptions where supported, and test actual behavior.

Assets are guild-private records with ID, creator, content type, size, dimensions, description, version, status and references. Uploads need type/size validation, safe decoding, quotas, retention/deletion policy and access control; never place secrets in names, metadata or URLs. If R2 is used, authorize access and decide whether Discord needs a short-lived or durable public URL versus an uploaded attachment; expired URLs can break old posts. Handle archived/deleted assets and show affected published revisions before removal. External URLs can disappear or reveal access metadata; an optional proxy must block private-network destinations and dangerous redirects and bound response/decompression sizes. Test tenant isolation and avoid promising image alt text in a Discord context unless that format supports it.

## Scheduling and delivery

A schedule stores guild, creator, destination, approved pinned message/style/asset versions, local date/time, IANA timezone, recurrence, next UTC instant, explicit DST ambiguity/nonexistent-time policy, locale and state. Present the next several actual runs with offsets before activation. Define missed-run behavior (proposed default: skip missed recurring executions and report them; one-time missed runs need operator review), pauses and end conditions. Calculate timezone-aware occurrences in application logic: [Cloudflare Cron Triggers run in UTC](https://developers.cloudflare.com/workers/configuration/cron-triggers/), so a UTC cron expression alone does not preserve a community's wall-clock time through DST.

At each execution recheck authorization policy, installation, channel/bot permissions, current target validity and mention approvals. Decide whether creator revocation cancels or pauses schedules; proposed default is pause for review, not silent impersonation. An execution transitions through queued/sending/sent/failed/uncertain, records a unique occurrence key, and uses Discord rate-limit responses and bounded retries. A timeout after Discord accepts a send can be uncertain; reconcile where possible rather than claim exactly-once or blindly retry. Show affected operators the failure and action needed. Scheduling is later than the first test-send slice.

## Operator workflows

1. **Brand a server:** an authorized administrator chooses a name, accessible accent and approved logo, previews example announcement and ticket designs, reviews contrast and publishes a brand revision. Existing pinned messages and templates stay unchanged until explicitly adopted.
2. **Prepare an announcement:** an editor chooses an announcement recipe, adds content and `guild.name`, checks desktop/narrow and long-value previews, and saves a draft. A publisher inspects validation, publishes revision 3, then test-sends to a selected channel. A successful test does not automatically post the announcement elsewhere.
3. **Set up tickets:** a feature manager selects a ticket-compatible published card/template, panel channel and role labels. Intendant checks channel visibility, bot capabilities and required handler availability; it explains any blocker. Saving settings does not enable the module. Once the actual ticket handler exists and checks pass, an authorized manager can enable/publish the panel; each click revalidates eligibility.
4. **Translate a welcome:** a translator creates a locale revision with the same required variables and clear fallback, previews sample names and longer text, and requests publication. A manager binds the approved locale to welcome settings; public messages use the configured server/template locale, not per-reader personalization.
5. **Schedule a post:** a publisher picks a published revision and destination, chooses a local timezone and recurrence, inspects upcoming offsets and mention policy, then activates. If bot access disappears or the sender's authority is revoked, the schedule pauses or fails visibly under the adopted policy.
6. **Review a moderation case:** authorized staff open a tenant-scoped history and see only allowed case details. Shared typography, status indicators and diagnostics apply; a public Message Studio author cannot use staff-only variables merely because they can style a message.

## Phases and acceptance

**Phase 0 — contract and design proof:** document guild context, permission states, variables, revision/binding rules and component states. Prototype a classic announcement, ticket setup and moderation history with clearly identified fixtures. Prototype representative V2 messages in a disposable guild. Choose an original visual direction with the owner; no production readiness is implied.

**Phase 1 — smallest end-to-end slice:** shared shadcn/ui patterns, tenant/authorization checks, classic announcement draft/publish, typed allowlisted variables, synthetic preview, explicitly authorized bot test-send and delivery results. Ticket settings and moderation history prove shared patterns using either real authorized data or clearly marked fixtures. No working ticket handler is implied by a panel preview.

**Phase 2 — customization and integration:** server brand revisions and approved tokens, reusable compatible card patterns, feature bindings and scoped overrides, role/channel display labels, history and diagnostics. Add the real ticket action only once its permission, handler and failure paths are complete. Run the V2 compatibility proof; prioritize the full V2 editor based on findings.

**Phase 3 — expansion:** shared asset library, explicit locale revisions/fallback, server-defined typed static variables, V2 editor and controlled migrations, with security and client testing. Roll out each only when its contracts and independent authorization are implemented.

**Phase 4 — scheduled delivery and advanced options:** timezone-aware scheduling, approved mention policy, fault handling, optional webhooks/custom sender identity, import/export and cross-server sharing. Each adds specific security, ownership, retention and recovery decisions; none is included by default merely because a template exists.

Acceptance before a phase is called complete:

- Two unrelated guilds cannot read, bind, preview, send or reference each other's assets, labels, variables, settings or revisions, including through direct API calls.
- Removed administrator access, missing bot access, stale channels and insufficient permissions produce scoped actionable diagnostics and block the corresponding action; server-side checks are repeated at execution.
- Draft conflicts preserve work; publishing and rollback retain immutable versions; inheritance shows the winning source; protected required content and permissions cannot be overridden.
- Invalid/missing variables, untrusted mention text, bad URLs, over-limit rendered output, incompatible card/format combinations and V2/classic mixing fail safely with understandable messages.
- Preview has no Discord side effects; test sends are explicit, auditable, scoped to a selected channel and suppress mentions. Discord errors and uncertain sends are not falsely displayed as success.
- When supported, locale fallback, asset deletion/reference behavior and timezone/DST transitions are deterministic, reviewed and tested. Scheduled permissions loss and duplicate/uncertain jobs do not cause uncontrolled replay.
- Representative messages are checked in real desktop/mobile Discord clients, including themes, long strings, media and interactive controls; record differences rather than guarantee pixel parity.
- Operators can complete common flows with keyboard and screen reader, see focus and errors, and use narrow layouts. Evaluate WCAG criteria and contrast against actual rendered UI; no test is claimed complete in this plan.

## Decisions to confirm

1. Which staff roles may draft, publish, send, manage server branding and enable modules? What delegation can a server administrator grant?
2. Should a server accent change only the server-context area of the dashboard, or should dashboard theming remain entirely Intendant-controlled?
3. Which three message scenarios and locales are launch priorities? Is full V2 editing needed at launch after the proof?
4. Are custom sender identities/webhooks, externally hosted assets, one-time schedules or recurring schedules required in the initial public release?
5. What retention and deletion policies apply to templates, media, audit, private case data and messages after uninstall?
6. Should published translations, brand updates and card revisions always remain pinned, or should an explicit opt-in update policy exist for some feature bindings?

Recommendations above are provisional. Review current API limits, accessibility behavior, third-party licenses, privacy and operational costs at implementation time.
