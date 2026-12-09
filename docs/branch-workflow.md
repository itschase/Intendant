# Intendant branch workflow

## Maintained feature lanes

| Lane | Owns |
| --- | --- |
| `announcements` | Announcement settings, editor, personalized artwork, and announcement delivery workflows. |
| `embed-studio` | Standalone Embed Studio editing, templates, preview, and publishing. |
| `codex/<module>` | A distinct product module when implementation starts, for example `codex/auto-roles` or `codex/ticket-intake`. Check existing local and remote refs before choosing the name. |

Keep Announcements and Embed Studio on their named branches as separate ongoing lanes after each release. Reuse the active lane for follow-on fixes; do not create a branch per fix, create idle module branches speculatively, or use one module branch as the accidental base for another. Use lowercase kebab-case names that describe the module. Use a narrowly scoped feature or integration branch only when the change genuinely needs its own review or crosses lanes.

## Work in parallel

1. Fetch and inspect `git branch -a` and `git worktree list` first. Reuse one isolated worktree per active lane; do not share its checkout with an unrelated module. If the lane branch is already checked out, use that worktree or coordinate with its owner rather than detaching it. Reuse an existing remote lane if present; start a new independent module from verified `origin/main` unless an intentional stack is documented.
2. Keep the lane worktree clean before updating its base. After release, catch a lane up to verified `origin/main` with `git merge --ff-only origin/main` only when its current tip is an ancestor. If the lane has unshipped or divergent commits, inspect the range and preserve it; synchronize with a reviewed merge when appropriate. Never reset, rebase, force-push, rename, or delete published refs to make the graph match. Leave legacy refs and their review links intact.
3. Coordinate shared files explicitly. Review each lane against its actual base; for a deliberate stack, record the prerequisite branch in the review. Do not pull in unrelated lane changes just to unblock integration.

## Release through main only

Complete planned feature work and targeted checks before opening the release candidate. Run the clean verification gate on the combined candidate, then merge once to trigger one production build. Keep partial changes on local feature lanes; do not use main to verify incomplete work.

Start release integration from the current `origin/main` in a separate worktree. Integrate only the reviewed changes intended for that release, using ordinary pull requests into `main`; a verified lane may be reviewed directly into `main` if its whole diff is in scope. Recheck the combined diff, tests, build, migration compatibility and applicable release gates before promotion. Do not merge unrelated or unfinished changes merely because they share a lane. Record the resulting commit, deployment status and production smoke separately. Keep the feature branches for their next cycle.

`main` is the only production deployment source. Feature and integration branches are not staging or production and must not deploy the Worker or change production configuration. See [the production runbook](development.md#production-release) for the existing release path.

## Historical review refs

These descriptions record earlier review bases; they do not replace the maintained lanes above. Preserve the refs and their review links.

- codex/community-automation-webp is the existing artwork/statistics branch. Its name and review links stay intact.
- codex/community-auto-roles is the related role feature branch, based on the community automation branch. Review its feature changes against codex/community-automation-webp, not as though it were an independent production change.
- codex/community-color-palettes adds a shared color library on top of codex/community-auto-roles. Review against that branch while the community release is still stacked.
- codex/auto-role-screening hardens delayed screening on top of codex/community-color-palettes. It does not change production activation.
- codex/community-multi-role-rules adds independent automatic join role rules on top of codex/auto-role-screening.
- codex/announcement-card-styling adds independent background texture, gradient direction, and text alignment on top of codex/community-multi-role-rules.
- codex/auto-role-rate-limit-recovery preserves eligible Auto Roles jobs on definite Discord throttles; review it against codex/announcement-card-styling.
- codex/persistent-role-enrollment adds owner-managed persistent role enrollments on top of codex/auto-role-rate-limit-recovery.
- codex/reaction-role-grants adds verified, add-only Reaction Roles on top of codex/persistent-role-enrollment.
- codex/scheduled-statistics-channels adds optional per-channel refresh schedules on top of codex/reaction-role-grants.
- codex/announcement-artwork-layers adds custom positioning, layering and per-layer styles on top of codex/scheduled-statistics-channels.
- codex/role-delivery-readback verifies current roles after uncertain join grants, without resending. codex/community-automation-release is the combined, non-deploying review branch.
- codex/announcement-banner-studio is the per-event editor and personalized banner upgrade. It preserves existing rules and needs no new production migration.

TypeScript writes its incremental metadata to each checkout's ignored .intendant-cache directory. Worktrees can share an installed dependency tree without sharing typecheck results. Do not put typecheck output into the shared dependency junction.
