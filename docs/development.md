# Development and release

Read [AGENTS.md](../AGENTS.md) and the [branch workflow](branch-workflow.md). Keep existing worktrees and changes intact; base a separate review worktree on the verified remote revision. Use the [interface conventions](interface-conventions.md) for dashboard work.

| Location | Purpose |
| --- | --- |
| `src/`, `shared/` | React dashboard and shared contracts/rendering. |
| `src/fixture/`, `vite.fixture.config.ts` | Synthetic browser fixture. Excluded from production. |
| `worker/production.ts`, `worker/index.ts` | Cloudflare Worker, authenticated `/api/*`, signed `/interactions`, and dispatch entry points. |
| `migrations/`, `wrangler.jsonc` | Guild-scoped D1 schema and Worker bindings. |
| `scripts/community-gateway-host.ts` | External Discord Gateway companion; code in the repo is not a running host. |

## Local Worker

1. Copy `.dev.vars.example` to `.dev.vars`, populate only test Discord credentials, and keep the file out of Git.
2. Run `npm ci`, then `npm run db:migrate:local` and `npm run dev:worker`. The Worker uses local D1 when running this workflow. Test Discord credentials can still reach Discord; use a designated test app and guild. Use fixtures or mocks when real Discord writes are not authorized.
3. The OAuth callback is `/api/auth/callback`. Local HTTP omits the cookie's Secure attribute; HTTPS deployments use it.

## Checks

On a clean, isolated checkout, use the exact Node version in [`.node-version`](../.node-version), shared by the [CI workflow](../.github/workflows/release-verification.yml) and Cloudflare Workers Builds. Do not set a conflicting Cloudflare build-time `NODE_VERSION`:

```sh
node scripts/verify-development.mjs --release
```

The runner checks both lockfiles, performs a clean `npm ci`, tests the quota and bundle safeguards, runs warning-free lint and the application/Worker suite, then builds the production Worker, dashboard, and external Gateway without starting it. The usual production build also typechecks. The Windows checkout must have its own dependency directory; the runner refuses shared junctions rather than cleaning them. It puts its npm/Bun caches and temporary files under the checkout's ignored `.intendant-cache/` directory. If the release runner fails, keep the failing output and do not report a passing build.

For an environment that cannot install dependencies, `node scripts/verify-development.mjs --preflight` is a no-install, Node-only check that compares the npm lock root with the manifest and ensures the Bun lock exists and is nonempty. The Bun check in this mode is presence only; a preflight is not proof of a frozen install or compiling build. When even Node is missing, report **Not run** and give the release command to the reviewer.

Cloudflare Workers Builds uses Bun 1.4.4 with a frozen lockfile. Leave `package.json`, `package-lock.json`, and `bun.lock` unchanged unless dependencies actually change. If they do, regenerate both locks with their real package managers from the final manifest, then verify both; don't repair them by hand or accept a generated ZIP's locks without testing. The prebuild quota gate and postbuild bundle guard are part of the normal build.

See [publishing public pages from the editor](editor-publication.md) for the isolated Pages publisher.

## Production release

1. Use a reviewed PR into `main`. Verify Cloudflare's target and preserve its dashboard-managed variables and secrets (`keep_vars`). The Worker is `intendant`; binding `DB` points to the production database named `intendant-staging-db` for historical reasons. Do not confuse that name with an isolated staging environment.
2. For initial setup or explicit configuration repair only: set `DISCORD_CLIENT_ID`, `APP_ORIGIN`, and `DISCORD_REDIRECT_URI` in the Worker. Keep `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_PUBLIC_KEY`, `SESSION_SECRET`, and `TOKEN_ENCRYPTION_KEY` in Cloudflare's secret store. The last two need separate random 32-byte Base64 values. Don't rotate either during routine releases. Set the Discord Developer Portal OAuth redirect to the live `/api/auth/callback`, and the Interaction Endpoint to the live `/interactions`. The `/intendant check` command is registered manually on an authorized test guild using `scripts/register-command.mjs`; startup does not register it. See [server permissions](server-permissions.md) for the recovery command and rollout checks.
3. For a schema change, inspect the deployed database's migration ledger first. Apply backward-compatible migrations before any version requires them, using `npm run db:migrate:production` only during an authorized release. A file in `migrations/` is not proof it is applied. Record the previous Worker version before deploying.
4. Verify the exact merged revision, Workers Builds result, active Worker version and traffic, and a safe production smoke separately. Check sign-in and server isolation with authorized access where available. Never treat a fixture, health response, or successful build as a live Discord send.
5. To roll back, use the recorded Worker version and the supported Cloudflare rollback flow. Worker rollback does not undo D1 migrations or data. Rehearse export/import into a disposable database; D1 Time Travel restore rewrites the target and requires an explicitly approved recovery.
6. Keep the [Cloudflare usage gate](cloudflare-usage-release-gate.md) in force. Do not restore the retired Gateway Durable Object or add a production cron to work around an announcement issue. Feature activation and live Discord checks are separate from deploying code; see [current status](status.md) and [announcement delivery](announcement-delivery.md).
