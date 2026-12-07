# Community release gates

Use [current status](status.md) and the [production runbook](development.md#production-release). Keep deployment, per-server activation, and a real Discord outcome separate. This page covers community features that can send a message, assign a role, collect activity, or rename a channel.

1. **Scope the pilot.** Identify one approved test guild, a test channel, and an ordinary test role where relevant. Confirm each real effect separately. Do not enable collection or mutations broadly by default.
2. **Prove data and authority first.** Verify the production database and compatible migration level; rehearse upgrades against synthetic state and exercise cross-guild denial, duplicate inputs, and missing permissions using mocks. For roles, distinguish a definite rate limit from an uncertain mutation. Do not blindly repeat an uncertain change.
3. **Verify the actual transport.** Use [announcement delivery](announcement-delivery.md) for the external Gateway and event timing. For statistics, verify opt-in intake coverage separately from [counter refresh](community-stats-integration.md). Confirm usage headroom and bounded recovery under the [Cloudflare gate](cloudflare-usage-release-gate.md).
4. **Record evidence before widening scope.** Record the build and Worker version, the exact feature and guild activated, a receipt or observed outcome, and how to stop the affected feature without deleting records. A deployed dashboard or healthy receiver proves neither that a Discord message posted nor a role changed.

The [original 0005–0020 test record](archive/releases/community-release-gates.md) is preserved as historical evidence.
