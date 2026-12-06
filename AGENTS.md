# Intendant contributor instructions

Read [the interface and workflow conventions](docs/interface-conventions.md) before changing the dashboard. Keep the repository's existing shadcn primitives, neutral theme, and established Discord terminology.

For a workflow change, check every linked entry point, server state, reload behavior, error path, and relevant mobile layout. Keep account home and explicit server workspaces distinct. Use nonselectable styling for interface chrome only; keep copy targets such as IDs, handles, errors, and authored content selectable.

Test Discord effects using fixtures or mocks unless separately authorized to send or remove a real message. Keep deploys on the established production flow in README; do not replace existing configuration or secrets as part of an unrelated change.

Follow [the branch workflow](docs/branch-workflow.md): use "codex/<feature>" for feature work; keep main for verified releases.
