# Intendant AI Studio working README

Use the existing Intendant source from the review branch named in the latest handoff. Import that source into Build mode and follow the current priorities below. The [manager experience plan](../intendant-manager-experience.md) provides product context.

## Current interface rules

- Use shadcn/ui preset `bjIxxMVD0` with the Radix base and Vite. The preset uses Rhea components, zinc tokens, sky chart colors, Tabler icons, IBM Plex Sans body text, and Noto Sans headings. Reuse the installed primitives and shared theme. Keep the accessible Intendant status colors and reduced-motion behavior.
- Extend real server-manager workflows using the existing pages and actions. Keep normal URL navigation, reload, Back/Forward, and issue, audit, and member detail routes. The browser address bar already provides access to the current URL.
- Keep the regular server picker and navigation. Do not add dedicated copy-link buttons, duplicate quick-switch menus, shortcut hints, global hotkeys, placeholder controls, or decorative widgets. Before adding a control, identify the actual user action and why an existing control does not cover it.
- Put verification ahead of optional UI. Use the time available for the requested feature, usability, and tests. Confirm migrations and required bindings before a Worker version starts using them.

## Current status

| Work | Status | Evidence |
| --- | --- | --- |
| Administrator installation and role placement | Implemented | Setup identifies the higher role and rechecks on return from Discord. |
| Current issues, audit navigation, and server icons | Implemented | Issues shows server-scoped setup findings with suggested fixes. The bell counts current findings. Server icons use the Discord CDN with an initials fallback. |
| URL routing and workspace polish | Implemented, with interface cleanup on the review branch | Durable server and detail routes, validated filters, Back/Forward, and OAuth `returnTo`. The regular navigation is the supported path through the dashboard. |
| Persistent issues, audit connections, and notification delivery | Implemented (verified in fixture UI + Worker/D1 w/ mocked Discord) | D1 `guild_issues` lifecycle (`open`/`acknowledged`/`resolved`/`reopened` + `stale` preservation), Sheet detail, `/issues/:id/{acknowledge,reopen}`, Discord native audit log (`GET /api/guilds/:id/discord-audit-log`), per-manager `manager_notifications` & `notification_preferences`, opt-in staff-channel test/digest/urgent sends (`notification_deliveries`, `allowed_mentions: { parse: [], roles }`, ambiguous reconciliation & deduplication). Live Discord channel delivery & OAuth smoke test require deployed Worker secrets. |
| Member exploration and appearance | Implemented (verified in fixture UI + Worker/D1 w/ mocked Discord) | Paginated Member Directory, profile Sheet, read-only Channel Access Explainer enforcing `canViewerSeeChannel` (hidden channels withheld), Discord server icon/banner/splash CDN previews + fallbacks, versioned `guild_appearance_settings` presets/surfaces/patterns/frames + reduced-motion toggle, safe HTTPS non-SVG URL validation, and Administrator-gated audited bot nickname PATCH. Live member listing requires enabling Discord `GUILD_MEMBERS` privileged intent. |

Update this table after each work session. Record the exact branch and commit, files and migrations changed, tests actually run, gaps, and the next independent task. Keep an entry pending until its acceptance checks have evidence. Keep acceptance evidence separate for fixture, local Worker, and live Discord behavior.

## Work order

## Prompt

