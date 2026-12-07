# AI Studio and external agent handoff

Start from verified `origin/main`. Read [current status](../status.md), [AGENTS.md](../../AGENTS.md), and [interface conventions](../interface-conventions.md). The old Phase 0 prompts and the initial Embed Studio work order are [historical material](../archive/README.md#ai-studio); do not rebuild shipped features from those prompts.

## Copy into a new session

> Work on **[one named feature or problem]** in its own named branch and worktree based on verified `origin/main`. State the base commit, the exact expected behavior, and what is out of scope. Inspect the existing implementation and tests first. Keep other worktrees, dashboard conventions, and current Cloudflare settings intact. Do not commit to main, deploy, run remote migrations, or post to Discord. Return a reviewable patch or feature branch with focused tests, exact verification results, what still needs a live check, and the next handoff step.
>
> Preserve `package.json`, `package-lock.json`, and `bun.lock` unless this task needs a dependency change. If it does, regenerate and validate both locks with the real package managers. AI Studio preview is not CI. Use the repository's [development and release checks](../development.md#checks) and fixture data for Discord side effects.
>
> For Announcements, do not add cron or reactivate the retired Cloudflare Gateway. For appearance work, preserve the existing shadcn/Radix primitives, existing fonts and tokens, and browser navigation. Reuse a control before adding another. Keep actual capabilities separate from anything only shown in a preview.

This also works for Antigravity or OpenCode. Assign different file ownership and branches when running them in parallel. Review their changes centrally; preserve unsaved or unrelated work. Start with the [research index](../research/README.md) if the assignment needs competitor evidence.
