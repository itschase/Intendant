
### Reaction Roles pilot gate

The host may opt in a comma-separated subset of already keyed guilds via INTENDANT_REACTION_ROLE_GUILDS. This enables GUILD_MESSAGE_REACTIONS without requesting Message Content; the Worker separately needs COMMUNITY_REACTION_ROLES_ENABLED=true and guild intake opt-in. Sign and persist the normal reaction grant before checkpointing only for a configured guild. Do not store unconfigured reactions. Single removals and both bulk removal variants cancel pending grants without guessing individual actors or taking roles away. Before applying a grant the Worker rechecks the member, bot-authored message, live reaction, current rule and role safety. A definite 429 returns the item to the queue after the shared backoff; an ambiguous mutation is not replayed. Confirm custom/Unicode paths and the exact-member reaction cursor in an approved live test before enabling delivery.

References: [Gateway reaction events](https://docs.discord.com/developers/events/gateway-events#message-reaction-add), [Get Reactions](https://docs.discord.com/developers/resources/message#get-reactions).
