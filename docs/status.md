# Current release and open checks

Current verified release: [PR #24](https://github.com/itschase/Intendant/pull/24), merge `c94a720`, built successfully and serves 100% of production traffic. It follows [PR #23](https://github.com/itschase/Intendant/pull/23) (`3d6241d`). Both passed GitHub verification. Live home, health, dashboard JavaScript and session endpoints returned HTTP 200. The single existing daily Creator Hub trigger is unchanged; no live Discord send was used to verify this release. See [workflow acceptance](workflow-depth-review.md) for feature walkthroughs.

| Area | What is known | What still needs live evidence |
| --- | --- | --- |
| Welcome, Goodbye, Boost, Ban | The editor and history are shipped. Automatic delivery is **off** in the production configuration. The old Cloudflare Gateway is retired. | Approved external Intendant receiver, bounded Goodbye wake/recovery, per-server intake and delivery activation, then a confirmed receipt for each event type. |
| Embed Studio and banners | Editor, revisions, preview and publishing code are present. Exact generated banner output uses lossless WebP. | Representative fonts, transparency, 1:1 output and Discord display; authorized send-path checks as needed. |
| Creator Hub | Automatic refresh exposes per-feed recorded status and keeps the previous cards when a source fails. | A live check for each provider with valid configuration; a pasted URL alone is not evidence of feed support. |
| Social Alerts | Composer and delivery history work in fixtures; linked posts and in-place edits use recorded receipt and destination evidence. | Provider-specific subscriptions, real event-to-post verification, and any replay work not already separately verified. |
| Server management | Setup, roles, permissions and audit are separate views. Native audit is a bounded Discord read, not a complete case-management history. | Any new Discord role, moderation, or other mutation requires its own approval and verification. The example ticket workflow is fixture-only. |
| Cloudflare usage | Normal builds reject the retired Gateway, unexpected cron additions, and announcement delivery on by default. The verified follow-up build uses 167,477 gzip bytes of initial dashboard JavaScript. | Check the shared account's actual usage before starting any stateful pilot. The build check is not live monitoring. |

The **EF Limited Presence** Windows app belongs to the separate Everfall Limited Watcher bot. It does not restore Intendant's Gateway or member announcements.

For the next release, update this page only with confirmed changes. Keep fixture evidence, merge, deployment, per-server activation, and live receipts distinct. See the [release archive](archive/README.md) for previous checks and the [research index](research/README.md) for proposals.
