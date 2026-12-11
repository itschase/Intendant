# Server Network

Open **Server Network** on the primary server, create or open its network, and choose an installed server from the picker. If you have Discord **Administrator** on both servers, choose **Connect servers**. Intendant checks your current access and both bot installations before it creates the link. You can also finish an older pending request with **Connect now** when you administer both servers.

For a connection that needs another operator’s approval, a server owner can choose **Request connection**. The peer owner accepts from their own workspace. Connecting does not change Discord permissions, send messages, add the bot to a server, or enable sharing, role sync, or alert delivery.

Connections start private. For a network directory listing, the primary owner must allow that peer and the peer owner must opt in. Administrators in the same network can see listings only when their own connection is opted in (or when they own the network). A listing includes only the Discord server name captured on opt-in and the server ID. The directory is never public. It does not publish invite links.

Either owner can pause or disconnect. Pausing clears both directory approvals. The primary owner can request resumption; the peer owner must accept again. There are no background jobs, Discord mutations, or new Durable Objects for this feature. An active connection does not authorize role sync or network publishing.

Deploy additive migration 0024_network_console.sql before serving the Network route. Older Workers leave the new tables untouched; rolling back Worker code does not revert this data.
## Directional role sync

The source owner proposes a source and target role for an active connection. The target owner approves the exact mapping. Only the target owner can run an individual membership check and role grant. Intendant verifies both owners with Discord, confirms the same member in both servers, and applies the existing neutral-participation role policy before requesting a role add. Roles are never removed. No pollers, reconnects, automatic retries, or background scans are used.

Intendant allows up to 20 checks per target server per hour, with one role-add request per successful check. If Discord does not confirm the write, check the member directly in Discord. An ambiguous attempt is not automatically replayed. Either side can remove a mapping. Pausing or disconnecting revokes the mappings, and reconnecting needs fresh approvals.

In **Server Network → Recent role checks**, the destination owner can explicitly load the latest 20 recorded checks from the past 24 hours. **Completed** means the target role was added or already present; **Unconfirmed** means check Discord before taking further action. This is a short activity window, not a journal of connection or mapping changes. It does not reveal member, mapping, or peer identifiers. Loading or filtering does not run another role check, and the list stays still until you refresh it. If a refresh fails, the last loaded checks and filter remain visible with their original timestamp. Signing out, losing server access, or switching servers clears the list.

Deploy migration 0028_network_role_sync.sql after 0024_network_console.sql and before deploying the role sync route.
