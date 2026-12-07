# Cloudflare usage release gate

The production build rejects changes that reactivate the retired Intendant Durable Object gateway, call its binding, add a new Durable Object or an unexpected cron, or turn announcement delivery on by default. GitHub and Cloudflare Workers Builds both run the build gate. The retired class remains deployed only to clear any old alarm; this change does not delete it, start a connection, add a schedule, or change live flags.

A quiet, outbound Discord WebSocket can keep a Durable Object resident. At 128 MB allocated, an all-day connection uses about 11,060 GB-seconds. That is roughly 85% of the 13,000 GB-second daily free allowance across the account. Two such connections can exhaust it even with very few events. The future Discord receiver belongs outside Durable Objects, with signed event intake and bounded, guild-scoped work.

Before any proposal to add or change a connection, trigger, or stateful service:
1. Count all environments and app namespaces on the shared account, including idle runtime, retries, and alarm fan-out. Show steady and worst-case daily demand, then reserve at least 30% headroom for monitoring and essential delivery.
2. Test that optional activity can stop without disabling store scans or announcement delivery. Verify bounded retries and the no-work case. No test should connect to live Discord.
3. Compare deployed settings, actual Workers Builds logs, and per-namespace billing duration. Treat the dashboard’s request count and D1 rows as separate meters. Investigate above 70%; stop expanding or restart activity only after restoring headroom. Avoid account-wide kill switches that would also disable essential services.

This gate protects the normal Intendant build pipeline. It does not police dashboard edits, direct Wrangler deploys that skip the build, or a different repository such as Everfall Watcher; those need their own settings controls. It is not a production usage alert. The only product schedule allowed by the gate is the bounded daily Creator Hub job. An on-demand Hub check uses the same request cap, one selected server, and a cooldown; it does not add a schedule. No monitoring schedule is added.

References: [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [outbound connections keep objects alive](https://developers.cloudflare.com/changelog/post/2026-06-19-outbound-connections-keep-dos-alive/).
