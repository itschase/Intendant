
### Reaction Roles pilot gate

The host may opt in a comma-separated subset of already keyed guilds via INTENDANT_REACTION_ROLE_GUILDS. This enables GUILD_MESSAGE_REACTIONS without requesting Message Content; the Worker separately needs COMMUNITY_REACTION_ROLES_ENABLED=true and guild intake opt-in. Sign and persist the normal reaction grant before checkpointing only for a configured guild. Do not store unconfigured reactions. Single removals and both bulk removal variants cancel pending grants without guessing individual actors or taking roles away. Before applying a grant the Worker rechecks the member, bot-authored message, live reaction, current rule and role safety. A definite 429 returns the item to the queue after the shared backoff; an ambiguous mutation is not replayed. Confirm custom/Unicode paths and the exact-member reaction cursor in an approved live test before enabling delivery.

References: [Gateway reaction events](https://docs.discord.com/developers/events/gateway-events#message-reaction-add), [Get Reactions](https://docs.discord.com/developers/resources/message#get-reactions).

### Statistics Channel refresh

Saved counters may be scheduled separately from private stats collection or Gateway intake. The existing minute tick does not rename them unless COMMUNITY_COUNTER_REFRESH_ENABLED=true and the owner has saved an interval. Confirm the first name manually and use dedicated public voice channels. The scheduler revalidates owner and channel, does nothing for unchanged counts, and pauses instead of overwriting an outside name change. A definite 429 uses the shared Discord backoff; an unconfirmed write needs manual reconciliation.


### Cloudflare-hosted announcement pilot

Production uses one SQLite Durable Object for shard 0. The receiver immediately dispatches new Welcome, Boost, and Ban events for the server set by the COMMUNITY_GATEWAY_GUILD_ID variable. Goodbye is held briefly to distinguish a ban from an ordinary departure. The minute schedule wakes the receiver and rechecks the queue for unsent work and retries. The receiver uses the existing Worker bot token, verifies Discord's single-shard session budget before identifying, and rotates resumable connections before Cloudflare's outbound keepalive cap. No token export, public intake root, new service, or user computer is required. Discord Server Members Intent is required; Message Content and presence intents are not requested. The receiver enables intake only for the selected guild when that guild has an enabled canonical rule and does not change notification templates, destinations, or event switches. Stop new managed reception and dispatch with COMMUNITY_ANNOUNCEMENTS_ENABLED=false and leave job history intact. A healthy heartbeat proves connection, not a delivered message.

### Reading the workspace status

Keep the receiver, intake, dispatcher, and saved event rule distinct. Managed receiver health reflects the connection check for the configured guild. External intake credentials only prove that the endpoint is configured; the owner workspace cannot confirm an external listener is connected. A configured receiver cannot dispatch for a guild outside the deployment scope. The preview and save actions do not post to Discord. An attempted send, including one with an unconfirmed outcome, is not a delivery receipt: use the recorded Discord message ID as the confirmation signal.
