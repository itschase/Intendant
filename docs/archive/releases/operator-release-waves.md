# Operator release sequence

The roadmap is delivered as small verified slices. Keep the separate workstreams (operator UI, delivery, access, verification) isolated until integration. Keep changes compatible with the last production dashboard and Worker. Check the current main revision and production Worker version separately: being listed here does not mean a change is deployed.

## Live: read-only moderation review

**Release evidence:** [Commit 9c5b2c5](https://github.com/itschase/Intendant/commit/9c5b2c521878afa2bbd92a55e6037c4271f3022b) passed [Cloudflare Workers Builds](https://github.com/itschase/Intendant/runs/145976920017) and served the new dashboard bundle at 100% traffic. Local verification: all 265 tests (including three focused moderation UI tests), lint, typecheck, and production build passed. A Brave fixture run verified the direct Activity route, three moderation rows, hidden role changes, and a visible target and reason on the same entry. No live audit contents or moderation actions are required for this check.

In the selected server, open **Activity → Discord native audit → Moderation**. Choose **All actions** to remove the moderation filter. With the search box clear, that shows the unfiltered recent entries. **Moderation** shows only Discord kick, ban, and unban actions already present in the latest batch of up to 25 mixed audit entries. It is not a complete moderation history or a search of older Discord audit entries.

- **No moderation matches:** Discord returned entries, but none in this batch match the selected filters.
- **Empty audit:** Discord returned no native audit entries.
- **Unavailable or failed to load:** No reliable result was returned; follow the displayed retry or access guidance. Do not treat this as an empty log.

The filter does not carry out moderation, change provider authorization, permissions, or retention, or request an older batch. No live moderation actions are part of this release or its verification.

**Reproduce locally:** Run `npm run dev -- --host 127.0.0.1 --port 3000 --strictPort`, open `http://127.0.0.1:3000`, and confirm the fixture banner. Select **Alder Community** for mixed native audit entries, or open the fixture route `/app/servers/100000000000000001/activity?source=discord`. Open **Activity → Discord native audit**, note the visible actions, choose **Moderation**, then choose **All actions**. Check that kick, ban, and unban remain in the original order and that **All actions** restores the mixed list when search is clear. Use **Birch Workshop** for unavailable access. Cover no-match and empty states with fixtures or mocks; do not generate live Discord events to create test data.

## Live: role observations, audit, and delivery

Use the [operator guide](../../operator-operations.md) for exact navigation and fixture reproduction. This batch ties three existing reads into an operator workflow without adding provider requests to filters, changing authorization, or writing to Discord.

- Roles: name current, checking, last-known and unavailable observations; retain read-only same-server roles only when current human authority is known on a bot-side failure. Discard mismatched results and pause role editing when the observation is stale.
- Audit: classify role and channel permission events using the existing Discord native audit response; keep search and filters local to the selected server.
- Delivery: filter the currently loaded history page by receipt-backed outcome, with separate cancelled and in-flight states.

**Release evidence:** [Commit ee8bd11](https://github.com/itschase/Intendant/commit/ee8bd11f21c15949d723b1fbfafba7b058faa764) deployed to the production Worker. Local verification: 279 tests passed, alongside lint, typecheck and a production build. The browser fixture confirmed roles refresh and return to Roles observed, role-change filtering without a kick in view, and announcement outcome selection with a loaded-page count. The automated suites cover receipt semantics, phase transitions, server scoping, and draft retention without live Discord writes.

## Announcement repair and example tickets

**Verification:** 287 tests, lint, typecheck, and the production build passed. The browser fixture displayed Draft off and opened, claimed, closed, and reopened a synthetic ticket. The production build was checked to exclude ticket UI labels. Production deployment is tracked separately by this commit and its Cloudflare check.

- Announcement repair: guide an operator from Announcements delivery readiness or a draft preflight warning to the right next step. Distinguish receiver, per-server intake, dispatcher and Gateway conditions. When the bot is known to be absent, open Setup for that server separately without losing the draft. Navigating does not retry or send a post, change settings, or add a provider read.
- Ticket intake: the [example ticket workflow](../../ticket-intake-fixture.md) exercises open, claim, close, and reopen in synthetic fixture data only. Keep it out of the live dashboard and do not add ticket storage, transport, or Discord actions.

## Banner quality and permission-scope handoff

**Verification:** All 295 tests passed, lint and typecheck completed, and the production build succeeded. The browser fixture confirmed no Fit upscaling at desktop width or page overflow on mobile; exact-output tests independently verify native dimensions and lossless bytes.

Use [banner quality checks](../../banner-quality-checks.md) for exact-size reproduction and the codec/raster distinction. The editor labels the current exact WebP separately from its editable preview and does not show an older exact image as the current draft. Fit avoids enlarging a smaller banner, while 1:1 uses one CSS pixel per image pixel. Missing typography spaces stay blank instead of falling back to visible punctuation.

Setup now distinguishes the server-wide permission check from channel overrides and links eligible operators to Roles & Permissions for the same server. This is read-only guidance, not proof the bot can post to a particular channel. Neither improvement changes guild activation, saved draft settings, or Discord permissions.
## First operator slice

- Setup: make the current installation and permission observations legible and point operators toward a concrete next step.
- Announcements: separate configured receiver, managed connection evidence, per-guild intake, dispatcher allowance, saved rules, and confirmed Discord outcomes.
- Members: don't display stale access results when the selected member, channel, or role changes.
- Owner workspace: distinguish managed/external/unconfigured receivers without claiming an external connection. An attempt count, or an accepted response missing a Discord message ID, is not a receipt.

Use fixture accounts or mocked Discord for write flow tests. Compare the build output with current production only through non-destructive checks. Do not promote a guild, post a test announcement, or apply a role as part of a readiness release.

## Follow-on slices

1. Staff review (fixture-only): [fixture-only Case preview and production decision gates](../../staff-case-visibility.md). Open a synthetic preview from an existing moderation audit row. No live case interface, transport, case storage, private notes, or Discord actions. All 269 tests, lint, typecheck and the production build passed. Brave verified the synthetic reference, keyboard open and close, and return focus. The production bundle was checked for absence of the example-case control and dialog labels; no real case data or Discord actions were used.
2. Scoped role/log follow-through: role observation freshness and role/channel audit filters are in the live operations batch above. Future work must retain the same authority and server isolation.
3. Production ticket intake: blocked until [the ticket decisions](../../ticket-intake-fixture.md#decisions-required-before-production) are approved and verified. Leave broad integrations and paid infrastructure out unless required and approved.

## Evidence expected at handoff

Update this page's current slice or link its release record before handing off. Keep evidence and the next proposed slice separate.

- **Revision and release state:** Record the branch and commit, merge status, Cloudflare build/deployment status and Worker version, and any separately verified guild activation. Mark skipped, pending, or unknown states explicitly.
- **Observed evidence:** Record exact commands, fixtures or mocks used, results, and any known failures. Give the entry point and exact reproduction steps, expected and observed behavior, and the time and result of any authorized read-only production smoke. Local tests, a successful build, and a production smoke are separate evidence.
- **Scope and boundaries:** State what changed and what did not, including any changes to provider permissions or retention. Record whether any live Discord actions occurred. Use synthetic names or redacted evidence: never record tokens, secret values, private audit reasons, identifying details, or unsanitized provider responses.
- **Next slice:** State the first remaining action, its dependency or blocker, and how to verify it. Do not present proposed or unverified work as released.

Preserve other worktrees, existing Cloudflare configuration, and the current rollout. See [release gates](../../community-release-gates.md), [Gateway readiness](../../community-gateway-readiness.md), and [interface conventions](../../interface-conventions.md).
