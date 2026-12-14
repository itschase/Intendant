# AI Studio and external agent handoff

![Use: Hand off scoped development work](https://img.shields.io/badge/Use-Hand%20off%20scoped%20development%20work-315CA8?style=for-the-badge&labelColor=24283B)
![Docs: Editor and agent handoff](https://img.shields.io/badge/Docs-Editor%20and%20agent%20handoff-49566D?style=for-the-badge&labelColor=24283B)
![Workflow: Isolated branches](https://img.shields.io/badge/Workflow-Isolated%20branches-176B70?style=for-the-badge&labelColor=24283B)

Start from verified `origin/main`. Read [current status](../status.md), [AGENTS.md](../../AGENTS.md), and [interface conventions](../interface-conventions.md). Build-capable agents use an isolated branch. Browser-editor imports use the separate instructions below. Neither workflow syncs generated work directly to main. The old Phase 0 prompts are [historical material](../archive/README.md#ai-studio).

## Paste into the AI Studio browser editor

> Edit only the source files and tests needed for the requested feature. Use the current libraries and application patterns. Do not add or install packages. Do not regenerate lockfiles. Leave package.json, package-lock.json, bun.lock, Vite settings, Cloudflare settings, GitHub workflows, and the build-size checks unchanged. If one must change, stop and tell me which one and why.

> At the end list each changed file, how to try the feature, and what you actually verified. If only the browser preview ran, say so. If its unminified build fails, show the exact error; don't change the production build or its limits to make the preview pass. Leave publishing to me.

The release runtime is pinned in [`.node-version`](../../.node-version). The browser preview may use a different version supplied by Google. Do not alter the pin or lockfiles to accommodate the preview, and do not claim release verification from it. If the preview fails because of its Node version, report `node -v` (if available) and the exact error. Use the pinned runtime outside AI Studio for release verification.

AI Studio’s browser editor does not operate the repository’s worktrees or run its Linux release workflow. Its summary is not proof of what GitHub receives. Check the outgoing file list before clicking **Push**. If it shows changes to protected files, or the only destination is main, do not push that export directly. Use an exported copy or a non-production branch. The local reviewer restores unchanged dependency lockfiles from the last green commit if the export rewrites them.

Use the PR release gate below on the exact GitHub commit. A browser preview and a Cloudflare production build are separate checks.

## Release gate for generated changes

1. **Inspect the diff before importing.** Compare manifest dependency sections, both lockfiles, build/Worker config and workflow files with the last green revision. If dependency definitions did not change, preserve the known-good `package-lock.json` and `bun.lock`. Reject a lockfile-only rewrite with no intentional dependency change. Don't replace unrelated source from a generated ZIP.
2. **If a dependency really changed**, use the same Node/npm environment as GitHub CI and the pinned Bun version in `check:release-lockfiles`. Generate the npm lock with `npm install --package-lock-only`, and the Bun lock with `npx --yes bun@1.4.4 install --lockfile-only`. Review all resulting changes, including platform-specific packages. A root npm-lock check passing does not prove Bun can install.
3. **Verify in an isolated checkout.** Run `node scripts/verify-development.mjs --release` from the exact candidate sources. This runs both lockfile checks, a clean dependency install, lint, tests, and the production and Gateway builds. If the runtime cannot do this, run `node scripts/verify-development.mjs --preflight` only if Node is available; otherwise say **Not run**. Do not fix a failure by loosening safeguards, skipping tests, swapping out build scripts, or deleting a lockfile.
4. **Verify the actual user flow and report separate checks.** Include the commit or local diff reviewed, how to open the feature, the exact commands and outcomes, and whether preview, frozen Bun validation, install, lint, tests, and production build passed, failed, or were not run. Provide direct fixture routes, exact clicks, resulting state, and before/after evidence where useful. Do not mark anything as passed because the preview worked or the export was produced. Include the failing command and first actionable error when blocked.
5. **Publish through CI.** Keep the PR open until its `verify` check succeeds on the exact head. Then merge as authorized and check GitHub main and the Cloudflare build/deployment separately. Never treat direct-to-main GitHub Actions as a gate: they run *after* the commit is already on main. To enforce this rather than relying on the operator, configure GitHub to require a PR and the `verify` status check on `main`, without a routine bypass. Do not assume that protection is enabled: verify the repository settings before relying on it. See [build audit](../archive/releases/google-ai-build-audit-20261207.md) for the failure this prevents.

The GitHub release gate also applies to Antigravity and OpenCode. When those tools have Git access, give parallel sessions separate worktrees and file ownership.
