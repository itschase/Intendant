# Intendant: next product bets and local review

Start with the [workflow parity checklist](workflow-parity-checklist.md), [operating desk roadmap](operating-desk-roadmap.md) and [branch workflow](branch-workflow.md). The local review branch is `review/intendant-workflow-depth`, stacked on `review/intendant-product-expansion` (`f440113`). That stack has since shipped in [PR #23](https://github.com/itschase/Intendant/pull/23). [Current production status](status.md) is tracked separately. Run `npm run dev -- --host 127.0.0.1 --port 4176 --strictPort` from the review checkout for a synthetic browser walkthrough.

| Workflow | What to prove |
| --- | --- |
| Creators > Campaign Briefs | Save a dated two-link brief. Try to leave with an unsaved title, keep editing, save, reload, and use the saved brief. Review and queue its bundle, then adopt it in an empty Content Bundles editor. Nothing sends. |
| Creators > Creator Hub | Pin a current post, adjust caption and order, then rotate the fixture feed. The pin stays first and the renderer shows at most three cards. |
| Community > Member Perks | Preview a member claim card without its private reward link; confirm close, find it in Archive, and reopen with the original count and limit. |
| Operations > Blueprints | Review a destination before saving. A portable Hub keeps the visible curated cards, not the active automatic connection, destinations, or permissions. For a Content Bundle, verify the exact links and primary link in the destination, then save separately without publishing. |
| Messages > Embed Studio > Sent | Search the loaded list; show a missing old receipt distinctly from a failed lookup. Load a single historical Studio receipt by ID, and verify the same lookup link in Diagnostics. |
| Community > Roles & Permissions | Compare a visible channel and manageable role with a restricted result. Unavailable evidence is not permission and the review does not mutate Discord. |
| Messages > Announcements | In the offline Worker fixture, send the signed Goodbye/Welcome event sequence against distinct destinations. Verify the receipt for each and the duplicate no-op. Record live pilot delivery separately. |

The browser fixture passed the full Campaign Briefs-to-Content Bundles handoff, including keeping edited text after cancelling a sidebar navigation. It also showed the review dialog at a 390 × 844 viewport without horizontal page overflow. In the Member Perks fixture, the preview hid the private link, confirmation closed the perk, and reopening preserved its 25-claim limit. A two-link portable bundle preview named the destination in the browser; applying it added the bundle to that workspace without sending. No provider or Discord call was used to prove these workflows.

The in-flight integration suite passed 632 tests across 125 files. It began before the portable-bundle and Member Perks commits; 39 tests across the final targeted suites, final build, strict lint, both lockfiles and the Cloudflare usage release check also passed. The built dashboard starts with 167,471 gzip bytes of JavaScript (494 bytes above the previous review), below its configured budget. No changes to the Cloudflare trigger or Durable Object configuration.

## Local feature commits

| Lane | Branch | Tip |
| --- | --- | --- |
| Campaign Briefs | `feature/intendant-campaign-briefs` | `b3dc8dd` |
| Delivery receipt search | `feature/intendant-delivery-search` | `c7c4233` |
| Blueprint destination review | `feature/intendant-blueprint-review` | `4ac9a41` |
| Creator Hub editorial controls | `feature/intendant-hub-editorial` | `fb4875d` |
| Permission Review | `feature/intendant-permissions-review` | `1de564a` |
| Destination lookup | `feature/intendant-destination-lookup` | `23270e0` |
| Portable Content Bundles | `feature/intendant-portable-bundle` | `d3eb63a` |
| Member Perks lifecycle | `feature/intendant-perks-lifecycle` | `e120792` |
| Announcement delivery proof | `feature/intendant-announcement-release-proof` | `4e4cc1f` |

Portable Content Bundles intentionally stacks on review checkpoint `76ce70b`. Other lanes start from `f440113`. Review the final integration branch for navigation wiring and cross-lane fixes.

## Ideas worth building next

| Bet | First usable slice | Stop or release gate |
| --- | --- | --- |
| **Edit a live rollout safely** | Show a diff of one reusable revision against each tracked message, control which targets adopt it, and preserve receipts across edits. | No writes until explicit approval; never recreate a missing message automatically. Pilot against fixture Discord first. |
| **Campaign launch packet** | In the existing campaign workspace, collect the creator links, message draft, brand revision, destination plan and selected member interests in a portable brief. | Export content only; never carry roles, permissions, signed links, delivery credentials, or private planning notes. |
| **Creator source health** | One page for last good fetch, reason a provider stalled, and the exact reconnect/disconnect affordance. A manual check only touches the selected source. | No coverage claim until provider authorization and a successful authorized fetch are verified. A link-only profile remains link-only. |
| **Member onboarding rehearsal** | Preview role panels, channel links and Welcome content as a selected example member, including a screened or already-enrolled scenario. | Fixture only by default. The preview must never grant a role or cause a notification. |
| **Network change ledger** | Review what was proposed, approved, applied or skipped for a linked server and show a safe follow-up. Start from existing receipts and consent records. | No cross-server reads without proven access to both sides. No permission edits in the ledger. |
| **Resource guard by workflow** | Run before/after operation-count fixtures for preview, retry and recent receipt search, with clear ceilings for rows, provider calls and outbound writes. | No new polling just to publish usage. Use Cloudflare's [query cost guidance](https://developers.cloudflare.com/d1/observability/find-expensive-queries/) and [indexed-read examples](https://developers.cloudflare.com/d1/best-practices/use-indexes/) for release checks. |

Evaluate new work by the number of operator steps it removes, not by the number of new pages. Check keyboard and narrow layouts, explicit destination choice, stale access, and meaningful recoveries before promoting a feature. Use the [project skills index](project-skills.md) for UI, access, database and release checks; add a new dependency only when the existing component or adapter cannot cover the need.

### Provider research boundary

TikTok's [Display API setup](https://developers.tiktok.com/docs/en/display-api-get-started) requires an approved app and user-authorized profile and video scopes. Keep an unconnected TikTok URL usable as a link; do not label it an automatic feed. The first automated proof should use one consenting test creator, a bounded set of recent videos, and a separate disconnect and token-expired test. Do not add app-wide live polling for this pilot.
