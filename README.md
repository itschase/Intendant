# Intendant

Intendant is a Discord server management bot and dashboard designed for multiple independently managed servers on Cloudflare Workers, Workers Static Assets, and Cloudflare D1.

See the [product proposal](INTENDANT_PROPOSAL.md) and [project roadmap](PROJECT_ROADMAP.md) for the broader phased plan, and the [build brief](INTENDANT_AI_STUDIO_BUILD_BRIEF.md) and [design brief](INTENDANT_AI_STUDIO_DESIGN_BRIEF.md) for Phase 0 scope.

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

## Staging Setup & Two-Server Smoke Test

1. **Create isolated staging resources**:
   - Create a disposable test-only Discord application in the Discord Developer Portal.
   - Configure OAuth2 Redirect URL to `https://<your-worker>.workers.dev/api/auth/callback` (using only `identify` and `guilds` scopes).
   - Set Interactions Endpoint URL to `https://<your-worker>.workers.dev/interactions` (after Worker deployment so Discord's PING check passes).
   - Create two disposable test Discord servers (e.g., **Alder Staging** and **Birch Staging**). Invite the bot to Alder with minimal permissions (`View Channel`, `Read Message History`), and leave Birch either uninstalled or missing `View Channel` to test contrasting states.
2. **Initialize the Intendant D1 database**:
   - Cloudflare Workers Builds deploys `main` to the existing `intendant` Worker at `https://intendant.itschase.workers.dev`. The repository configuration binds its dedicated `intendant-staging-db`. Do not point it at another project's database.
   - For a separate account, provision your own database and update `database_id` and the Worker name. To enable Discord here, set `DISCORD_CLIENT_ID`, `DISCORD_PUBLIC_KEY`, `DISCORD_REDIRECT_URI`, and `APP_ORIGIN` in `wrangler.jsonc` `vars`.
   - Apply staging migrations: `npm run db:migrate:staging`
3. **Configure Cloudflare Worker secrets** (never commit secrets):
   ```bash
   npx wrangler secret put DISCORD_CLIENT_SECRET
   npx wrangler secret put DISCORD_BOT_TOKEN
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put TOKEN_ENCRYPTION_KEY
   ```
   (`SESSION_SECRET` and `TOKEN_ENCRYPTION_KEY` should each be 32 random bytes encoded as base64, e.g., `openssl rand -base64 32`.)
4. **Build and deploy manually when ready**:
   ```bash
   npm run build
   npx wrangler deploy
   ```
5. **Register `/intendant check` on a test guild** (manual script, never runs at startup):
   ```bash
   DISCORD_APPLICATION_ID=<app_id> DISCORD_BOT_TOKEN=<bot_token> DISCORD_TEST_GUILD_ID=<guild_id> node scripts/register-command.mjs
   ```
6. **Run the two-server smoke test**:
   - Sign in as User A (manages Alder only) and verify Birch URL/API access returns `403`.
   - Run `/intendant check` in Alder and confirm an ephemeral diagnostic reply and one D1 audit row.
   - Remove User A's `Manage Server` role in Alder and verify the next dashboard check denies access (`403`).
   - Toggle Diagnostics off on Alder, run `/intendant check`, and confirm `disabled` is recorded.

## Recovery & Rollback Notes

- Record the deployed Worker version ID (`npx wrangler versions list`) before each staging deploy; rolling back a Worker (`npx wrangler rollback`) does not revert D1 schema migrations or data.
- Rehearse D1 export/import (`npx wrangler d1 export`) into a separate disposable database before testing Time Travel (`npx wrangler d1 time-travel restore`), which rewrites the target database in place.
