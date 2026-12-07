# AI Studio and external agent handoff

Start from verified `origin/main`. Read [current status](../status.md), [AGENTS.md](../../AGENTS.md), and [interface conventions](../interface-conventions.md). The assistant edits an isolated branch or returns a patch; it must not use a direct-to-main sync for generated work. The old Phase 0 prompts are [historical material](../archive/README.md#ai-studio).

## Copy into a new session

> First return the source SHA, named feature branch, exact scope, and working entry point. Use existing shadcn/Radix, fonts, auth, Worker and database. Deliver one complete, independently testable slice at a time. For each requested workflow show exactly how to open it, what to click, what persists, its permission and error paths, and a test. Renamed copy, fixture-only code and a preview do not count as completed features.
>
> Default to **no changes** to dependencies, lockfiles, build settings or deployment settings. If you cannot run the real build in your environment, return a patch or branch **for a real GitHub PR check**. Do not Sync/Push to main, generate lockfiles by hand, swap fonts or frameworks, or call a preview a passing build. A requested production release goes through a passing PR to `main`, never direct sync. Do not change live Discord or Cloudflare activation when testing.
>
> For Announcements, do not add cron or reactivate the retired Cloudflare Gateway. Keep live Discord behavior separate from fixture results. Preserve existing server worktrees and owner settings.

## Release gate for generated changes

1. **Inspect the diff before importing.** Compare manifest dependency sections, both lockfiles, build/Worker config and workflow files with the last green revision. If dependency definitions did not change, preserve the known-good `package-lock.json` and `bun.lock`. Reject a lockfile-only rewrite with no intentional dependency change. Don't replace unrelated source from a generated ZIP.
2. **If a dependency really changed**, use the same Node/npm environment as GitHub CI and the pinned Bun version in `check:release-lockfiles`. Generate the npm lock with `npm install --package-lock-only`, and the Bun lock with `npx --yes bun@1.4.4 install --lockfile-only`. Review all resulting changes, including platform-specific packages. A root npm-lock check passing does not prove Bun can install.
3. **Use a clean checkout and run the [release checks](../development.md#checks).** Start with `npm run check:release-lockfiles` and `npm ci`; then verify lint, types, tests, and `npm run build`. If the companion or shared contracts changed, run `npm run build:community-gateway` without launching the host. The production build checks the lockfiles, quota safeguards and types before bundling. Do not fix a failure by loosening guards, skipping tests, or deleting a lockfile.
4. **Verify the actual user flow.** Provide direct fixture routes, exact clicks, resulting state, and before/after evidence where useful. In the handoff list each requested feature as complete, partial, absent, or blocked. Include command output and what you could not run. Negative cases and a clean build matter more than a working preview.
5. **Publish through CI.** Keep the PR open until its `verify` check succeeds on the exact head. Then merge as authorized and check GitHub main and the Cloudflare build/deployment separately. Never treat direct-to-main GitHub Actions as a gate: they run *after* the commit is already on main. The corresponding GitHub protection is a rule requiring a PR and the `verify` check on main without a normal bypass. See [build audit](../archive/releases/google-ai-build-audit-20261207.md) for the failure this prevents.

Use the same process for Antigravity and OpenCode. Give parallel sessions separate worktrees and file ownership.
