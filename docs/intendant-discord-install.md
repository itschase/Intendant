# Intendant installation and server discovery

In the Discord Developer Portal, enable **Guild Install**. For a Discord-provided installation link, set default Guild Install scopes to bot and applications.commands and grant **Administrator**. Enable Public Bot only if users other than the app owner should be able to install it. Intendant’s website supplies these scopes and permissions explicitly. Website sign-in uses the separate identify and guilds scopes.

If a server is missing from the account’s server list, enter its ID on the empty dashboard. The Worker verifies the signed-in user’s current membership and Owner, Administrator, or Manage Server privileges against Discord before showing it. A bot install alone does not give anyone access. Intendant independently checks its own Administrator grant; restore it and recheck if it has been removed.
