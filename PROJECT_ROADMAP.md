# Discord management platform: integrated roadmap

Planning snapshot: December 4, 2026. The workspace contains research and planning documents only; there is no bot implementation or Git repository. This roadmap proposes work and acceptance gates, not delivered functionality. A private pilot comes first, with isolation between servers from the beginning and a path to self-service when security and operations are proven.

## Product direction

Build one lightweight Discord application and a multi-tenant dashboard for server owners and authorized staff. Run the web application, HTTP interactions and supporting services on Cloudflare where practical. Use shadcn/ui as the shared dashboard component and interaction foundation across every module, with a coherent responsive, accessible design system. Each guild controls its own settings, data, integrations and access. Cross-server networks are explicit, separately authorized arrangements, never an automatic consequence of managing multiple guilds.

## Source and coordination status

This roadmap consolidates [foundation research](./RESEARCH_AND_PLAN.md), [research prompt](./RESEARCH_PROMPT.md), [integration catalog](./INTEGRATION_RESEARCH.md), [multi-server plan](./MULTI_SERVER_ADMINISTRATION_PLAN.md), [message system plan](./EMBED_SYSTEM_RESEARCH_AND_PLAN.md), [message/design experience](./EMBED_DESIGN_EXPERIENCE_RESEARCH.md), [Creator Spotlight plan](./CREATOR_SPOTLIGHT_PLAN.md), [platform notifications plan](./PLATFORM_NOTIFICATIONS_PLAN.md), and [Koya feature benchmark](./KOYA_FEATURE_BENCHMARK.md). They are planning inputs, not implementation evidence. The initial multi-server update and Koya benchmark are complete; provider feasibility, product decisions and implementation verification remain open. Reconcile any later specialty updates before implementation.

| Existing chat (exact title) | Workstream / source | Dependency and handoff |
|---|---|---|
| **discord-bot coordinator** | Overall coordination and Chase's product decisions | Reviews scope and resolves cross-workstream tradeoffs; no assumption that approval to plan authorizes provisioning. |
| **Research Discord bot foundation** | Architecture, integrations and this roadmap | Supplies OAuth, Worker, D1, recovery and two-tenant proof gates to all workstreams. |
| **Plan multi-server role management** | [Administration and roles](./MULTI_SERVER_ADMINISTRATION_PLAN.md) | Initial research update completed; depends on P0 authorization, with previewed bulk jobs and linked-server sync after single-guild safety. |
| **Plan embed management framework** | [Message system](./EMBED_SYSTEM_RESEARCH_AND_PLAN.md) and [design experience](./EMBED_DESIGN_EXPERIENCE_RESEARCH.md) | Shared dashboard patterns and message contracts serve pilot, notifications and Spotlight; update in progress. |
| **Design creator spotlight experience** | [Creator Spotlight](./CREATOR_SPOTLIGHT_PLAN.md) | Depends on template lifecycle, tenant authorization and creator data; update in progress. |
| **Plan platform notifications** | [Platform notifications](./PLATFORM_NOTIFICATIONS_PLAN.md) | Twitch-first proposed slice depends on source adapters, delivery safety and Message Studio; additional provider feasibility remains pending. |

## Benchmark findings and resulting priorities

