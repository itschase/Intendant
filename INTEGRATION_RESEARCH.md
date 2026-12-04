# Discord management platform: integration research

Research date: December 4, 2026. This catalog extends [RESEARCH_AND_PLAN.md](./RESEARCH_AND_PLAN.md). It is a broad shortlist, not a claim to enumerate every available integration. Product capabilities are based on linked primary documentation or repository descriptions; no integration has been installed, tested, security-audited, or approved for reuse. Availability, access restrictions, terms and prices must be rechecked when implemented.

**Priority key:** P0 = foundation; P1 = strong early candidate; P2 = useful optional module; P3 = defer until demand or technical validation. **Delivery:** HTTP = ordinary Workers HTTP request/webhook; G = Discord Gateway needed for that Discord event; Poll = scheduled provider API/feed request. These indicate the integration mechanism, not a claim that a whole feature works without extra permissions.

## 1. Discord-native building blocks

These are the most reusable integrations because every server can benefit without connecting a separate provider.

| Building block | Ideas and priority | Delivery / important constraint |
|---|---|---|
| [OAuth2 and installations](https://discord.com/developers/docs/topics/oauth2) | P0: login, guild picker, guided bot installation, reauthorization | HTTP; request minimal scopes. Server membership and management permissions can change after login; revalidate. |
| [Application commands](https://discord.com/developers/docs/interactions/application-commands) | P0: slash moderation, help, diagnostics, configuration | HTTP interaction; authorize actor per command, guild and target. |
| [Components](https://discord.com/developers/docs/components/overview) | P1: ticket panels, forms, role selectors, approvals and pagination | HTTP interaction; verify signature, bind IDs to tenant and permitted action. Check current component constraints. |
| [Auto Moderation](https://discord.com/developers/docs/resources/auto-moderation) | P1: manage native spam, keyword and mention rules from dashboard | REST for rule setup; feature eligibility, permissions and event support must be tested. Native rules do not replace every custom monitoring need. |
| [Audit logs](https://discord.com/developers/docs/resources/audit-log) | P1: staff activity, change history, moderation correlation | REST and/or Gateway depending on design; limited retention and permission restrictions. Log data can be delayed and correlation is not guaranteed. |
| [Guild scheduled events](https://discord.com/developers/docs/resources/guild-scheduled-event) | P2: event creator, reminders, event templates | REST; permission and event-type requirements apply. |
| [Polls](https://discord.com/developers/docs/resources/poll) | P2: dashboard-created native polls and results | REST/interactions; check poll duration and API limitations. |
| [Webhooks](https://discord.com/developers/docs/resources/webhook) | P1: publish source-specific announcements and configurable embeds | HTTP; webhook URLs are secrets. Bot API messages may be easier to govern. |
| [Gateway events](https://discord.com/developers/docs/events/gateway-events) | P2: joins/leaves, message event logging, reaction and voice tools | G and relevant intents; message content and member access can be privileged. No guarantee every missed event is recoverable. |
| [Application role connections](https://discord.com/developers/docs/resources/application-role-connection-metadata) | P3: verified profile or linked-role metadata | External account linking, specific policies and metadata constraints; not a substitute for authorizing guild administration. |

**Usefulness for this project:** build an interaction-first base; add Gateway modules when there is a real requirement. The [prior plan](./RESEARCH_AND_PLAN.md) explains the Durable Object lifecycle and alternative container approach.

## 2. Creator, development and community integrations

| Integration | What we could build | Method and practical prerequisites | Priority |
|---|---|---|---|
| [GitHub Apps/webhooks](https://docs.github.com/en/webhooks/about-webhooks) | Repository releases, commits, issues, pull requests and CI alerts; project-specific routing | Signed webhooks; app installation with selected repository permissions. Authenticate delivery with [HMAC](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries). Avoid exposing private repo payloads in public channels. | P1 |
| [Twitch EventSub](https://dev.twitch.tv/docs/eventsub/) | Stream-live announcements and, where authorized, follows, subscriptions or channel events | HTTP subscription challenge, HMAC, dedupe and revocation handling. Some events require broadcaster authorization or consume subscription quota; [webhook handling](https://dev.twitch.tv/docs/eventsub/handling-webhook-events/). | P1 |
| [YouTube push notifications](https://developers.google.com/youtube/v3/guides/push_notifications) | New-video notifications with customizable Discord message templates | HTTP PubSubHubbub feed subscriptions; feed notices also include title/description updates, so distinguish new videos and manage renewal. API enrichment has [quota and policy requirements](https://developers.google.com/youtube/data/getting-started). Live-status detection requires separate research. | P1 |
| [RSS / Atom](https://www.rssboard.org/rss-specification) | Blog, news, changelog, mod releases and patch-note alerts | Poll. Validate source URLs, reject internal/private network destinations and unsafe redirects, bound response size/time; conditional fetch, stable item IDs and dedupe. Feeds vary greatly. | P1 |
| [Steam news](https://partner.steamgames.com/doc/webapi/isteamnews) | Game update and announcement alerts by app ID | Poll official GetNewsForApp endpoint; dedupe by stable item ID and respect API terms and rate limits. Useful for game communities. | P1 |
| [Modrinth API](https://docs.modrinth.com/api/) | Minecraft mod/modpack version and update announcements | API/Poll; confirm exact endpoint, quotas, attribution and API policy. | P2 |
| [CurseForge API](https://docs.curseforge.com/) | Mod and addon updates | API/Poll; API key, access and distribution rules require verification; no assumption every project is available. | P2 |
| [Kick developer platform](https://docs.kick.com/) | Streaming alerts and creator events | Provider webhook/API; validate current app approval, event coverage and signature requirements before committing. | P2 |
| [GitLab webhooks](https://docs.gitlab.com/user/project/integrations/webhooks/) | Releases and development events for GitLab projects | HTTP; use current GitLab signature/token guidance, instance allowlisting and private-project access controls. | P2 |
| [Patreon API](https://docs.patreon.com/) | Creator membership status and optional Discord role synchronization | OAuth/webhooks; only with creator permission, identity linking and consent. Verify current API access, event coverage and Patreon/Discord policies. Membership data is sensitive. | P3 |
| [Stripe webhooks](https://docs.stripe.com/webhooks) | Optional paid service billing or creator purchase-triggered workflows | HTTP; validate signature, order-independent state handling and duplicate delivery; payment data and legal/tax obligations add complexity. Not needed for a free pilot. | P3 |
| Generic inbound webhook | Integrate services with no native adapter | HTTP; per-guild scoped credentials, verification whenever provider supports it, bounded schema and tenant-specific destination. Plain bearer URLs are secrets and weak by comparison to signed payloads. | P2 |
| Outbound webhooks | Send selected bot events to an owner's service | HTTP; signing, retries, event allowlist, secret rotation and SSRF controls; never send private transcript content by default. | P2 |

Provider alert ≠ permission to mirror private data. Route each integration to selected channels with preview, mention controls, quiet hours and rate limits. Store provider account ownership, destination, consent, token expiry, subscription status and last delivery. Let admins disconnect and purge their integration data.

## 3. Integration features with high user value

These are feature proposals, not claims that a public repository already provides a secure drop-in implementation.

1. **Unified notifications:** GitHub releases, Twitch live, YouTube uploads, RSS feeds and Steam news, with templates and a test button. Share source subscriptions where provider rules permit, but keep destinations and access scoped to guilds.
2. **Server safety center:** dashboard-managed native AutoMod, moderation cases, staff action history, permission/hierarchy checks and opt-in anti-raid. Distinguish native protections from event-driven detections that stop working when the Gateway is offline.
3. **Support desk:** Discord buttons and forms, categories, claiming, notes, escalations and protected transcripts. A transcript is only as complete as the authorized data actually captured. Design permissions before adding external helpdesk sync.
4. **Role and onboarding studio:** self-assign role panels, prerequisites and mutually exclusive groups; join roles and welcomes require member events. Test hierarchy and permissions every time.
5. **Community publishing:** embed builder with Discord preview, scheduled posts, announcement templates, native polls and optional RSS digest. Include mention safety and time-zone-aware scheduling.
6. **Gaming/modding hub:** Steam patch news, Modrinth releases and GitHub version updates; allow multiple feeds and duplicate suppression. A Transport Fever, MTA or other game server integration requires checking each server's supported API and authentication separately.
7. **Operator health:** installation status, last Gateway heartbeat, webhook subscription state, queue backlog, last successful backup and restore drill, missing permissions, and actionable failure messages.

## 4. Cloudflare services and optional add-ons

| Service | Application | Decision |
|---|---|---|
| [Workers + Static Assets](https://developers.cloudflare.com/workers/static-assets/) | Dashboard, API and webhook endpoints | P0 baseline. |
| [D1](https://developers.cloudflare.com/d1/) | Guild settings, subscriptions, cases, delivery and audit metadata | P0. Use tenant-scoped access and tested migrations. |
| [Durable Objects](https://developers.cloudflare.com/durable-objects/) | Coordinate Discord Gateway shards or tightly ordered counters | P2 after proof of concept; an outgoing socket does not hibernate. |
| [Queues](https://developers.cloudflare.com/queues/) | Event dispatch, retry and dead-letter handling | P1 when asynchronous delivery is required; handle duplicates and uncertain external side effects. |
| [Workflows](https://developers.cloudflare.com/workflows/) | Multi-step approval, scheduled lifecycle, export processing | P2; durable sleep and retry are useful, but validate limits and cost per workload. |
| [R2](https://developers.cloudflare.com/r2/) | Private transcripts and backups | P1 only for actual file storage; private, access-controlled objects and expiration rules. |
| [Turnstile](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) | Public-facing abuse-prone forms | P2; validate through Siteverify on the server; it does not prove Discord identity or authorize actions. |
| [Workers Logs and Traces](https://developers.cloudflare.com/workers/observability/) | Diagnosis, errors, latency and alerts | P0. Redact secrets, message contents and sensitive identifiers as appropriate. |
| [Analytics Engine](https://developers.cloudflare.com/analytics/analytics-engine/) | Optional aggregate operational metrics | P2; avoid putting sensitive content in telemetry. |
| [Workers AI](https://developers.cloudflare.com/workers-ai/) / [AI Search](https://developers.cloudflare.com/ai-search/) | Optional ticket summaries, FAQ lookup, suggested moderation | P3; tenant isolation, consent, retention and human review first; test cost and accuracy. |
| [Browser Run](https://developers.cloudflare.com/browser-run/) | Optional screenshots or rendering sources without feeds/APIs | P3; higher complexity and cost, source access terms and SSRF protections. Prefer supported feeds and APIs. |
| [Email Service](https://developers.cloudflare.com/email-service/) | Optional account or operator alerts | P3; verify access, domains, delivery limits and opt-in. Discord can be the first notification channel. |

R2 exports alongside D1 Time Travel are not independent of Cloudflare; keep an encrypted off-provider copy and test restoration. Read replicas are not a replacement for a disaster recovery plan. See the previous plan for proposed recovery objectives.

## 5. Public libraries and tools to evaluate

GitHub API metadata checked December 4, 2026. Licenses shown are repository-level GitHub declarations, not a review of every package, asset or dependency. Dates are UTC, so some may be after the user's local date. Workers compatibility and integration safety remain untested. The previous plan lists additional bot repositories.

| Project | GitHub license / last push UTC | Potential use and caveat |
|---|---|---|
| [discord-interactions-js](https://github.com/discord/discord-interactions-js) | MIT / 2025-10-28 | Official Discord request verification and interaction helpers; test Workers runtime and current API support. |
| [discord.js](https://github.com/discordjs/discord.js) | Apache-2.0 / 2026-12-03 | Gateway/REST ecosystem; strong option for a Node gateway service, not assumed portable wholesale to Workers. |
| [Hono](https://github.com/honojs/hono) | MIT / 2026-12-04 | Worker router; use if it simplifies routing and middleware. |
| [Zod](https://github.com/colinhacks/zod) | MIT / 2026-12-02 | Validate dashboard inputs and provider event schemas; validate at trust boundaries. |
| [Better Auth](https://github.com/better-auth/better-auth) | MIT / 2026-12-04 | OAuth/session framework candidate; verify D1 adapter, Discord OAuth, security settings and runtime compatibility. It does not automatically enforce per-guild authorization. |
| [TanStack Query](https://github.com/TanStack/query) | MIT / 2026-12-04 | Dashboard data fetching and invalidation; client cache never authorizes actions. |
| [TanStack Table](https://github.com/TanStack/table) | MIT / 2026-12-04 | Large audit/case tables with shadcn components; use server-side tenant filtering. |
| [React Hook Form](https://github.com/react-hook-form/react-hook-form) | MIT / 2026-12-03 | Accessible configuration forms with schema validation. |
| [Recharts](https://github.com/recharts/recharts) | MIT / 2026-12-04 | Optional dashboard charts using shadcn patterns; avoid charts until useful data exists. |
| [Octokit](https://github.com/octokit/octokit.js) | MIT / 2026-12-03 | GitHub API integration; verify selected packages' Workers support and least-privilege app token flow. |
| [Twurple](https://github.com/twurple/twurple) | MIT / 2026-09-25 | Twitch API/EventSub tools. Evaluate selected modules and runtime compatibility; direct signed webhooks may be simpler. |
| [rss-parser](https://github.com/rbren/rss-parser) | MIT / 2026-08-25 | RSS/Atom candidate; evaluate Workers compatibility, XML parser safety, size limits and SSRF separately. |
| [Limey](https://github.com/Limey-Team/limey-discord-bot) | MIT / 2026-10-17; 0 stars | Moderation, tickets, backup and dashboard feature reference; source and runtime need review. |
| [Open Ticket](https://github.com/open-discord-bots/open-ticket) | GitHub reports NOASSERTION / 2026-11-11; 431 stars | Ticket feature reference. Inspect actual license and terms before copying or deployment; NOASSERTION is not permission to reuse. |
| [discord_ticketbot](https://github.com/MSK-Scripts/discord_ticketbot) | AGPL-3.0 / 2026-11-30; 4 stars | Ticket workflows and transcripts reference; code reuse requires deliberate review of network source-disclosure obligations. |
| [iHorizon](https://github.com/ihrz/ihrz) | GitHub reports NOASSERTION / 2026-12-04; 85 stars | Broad command and feature ideas. Check actual license and authoritative upstream before any reuse. |

Prioritize a small set of maintained dependencies. Check package-specific licenses, repository commit history, advisories, lockfile, API version, malicious install scripts, test coverage and bundle size before pinning. A project's stated features and star count do not prove authorization correctness or production safety.

## 6. Shared adapter design

Suggested model: `provider_connections` (guild, provider, account, token reference, scopes, status), `subscriptions` (provider subject and event types), `routes` (guild, event filter, destination, template), `incoming_events` (provider event ID, timestamp, digest, state), `deliveries` (guild, destination, event, attempt and result), and `audit_events`. Sensitive provider tokens should be encrypted and access-controlled; never put them in browser code or logs.

**Inbound flow:** receive raw request → provider-specific signature/challenge and timestamp validation → identify the actual subscription and authorized tenant mapping → enforce payload limits → deduplicate by provider event ID → durably enqueue/persist → respond promptly → normalize an allowlisted event → apply per-guild rules → send Discord message → record outcome. Acknowledging before durable persistence risks data loss. Treat provider events as untrusted even after signature validation; allowlist mention behavior and escape untrusted text.

**Important failure cases:** revoked scopes, webhook secret rotation, expired subscription, duplicate/out-of-order events, unavailable Discord channel, 429 responses and global limits, provider outage, stale bot permissions, queue retries and a network timeout after Discord accepted a message. For uncertain deliveries, record the ambiguity and use a feature-specific reconciliation policy instead of assuming exactly-once behavior. Per-guild limits and backpressure keep one tenant from monopolizing shared quotas.

**Polling controls:** reject localhost, private/link-local and metadata-service destinations; validate DNS results and each redirect, guard against DNS rebinding, bound redirects, bytes, decompression, XML parsing time and request duration. Isolate provider credentials from user-configurable URLs. Check whether the platform's networking APIs support a robust implementation before accepting arbitrary URLs; if not, use a strict allowlist or another hardened fetch service.

## 7. Proposed evaluation sequence

1. Finish foundation proof of concept: signed Discord interactions, Discord OAuth, fresh guild authorization, tenant-scoped D1, shadcn dashboard.
2. Add one generic internal event and delivery model with a test Discord destination, durable dedupe, backpressure and an audit trail.
3. Implement GitHub release webhooks first: create a test installation, validate signatures and prove private events cannot reach another guild.
4. Add Twitch stream-online events, including challenge, secret verification, duplicate events, revocation and subscription health.
5. Add YouTube video feeds and RSS with subscription renewal / polling safety. Test update-vs-new-post handling, SSRF and rate limits.
6. Add Steam news for gaming communities; evaluate actual interest in Modrinth and CurseForge before broader gaming integrations.
7. Compare real monthly request, queue and storage usage against current pricing, then decide Gateway hosting and any paid/AI integrations.

**Acceptance gate for each connector:** documented owner consent and scopes; valid and invalid signature tests where supported; tenant isolation; duplicate, out-of-order and replay handling; credential rotation/disconnection; rate-limit and downtime behavior; dashboard test and health state; source terms and retention; cost estimate; staging end-to-end test. No third-party account or cloud resource has been connected during research.
