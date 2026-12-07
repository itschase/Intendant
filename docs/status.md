# Current release and open checks

Baseline reviewed: December 7, 2026. The last verified deployment before this documentation pass was [PR #16](https://github.com/itschase/Intendant/pull/16), merge `d07d112`, Worker version `164b8c4a-9643-4094-a169-c843b372ca19` at 100% traffic. A read-only Cloudflare check confirmed that same version, no cron, no intake root, and the delivery flag off. The release passed 493 tests and a production HTTP smoke; those checks did not send anything to Discord.

| Area | What is known | What still needs live evidence |
| --- | --- | --- |
| Welcome, Goodbye, Boost, Ban | The editor and history are shipped. Automatic delivery is **off** in the production configuration. The old Cloudflare Gateway is retired. | Approved external Intendant receiver, bounded Goodbye wake/recovery, per-server intake and delivery activation, then a confirmed receipt for each event type. |
| Embed Studio and banners | Editor, revisions, preview and publishing code are present. Exact generated banner output uses lossless WebP. | Representative fonts, transparency, 1:1 output and Discord display; authorized send-path checks as needed. |
| Social Alerts | Composer and delivery history work in fixtures; linked posts and in-place edits use recorded receipt and destination evidence. | Provider-specific subscriptions, real event-to-post verification, and any replay work not already separately verified. |
| Server management | Setup, roles, permissions and audit are separate views. Native audit is a bounded Discord read, not a complete case-management history. | Any new Discord role, moderation, or other mutation requires its own approval and verification. The example ticket workflow is fixture-only. |
| Cloudflare usage | Normal builds reject the retired Gateway, new cron additions, and announcement delivery on by default. The dashboard startup gzip size fell from 220,210 to 183,004 bytes in PR #16. | Check the shared account's actual usage before starting any stateful pilot. The build check is not live monitoring. |

The **EF Limited Presence** Windows app belongs to the separate Everfall Limited Watcher bot. It does not restore Intendant's Gateway or member announcements.

For the next release, update this page only with confirmed changes. Keep fixture evidence, merge, deployment, per-server activation, and live receipts distinct. See the [release archive](archive/README.md) for previous checks and the [research index](research/README.md) for proposals.
