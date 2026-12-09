# Current release and open checks

Verified production baseline: [PR #62](https://github.com/itschase/Intendant/pull/62) (98afefb), deployed at 20:34 UTC on December 9, 2026 at 100% traffic. The production browser rendered a synthetic 1400 × 400 lossless WebP with transparent corners, without sending to Discord or opening live drafts. [PR #61](https://github.com/itschase/Intendant/pull/61) installed the project development framework and hardened announcement delivery. See the [project assessment](agent-project-assessment.md) and [workflow acceptance](workflow-depth-review.md).

| Area | What is known | What still needs live evidence |
| --- | --- | --- |
| Welcome, Goodbye, Boost, Ban | The external Gateway delivered a real Welcome in about five seconds and a real Goodbye in the approved test server on December 9. Activation remains per server. | Boost and Ban receipts, other servers, and reconnect recovery still need separate verification. |
| Embed Studio and banners | Editor and revisions are shipped. Production exact preview verified dimensions, transparency and lossless encoding. | Representative font and Discord display checks; a working editor preview does not prove a test post. |
| Creator Hub | Automatic refresh exposes per-feed recorded status and keeps the previous cards when a source fails. | A live check for each provider with valid configuration; a pasted URL alone is not evidence of feed support. |
| Social Alerts | Composer and delivery history work in fixtures; linked posts and in-place edits use recorded receipt and destination evidence. | Provider-specific subscriptions, real event-to-post verification, and any replay work not already separately verified. |
| Server management | Setup, roles, permissions and audit are separate views. Native audit is a bounded Discord read, not a complete case-management history. | Any new Discord role, moderation, or other mutation requires its own approval and verification. The example ticket workflow is fixture-only. |
| Cloudflare usage | Normal builds reject the retired Gateway, unexpected cron additions, and announcement delivery on by default. The tracked configuration registers daily Creator Hub and five-minute YouTube reconciliation schedules; it does not register a minute announcement poll. | Check the shared account's actual usage before starting any stateful pilot. The build check is not live monitoring. |

The **EF Limited Presence** Windows app belongs to the separate Everfall Limited Watcher bot. It does not restore Intendant's Gateway or member announcements.

For the next release, update this page only with confirmed changes. Keep fixture evidence, merge, deployment, per-server activation, and live receipts distinct. See the [release archive](archive/README.md) for previous checks and the [research index](research/README.md) for proposals.
