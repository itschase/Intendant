# Intendant AI Studio working README

Start from the latest `main` in `itschase/Intendant`. The active build is [Embed Studio and social alerts](EMBED-STUDIO.md). Read that work order and the rules below before changing code.

The [manager experience plan](../intendant-manager-experience.md) is background for the existing dashboard. Start with the new work order and reuse the components and backend that already work.

## Current interface rules

- Preserve `package.json`, `bun.lock`, and `package-lock.json` unless the requested work actually changes dependencies. Never replace the existing font, icon, UI, or image-rendering packages with a different preset. If dependencies must change, update **both** lockfiles from the final manifest with the project's package managers and review the diff, including platform-specific dependencies. Cloudflare Builds installs with Bun 1.4.4 using `bun install --frozen-lockfile` before `npm run build`; an npm lockfile alone is not sufficient.
- Treat AI Studio output as a source patch, not a replacement repository. Leave the three dependency files out of generated exports unless a dependency change is explicitly required. If one is required, generate both lockfiles with the real package managers in a clean checkout. Run `npm run check:release-lockfiles`, `npm ci`, `npm run typecheck`, `npm test`, and `npm run build`. The PR workflow repeats these checks. A green AI Studio preview does not prove the Cloudflare build can install or deploy. Report skipped validation; do not deploy or run remote migrations without release authorization.

- Use shadcn/ui preset `bjIxxMVD0` with the Radix base and Vite. The preset uses Rhea components, zinc tokens, sky chart colors, Tabler icons, IBM Plex Sans body text, and Noto Sans headings. Reuse the installed primitives and shared theme. Keep the accessible Intendant status colors and reduced-motion behavior.
- Extend real server-manager workflows using the existing pages and actions. Keep normal URL navigation, reload, Back/Forward, and issue, audit, and member detail routes. The browser address bar already provides access to the current URL.
- Keep the regular server picker and navigation. Do not add dedicated copy-link buttons, duplicate quick-switch menus, shortcut hints, global hotkeys, placeholder controls, or decorative widgets. Before adding a control, identify the actual user action and why an existing control does not cover it.
- Put verification ahead of optional UI. Use the time available for the requested feature, usability, and tests. Confirm migrations and required bindings before a Worker version starts using them.

## Current status

| Work | Status | Evidence |
| --- | --- | --- |
| Administrator installation and role placement | Implemented | Setup identifies the higher role and rechecks on return from Discord. |
| Current issues, audit navigation, and server icons | Implemented | Issues shows server-scoped setup findings with suggested fixes. The bell counts current findings. Server icons use the Discord CDN with an initials fallback. |
| URL routing and workspace polish | Implemented and deployed | Durable server and detail routes, validated filters, Back/Forward, and OAuth `returnTo`. The regular navigation is the supported path through the dashboard. |
| Persistent issues, audit connections, and notification delivery | Implemented (verified in fixture UI + Worker/D1 w/ mocked Discord) | D1 `guild_issues` lifecycle (`open`/`acknowledged`/`resolved`/`reopened` + `stale` preservation), Sheet detail, `/issues/:id/{acknowledge,reopen}`, Discord native audit log (`GET /api/guilds/:id/discord-audit-log`), per-manager `manager_notifications` & `notification_preferences`, opt-in staff-channel test/digest/urgent sends (`notification_deliveries`, `allowed_mentions: { parse: [], roles }`, ambiguous reconciliation & deduplication). Live Discord channel delivery & OAuth smoke test require deployed Worker secrets. |
| Member exploration and appearance | Implemented (verified in fixture UI + Worker/D1 w/ mocked Discord) | Paginated Member Directory, profile Sheet, read-only Channel Access Explainer enforcing `canViewerSeeChannel` (hidden channels withheld), Discord server icon/banner/splash CDN previews + fallbacks, versioned `guild_appearance_settings` presets/surfaces/patterns/frames + reduced-motion toggle, safe HTTPS non-SVG URL validation, and Administrator-gated audited bot nickname PATCH. Live member listing requires enabling Discord `GUILD_MEMBERS` privileged intent. |
| Embed Studio and channel publishing | Ready for AI Studio | Template library, draft/preview, bot and webhook delivery, publication history, and revision-aware message editing. |
| Bot and sender branding | Ready for AI Studio | Guild bot profile fields, webhook avatar/name, reusable artwork and media. |
| Social alerts | Ready for AI Studio | Twitch and YouTube first with shared templates, then RSS/Atom and verified provider adapters. |

Update this table after each work session. Record the exact branch and commit, files and migrations changed, tests actually run, gaps, and the next independent task. Keep an entry pending until its acceptance checks have evidence. Keep acceptance evidence separate for fixture, local Worker, and live Discord behavior.

## Active work order

Build the [Embed Studio and social alerts work order](EMBED-STUDIO.md). Deliver working changes in the following order.

1. Build the message library and editor with template revisions, validation, preview, variables and reusable media.
2. Let managers choose a Discord channel and publish using Intendant, a new managed webhook, or a verified existing webhook. Add sender branding, publication history, and safe editing and retries.
3. Expand Intendant Appearance with supported guild bot profile images and keep Discord profile, webhook identity, message artwork, and workspace background controls distinct.
4. Deliver Twitch and YouTube activity through the same templates and delivery system. Add RSS/Atom and fully verified additional providers without putting the core workflow on hold.

The existing Notifications workspace concerns manager and audit delivery. Social Alerts are configurable source-to-channel publishing rules. Both can reuse transport and audit primitives while keeping their settings clear.

Use separate commits for the editor, publisher, appearance, and provider adapters. Implement what can be verified and record exact external setup or access blockers while continuing independent work. Publish each completed, verified Intendant update to `main` as part of the same handoff. Cloudflare deploys from `main` only, with branch previews disabled. Apply compatible production migrations before pushing code that uses the new schema. If AI Studio cannot commit the changes, return the branch or ZIP for Codex to finish publishing.

Update the status table and Session handoff after each milestone. Include source commit, final branch or export, checks actually performed, migration and binding requirements, and the remaining risks or work.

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

### 2026-12-05 — Embed Studio deployment recovery

- AI Studio's `1151613` adds the editor, publisher, bot profiles and social alert routes. Cloudflare rejected its frozen Bun install because both lockfiles described a different theme dependency set. The deployment repair restores the lockfiles that match `package.json` and verifies D1 migration `0004`.
- Use a real Discord test channel to validate sends as the bot, managed and existing webhooks, profile updates, and the authenticated OAuth callback. YouTube needs a signed hub subscription and Twitch needs an EventSub subscription with production credentials. Kick delivery remains pending. Scheduled publishing and regular feed polling require a production cron trigger and a separate live check.

## Official references

- [Google AI Studio Build mode](https://aistudio.google.com/docs/aistudio-build-mode)
- [shadcn/ui components](https://ui.shadcn.com/docs/components)
- [Discord guild API](https://docs.discord.com/developers/resources/guild)
- [Discord user and decoration fields](https://docs.discord.com/developers/resources/user)
- [Discord image formatting](https://docs.discord.com/developers/reference#image-formatting)
- [Discord audit log](https://docs.discord.com/developers/resources/audit-log)
- [Cloudflare Workers and Vite](https://developers.cloudflare.com/workers/vite-plugin/)
