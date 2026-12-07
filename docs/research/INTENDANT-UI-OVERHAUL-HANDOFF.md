# Intendant UI and feature overhaul handoff

> Historical proposal, not an active work order. Use the [current handoff](../ai-studio/README.md), [current release status](../status.md), and [interface conventions](../interface-conventions.md) where this proposal conflicts with them.

Read [the authenticated research](NOTI-KOYA-DASHBOARD-RESEARCH.md), [interface conventions](../interface-conventions.md), the current Google AI session's output and latest remote main before implementation. This document defines proposed Intendant behavior. The research document identifies what was actually observed. This run changes documentation only.

The scope now includes [Cloudmod and the combined three-service research](CLOUDMOD-RESEARCH-AND-COMBINED-SCOPE.md). Include every module from all three navigation inventories. Network relationships, role logic, staff portals, moderation review, mirroring, applications and the additional creator workflows extend the earlier scope. Each feature must have a complete option inventory and a measurable Intendant improvement before its implementation work order is considered ready.

## Reconcile before building

Existing research remains applicable. Cross-reference `INTENDANT_PROPOSAL.md`, `PROJECT_ROADMAP.md`, `EMBED_SYSTEM_RESEARCH_AND_PLAN.md`, `EMBED_DESIGN_EXPERIENCE_RESEARCH.md`, `PLATFORM_NOTIFICATIONS_PLAN.md`, `INTENDANT_CUSTOMIZATION_RESEARCH.md`, `INTENDANT_COMMUNITY_RESEARCH.md`, `INTENDANT_AUTOMATION_RESEARCH.md` and `INTENDANT_OPERATIONS_RESEARCH.md`. Add evidence and resolve contradictions instead of replacing their broader scope with a smaller prototype.

Inventory the exact current commit, running Worker commit, migrations and dirty changes. Compare Google's output with existing code and keep working authentication, explicit server selection, per-server routes, saved rules and historical messages. Refresh claims in the living README using evidence from source, fixtures, runtime tests and live checks separately. The older local README labels several already-developed tools as future work and cannot establish current status.

Build a regression ledger with each reported break, reproduction, affected saved data, responsible owner, focused test and live verification requirement. First entries are real Join with no post, delivery paused despite enabled settings, exact-preview failures, typography/export disagreement, and branch/deployment drift. Fixes need preserved-data scenarios, reload and navigation checks.

## Information architecture

Use one existing shell with a server identity header, understandable grouped navigation and content workspace. Proposed groups are Overview (health, issues, activity), Community (announcements, roles, colors, birthdays, levels, starboard), Messages (Embed Studio, templates, schedules, responders, threads, sticky messages), Notifications (platforms, creators, overrides, delivery history), Moderation (rules, cases, warnings, logs), Engagement (voice rooms, giveaways, forms, tickets, calendar), Insights (private Stats, public Statistics Channels), and Settings (bot identity, access and integrations).

Keep incomplete modules in the documented roadmap until there is a usable first workflow. Each shipped destination must have a real empty state, create/edit path, saved state and relevant history. No decorative counters, duplicate switching, shortcut hints, copy-link buttons or generic banners repeating headings. Preserve actual copy targets and authored content as selectable.

## Layout and spacing requirements

- Extend the neutral charcoal shadcn/Radix theme, existing typography and component primitives. Use a consistent spacing scale of 4, 8, 12, 16, 24 and 32 CSS pixels. Shared controls keep consistent height, borders and focus treatment.
- Desktop workspace uses 24-pixel page padding, a readable settings column and a preview column with at least 24-pixel separation. Keep preview visible without obscuring the save area. Cap long prose near 70 characters per line. Match labels and inputs on one alignment grid.
- Use 16-pixel narrow-screen padding, full-width fields and tabs for Edit/Preview/History. Eliminate fixed minimum widths that force horizontal page scroll. Canvas may pan within its own labelled viewport. Property forms must remain usable without dragging.
- Give sections one clear purpose and concise headings. Use progressive disclosure for advanced filters and artwork effects. Show exact units, defaults, limits and validation next to the relevant control.
- Save draft, publish settings, send test and send/update a Discord message require distinct labels and scopes. Preserve unsaved edits across preview failures and prevent older asynchronous results overwriting newer state. Navigation warns before discarding changes and restores focus after dialogs.
- Check 360, 390, 768 and 1440-pixel widths, zoom, keyboard-only operation, long channel/server/user names, reduced motion and screen-reader names. Capture evidence after actual interaction, not only a static render.

## Shared workflow patterns

Configuration follows choose scope → destination → filters → content/artwork → preview → save draft → publish → activity. A manager should see which version is active and which draft is unsaved. Preview and test identify sample inputs. A real test send is explicit and always suppresses mentions. Every write has row-local progress and an actionable result.

Health exposes installation, Administrator/hierarchy, intents, receiver heartbeat, event freshness, processing schedule, destination permission, renderer health, queue age and last Discord acceptance independently. A saved enabled switch never stands in for readiness. Feature health links directly to the failing setting. Preserve the last successful check and distinguish stale evidence from a fresh failure.

## Announcements and artwork

Join, Leave, Ban and Boost remain separate event configurations sharing a renderer. Support multiple named rules, humans/bots, screening, delay, returning-member policy, and explicit DM opt-in. Failed private delivery stays private. Ban requires suitable moderation destination and deliberate reason exposure. Correlate ban and leave both orders. Verify boost transitions using actual member boost state with unknown-history handling.

Give message content, artwork appearance and placement separate sections. Support Classic and Components with only valid controls per mode. Optional headings and body fields stay optional. Contextual variables have search, sample data, fallback and explicit safe-ping policy.

