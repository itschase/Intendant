# Intendant: a practical home for Discord communities

**Product proposal — December 4, 2026.** Intendant is a proposed Discord bot and web dashboard that gives each community one place to manage its server, staff, messages and creator activity. Chase's servers are the first audience. The underlying product should also support other owners, with each server's data and permissions kept separate from day one.

This is a plan, not a list of shipped features. The private GitHub repository and planning documents exist; the application has not been built. Estimates, Discord behavior, provider access and hosting choices need testing. The older [roadmap](./PROJECT_ROADMAP.md) remains useful technical context, but its statement that there is no Git repository and its open naming question are superseded: the project is named **Intendant**, and a private repository exists.

See the [research expansion](./INTENDANT_RESEARCH_EXPANSION.md) for a scored shortlist and broader directions from the next planning round.

## The experience

An owner signs in with Discord, chooses a server and sees a clear setup checklist: whether the bot is installed, which features are enabled, whether it can reach the selected channels, and what needs attention. Each feature can be switched on separately. A small community can use welcome messages and announcements; a larger one can add staff tools, creator alerts and, eventually, a controlled network of linked servers.

A member can choose notification roles from a button panel, open a support ticket or see a welcome message that fits the community. They should not need to visit the dashboard for ordinary interactions.

A staff member opens a case, sees the reason and previous actions they are allowed to view, and records a warning. Intendant checks their current authority and the bot's own access before acting, then records the outcome. If a role is too high or a channel is unavailable, the dashboard explains the problem rather than simply failing.

An owner who manages two servers sees them in one account but their data stays separate. If both server owners later agree to link the servers, they can preview a specific rule such as giving a community role in server B to qualifying members of server A. The link does not copy private cases, bans or permissions automatically.

The [administrative pilot](./INTENDANT_ADMIN_PILOT.md) and [administration expansion](./INTENDANT_ADMIN_EXPANSION.md) make that separation concrete: each server approves its own mappings and can revoke future work. Later, an owner could share a versioned event-channel blueprint for another server to review, while the recipient keeps local overrides. A shared name never silently identifies a role or channel. A server-wide pause can stop new Intendant writes; an already in-flight Discord request may still complete.

## What makes Intendant useful

The differentiator is an operationally clear, customizable experience: **show what will happen, explain why, and provide a record of the outcome**. A common message and design system should make features feel related, while each server chooses its own rules, content and visual identity.

