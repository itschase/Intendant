# Discord management platform: research and proposed plan

Research date: December 4, 2026. This is an initial survey, not an exhaustive inventory or a security audit. Repository metadata was checked using GitHub's public API. Push dates and stars are maintenance signals, not proof of quality. Platform limits can change.

## Product direction

One shared Discord application and bot, with separate, permission-checked configuration for each server (guild). Start with a private pilot in the owner's servers; make onboarding self-service after tenant isolation, abuse controls, and recovery have been tested. Users authenticate with Discord and manage only servers where their current Discord authority and product permissions allow it. The bot's permissions and role hierarchy also constrain actions.

Build a React dashboard on Workers Static Assets using the official [shadcn/ui](https://ui.shadcn.com/) components and Tailwind. shadcn/ui supplies editable component source and patterns, not a complete application framework. Use its sidebar, tables, forms, dialogs, sheets, alerts and charts consistently; establish light/dark tokens and responsive layouts. [Introduction](https://ui.shadcn.com/docs) and [project license](https://github.com/shadcn-ui/ui/blob/main/LICENSE.md).

## Critical capability split

Discord delivers commands, buttons, selects, and modals as interactions through either the Gateway or an HTTP endpoint. HTTP interactions fit Workers, but do not provide a general stream of message, member, or server events. Join welcomes, live message logging, message-triggered rules, and reaction tracking require the Gateway and appropriate intents. Discord's native Auto Moderation can handle some rules without an application reading every message; exact feature availability, permissions, reporting and prerequisites require implementation verification. [Interactions](https://discord.com/developers/docs/interactions/overview), [Gateway and intents](https://discord.com/developers/docs/events/gateway), [Auto Moderation](https://discord.com/developers/docs/resources/auto-moderation).

| Capability | Initial approach | Gateway / constraint |
|---|---|---|
| Dashboard, setup, server selector | Discord OAuth and bot REST API | No Gateway for basic setup; revalidate access. |
| Slash moderation, cases, role panels, ticket buttons | HTTP interactions + REST | No Gateway for interaction itself; permissions and hierarchy apply. |
| Scheduled posts, reminders, expiring cases | Scheduler + REST | No Gateway; handle retries and Discord rate limits. |
| Configure native AutoMod | REST | No message stream required to manage rules; verify guild prerequisites. |
| Welcome / join roles, join and leave | Gateway | Member intent may be privileged; design for missing events. |
| Message edits/deletes, custom automod, chat XP | Gateway | Message events and content access may require privileged intents; deleted content may not be retrievable. |
| Reaction roles, voice activity, anti-raid signals | Gateway | Appropriate intents, reconciliation and privacy controls. Prefer button role panels initially. |
| Music/voice streaming | Separate voice-capable service | Networking, voice and operational complexity; defer. |

Do not confuse app verification with privileged intent eligibility. Discord's current guidance says apps below 10,000 users can enable privileged intents in the portal, with review requirements above that threshold; verification has its own rules. Recheck before rollout: [privileged intents](https://support-dev.discord.com/hc/en-us/articles/6207308062871-What-are-Privileged-Intents), [verification](https://support-dev.discord.com/hc/en-us/articles/360040720412-App-Verification-and-Data-Access).

## Proposed Cloudflare architecture

1. **Frontend and API:** Workers + Static Assets, TypeScript, React/Vite and shadcn/ui; Hono is a candidate HTTP router. Separate public interactions, OAuth callbacks and authenticated dashboard API. Start with one deployable Worker or a few well-defined services.
2. **Bot interactions:** Verify Ed25519 signatures over the original request bytes and timestamp before parsing; handle Discord PING, reject invalid requests, acknowledge or defer inside Discord's deadline, and dispatch follow-up work safely. [Receiving and responding](https://discord.com/developers/docs/interactions/receiving-and-responding).
3. **Gateway, when needed:** Prototype one Durable Object per Discord shard owning an outbound WebSocket, heartbeat, resume sequence, identify/reconnect strategy and event dispatch. Outbound connections cannot hibernate and may only prevent eviction for 15 minutes; lifecycle, alarms, deployments, shard ownership and cost require measurement. [DO WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), [lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/). Alternative: a small long-running container/VM running discord.js, with Workers still hosting the dashboard; evaluate Cloudflare Containers pricing and availability. Do not promise lossless events: resume can fail and some events cannot be reconstructed.
4. **D1:** Start with a shared primary database keyed by guild ID for configuration, cases, jobs and audit metadata. Include indexes and retention; plan partitioning. D1 currently limits each database to 10 GB paid / 500 MB free and processes operations on a database serially; measure throughput and split tenants if needed. [D1 limits](https://developers.cloudflare.com/d1/platform/limits/).
5. **Async:** Introduce Queues for slow or bursty actions, with a dead-letter queue and idempotency keys. Delivery can be repeated; database deduplication cannot guarantee exactly-once external Discord side effects if the process fails after Discord accepts an action. Mark uncertain outcomes and reconcile before retrying risky actions. [Delivery guarantees](https://developers.cloudflare.com/queues/reference/delivery-guarantees/). Use Cron Triggers for periodic dispatch; evaluate Workflows for multi-step or long-lived operations.
6. **R2:** Optional private encrypted exports, attachments and authorized ticket transcripts with lifecycle and size limits. KV is optional for noncritical, stale-tolerant caching, not authorization truth or locks.
7. **Operations:** Separate dev/staging/production resources and bot applications; use secrets, observability, alerts and tested deploy/rollback. Use versioned migrations and a compatibility window. Database rollback is separate from Worker code rollback.

## Data model and tenant boundaries

- `users` (Discord ID, minimal profile), `sessions` (opaque hashed identifier, expiry/revocation), `guilds` (Discord guild ID, installation/status), and `guild_settings` (versioned settings and feature flags).
- `guild_access` for explicit product-specific delegation; authoritative Discord permission and membership checks remain server-side and refreshed. Define delegation rather than treating a cached list as permanent authority.
- `moderation_cases`, `case_events`, `audit_events`, `ticket_panels`, `tickets`, `role_panels`, `schedules`, `jobs`, `deliveries` and `integration_configs`, scoped by guild ID where applicable. Use composite keys/foreign keys, tenant predicates, uniqueness constraints, redacted audit records and ownership tests on every query.
- Store Discord snowflakes as strings. Keep bot tokens, OAuth tokens, and sensitive data out of frontend bundles, URLs and logs. Encrypt retained OAuth tokens if needed, restrict access and rotate keys. Request minimal scopes, use OAuth state and PKCE where supported, secure HttpOnly/SameSite cookies, CSRF protection, short sessions and logout/revocation.
- Recheck live user authority at sensitive actions, with a documented bounded cache only where safe; fail closed when authorization cannot be established. Independently check bot permissions, hierarchy and channel overwrites. Validate guild, target, feature, actor and action on every route and interaction. Test cross-tenant IDs, removed admins, uninstalled bots, replayed interactions and concurrent jobs.
- Bot commands can be invoked by ordinary members: authorize each operation based on actor, guild and action; default high-impact features off. Never blindly trust roles or permissions supplied by the browser.

## Resilience, backups and disaster recovery

**Proposed objectives, not verified guarantees:** for early private use target at most 24 hours of config/case data loss and recovery within one business day. For wider rollout, evaluate a 1-hour RPO / 4-hour RTO after testing and pricing. Event feeds, in-flight jobs and Discord-side actions have separate, possibly weaker recovery objectives.

- D1 Time Travel is enabled automatically and currently permits point-in-time restore by minute within 7 days on Free and 30 days on Paid. This addresses accidental changes, not independent-provider availability. [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/).
- D1 read replicas can improve read locality and use Sessions API bookmarks for sequential consistency. They do not by themselves deliver cross-provider disaster recovery or prove automated write failover; security decisions must not rely on stale state. [Read replication](https://developers.cloudflare.com/d1/best-practices/read-replication/).
- Add scheduled, encrypted, versioned logical exports to private R2 with integrity checks and alerting; replicate copies and recovery documentation to a separately administered provider/account for account or provider loss. Protect encryption keys and credentials separately. Verify export consistency, size limits and completeness, including schemas, R2 data and job state.
- Practice isolated restores, check tenant row counts and integrity, and run representative actions; record duration, data age and results. Test destructive migration recovery and a lost Cloudflare account/provider scenario. Document ownership, DNS and secret recovery, manual cutover and communications. Do not deploy standby writers until split-brain prevention and bot token/shard ownership are designed.
- During outage, pause automations and reconcile rather than duplicate punishments or posts; replay only demonstrably safe jobs. Discord data, gateway events, role changes and rate limits may be impossible to reconstruct fully. Backups are not active-active redundancy.

## Open-source candidate inventory

Licenses are GitHub-declared, not legal reviews. Last push is UTC from GitHub API on the research date; dates can cross the local date. Inspect pinned revisions, license files, dependencies and assets before adoption. No source code was audited or incorporated.

| Project | License / last push | Fit and recommendation |
|---|---|---|
| [Discord Cloudflare sample](https://github.com/discord/cloudflare-sample-app) | MIT; 2026-03-23 | Official Workers interaction starter; inspect signature verification and deployment assumptions. Reference, not a complete bot. |
| [discord-interactions-js](https://github.com/discord/discord-interactions-js) | MIT; 2025-10-28 | Official verification and interaction helpers. Check current Workers compatibility and bundle size. |
| [discord.js](https://github.com/discordjs/discord.js) | Apache-2.0; 2026-12-03 | Mature Gateway/REST ecosystem, particularly for a Node container alternative. Do not assume the complete library runs unmodified in Workers. |
| [ssMMiles/discord-interactions](https://github.com/ssMMiles/discord-interactions) | Apache-2.0; 2026-10-22 | Claims Workers-compatible modular interaction helpers and REST client. Evaluate community size and API currency. |
| [Hono](https://github.com/honojs/hono) | MIT; 2026-12-04 | Candidate lightweight Worker routing and middleware. |
| [Drizzle ORM](https://github.com/drizzle-team/drizzle-orm) | Apache-2.0; 2026-12-04 | Candidate typed D1 schema and migrations; compare generated SQL with direct D1. |
| [shadcn/ui](https://github.com/shadcn-ui/ui) | MIT; 2026-12-04 | Required design/component foundation. Review copied components and dependencies. |
| [GoodBot](https://github.com/DionathaGoulart/GoodBot) | MIT; 2026-11-30; 0 stars | Close feature/dashboard reference: TypeScript, shadcn, moderation, tickets, role panels. Node/Next/Postgres requires adaptation; very small project. |
| [nexusbot](https://github.com/davizin713/nexusbot) | MIT; 2026-03-13; 1 star | Reference for ticket and role panel builders; inspect before reuse. Different runtime and small project. |
| [free-multipurpose-discord-bot](https://github.com/ACL-Cloud/free-multipurpose-discord-bot) | MIT; 2026-11-28; 1 star | Broad feature checklist; no evidence of production readiness. Audit permissions and dependencies before reuse. |
| [Pavisie](https://github.com/Ceicero/pavisie) | AGPL-3.0; 2026-12-04; 0 stars | Feature matrix, modularity and retention ideas. Treat as inspiration only unless AGPL obligations are deliberately accepted and reviewed; network use can trigger source-sharing requirements. |

Check license files and third-party attribution, GitHub advisories, lockfiles, maintenance, tests, authorization, install scripts and provenance before adoption. Compare project claims with code and running tests; stars alone prove little.

## Feature backlog and priority

**Foundation:** Discord login/logout, server selection and bot installation status; permission-aware setup wizard; guild dashboard; module enable/disable; audit log; validation; secure sessions; owner-only platform operations; diagnostics.

**First useful release, interactions-first:** moderation cases with warn/timeout/ban/unban subject to hierarchy; case history and notes; button/select role panels; ticket creation, claiming, closure and private transcript policy; scheduled announcements; embed/message builder with Discord preview; basic server/channel/role configuration; native AutoMod rule management if supported. Every mutation needs permission checks, success/failure reporting and audit entry.

**Event-powered phase:** join/leave messages and auto-role, event feed, moderation event correlation, configurable anti-raid signals, message/reaction/voice triggers where justified. Disclose intent, retention, coverage gaps and Gateway status. Test privileged intent settings and missing-content cases.

**Later optional modules:** forms and applications, modmail, reminders, polls and giveaways, custom commands, tags/FAQs, RSS/Twitch/YouTube/GitHub notifications, XP roles, temporary voice, analytics, server templates, permission diagnostics, configuration exports and cross-server owner overview. AI summaries/moderation only with explicit opt-in, data minimization and human review. Music is a separate feasibility decision.

## Delivery gates

0. Confirm pilot servers, top features, public availability, budget, acceptable downtime and retention. Register no production resources during planning.
1. Prototype signed HTTP interactions, OAuth login, server authority revalidation, one tenant-scoped D1 table and shadcn dashboard. Acceptance: invalid signatures rejected, OAuth state attacks fail, one guild cannot access another, revoked admins lose access, interaction meets deadline.
2. Add bot installation/onboarding, least-privilege configuration, slash moderation and audit. Acceptance: two unrelated test guilds, permission/hierarchy failures, missing bot access and rate limits handled; automated tests and staging checks pass.
3. Add tickets, roles and schedules with safe async processing. Acceptance: duplicate deliveries, partial Discord failures and retries tested; no unauthorized transcript access; no duplicate risky action after uncertain outcome.
4. Prototype the DO Gateway and compare a long-running container: observe at least 24 hours including disconnect, resume, invalid session, deploy, shard ownership, heartbeats, intent configuration, event gaps, logs and measured charges. Choose based on results.
5. Implement backup/restore and security hardening, then rehearse recovery and cross-tenant abuse. Publish privacy/retention and terms, obtain any Discord verification needed, and add support and abuse reporting before self-service.

## Cost model and open choices

No credible monthly figure exists until expected server count, events per second, message volume, retention, Gateway connection duration, R2 operations, database reads/writes, queue messages and backup frequency are known. Estimate a private pilot and 10/100/1,000-server scenarios using current [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/) and [R2 pricing](https://developers.cloudflare.com/r2/pricing/); validate plan requirements before promising free hosting. Include standby and labor costs.

Owner decisions: first three modules; initially invite-only vs public; public or private project; budget ceiling; reliability target and backup location; stored content and retention; whether Gateway modules are needed immediately; admin delegation model; and whether AGPL code is acceptable. These do not block an initial interactions/OAuth proof of concept.