[CloudMod's documentation](https://docs.cloudmod.io/) is an operations benchmark for communities Chase already manages. Its documented model includes a primary server and linked servers, dry-run versus live sync, a team dashboard and diagnosis of hierarchy, permissions and paused networks. Those descriptions motivate clear permission explanations, explicit connection authority and staged sync, not assumptions of compatibility or access to CloudMod internals. CloudMod's [Mass Roles documentation](https://docs.cloudmod.io/mass-roles) describes preview, typed confirmation, throttling, cancellation and undo, and labels the feature **pre-alpha**. Our equivalent must independently validate stale previews and partial rollback; do not present CloudMod's feature as a mature verified production implementation.

[Noti](https://noti.bot/social-notifications) provides a product benchmark for per-creator routing, customized messages and live alerts. [Paru Twitch](https://paru.app/twitch) describes clip posts, go-live messages and Discord event integration. They establish useful user expectations, not a guarantee that their provider access, timing or implementation can be reproduced. Provider APIs, policies, rights and actual costs are separate gates.

The [Koya benchmark](./KOYA_FEATURE_BENCHMARK.md) adds documented references for event-specific welcome settings, message/card customization, reason presets, ticket panels and filtered RSS feeds. Its public documentation and pricing are product evidence, not a live dashboard audit or a decision about our product's pricing. Useful later candidates include moderation reason templates, ticket panel support-role setup, filtered feed notifications and opt-in birthdays or rank cards, each gated by need, privacy and platform constraints.

## P0 — two-server end-to-end foundation

**Goal:** prove that the basic system is real and safe across two unrelated test servers, before building a broad bot. Use separate development resources and Discord test app only when implementation is authorized.

- Discord OAuth sign-in, secure sessions and guild selection; server-side checks of the current user's authority, with explicit installation status and clean failure if the bot is absent. OAuth `identify` and `guilds` are an initial minimum candidate; confirm current Discord requirements before implementation.
- Worker endpoint validates Discord signatures over raw request bytes, handles PING, and acknowledges or defers within Discord's deadline. Implement one low-risk, auditable interaction in an authorized test guild, such as a diagnostic command; store an outcome in tenant-scoped D1. No blanket Administrator permission.
- First shadcn/ui shell: server selector, installation and permissions diagnostics, guild landing page, error/empty states and audit view. Explain missing bot permissions, channel overwrites and role hierarchy with practical next steps; never imply a diagnostic grants access.
- D1 schema, migrations, tenant-bound queries, secure secrets, separation of environments, minimal audit data and a documented recovery exercise. Plan R2/off-provider exports and D1 Time Travel independently; verify a real restore before depending on it.

**Acceptance:** Two isolated test guilds with distinct settings and audit records; attempted cross-guild reads/writes and forged IDs denied; user removed from or stripped of authority in a guild loses access, including on sensitive mutation; absent bot/missing channel access and hierarchy problems are visible; invalid signatures and replay attempts rejected; valid interaction succeeds and is audited; repeated interaction and partial failures do not cause unintended duplicate side effects. Automated authorization, signature and persistence tests plus staging end-to-end checks pass. Measure interaction timing and basic recovery; no public onboarding until this gate is satisfied.

## P1 — focused private pilot

For the current release state, reproducible checks, and next owner-ready slice, start with the [operator release handoff](docs/operator-release-waves.md). The read-only Discord audit filter is not an Intendant moderation case system: it filters the fetched recent entries without storing them or performing Discord actions.

**Goal:** a useful daily workflow that exercises shared components without expanding into many modules. Default proposal: a reusable announcement template in Message Studio plus an auditable, permission-checked single-member role action or moderation case. Chase selects the operational workflow; bulk mutation is not required for the first pilot.

- Message Studio: guild-scoped library, draft/save/publish distinctions, revisioned reusable template, representative Discord preview and explicit destination/test send. Share renderer, validation and permission contract with future modules. Preview must state limitations; publishing does not silently send. Protect staff-only variables from public output and prevent unintended mentions.
- Role/moderation workflow: current actor and bot checks, role hierarchy, target validation, clear result and audit history. Explain why an action cannot run and how to fix it. Role changes and moderation actions must tolerate permission changes between preview and execution.
- Operator essentials: setup checklist, module status, audit search, configuration change history, permission explanations and safe error recovery. The specialty design proposal exercises shared patterns against three surfaces: Message Studio announcement, ticket setup and moderation history. Ticket setup and moderation history can use clearly labeled fixtures; a full ticket or moderation engine is not required for this design proof.
- Deliver actual D1 recoverability: versioned migrations, restore rehearsal, encrypted versioned exports, off-provider copy and documented credentials/key recovery. Initial suggested objectives are 24-hour data-loss tolerance and one-business-day recovery; these are targets pending Chase's choice and measured drills.

**Acceptance:** Both workflows work independently in two test guilds; an unauthorized staff member cannot access, edit or send another guild's template or perform its action. Test stale permissions, deleted channels/roles, unsafe mentions, Discord rate limits and uncertain network outcomes. Revisions preserve published content; private fields cannot leak. Restore a recent backup into an isolated environment and confirm representative tenant data and actions. Test keyboard, mobile layout and actionable diagnostics.

## P2 — staff operations and safe bulk administration

Build on P1 and the specialist multi-server plan. Start with a read-only permission explorer that explains role ordering, permission bits and channel overwrites, and shows unknown where inputs or private-thread state are unavailable. Prioritize staff audit and case workflows, plus a versioned per-guild configuration baseline with drift reports. A drift report explains what changed, when, and who can act; reconciliation starts as a reviewable suggestion, not automatic mutation. Baselines capture only supported configuration and are not a promise to restore an entire Discord server.

Introduce **single-guild mass roles** only after a separate feasibility check for member enumeration and any privileged intent/access requirements. Select role, action and target filters; calculate a scoped preview with affected/skipped counts, role risk and hierarchy warnings; require typed confirmation for a high-impact action; revalidate actor, target and bot permissions and preview freshness at execution. Exclude dangerous permission-bearing roles by default. Execute bounded, rate-limited jobs with progress, pause/cancel, per-member outcomes, audit, retry rules and an explicitly best-effort, conflict-aware undo. Stale or uncertain external results require reconciliation; no claim of atomic rollback.

**Acceptance:** Preview accounts for inaccessible/skipped members; role or membership changes after preview trigger revalidation; canceled jobs preserve accurate partial outcomes; retry and undo never overwrite subsequent legitimate role changes; target scope and member access limitations are clear; no access across guilds. Staff sees actionable results and audit attribution.

## P3 — creator notifications and Spotlight

After the P1 template contract and isolated async delivery are proven, add a shared provider adapter, subscription health, tenant-specific routing and safe notification publishing. The [specialist plan](./PLATFORM_NOTIFICATIONS_PLAN.md) proposes a Twitch EventSub first slice, subject to Chase's choice and a real authorized test. YouTube upload feeds and GitHub/RSS/Steam are subsequent candidates. Do not promise all platforms, instantaneous detection or consistent API access. Verify event types, subscriptions, authentication, delivery signatures where available, permissions, policy, rate limits and cost per source.

Notification setup should allow channel, creator, safe ping role, template and test delivery; make subscription failures visible. Deduplicate provider events and handle out-of-order changes, revocation and uncertain Discord sends. For YouTube, distinguish new videos from feed updates and verify subscription renewal. Follow the privacy and delivery controls in [integration research](./INTEGRATION_RESEARCH.md).

Creator Spotlight builds on the same templates and guild permissions. Its first proposed release is staff-curated profiles, classic embed/link-button previews, explicit test-send and publish, revision history and controlled updates; no external account integration or automated rotation is required. Submissions and staff-reviewed ownership come next; discovery and themes, then live surfaces, are later phases. A linked Discord identity alone does not prove ownership of an external social account. See the [specialist plan](./CREATOR_SPOTLIGHT_PLAN.md).

**Acceptance:** Two guilds independently route the same source without access to each other's configuration; simulated duplicate, invalid and revoked provider notifications are handled; unsafe mentions and untrusted payloads cannot escape policy; staff can test, disable and diagnose; output uses the shared message system. Provider-specific live tests and measured costs are recorded before rollout.

## P4 — Gateway-dependent capabilities

Join/leave welcomes, join roles, live message/reaction/voice processing and certain anti-raid signals need Discord Gateway events and applicable intents. Prototype a Durable Object outgoing WebSocket against a small container/VM option; measure at least 24 hours including heartbeat, reconnection/resume, invalid sessions, deployments, shard ownership, missed-event gaps and spend. Outgoing Durable Object WebSockets cannot hibernate; do not assume permanent connection or lossless replay. [Cloudflare WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), [Discord Gateway](https://discord.com/developers/docs/events/gateway).

**First lifecycle feature after Gateway proof:** join text or embed through the shared Message Studio, with an optional basic branded welcome card. Start with a fixed layout, safe guild-scoped backgrounds, title/subtitle and avatar visibility; provide text-only fallback, a labeled test send, destination permission diagnostics and delivery history. Join roles and leave messages are separate capabilities with their own intent and reliability gates. No direct messages by default. Preview and delivery should share a tested renderer; surrounding Discord previews are approximate.

**Later, if justified:** a reusable layered card editor with accessible non-canvas controls, bounded image processing and versioned assets, potentially shared by Spotlight, rank cards and other modules. Prototype runtime compatibility and measure rendering cost before selecting an architecture. Basic versus advanced describes scope, not a pricing commitment.

**Acceptance:** Written hosting decision grounded in observed uptime and cost; explicit alert on disconnected shard, safe degradation, reconnection ownership and reconciliation; current intent eligibility and privacy/retention reviewed; tests for missing events and disabled privileged access. For welcomes, test real joins in a disposable guild, missing avatars, malformed assets, forbidden channels, duplicate/uncertain deliveries and accessible text fallback; verify no cross-guild sends or unintended mentions. Discord events not recoverable after an outage must be disclosed, not invented. Detailed proposed image and delivery thresholds are in the Koya benchmark and remain unmeasured.

## P5 — linked-server networks and staged sync

Only after P0–P4 gates relevant to the chosen events have passed: explicit network/project, separately authorized membership in every source and destination guild, role mappings, per-guild limits and an audit trail. Link authorization can be revoked independently. No role names alone imply identity or authority. Build read-only baseline and drift reports, then dry-run proposed changes, then a small bounded manually approved live job, and only later opt-in ongoing reconciliation if reliability and policy permit. Record grant provenance and baseline state; ambiguous provenance or independent grants go to review rather than automatic removal. Unlink stops future work; cleanup is a separate authorized job. Default destructive propagation off; never implicitly copy bans, elevated roles, user data or permissions across servers.

**Acceptance:** Source/destination access and role hierarchy rechecked at execution; a server owner can disconnect immediately; dry-run shows exact affected targets, skips and reasons; stale membership and conflicting changes are surfaced; bounded jobs have cancellation, rate limits and best-effort rollback with audit. Tests cover cross-tenant link forgery, revoked permissions, outage/resume, conflicting edits, partial failures and unsafe privilege escalation.

## Cross-cutting technical and recovery decisions

- **Cloudflare fit:** Workers + Static Assets for UI/API, D1 for relational state, optional Queues for jobs and R2 for private files. Add Durable Objects, Workflows and other products only when their use case is proven. Shared D1 begins tenant-scoped; design for eventual partitioning and respect size/throughput limits. Never use stale caches as authorization truth.
- **Event safety:** validate Discord and provider signatures before processing; persist before acknowledgment where needed; use dedupe keys, retries and dead-letter monitoring. A successful external side effect followed by a timeout is uncertain: exactly-once is not assumed.
- **Backups:** D1 Time Travel addresses accidental data changes but is not independent provider resilience. Encrypt, validate and replicate exports outside the provider/account, protect keys separately, rehearse restore, and record measured RPO/RTO. Code rollback does not restore data. Hold automations during recovery to prevent duplicate side effects.
- **Data minimization:** request only necessary scopes and intents; set retention and deletion for case notes, transcripts, logs and provider tokens; restrict private content; offer uninstall and data-deletion paths. Track telemetry without secrets or unnecessary message content.
- **Licensing:** treat public repositories as candidates or inspiration until exact versions, license files, dependencies, provenance and security are reviewed. AGPL obligations and NOASSERTION licenses require special scrutiny.
- **No availability promise yet:** no deployments, accounts, prices, failover guarantees or public verification status have been established. Assess costs at pilot and growth volumes before public onboarding.

## Decisions needed from Chase

1. Which two disposable or authorized servers should be the private test guilds, and who can administer each?
2. For P1, prefer a single-member role action or a moderation case as the practical workflow? Which message template is most useful?
3. Which staff roles may manage settings, publish messages, view private cases and run bulk jobs? Should delegated staff be limited by Discord roles, explicit grants, or both?
4. Which creator platform and specific alert should be tested first? Should Spotlight be a manual curation tool initially?
5. What monthly budget, acceptable outage/data-loss window, backup location and retention periods are appropriate for the pilot?
6. What requires confirmation for high-impact operations, and what role/permission categories should be prohibited from bulk operations?
7. Is the eventual project private or public, and is any AGPL-licensed code acceptable after license review?
8. What should the product be named? Naming remains open. Should any features be paid, and if so what pricing, limits and pilot budget are appropriate? Koya's tiers and other benchmarks are references only; no pricing model has been chosen.

These are proposed decisions, not reasons to block further planning. Before implementation, reconcile any later specialty updates and resolve remaining provider feasibility, permission coverage, and product choices with the coordinator.