Artwork offers centered/text/left/right presets plus a free layout with text, dynamic text, avatar, server icon, background/source image, shapes and emoji layers. Required controls are position/size, alignment, crop/fit, ring shape/thickness, fill/stroke/shadow, individual colors/alpha, licensed font family/weight/size/spacing, line wrapping, order/lock/visibility, duplicate, undo/redo, reset, guides, snapping, zoom/fit and 1:1. Fonts must be the same in preview, download and send. Expose precise hex and numeric alpha alongside palette swatches. Template gallery assets require license tracking.

WebP is a preferred candidate with PNG available. Measure actual byte size, Worker CPU and memory before choosing defaults. Preview, export and Discord upload consume the same revision and input values. Generate member artwork in memory and attach once through multipart. Classic uses attachment references for embedded images; Components uses valid gallery references. Text fallback follows explicit rule policy. A render or upload failure never blindly creates a second welcome message.

## Notifications and creator workflows

Platform cards show supported event types and verified capability state. Provider → creator list → creator details should preserve filters, selection and URL. Provide name search, pagination, bulk selection across pages, duplicate detection and import preview. Creator details separate source identity, delivery destination, filters, sender identity and message layout.

Support global defaults with explicit creator overrides and a visible inherited/overridden state. Rules may route by provider, creator, event type, title/category/tag, supported duration/follower data and priority. Explain matching semantics and display a sample event's winning rule. Randomized messages are an optional named pool with preview and fallback, retaining event dedupe. Live/offline edits retain original message ownership and avoid repeated pings. Backfill and refresh target selected existing messages with per-row results.

Research provider APIs independently for Twitch, YouTube, Kick, RSS, Reddit, Bluesky, X, TikTok, Instagram, Rumble, Club, Whatnot, artist releases, drops, badges, Roblox and clips. Keep auth scopes, official API coverage, webhook/polling approach, cost, freshness, license and data retention in a capability register. A competitor's navigation entry does not establish an accessible supported integration.

## Broad feature register and acceptance

| Family | Proposed scope | Minimum completion evidence |
| --- | --- | --- |
| Roles and colors | Auto add/remove, screening/delay, persistent safe entitlements, buttons/selects/reactions, temporary roles, palettes, live/status roles, tag roles, factions | Fresh authorization/hierarchy, durable claims, explainable preview, safe manual-role preservation, delay/restart and revoked access tests |
| Messaging automation | Responders, custom commands, sticky messages, threads, schedules, reusable templates/actions | Shared renderer, permissions, cooldown, loop prevention, DST/run preview, update-in-place and bounded retries |
| Community and engagement | Birthdays, levels/leaderboards, starboard, temporary voice, giveaways, forms, tickets, calendar | Opt-in privacy, abuse controls, auditable lifecycle, recovery, export and end-to-end fixture workflow |
| Moderation | Auto moderation/nicks, honeypot, warnings, cases and logs | Least data exposure, reviewable policy, role safety, evidence and appeal/history, no test moderation on real members |
| Insights and counters | Join/leave/boost, aggregate messages, voice, exclusions, gap/freshness display, public counter channels | Accurate event coverage, retention, opt-in collection, no content storage, diff-only rate-limited renames and purge/export |
| Administration | Custom bot/profile, channel/role checks, error/change logs, manager notices, health | Field-level Discord support, sender scope clarity, stale detection, actionable issue and verified resolution |
| Advanced integrations | Clips, link fixing, streamer perks, role sync, media forwarding, drops/badges and provider events | API and permission evidence, feature-scoped opt-in, no hidden paid infrastructure, limits and provenance |

Keep all these opportunities in scope without claiming they are already implemented. Each gets a definition of done, owner and evidence before appearing as complete in the product.

## Work packages for Google AI and project chats

1. Reconcile Google's current run, remote main and production. Produce the regression ledger and current feature inventory first.
2. Finish one complete Announcements flow including ready state, faithful image, save/reload, preview/export and activity. Verify all four event semantics in mocks, then identify exact authorized live evidence still needed.
3. Standardize the message editor and templates with source-specific variables, context ownership and pinned revisions. Apply the layout and spacing system to Announcements and Social Alerts before propagating it.
4. Finish creator configuration, defaults/overrides and health. Complete the browser depth pass in the research register before claiming competitor coverage.
5. Deliver role workflows, counters and stats as independently verified slices, then expand engagement/moderation integrations using the feature register.
6. For each handoff record commit, changed files, migration compatibility, tests, screenshots, failures fixed, remaining blockers and rollback. Production remains main-only, with preserved variables and bindings. This research run itself authorizes documentation only.

## Paste-ready Google AI prompt

Read docs/NOTI-KOYA-DASHBOARD-RESEARCH.md and docs/INTENDANT-UI-OVERHAUL-HANDOFF.md together with AGENTS.md, docs/interface-conventions.md and the existing implementation briefs. Reconcile the current Google AI run and latest main before editing. Preserve completed working behavior and saved data. Implement the ordered work packages in tested vertical slices, starting with real announcement readiness, exact preview/export and the documented layout system. Use the authenticated research as workflow evidence and the feature register as Intendant's original product scope. Inspect incomplete reference workflows before asserting their behavior. Keep shared rendering behind separate Announcements, Social Alerts and manual message ownership. Use the installed neutral shadcn components and exact typography in all render paths. Deliver actual UI and backend behavior, test results, browser evidence, migration steps and a concise return handoff. Report observed limitations explicitly and continue independent work when external provider or runtime access is missing. Do not claim live delivery from mocks or enable paid infrastructure without the owner's specific approval.