```text
Continue building Intendant, the existing Discord server management app. Inspect the supplied repository and start from its current source. The Issues view, audit Activity view, Administrator install, role placement check, and shadcn Avatar must be present in the starting version. If they are missing, stop and identify the branch mismatch before editing. Build the work below in order and keep each part reviewable. Deliver working source, migrations, tests, and a polished dashboard.

1. Manager workspace and visual system

Make Overview useful when an owner signs in. Show their selected server, icon, server banner when available, recent audit activity, and the highest-priority issue with a direct action. Create a coherent desktop and mobile shell with clear server switching, responsive navigation, readable typography, and consistent status labels. Give owners a way to find Issues, Audit, Notifications, Members, and Appearance without digging through Setup. Reveal secondary detail in a Sheet or details region. Keep existing working routes and setup behavior.

Follow the current interface rules and use the installed editable shadcn/ui registry and components.json. Use Avatar and Avatar Group for identity, Sidebar and the server picker for navigation, Data Table and Pagination for browsing, Sheet and Tabs for detail, Alert/Badge/Empty/Skeleton for states, and Dialog/Alert Dialog/Switch/Checkbox/Radio Group/Calendar/Field where the workflow calls for them. Use Aspect Ratio and accessible asset previews for imagery, and Sonner in addition to persistent feedback. Add official editable primitives as a workflow needs them. Make layout, typography, focus, contrast, and information density consistent in light and dark.

Maintain durable dashboard addresses for server pages and issue, audit-event, and member details. Refresh, browser Back and Forward, server switching, and opening a direct URL must restore the same authorized view. Preserve existing public, OAuth, API, and Discord interaction URLs. Give unknown screens a useful not-found view and preserve authorized navigation when switching servers.

Keep safe view options such as page, sort, filter, and selected tab in validated URL parameters. Use allowlisted keys and values, sensible defaults, and stable canonical paths. Never put credentials, private audit text, or sensitive member filters in a URL. A notification link is only a pointer and must never grant access. Recheck the current user's guild and record authority on the server, including for direct URLs. Clear guild-specific detail and filters when they do not apply to the destination server. Give forged and unauthorized resources the same non-disclosing response where appropriate.

For deep-link sign-in, bind an allowlisted same-origin application path to the OAuth flow and revalidate it before redirecting. Reject external or protocol-relative targets and invalid paths. Keep the Worker and Discord interaction routes outside the SPA fallback, and test a fresh browser load of a nested path through Cloudflare's SPA asset routing.

2. Persist issues and connect them to audit activity

Extend the existing diagnostic engine and Issues view. Save stable server-scoped findings with rule and target identifiers, severity, first seen, last verified, evidence, and a suggested fix. Track open, acknowledged, resolved, and reopened states. Link a finding to its supporting checks and later actions. Retain existing audit history. Support clear filters, search, and a detail sheet with affected scope, expected result, and a direct next step.

Use stable keys and idempotent updates. Only authenticated, authorized operations can acknowledge issues or write audit entries. Failed, incomplete, or rate-limited checks leave last verified evidence intact and visible as stale or unknown. Distinguish confirmed installation loss, no bot access, and unknown results when the source permits it. A page visit must never create an external notification. Separate Intendant's records from Discord-native audit data. If native audit entries are added, label their source and enforce live permission and data retention.

3. Manager notification center and delivery

Build a per-manager in-app inbox with unread state and access scoped to authorized servers. Link each notification to an issue or audit entry the user can still access. Let an authorized manager choose issues and severity, mute individual rules, select a delivery schedule or quiet hours, and see delivery status.

Add opt-in delivery to a verified staff channel with a test action, digest preview, and a delivery log. Implement confirmed high-priority state changes as a separately configurable alert category. Design the subscription model to support opt-in personal delivery such as Discord DMs. Confirm current Discord API behavior before enabling a channel or DM delivery method. Never infer delivery from scheduling. Confirm staff channel audience, permission, and subscription at delivery time. Use allowed_mentions with no broad mentions by default. Do not put member details or private audit evidence in external messages. Respect provider rate limits, deduplicate per issue transition and destination, and reconcile ambiguous outcomes before retrying. Build and test the Workers job/queue path locally or in isolated staging-compatible fixtures. Provide rollback and disable controls.

4. Server members and profiles

Build a guild-scoped, paginated member directory with search, filters for roles and member type, and a profile sheet. Display supported names, global and server-specific avatars, verified banners and decorations, role badges, and authorized activity. Explain partial coverage, permissions and data freshness. Use Discord's documented member endpoints and current privileged intent requirements. Use a typed fixture set for states that cannot be reached in a preview. Do not make up member counts, full enumeration, effective permissions, or profiles.

Include a read-only explanation for one selected member and channel where supported. Show which roles or overwrites account for a permission result, what inputs are missing, and which settings the manager should review. Require the operator to have access to the channel. For future role edits, require a specific preview and confirmation under Discord role hierarchy, then verify and audit the result. Never expose hidden channels via the bot's Administrator grant.

5. Appearance, avatars and effects

Show live Discord server icons, banners, and splashes when available. Use the documented static CDN formats and graceful fallbacks. Build an Intendant Appearance workspace with server-specific brand presets, asset previews, backgrounds, avatar frames, and accessible animation or profile effects that Intendant owns. Show desktop and mobile previews, provide save/reset, and honor reduced motion. Persist settings with server scope, versions, and authorization. Guard uploads with size, type, and storage controls.

Clearly separate what Discord displays from what Intendant styles. Render native avatar decorations only from supported Discord data and assets. Verify which server-owned fields and which current bot-member avatar, banner, bio, or nickname fields the official API can modify before adding a Discord settings action. Show a preview and audit supported writes. Preserve an honest unavailable or Intendant-only alternative when an API does not expose the exact feature. Never imply that an Intendant overlay changes someone's Discord account.

Implementation and review

Keep React, TypeScript, Vite, Tailwind, editable shadcn/ui, Cloudflare Workers, and D1. Extend the existing live adapter and Worker authorization rather than replacing them. Keep OAuth, interaction signing, Discord Administrator requirement, role hierarchy checks, and guild data isolation. Add migrations and runtime checks for schema changes. Keep test fixtures and simulated auth outside the production bundle. Use npm run dev for the fixture UI and npm run dev:worker for the real Worker development path. Do not connect to real services from fixtures.

Implement as much of the requested work as the sources and environment support. For any blocked integration, record the exact missing input, endpoint behavior, or dependency and continue with independent work. Avoid dead buttons and fabricated success. Retain the current GitHub repository and prepare your changes on a review branch. Do not merge or deploy to production, change live role assignments, or put credentials in the prompt or repository.

Run npm ci, npm run lint, npm run typecheck, npm test, and npm run build. Test two servers for data isolation, missing and revoked access, stale issue checks, open-to-resolved transitions, duplicate alerts, disabled delivery, unsafe mentions, avatar/banner fallbacks, and keyboard/mobile responsiveness. Add route tests for initial deep links, reload, Back and Forward, sign-in return, invalid filters, unauthorized links, and server switches with stale detail. Return the working diff, migration and deployment instructions, before/after screenshots when available, and the checks actually run. Label fixture, local Worker, and live validation separately.

Before handing back to Codex, update the status table and Session handoff section in docs/ai-studio/README.md. State what shipped on the review branch, what is partial, and what remains. Provide the exact branch, final commit or ZIP, tests and screenshots, the order for applying migrations, and the next task that can proceed independently. Keep existing history and product plans. Reviewable increments are preferred over one unverified rewrite.
```

