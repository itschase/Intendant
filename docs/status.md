# Current release and open checks

Verified production baseline: [PR #60](https://github.com/itschase/Intendant/pull/60) (80660d5). The release check passed, the corresponding Cloudflare deployment served 100% of traffic, and the dashboard assets loaded with the announcement editor, test controls, and version history. The signed-out history route returned 401. These checks did not verify an actual member event or a guild's delivery settings. The release used additive D1 migration 0037. See [project assessment](agent-project-assessment.md) for source findings and [workflow acceptance](workflow-depth-review.md) for walkthroughs.

| Area | What is known | What still needs live evidence |
| --- | --- | --- |
| Welcome, Goodbye, Boost, Ban | The editor and history are shipped. The external gateway is the supported receiver. Activation is per server and is not inferred from the release. | Approved external Intendant receiver, bounded Goodbye wake/recovery, per-server intake and delivery activation, then a confirmed receipt for each event type. |
| Embed Studio and banners | Editor, revisions, preview and publishing code are present. Exact generated banner output uses lossless WebP. | Representative fonts, transparency, 1:1 output and Discord display; authorized send-path checks as needed. |
| Creator Hub | Automatic refresh exposes per-feed recorded status and keeps the previous cards when a source fails. | A live check for each provider with valid configuration; a pasted URL alone is not evidence of feed support. |
| Social Alerts | Composer and delivery history work in fixtures; linked posts and in-place edits use recorded receipt and destination evidence. | Provider-specific subscriptions, real event-to-post verification, and any replay work not already separately verified. |
| Server management | Setup, roles, permissions and audit are separate views. Native audit is a bounded Discord read, not a complete case-management history. | Any new Discord role, moderation, or other mutation requires its own approval and verification. The example ticket workflow is fixture-only. |
| Cloudflare usage | Normal builds reject the retired Gateway, unexpected cron additions, and announcement delivery on by default. The tracked configuration registers daily Creator Hub and five-minute YouTube reconciliation schedules; it does not register a minute announcement poll. | Check the shared account's actual usage before starting any stateful pilot. The build check is not live monitoring. |

The **EF Limited Presence** Windows app belongs to the separate Everfall Limited Watcher bot. It does not restore Intendant's Gateway or member announcements.

For the next release, update this page only with confirmed changes. Keep fixture evidence, merge, deployment, per-server activation, and live receipts distinct. See the [release archive](archive/README.md) for previous checks and the [research index](research/README.md) for proposals.
