# Network destinations for Social Alerts

On a saved alert, open **Network destinations**. Choose an active server in the same Server Network, a destination channel, and any roles to notify. The operator must be a Discord owner or Administrator in both servers, and Intendant must have verified access. The primary alert keeps its own destination. Intendant posts to each enabled target in its own channel as a bot, with only that server’s selected roles permitted.

Saving a destination copies the source alert’s current message, filters, and delivery settings. Re-save deliberately when you want later source edits to replace those settings. Paused destinations stay paused unless **Enable delivery** is selected. Pausing or disconnecting a network edge stops that edge’s destinations; connecting the servers again does not resume them. A matching native alert takes precedence to avoid double posting.

Network deliveries run concurrently in pairs. Each target has independent cooldown, deduplication and history in that server’s Social Alerts workspace. Manual tests and historical posts act on their selected rule, not every configured server. New destinations do not backfill old events. A rule supports up to five network destinations and up to ten explicit roles per destination; `@everyone` is never accepted.

Apply migration `0044_network_social_routes.sql` before the updated Worker. Its destination records keep the legacy `enabled` column off, so reverting the Worker cannot enable unintended network delivery. No migration, staging traffic, or live Discord messages are needed for local verification.