## Session handoff

Start each update with the date and source revision. Append an entry with the review branch and its commit or ZIP, completed and partial work orders, migrations and configuration needs, verification actually run, unresolved issues, and the next task for Codex. New entries should identify any behavioral change the reviewer needs to spot. Do not store credentials or private Discord records here.

### Initial work package

The starting source includes the role placement check and read-only Issues view. This work order asks AI Studio to extend those surfaces and turn the results into independently reviewable feature changes. Browser URL routing, persisted issue history, external delivery, live member exploration, and appearance editing remain part of this build assignment.

### 2026-12-05 — Source baseline: `codex/admin-setup-readiness` @ `6b208b9` (AI Studio Build workspace, no `.git`)

- **Completed work orders (1–5)**:
  - **WO 1 (Workspace & Durable Routing)**: Added `src/lib/routing.ts`, `NotFoundRouteState.tsx`, `src/components/ui/command.tsx` (`⌘K` quick switcher), `src/components/ui/sonner.tsx`, durable server-scoped URLs and validated URL query params across Overview, Setup, Roles & Permissions, Issues, Activity, Notifications, Members, and Appearance; `popstate` Back/Forward handling; OAuth `returnTo` sanitization and DB binding (`oauth_states.return_to` verified in `worker/routes/auth.ts`). Fixed `loadGuildDetail` in `src/App.tsx` with `preserveScopedBuffers` so in-place mutations (such as saving Appearance) do not wipe active tab data.
  - **WO 2 (Persistent Issues & Audit Activity)**: Added D1 `guild_issues` lifecycle persistence (`worker/lib/issues-store.ts`), idempotent check syncing preserving `stale` issues on Discord 429/outages, `/api/guilds/:id/issues/:issueId/{acknowledge,reopen}`, `GET /api/guilds/:id/discord-audit-log` (`/guilds/:id/audit-logs?limit=25`), and `IssuesView` detail `Sheet` with linked audit events and deep-linked `AuditDetailDialog`.
  - **WO 3 (Notification Inbox & Staff-Channel Delivery)**: Added `worker/routes/notifications.ts`, `worker/lib/notifications-store.ts`, `src/components/NotificationsView.tsx` (`Inbox`, `Delivery & Channel`, `Preferences`), per-manager unread tracking, rule muting/quiet hours, safe `allowed_mentions: { parse: [], roles }` enforcement rejecting `@everyone` (`400 UNSAFE_MENTIONS_BLOCKED`), `POST /api/guilds/:id/notifications/{test,deliver}` returning `ambiguous` on Discord 5xx/network failure with deduplicated retry blocking (`409`) until reconciled.
  - **WO 4 (Members Directory & Channel Access Explainer)**: Added `worker/routes/members.ts`, `src/components/MembersView.tsx`, paginated `GET /api/guilds/:id/members` with honest `403` `GUILD_MEMBERS` intent degradation, profile `Sheet`, and `GET /api/guilds/:id/members/:memberId/access` enforcing `canViewerSeeChannel` so hidden channels are never leaked via the bot's Administrator grant.
  - **WO 5 (Server Appearance & Discord Bot Nickname)**: Added `worker/routes/appearance.ts`, `src/components/AppearanceView.tsx`, `src/components/ui/aspect-ratio.tsx`, `src/components/ui/radio-group.tsx`, animated `.gif`/static `.webp` guild icon/banner/splash helpers, neutral graphite presets/surfaces/patterns/frames with reduced-motion toggle, HTTPS non-SVG validation, versioned D1 save/reset, desktop/mobile live preview, and Administrator-gated audited Discord bot nickname update (`PATCH /guilds/:id/members/@me`).
