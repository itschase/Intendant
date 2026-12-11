# Server Network

Open **Server Network** on the primary server, create or open its network, and choose an installed server from the picker. If you own or have Discord **Administrator** on both servers, choose **Connect servers**. Intendant checks current human authority and bot Administrator access on both servers during that action. **Connect now** completes an older request in either direction under the same checks. Repeating a successful request returns the existing connection. Use **Check connection health** on an accessible peer to see a fresh installation and permission check.

For a connection that needs another operator’s approval, a server owner can choose **Request connection**. The peer owner accepts from their own workspace. Connecting does not change Discord permissions, send messages, add the bot to a server, or enable sharing, role sync, or alert delivery.

The **Network servers** overview at the top of the primary server’s workspace lists connected servers, pending requests, and paused links. **Manage connection** finds that server’s connection controls without switching dashboards. Directory sharing does not change this view or an administrator’s access to a connected server.

Connections start private. For a network directory listing, the primary owner must allow that peer and the peer owner must opt in. Administrators in the same network can see listings only when their own connection is opted in (or when they own the network). A listing includes only the Discord server name captured on opt-in and the server ID. The directory is never public. It does not publish invite links.

Either owner can pause or disconnect. Pausing clears both directory approvals. The primary owner can request resumption; the peer owner must accept again. There are no background jobs, Discord mutations, or new Durable Objects for this feature. An active connection does not authorize role sync or network publishing.

Deploy additive migration 0024_network_console.sql before serving the Network route. Older Workers leave the new tables untouched; rolling back Worker code does not revert this data.
## Directional role sync

The source owner proposes a source and target role for an active connection. The target owner approves the exact mapping and can use **Preview role sync** for one member. A qualifying preview offers **Apply role**. Intendant rechecks both owners, the exact member in both servers, the mapping and the neutral-participation role policy before granting the role. The grant is add-only. The preview does not add a role or create a grant attempt. Each target server can run up to 20 previews per hour. The preview and apply limits are independent.

Intendant allows up to 20 checks per target server per hour, with one role-add request per successful check. If Discord does not confirm the write, check the member directly in Discord. An ambiguous attempt is not automatically replayed. Either side can remove a mapping. Pausing or disconnecting revokes the mappings, and reconnecting needs fresh approvals.

In **Server Network → Recent role checks**, the destination owner can explicitly load the latest 20 recorded checks from the past 24 hours. **Completed** means the target role was added or already present; **Unconfirmed** means check Discord before taking further action. This is a short activity window, not a journal of connection or mapping changes. It does not reveal member, mapping, or peer identifiers. Loading or filtering does not run another role check, and the list stays still until you refresh it. If a refresh fails, the last loaded checks and filter remain visible with their original timestamp. Signing out, losing server access, or switching servers clears the list.

Deploy migration 0028_network_role_sync.sql after 0024_network_console.sql and before deploying the role sync route.

An operator who currently owns both connected servers can load and save up to four named draft rules for that connection and direction in **Role sync**. The editor rehearses explicit membership evidence and checks rules against visible approved mappings. The draft has an independent revision and stays inert. It becomes unavailable when the link is paused or disconnected, and becomes available again when the same directional link is restored and ownership is verified. Migration `0053_network_role_rule_drafts.sql` adds storage for drafts and role preview limits.

## Network feature release checklist

- **Social Alerts → Network destinations:** choose each server’s channel and optional role mentions independently. Destinations are off until configured and do not resume silently after a disconnect. [Setup and delivery behavior](network-social-alerts.md).
- **Server Network → Event logging:** opt into join, leave, ban, or unban logs and choose a verified restricted channel in the current or directly linked server. Resume each suspended cross-server route explicitly after the connection returns. [Logging behavior and limits](network-event-logging.md).
- **Server Network → Network and server profiles:** manage private display names, descriptions, and the network accent. These settings do not change the Discord bot’s profile, publish invites, or create public listings.
- **Channel Directory → Sticky notices:** pilot only, off by default. The existing paired Windows announcement receiver is not enough to activate it. See [gateway and privacy prerequisites](research/CHANNEL-AUTOMATION-CONTRACT.md).

Before merging a release that includes the corresponding routes, stage additive migrations `0044_network_social_routes.sql`, `0046_network_event_logging.sql`, `0047_sticky_messages.sql`, and `0048_network_profiles.sql` in numeric order. Verify the previous Worker remains compatible with the expanded schema. Require the protected GitHub build check and rehearse multi-server Discord settings with disposable servers before enabling a pilot. Do not enable mirroring, general channel actions, or role removal by inference from a network connection.
