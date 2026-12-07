# Server Network

Open **Server Network** as the Discord server owner. Create a named network, then enter a peer server ID and request a connection. The peer owner accepts from their own server workspace. A request does not change Discord permissions, send messages, join either server, or share member data.

Connections start private. For a network directory listing, the primary owner must allow that peer and the peer owner must opt in. Owners in the same network can see listings only when their own connection is opted in (or when they own the network). A listing includes only the Discord server name captured on opt-in and the server ID. The directory is never public. It does not publish invite links.

Either owner can pause or disconnect. Pausing clears both directory approvals. The primary owner can request resumption; the peer owner must accept again. There are no background jobs, Discord mutations, or new Durable Objects for this feature. Role syncing and network publishing are separate features, not permissions implicit in a network connection.

Deploy additive migration 0024_network_console.sql before serving the Network route. Older Workers leave the new tables untouched; rolling back Worker code does not revert this data.
