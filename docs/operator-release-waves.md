# Operator release sequence

The roadmap is delivered as small verified slices. Keep the separate workstreams (operator UI, delivery, access, verification) isolated until integration. Keep changes compatible with the last production dashboard and Worker. Use the current main branch to determine whether a listed item is still open.

## First operator slice

- Setup: make the current installation and permission observations legible and point operators toward a concrete next step.
- Announcements: separate configured receiver, managed connection evidence, per-guild intake, dispatcher allowance, saved rules, and confirmed Discord outcomes.
- Members: don't display stale access results when the selected member, channel, or role changes.
- Owner workspace: distinguish managed/external/unconfigured receivers without claiming an external connection. An attempt count, or an accepted response missing a Discord message ID, is not a receipt.

Use fixture accounts or mocked Discord for write flow tests. Compare the build output with current production only through non-destructive checks. Do not promote a guild, post a test announcement, or apply a role as part of a readiness release.

## Follow-on slices

1. Staff review: one per-guild case action with explicit authority, a stable case ID, preserved uncertainty when Discord does not return confirmation, and a narrow private log. Begin with fixture-only actions. Do not add a second authority model or reuse integration-wide secrets.
2. Scoped log and role follow-through: test revoked permissions, stale reads, wrong-guild selections, and idempotent actions. Keep management read-only when permission has not been verified.
3. Ticket intake: add only once transcript visibility, retention, audit, and close/reopen rules have an agreed contract. Leave broad integrations and paid infrastructure out unless required and approved.

## Evidence expected at handoff

Record the git revision, local test/build result, whether a capability is present in code or actually active in production, and the observed production smoke result. Keep an unknown state explicit. Preserve other worktrees, existing Cloudflare configuration and current rollout. See [release gates](community-release-gates.md), [Gateway readiness](community-gateway-readiness.md), and [interface conventions](interface-conventions.md).
