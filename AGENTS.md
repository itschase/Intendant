# Intendant contributor instructions

Read [the interface and workflow conventions](docs/interface-conventions.md) before changing the dashboard. Keep the repository's existing shadcn primitives, neutral theme, and established Discord terminology.

For a workflow change, check every linked entry point, server state, reload behavior, error path, and relevant mobile layout. Keep account home and explicit server workspaces distinct. Use nonselectable styling for interface chrome only; keep copy targets such as IDs, handles, errors, and authored content selectable.

Test Discord effects using fixtures or mocks unless separately authorized to send or remove a real message. Keep deploys on the [established production flow](docs/development.md#production-release); do not replace existing configuration or secrets as part of an unrelated change.

Follow [the branch workflow](docs/branch-workflow.md): maintain `announcements` and `embed-studio` independently. Begin distinct module work in its own named lane and isolated worktree when implementation starts. Preserve legacy refs, avoid force updates, and use separate verified release integration into `main`, the only production deployment source.

## Development workflow

For significant work, use the project context and select the smallest relevant set: run `node scripts/agent-route.mjs "task summary"` from the repository root, or use the table below when the client cannot run commands. Use the output as a shortlist and load the actual skill files. Record criteria, relevant skills, browser evidence (when UI changes), and exact test results with the work. If a needed skill is external, check the source, version, license, dependencies, network effects and permissions before installing. Do not auto-execute upstream setup or expand credentials.

- [Product and architecture context](docs/agent-product-context.md)
- [Current assessment and prioritized gaps](docs/agent-project-assessment.md)
- [Cross-agent setup and AI Studio handoff](docs/agent-platforms.md)

Finish feature lanes and test their combined candidate before one merge to main. Avoid partial pushes that create avoidable builds; report browser preview and production verification separately. No production mutation is part of a fixture check.


## Project skills

Read the matching project-local skill before changing or validating that surface. Skills live in `.agents/skills/` and can also be opened directly when automatic discovery is unavailable.

| Work | Load |
|---|---|
| Product requirements, operator journeys, cross-feature completeness | [intendant-product-completeness](.agents/skills/intendant-product-completeness/SKILL.md) |
| Rendered visual critique, responsive density and corrective review | [intendant-visual-quality](.agents/skills/intendant-visual-quality/SKILL.md) |
| Significant development, efficient orchestration and evidence checkpoint | [intendant-agent-execution](.agents/skills/intendant-agent-execution/SKILL.md) |
| Keyboard, focus, accessibility and contrast audit | [intendant-accessibility-audit](.agents/skills/intendant-accessibility-audit/SKILL.md) |
| Dashboard text metrics, dense controls, wrapping and truncation | [intendant-dashboard-typography](.agents/skills/intendant-dashboard-typography/SKILL.md) |
| Broad product goals and opportunity comparison | [intendant-product-opportunity-tree](.agents/skills/intendant-product-opportunity-tree/SKILL.md) |
| Dashboard, Announcements, fixture browser or accessibility | [intendant-dashboard](.agents/skills/intendant-dashboard/SKILL.md) |
| Worker routes, Discord OAuth, permissions, signed intake or defensive review | [intendant-worker-security](.agents/skills/intendant-worker-security/SKILL.md) |
| D1 migrations, compatibility, backfills or query tuning | [intendant-d1](.agents/skills/intendant-d1/SKILL.md) |
| Cross-surface planning, CI, review, supply chain or release verification | [intendant-review-release](.agents/skills/intendant-review-release/SKILL.md) |
| Banner image generation, raster typography, exact preview/download, or transparency | [intendant-banner-quality](.agents/skills/intendant-banner-quality/SKILL.md) |
| Discord or provider events, retries, schedules, delivery diagnosis, and replay | [intendant-event-delivery](.agents/skills/intendant-event-delivery/SKILL.md) |
| Product research, code comparisons, reuse decisions, and evidence handoffs | [intendant-evidence-research](.agents/skills/intendant-evidence-research/SKILL.md) |
| High-impact plan review, glossary, domain boundaries, and durable architecture decisions | [intendant-architecture-review](.agents/skills/intendant-architecture-review/SKILL.md) |
| Real browser and fixture QA, screenshots, and reproducibility | [intendant-browser-qa](.agents/skills/intendant-browser-qa/SKILL.md) |
| New UI or scoped design, Figma handoff, and design critique | [intendant-design-implementation](.agents/skills/intendant-design-implementation/SKILL.md) |
| Measured browser, Worker, D1, delivery, or banner performance | [intendant-performance](.agents/skills/intendant-performance/SKILL.md) |
| Runtime failures, reconnects, and sanitized production diagnosis | [intendant-incident-triage](.agents/skills/intendant-incident-triage/SKILL.md) |
| PR review feedback, failed checks, and Cloudflare build triage | [intendant-pr-ci](.agents/skills/intendant-pr-ci/SKILL.md) |
| Boundary-spanning refactors, incremental compatibility, and regressions | [intendant-safe-refactor](.agents/skills/intendant-safe-refactor/SKILL.md) |
| Changelogs, operator docs, and user-facing status copy | [intendant-release-notes](.agents/skills/intendant-release-notes/SKILL.md) |
| Provider contracts and proposals for new connectors, APIs or MCP surfaces | [intendant-integration-design](.agents/skills/intendant-integration-design/SKILL.md) |
| Project CLI, developer script, or deterministic fixture generator | [intendant-developer-tools](.agents/skills/intendant-developer-tools/SKILL.md) |
| Backlog, support evidence, and acceptance criteria | [intendant-issue-triage](.agents/skills/intendant-issue-triage/SKILL.md) |
| Architecture diagrams, screenshots, and product demonstrations | [intendant-evidence-visuals](.agents/skills/intendant-evidence-visuals/SKILL.md) |
| Skill updates and supply-chain review | [intendant-skill-intake](.agents/skills/intendant-skill-intake/SKILL.md) |
| Explicit read-only planning request | [create-plan](.agents/skills/create-plan/SKILL.md) |
| Explicit handoff request; sanitize and keep temporary notes out of Git | [handoff](.agents/skills/handoff/SKILL.md) |
| Visual exploration for a distinct new or redesigned surface; Intendant conventions own the shipped UI | [frontend-design](.agents/skills/frontend-design/SKILL.md) |
| Check completion claims for a release, fix, or passing check | [verification-before-completion](.agents/skills/verification-before-completion/SKILL.md) |
| Explicit prose and release-note polish; preserve technical accuracy | [stop-slop](.agents/skills/stop-slop/SKILL.md) |

For narrow tasks, start with the most specific skill, not every overlapping workflow. Load more than one only when the work crosses those boundaries. Project conventions, test fixtures, and release rules take precedence over generic examples. [Skill source decisions](docs/project-skills.md) record upstream provenance and local verification.
