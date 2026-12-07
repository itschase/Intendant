# AI Studio session history

Historical evidence from December 2026. Use the [current handoff](../../ai-studio/README.md) before starting any new work.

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