- **Database migrations (apply in order before deploying)**:
  1. `migrations/0001_initial.sql`
  2. `migrations/0002_last_successful_check.sql`
  3. `migrations/0003_manager_experience.sql` (adds `oauth_states.return_to`, `guilds.banner_hash`/`splash_hash`, `guild_issues`, `notification_preferences`, `manager_notifications`, `notification_deliveries`, `guild_appearance_settings`).
- **Verification actually run**:
  - `npm run typecheck` (`tsc -b --noEmit`): passed (0 errors).
  - `npm run lint` (`eslint .`): passed (0 errors; 2 pre-existing `react-refresh/only-export-components` warnings in `GuildAvatar.tsx`).
  - `npm test` (`vitest run`): **4 test files / 36 tests passed** (`tests/ui-flows.test.tsx`, `tests/worker-runtime.test.ts` on Miniflare D1 w/ mocked Discord fetch, `tests/permissions-eval.test.ts`, `tests/ops-notifier.test.ts`).
  - `npm run build` (`vite build`): passed (`dist/intendant/` + `dist/client/`); `grep` confirmed zero fixture symbols/data in `dist/`, zero `blue-/sky-/indigo-/navy` classes in `src/`, and zero `.uppercase` classes in `src/`.
- **Live Discord / deployment gaps remaining**:
  - Requires applying `migrations/0003_manager_experience.sql` to remote D1 and verifying live OAuth `returnTo` round-trip, live channel delivery (`POST /channels/:id/messages`), live bot nickname update (`PATCH /guilds/:id/members/@me`), and Discord Developer Portal **Server Members Intent (`GUILD_MEMBERS`)** toggle for live Member Directory enumeration.
- **Next task for Codex**:
  - Review the diff, apply `migrations/0003_manager_experience.sql` to D1, deploy to Cloudflare Workers, and execute a live two-server smoke test covering OAuth `returnTo`, `GuildAudit` + `GuildMembers` (`GUILD_MEMBERS` intent), opt-in staff channel test notification, and mobile Safari/Chrome responsive checks.

### 2026-12-05 — Interface cleanup and production login recovery

- The `codex/clean-dashboard-theme` review branch applies preset `bjIxxMVD0` to the Vite app and removes the copy-link controls and quick-switch hotkey. Existing direct routes remain available.
- Production was running code that used `oauth_states.return_to` before its D1 column existed. Migration `0003_manager_experience.sql` is now applied and recorded in the production D1 ledger. A normal login request and a deep-link login request both returned Discord OAuth redirects with PKCE and a secure nonce cookie. A live authenticated callback has yet to be confirmed.
- Before shipping a Worker change backed by new D1 columns or tables, verify the exact production binding and apply compatible pending migrations before the version uses them. Run the login and authenticated dashboard smoke checks after deployment.

## Official references

- [Google AI Studio Build mode](https://aistudio.google.com/docs/aistudio-build-mode)
- [shadcn/ui components](https://ui.shadcn.com/docs/components)
- [Discord guild API](https://docs.discord.com/developers/resources/guild)
- [Discord user and decoration fields](https://docs.discord.com/developers/resources/user)
- [Discord image formatting](https://docs.discord.com/developers/reference#image-formatting)
- [Discord audit log](https://docs.discord.com/developers/resources/audit-log)
- [Cloudflare Workers and Vite](https://developers.cloudflare.com/workers/vite-plugin/)
