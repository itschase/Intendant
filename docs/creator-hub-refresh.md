# Creator Hub daily refresh

The Creator Hub checks opted-in automatic sources at 06:25 UTC. Link-only and manually curated sections are not fetched. The dashboard shows when the last source check and last successful refresh occurred. Opt out from the Creator Hub instead of removing a channel message to stop source checks. Removing every automatic source also pauses future checks; add a supported source and explicitly resume to restart them.

After explicitly publishing a saved hub, its exact bot message receipt is bound to that hub. Routine refreshes update that message in place, with mentions disabled. A removed message, a message edited outside this workflow, or a changed draft needs a new explicit publication. An incomplete provider check preserves that source's existing cards. The daily worker cannot create a message or update an unverified receipt.

## Resource bounds

One Cloudflare cron per day, one indexed due-row lookup if nothing is enabled, and up to four due hubs and 24 outbound requests per invocation. No always-on process, new Durable Object, live provider connection, or per-guild timer. Charges are limited to that scheduled Worker invocation and indexed queries/updates on candidates; the provider's transient errors are not immediately retried. Previously verified provider metadata is cached for up to seven days to keep routine feeds cheap. Oldest due work is selected first. If more than four hubs are due, or remote requests exhaust the cap, untreated hubs can carry over to the next run. At larger scale shard the work into explicit quota-budgeted batches; do not increase scan frequency without measuring available account capacity.

Production requires additive migration 0031 before activating the daily trigger. This scheduler does not start or change community announcements.
