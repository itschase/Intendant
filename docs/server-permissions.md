# Server Administrator requirement

Intendant requires the **Administrator** Discord permission in each server it manages. Administrator is checked for the bot, not the signed-in operator. Existing operator authorization, Discord role hierarchy, and the approval-only site gate still apply.

When the bot loses Administrator, the server's dashboard offers **Overview**, **Issues**, and **Setup**. Direct links and feature API calls are blocked as well. The server's saved configuration is kept. Other servers are checked independently.

In Discord, go to **Server Settings → Roles**, select the role assigned to Intendant, and restore **Administrator**. In Intendant, open **Setup** and run the permission check again. A failed Discord verification is shown separately from a confirmed removal.

## Release and test

1. Deploy through the protected main branch after the required checks pass. The production Wrangler configuration sets `REQUIRE_BOT_ADMINISTRATOR=true`; use the same setting for a staging exercise.
2. With the application ID and bot token set in the operator's environment, register only the named recovery command: `node scripts/register-setup-command.mjs --guild TEST_GUILD_ID`. For general availability run `node scripts/register-setup-command.mjs --global`. This script upserts only `/setup`; it does not overwrite other Discord commands.
3. In a disposable server, remove Administrator from every role assigned to Intendant. Verify the recovery pages and private `/setup`, then verify that feature pages and new automated deliveries are blocked. Repeat in another server with Administrator still intact to check isolation.
4. Restore Administrator and recheck in Setup. Confirm feature access is back and a **new** join/leave event can deliver. A member event observed while Intendant knows the server is blocked is not queued for replay.

Do not test by removing permissions from a live community or from the private application review server.
