# Intendant

Intendant is a Discord server management bot and dashboard designed for multiple independently managed servers on Cloudflare Workers, Workers Static Assets, and Cloudflare D1.

See the [product proposal](INTENDANT_PROPOSAL.md) and [project roadmap](PROJECT_ROADMAP.md) for the broader phased plan, and the [build brief](INTENDANT_AI_STUDIO_BUILD_BRIEF.md) and [design brief](INTENDANT_AI_STUDIO_DESIGN_BRIEF.md) for Phase 0 scope.

The [interface conventions](docs/interface-conventions.md) govern current dashboard navigation, styling, and workflow checks.

The [community event intake guide](docs/community-events.md) records Gateway intent requirements, the local implementation, and production activation prerequisites.

The [operator release sequence](docs/operator-release-waves.md) defines the current readiness and delivery work, safe release gates, and follow-on staff operations.

The [living AI Studio README](docs/ai-studio/README.md) contains the build work order and handoff history for dashboard routing, issues, audit, notifications, members, and appearance.

## Phase 0 Implementation Overview

Phase 0 delivers the tenant-isolated foundation only:

- **Frontend SPA (`src/`)**: React + TypeScript + Vite + Tailwind CSS v4 + editable `shadcn/ui` primitives (`components.json`, `src/components/ui/*`). Supports light and dark themes, desktop and mobile navigation (`Sheet`), keyboard accessibility, and clear loading, empty, access-denied, and unavailable states.
- **Fixture Preview (`src/fixture/`)**: Dev-only visual preview mounted exclusively via `vite.fixture.config.ts` and `fixture.html` (`npm run dev`). Clearly labeled `FIXTURE PREVIEW — not connected to Discord or Cloudflare`. Production builds (`vite.config.ts` -> `index.html` -> `src/main.tsx`) never import or bundle fixture data or mock auth.
- **Cloudflare Worker (`worker/`)**: Workers-native fetch handler (`worker/index.ts`) using `@cloudflare/vite-plugin` and `wrangler.jsonc`. Routes `/api/*` and `/interactions` to the Worker before Static Assets (`run_worker_first`).
- **D1 Migrations (`migrations/0001_initial.sql`)**: Guild-scoped schema with `TEXT` Discord snowflakes, `guilds`, `guild_settings`, `oauth_states`, `sessions`, and `guild_audit_events` with unique interaction deduplication indexes.

### Route & Permission Matrix

| Route | Auth / Verification | Behavior |
|---|---|---|
| `GET /api/auth/login` | Public | Generates cryptographic `state`, PKCE `S256` verifier, and `HttpOnly` browser nonce cookie; redirects to Discord (`identify guilds`). |
| `GET /api/auth/callback` | `state` + one-time D1 consume + nonce cookie | Exchanges authorization code, encrypts OAuth tokens (`AES-256-GCM`), creates `HttpOnly` session cookie. |
| `GET /api/auth/session` | Session cookie | Returns `{ authenticated, configured, user, csrfToken }` without exposing tokens. |
| `POST /api/auth/logout` | Session cookie + `Origin` + `X-CSRF-Token` | Revokes D1 session, wipes stored tokens, clears cookie. |
| `GET /api/guilds` | Session cookie + live Discord `/users/@me/guilds` | Filters to servers where user is Owner, Administrator, or holds Manage Server. |
| `GET /api/guilds/:guildId` | Session + live authority check on `:guildId` | Uniform `403` if unauthorized or forged ID; independently checks bot installation & guild-level permissions. |
| `POST /api/guilds/:guildId/diagnostics/refresh` | Session + `Origin` + `X-CSRF-Token` + live authority | Refreshes bot installation/permissions and writes one `diagnostics.refresh` audit row. |
| `PATCH /api/guilds/:guildId/settings` | Session + `Origin` + `X-CSRF-Token` + live authority | Toggles Diagnostics module (`diagnostics_enabled`) and records one audit row. |
| `POST /interactions` | Discord `X-Signature-Ed25519` + `X-Signature-Timestamp` | Verifies Ed25519 over `timestamp + rawBody` before JSON parsing; handles `PING` (`{ type: 1 }`) and `/intendant check` with D1 deduplication. |

## Local Development Commands

```bash
npm install
npm run lint
npm run typecheck
npm test
npm run build
```

- **AI Studio / Fixture Visual Preview**: `npm run dev` runs `vite.fixture.config.ts` on `http://0.0.0.0:3000` with synthetic **Alder Community** and **Birch Workshop** fixtures.
- **Local Cloudflare Worker + `workerd` Dev**:
  1. Copy `.dev.vars.example` to `.dev.vars` and fill in your staging/test Discord app values (never commit `.dev.vars`).
  2. Apply local D1 migrations: `npm run db:migrate:local`
  3. Run the Worker + SPA locally: `npm run dev:worker`
  4. Note on local HTTP cookies: over `http://localhost`, cookies omit the `Secure` attribute; in HTTPS staging (`https://*.workers.dev`), cookies set `Secure; HttpOnly; SameSite=Lax`.

## Production setup

`main` deploys to the existing `intendant` Worker at https://intendant.itschase.workers.dev. Merge each completed, verified update into `main` as part of the same handoff and verify the resulting deployment. Cloudflare branch previews are disabled. Local development and fixture preview do not connect to production.

1. In Cloudflare, use **Intendant → Settings → Variables and Secrets**. Set the runtime variables `DISCORD_CLIENT_ID`, `APP_ORIGIN` (the live origin above), and `DISCORD_REDIRECT_URI` (the origin plus `/api/auth/callback`). Set `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, and `DISCORD_PUBLIC_KEY` as secrets. Production values are dashboard-managed. The `keep_vars` setting preserves them; do not put production placeholders or credentials in Wrangler config.
2. Generate a distinct 32-byte Base64 value for each of `SESSION_SECRET` and `TOKEN_ENCRYPTION_KEY`. Run `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"` separately for each secret. Save them in Cloudflare, not in the repository. Don't rotate either key as part of a routine deploy.
3. In the Discord Developer Portal, configure the OAuth2 redirect at the live `/api/auth/callback` URL and Interactions Endpoint at the live `/interactions` URL. OAuth scopes are `identify` and `guilds`.
4. The only deployed Worker uses the already-initialized D1 database. Its Cloudflare name is still `intendant-staging-db` for historical reasons; it is not a separate environment. Use `npm run db:migrate:production` only for reviewed migrations.
5. Register `/intendant check` manually on an authorized guild; registration never runs at startup:
   ```bash
   DISCORD_APPLICATION_ID=<app_id> DISCORD_BOT_TOKEN=<bot_token> DISCORD_TEST_GUILD_ID=<guild_id> node scripts/register-command.mjs
   ```
6. Smoke-test in two authorized guilds. Verify that the dashboard blocks access to a guild the user does not manage and that diagnostics respect Discord permissions and the guild's settings.


## Recovery & Rollback Notes

- Record the deployed Worker version ID (`npx wrangler versions list`) before each production deploy; rolling back a Worker (`npx wrangler rollback`) does not revert D1 schema migrations or data.
- Rehearse D1 export/import (`npx wrangler d1 export`) into a separate disposable database before testing Time Travel (`npx wrangler d1 time-travel restore`), which rewrites the target database in place.
