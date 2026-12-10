# Agent platform setup

The project keeps one canonical [Agent Skills](https://agentskills.io/specification) library in `.agents/skills/`. Skill installation grants no extra permissions, network scopes, or deployment authority. No global MCP server, hook, or third-party executable is required. A registry entry is not proof that a signed-in client has loaded it.

| Client | Repository setup | Evidence and limits |
| --- | --- | --- |
| Codex | `AGENTS.md` and workspace `.agents/skills/` | Native repository configuration ([discovery docs](https://developers.openai.com/codex/skills/)). Host availability and browser access vary. |
| Gemini CLI | `GEMINI.md` imports the shared instructions; discovers `.agents/skills/` | Native workspace convention ([skills](https://geminicli.com/docs/cli/skills/)). Open the project root and inspect `/skills list` in an installed client; no extension installation is required. |
| Antigravity | Open this repository/worktree; use `.agents/skills/` and open `AGENTS.md` | Native skill layout ([Antigravity skills](https://antigravity.google/docs/skills/)); workspace visibility depends on the client and selected checkout. |
| OpenCode | `AGENTS.md`; workspace compatibility path `.agents/skills/` | Native discovery ([OpenCode docs](https://opencode.ai/docs/skills/)); a higher-priority configured skill can shadow an ID. |
| Claude Code | `CLAUDE.md` imports AGENTS.md; manually read selected canonical paths | [Native skills](https://code.claude.com/docs/en/skills) normally use `.claude/skills/`. This checkout intentionally avoids duplicate copies and Windows symlinks. Manual compatible reading is not native auto-discovery. |
| ChatGPT Work / Dot | Select the project workspace when available and open `AGENTS.md` | Manual file reading works in an attached workspace; a regular chat has no implied filesystem access. |
| Google AI Studio (browser) | Use the handoff below with a repository-linked or imported snapshot | No assumed shell, Git metadata, permission to push, or persistent local skill installation. Preview success does not verify a release build. |

## Google AI Studio and ChatGPT

Open `AGENTS.md`, the linked project context, and the matching canonical skill files in the imported checkout. If the client cannot open them, supply only those files alongside the task. For a significant task, where a shell is accessible, run `node scripts/agent-route.mjs "short assignment"`; otherwise select matching rows in AGENTS.md. Consult the platform's actual tools before making claims. Do not ask AI Studio to commit, push, deploy, list tools it does not expose, or invent CI receipts.

Copyable handoff:

> Read AGENTS.md and the linked Intendant standards. Choose only the skills that match the task. Inspect the existing flow before editing; keep related UI, loading, permissions, and failure paths coherent. Preserve both lockfiles and manifests unless an approved dependency change requires regenerating them with the repo's pinned tools. Use the existing npm scripts and report each command and result exactly, or mark it not run with the reason. A preview or an unminified build is not release evidence. Summarize changed files and hand off to the local checkout for clean release verification. Do not commit, push, deploy, or change Cloudflare bindings from AI Studio.

## Verification contract

For a tool-limited handoff, `node scripts/verify-development.mjs --preflight` checks the tracked inputs without installing anything. It does not certify a production build. Before a batch goes to main, run `node scripts/verify-development.mjs --release` from an isolated, non-junction checkout. See [the full development workflow](development.md).

`node scripts/agent-route.mjs --check` verifies the rule table points at real repository skills; the existing project skill tests check discovery frontmatter, references, and upstream hashes. The router recommends a bounded set, not an unconditional instruction to install every host tool. Read recommended skills and adapt their checks to the code; explicitly add a relevant niche skill when the router misses it. Verify client runtime discovery separately before claiming it. Open local fixture pages only, and test Discord effects with mocks unless separately authorized. No production schedule is added by this framework.

### AI Studio release gate

AI Studio preview remains a design and integration tool. It does not replace the repository-pinned Node release runner. Export AI Studio changes to a candidate branch or download and import the change into a separate local worktree if Studio can only push to the default branch. Open a PR against main and wait for the GitHub Actions verify check to pass against the exact candidate with the latest base. If any of lockfile validation, typecheck, lint, tests, production build, or Gateway build fails, fix the candidate and rerun the check. Do not push around a failing check.

Production Cloudflare Builds follows main. A push-triggered GitHub check is not an interlock and cannot stop a direct push already on main. To enforce the workflow, configure the GitHub main rules to require pull requests and the GitHub Actions verify check with an up-to-date base. Do not exempt the AI Studio writer or rely on administrator direct pushes. Verify the effective rules with a disposable candidate PR; never put bad code on production main to test enforcement. Until enabled, the workflow is procedural and direct publishing is not protected. This cutover changes how AI Studio edits are imported; it does not change the Cloudflare Node version.

When diagnosing a failure, compare the GitHub run and Cloudflare build at the same commit. Confirm the runtime in the log, the first actual failed phase, and whether the preceding lockfile and install checks passed. A preview success or different Node version in a separate container is not evidence for the root cause.
