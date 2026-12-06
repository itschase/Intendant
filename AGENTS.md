# Intendant contributor instructions

Read [the interface and workflow conventions](docs/interface-conventions.md) before changing the dashboard. Keep the repository's existing shadcn primitives, neutral theme, and established Discord terminology.

For a workflow change, check every linked entry point, server state, reload behavior, error path, and relevant mobile layout. Keep account home and explicit server workspaces distinct. Use nonselectable styling for interface chrome only; keep copy targets such as IDs, handles, errors, and authored content selectable.

Test Discord effects using fixtures or mocks unless separately authorized to send or remove a real message. Keep deploys on the established production flow in README; do not replace existing configuration or secrets as part of an unrelated change.

Follow [the branch workflow](docs/branch-workflow.md): use "codex/<feature>" for feature work; keep main for verified releases.

## Project skills

Read the matching project-local skill before changing or validating that surface. Skills live in `.agents/skills/` and can also be opened directly when automatic discovery is unavailable.

| Work | Load |
|---|---|
| Dashboard, Announcements, fixture browser or accessibility | [intendant-dashboard](.agents/skills/intendant-dashboard/SKILL.md) |
| Worker routes, Discord OAuth, permissions, signed intake or defensive review | [intendant-worker-security](.agents/skills/intendant-worker-security/SKILL.md) |
| D1 migrations, compatibility, backfills or query tuning | [intendant-d1](.agents/skills/intendant-d1/SKILL.md) |
| Cross-surface planning, CI, review, supply chain or release verification | [intendant-review-release](.agents/skills/intendant-review-release/SKILL.md) |
| Banner image generation, raster typography, exact preview/download, or transparency | [intendant-banner-quality](.agents/skills/intendant-banner-quality/SKILL.md) |
| Discord or provider events, retries, schedules, delivery diagnosis, and replay | [intendant-event-delivery](.agents/skills/intendant-event-delivery/SKILL.md) |
| Product research, code comparisons, reuse decisions, and evidence handoffs | [intendant-evidence-research](.agents/skills/intendant-evidence-research/SKILL.md) |

Load more than one only when the work crosses those boundaries. [Skill source decisions](docs/project-skills.md) record upstream provenance and local verification.
