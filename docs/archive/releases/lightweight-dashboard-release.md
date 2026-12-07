# Lightweight dashboard release

These are production build bytes, not a network speed or Cloudflare bill estimate. Measured with the same lockfiles, Node, Vite, and gzip defaults.

| Initial dashboard | JavaScript bytes | Gzip bytes |
| --- | ---: | ---: |
| Previous production build | 810,187 | 220,210 |
| Deferred workspaces | 638,114 | 183,004 |

The initial gzip download is **16.9% smaller** than the previous release. Activity, Appearance, Members, Moderation, Notifications, Roles, Stats, and Statistics Channels load on demand. Home and Setup still load normally. A route that cannot load leaves the sidebar available and offers a manual refresh.

The production build now rejects initial dashboard JavaScript above **680,000 raw bytes or 195,000 gzip bytes**. The check counts the entry script, module preloads and all static script dependencies, excluding on-demand route chunks. Rejecting an unmeasured eager module keeps the budget honest. Run `node --test scripts/check-dashboard-budget.test.mjs` to exercise it.

Appearance also gets the bot profile and installation result from one authorized Discord inspection. It avoids re-fetching the guild and bot membership or loading unused channels just to display the profile. The successful owner fixture makes **two guild-specific Discord reads instead of five**, excluding the unchanged authorization lookup. Existing retries and failed-access behavior still apply. No new cron, storage, database migration, or Discord write.