Use [shadcn/ui](https://ui.shadcn.com/) as the editable component foundation for the entire dashboard. Build an original interface with a clear server switcher, contextual navigation, accessible forms, useful empty states and previews. Design for a laptop and phone, keyboard operation, clear contrast and readable errors. [CloudMod](https://docs.cloudmod.io/), [Koya](./KOYA_FEATURE_BENCHMARK.md), [Noti](https://noti.bot/) and [Paru](https://paru.app/twitch) are product research references, not dependencies or designs to copy.

## What the platform could include

| Area | First practical features | Customization and longer-term opportunities |
|---|---|---|
| **Server administration** | Server picker, installation checks, audit trail, permission and role diagnostics | Role hierarchy explanations, versioned settings snapshots, drift reports, selected-member bulk changes and explicitly approved linked-server rules. |
| **Moderation and staff** | Warnings or role actions with reasons and cases; staff access checks | Case notes, reason presets, escalation, appeals, private staff queues, moderation limits and event logs. Human review and current Discord authority remain central. |
| **Tickets and forms** | Role or ticket panel design after core message contracts are stable | Support categories, claim/close, forms, private transcripts, application reviews, retention and handoff. Ticket privacy requires channel-level checks and careful storage. |
| **Onboarding** | Self-service button roles and an introduction or rules message | Once the Gateway is proven, join messages and optional branded welcome cards, then independently gated auto roles and leave messages. |
| **Engagement** | Announcements, reminders and native polls where supported | Optional events, giveaways, birthdays, rank cards, activity rewards and temporary voice. Each needs its own abuse, privacy and event-access review. |
| **Creators and feeds** | A staff-curated creator Spotlight and one tested provider alert | Creator profiles, per-creator channels and safe mentions, Twitch live events, YouTube uploads, clips, GitHub releases, RSS and game news as provider support permits. |
| **Messages and identity** | Reusable server-owned announcement templates and Discord preview | Message Studio for templates, versions, buttons, embeds and safe variables; shared branded images and an advanced layer editor only when justified. |
| **Automations and integrations** | Auditable actions and a clear event/delivery history | Simple recipes, signed provider webhooks, approved outbound events, schedules and destination-specific rules. Avoid arbitrary code and uncontrolled network access. |
| **Operations and privacy** | Health, audit, secure sessions, tenant isolation and recovery drills | Per-module health, queue and provider status, retention controls, encrypted off-provider backups, exports and support diagnostics. |

Each row is independently configurable; the first release does not include the entire table. Server owners decide destinations, permissions, wording and feature activation. Defaults should favor quiet, limited access and a useful explanation of what is disabled.

## Everyday examples

**A reusable announcement.** An owner creates a template with a title, body, color and button, previews it with sample values, saves a draft and chooses when to publish. A test goes only to an explicitly selected test channel. Publishing a template does not automatically send it everywhere. Future creator alerts and welcome messages can reuse the same renderer while keeping each module's permitted variables and destinations separate. A versioned server brand can supply approved accents and assets without altering accessibility-critical controls. See [customization research](./INTENDANT_CUSTOMIZATION_RESEARCH.md).

**A welcome card.** After the event connection has been proven, a join event can send a text or embed welcome with an optional card showing a background, member name and avatar. If the image fails, a readable text welcome can still be sent. Much later, a layer editor could arrange text, shapes and images for welcomes, Spotlight and other modules; it needs accessible non-canvas controls, safe asset processing and measured rendering cost.

**A permission explanation.** A manager selects a channel and a staff member. Intendant shows which roles and channel overrides contribute to the supported calculation and whether the bot can perform the selected action. If information is incomplete or a private-thread case is unsupported, it says “unknown.” A bot installed with Discord's Administrator permission still cannot act above its role in Discord's hierarchy, and Intendant must still check the human user's current authority and the actual target.

**A controlled bulk edit.** A manager selects specific members and previews adding a role. The preview lists intended changes, skipped or unknown members, relevant role risks and the time the information was checked. A confirmation starts a bounded job; every result is recorded. If someone changes permissions during the job, Intendant stops or skips affected work and explains why. An undo is a fresh, best-effort compensating action, not a promise to reverse other staff members' later changes.

**A creator alert.** A manager follows a Twitch creator, chooses a channel and permitted ping role, and tests a message based on an approved template. If Twitch revokes the subscription, the alert becomes unhealthy and the manager sees how to reconnect. An unknown or stale live status is shown as unknown, not as offline.

Creator Spotlight can begin as a staff-curated profile. Later, a creator might submit a new video for review: approval creates an approved revision, while a separate staff action publishes it. A linked Discord account alone does not prove ownership of external accounts. See [creator expansion](./INTENDANT_CREATOR_EXPANSION.md) and [provider expansion](./INTENDANT_PROVIDER_EXPANSION.md) for proposed provider-specific limits, roles and consent.

**An automation recipe.** “When a verified GitHub release arrives, post a release template to the updates channel.” Intendant checks the signed incoming event, identifies the configured server and repository, filters duplicates, then sends a permitted message. If Discord rejects the destination, the delivery appears as failed. If the network times out after Discord may have accepted the send, the outcome is marked uncertain and checked before a risky retry.

## Installation, modules and authority

Offer a recommended least-privilege installation and, if the server owner chooses it, a Discord **Administrator** installation option with a clear explanation of its broad power. Administrator is optional and is never a substitute for Intendant's own checks. At the time of each action, check the current person, server, requested action, bot permissions, target/channel access and Discord role hierarchy. Explain channel overrides and unsupported diagnostics. Module toggles are independent and disabling a module stops its own behavior; installing the bot does not enable every feature. Linked servers require explicit authorization on each side.

Roles and channel visibility can change after a preview, OAuth login or queued job. Revalidate sensitive actions at execution and fail safely when authority is unknown. A user viewing one server should never be able to fetch another server's settings or transcripts merely by changing an ID.

An optional **check-only mode** could let staff inspect intended changes without operational Discord mutations, including test posts. Discord's already enabled native rules would continue independently. Removing Administrator from the bot should include a permission review, a fresh check after the change and a pause for unsupported operations. The [staff research](./INTENDANT_STAFF_RESEARCH.md) proposes a casebook and one timeout as a small moderation slice, with web appeals before DM modmail because a bot DM does not identify the relevant server by itself.

## How the pieces work together

Some features can be lightweight HTTP requests to Cloudflare Workers: Discord slash commands, buttons and forms arrive as signed interactions. Scheduled announcements and feed polling can run as scheduled jobs and use Discord's API. Discord's own AutoMod can enforce supported native rules without Intendant reading every message; the exact rules and permissions need testing.

Other features, such as member joins, message events and reaction/voice activity, require Discord's persistent **Gateway** connection and relevant intents. Some intents are privileged and require the appropriate Discord settings or approval. A Gateway outage can cause gaps that may not be recoverable. Compare a Cloudflare Durable Object connection with a small long-running service before choosing. Outgoing Durable Object WebSockets cannot hibernate, so actual reliability and cost must be measured. [Discord Gateway](https://discord.com/developers/docs/events/gateway) · [Cloudflare WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/).

There are three different webhook uses:

1. **Send to Discord:** use a bot message or Discord webhook to post a configured announcement. A webhook URL is a secret and the selected channel must be authorized.
2. **Receive from a provider:** Twitch or GitHub sends an event to Intendant; verify that provider's signature and subscription, then route it only to the server that configured it.
3. **Optionally send to an external system:** a server owner may choose to deliver an approved Intendant event to their own endpoint, with signing, limited fields and safe destination checks. This is a later opt-in feature.

Background queues can handle retries and bursts, but delivery is not magically exactly once. Use an event/delivery record, idempotency checks, rate-limit handling and a clear uncertain state when an external request may already have succeeded. Untrusted feed URLs require strict destination and response limits; if safe arbitrary fetching cannot be guaranteed, use an allowlist.

## A realistic delivery plan

**0. Two-server proof.** Create a test app and isolated development environment when implementation is authorized. Sign in with Discord, select two unrelated test servers, show installation/permission diagnostics, and run one signed, auditable low-risk interaction with D1 storage. **Pass when:** cross-server ID attacks fail, revoked managers lose access, invalid signatures fail, missing access is explained, and automated plus real test-server checks pass.

**1. Useful private pilot.** Add one reusable announcement template and one practical role or moderation action, with current permission checks and an audit record. Test a shadcn/ui Message Studio surface, ticket-setup fixture and moderation-history fixture without requiring full ticket and moderation systems. Establish migrations, backups and an isolated restore drill. **Pass when:** two servers can use the workflows independently, preview/test/publish are distinct, failure states are understandable, accessibility and mobile checks pass, and a restored copy contains representative data.

**2. Staff and administration.** Add a permission explorer, staff case workflow, settings baselines and drift review; then selected-member bulk changes with frozen previews, per-member results and safe cancellation. **Pass when:** unsupported calculations show unknown, authority changes invalidate work, partial jobs and retries are accounted for, and compensation cannot overwrite unrelated later changes.

For member-facing additions, a self-service role panel and `/faq` can start with interactions. Discord already offers native onboarding, rules screening, polls and event interest, so Intendant should add value around them. See [community research](./INTENDANT_COMMUNITY_RESEARCH.md). Timed roles, birthdays and giveaways need recovery tests so an old job cannot undo a newer decision or redraw a winner.

**3. Creator and publishing features.** Build a staff-curated Spotlight using shared templates, then one provider integration—Twitch EventSub is a candidate—and expand based on real demand. **Pass when:** two servers configure and route independently, provider verification and revoked credentials are tested, duplicate/uncertain deliveries are visible, and actual provider limits and cost are recorded.

**4. Gateway and member experience.** Compare connection options in an extended staging test, then add text/embed welcome and optional basic card. **Pass when:** reconnects, missing intents, event gaps, test joins, failed card rendering, channel permissions and mention safety are measured and communicated.

**5. Linked networks and broader modules.** Start with read-only comparisons, independently approved links and dry-run changes. Add a small manually approved live job before considering automatic sync. Add advanced image layers, forms, engagement or additional providers only when earlier gates and a real use case justify them. **Pass when:** revoked links stop future work, mappings and roles are rechecked, independent grants are not removed on ambiguous evidence, and outcomes are auditable.

Public self-service is a separate release decision after security, privacy, support, abuse handling, cost and recovery are tested. The roadmap orders risk and dependencies; it does not promise dates or that every opportunity will ship.

## Building blocks worth evaluating

The following are a shortlist, not installed dependencies. Repository-level licenses below were checked in earlier research on December 4, 2026; inspect the exact package, revision, transitive licenses, maintenance and security before use. Workers compatibility remains a proof-of-concept question unless explicitly supported and tested in our deployment.

| Candidate | Why it helps | License and runtime status |
|---|---|---|
| [Discord Cloudflare sample](https://github.com/discord/cloudflare-sample-app) | Official starting reference for signed HTTP interactions on Workers. | MIT; example rather than a production-ready application. |
| [Discord interactions JS](https://github.com/discord/discord-interactions-js) | Official request verification and interaction helpers. | MIT; verify current Workers support and API coverage. |
| [discord.js](https://github.com/discordjs/discord.js) | Mature Discord REST and Gateway ecosystem for a long-running Node service. | Apache-2.0; do not assume the full library works unmodified in Workers. |
| [Hono](https://github.com/honojs/hono) | Small HTTP router and middleware candidate for Workers. | MIT; evaluate selected modules and deployment. |
| [Drizzle ORM](https://github.com/drizzle-team/drizzle-orm) | Typed data models and migrations for D1. | Apache-2.0; verify generated queries, migration safety and D1 behavior. |
| [shadcn/ui](https://github.com/shadcn-ui/ui) | Required editable UI primitives and dashboard patterns. | MIT repository; copied components and their dependencies need separate license review. |
| [Zod](https://github.com/colinhacks/zod) | Validate forms, events and configuration at trust boundaries. | MIT; test bundle/runtime with pinned version. |
| [Better Auth](https://github.com/better-auth/better-auth) | Candidate for Discord login and sessions. | MIT; test D1, Workers and minimal Discord scopes together. Guild authorization still belongs to Intendant. |
| [TanStack Query](https://github.com/TanStack/query) and [Table](https://github.com/TanStack/table) | Dashboard data and sortable staff/audit tables. | MIT; browser tools, with authorization and filtering still enforced by the server. |
| [GoodBot](https://github.com/DionathaGoulart/GoodBot) | Feature and dashboard reference for tickets, moderation and roles. | MIT; Node/Next/Postgres architecture differs; small project, code not audited. |
| [Pavisie](https://github.com/Ceicero/pavisie) | Ideas for modular features, staff workflows and retention. | AGPL-3.0; inspiration only unless its obligations are deliberately accepted after review. |

See the completed [open-source reuse catalog](./INTENDANT_REUSE_CATALOG.md) for 26 candidates, source-level evidence and additional license terms. For example, Discohook's AGPL editor is a design reference, while Open Ticket's actual license adds conditions that make it unsuitable as a simple drop-in dependency. Public source code is not a guarantee of quality or permission to reuse every asset. No commercial pricing model has been selected for Intendant.

## Reliability, privacy and operating cost

Cloudflare Workers can host the web app and interaction endpoints; D1 can store server-scoped settings, cases and delivery records. Private R2 storage and queues are candidates when file storage and background work are needed. Keep staging separate from production, protect bot and provider credentials, and avoid recording message contents unless a feature needs them and the server has chosen retention.

D1 Time Travel helps undo database mistakes but does not solve loss of the whole provider or account. Plan encrypted versioned exports, a separately administered off-provider copy, key recovery and periodic isolated restore tests. A code rollback does not roll back the database. Proposed recovery targets must be chosen and demonstrated, not advertised as guarantees. Retention, data export/deletion, private transcripts, abuse reporting, backup access and breach response need decisions before broader onboarding.

The completed [operations plan](./INTENDANT_OPERATIONS_RESEARCH.md) proposes testing provider loss separately from a bad migration. Its initial target of up to 24 hours of data loss and one business day to recover refers to **read-only access to core records**, not full bot dispatch; cutover and resumed Discord actions require separate measurement. Restored jobs remain paused until uncertain effects and any deletion requests have been reconciled.

Cost depends on active servers, events, database operations, long-lived connections, card rendering, storage and provider quotas. Measure a small pilot before forecasting growth; do not promise free hosting, a specific uptime, automated failover or universal provider access. Record which features degrade when Discord, the Gateway, a provider or Cloudflare is unavailable.

## Decisions and next handoff

1. Choose two authorized test servers and the people who can administer them.
2. Choose the first pilot's practical action: a single-member role change or a moderation case, plus the announcement to template.
3. Set pilot budget, backup location, retention, acceptable downtime and data loss; decide whether pricing or paid tiers are ever desired.
4. Define staff delegation and which high-impact actions need confirmation; decide who may publish messages and view private records.
5. Choose the first creator provider, whether Spotlight starts manually, and which welcome/card features matter most.
6. Confirm initial installation guidance and the wording of the optional Administrator choice; choose the lowest useful default permissions.

**Next handoff:** turn phase 0 into a short implementation specification with the two test-guild threat cases, OAuth/session design, signature verification, permission matrix, D1 schema and migration, recovery drill, and shadcn/ui screen states. Review specialist findings and current platform documentation before writing code or provisioning services.

## Research coverage

This proposal incorporates the completed [administration expansion](./INTENDANT_ADMIN_EXPANSION.md), [administrative pilot](./INTENDANT_ADMIN_PILOT.md), [automation research](./INTENDANT_AUTOMATION_RESEARCH.md), [staff research](./INTENDANT_STAFF_RESEARCH.md), [community research](./INTENDANT_COMMUNITY_RESEARCH.md), [operations research](./INTENDANT_OPERATIONS_RESEARCH.md), [reuse catalog](./INTENDANT_REUSE_CATALOG.md), [customization research](./INTENDANT_CUSTOMIZATION_RESEARCH.md), [provider expansion](./INTENDANT_PROVIDER_EXPANSION.md) and [creator expansion](./INTENDANT_CREATOR_EXPANSION.md). Their findings are proposals grounded in documentation and source inspection; Discord behavior, dependency runtime compatibility and production claims remain untested. No requested specialist artifact was missing at this snapshot.
