#!/usr/bin/env node
// Explicit, non-destructive registration. POST upserts only the named command.
const { DISCORD_APPLICATION_ID: application, DISCORD_BOT_TOKEN: token } = process.env;
const [scope, guild] = process.argv.slice(2);
const snowflake = value => typeof value === 'string' && /^\d{17,20}$/.test(value);
if (!snowflake(application) || !token || !(
  (scope === '--global' && guild === undefined) || (scope === '--guild' && snowflake(guild))
)) {
  console.error('Set DISCORD_APPLICATION_ID and DISCORD_BOT_TOKEN. Specify --global or --guild <test guild ID>.');
  process.exit(1);
}
const endpoint = 'https://discord.com/api/v10/applications/' + application
  + (scope === '--guild' ? '/guilds/' + guild : '') + '/commands';
const body = {
  name: 'setup', description: 'Check Intendant permissions and open server setup',
  type: 1, default_member_permissions: '32',
  ...(scope === '--global' ? { integration_types: [0], contexts: [0] } : {}),
};
const response = await fetch(endpoint, {
  method: 'POST',
  headers: { Authorization: 'Bot ' + token, 'Content-Type': 'application/json' },
  body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(15_000),
});
if (!response.ok) {
  console.error('Discord setup command registration failed (HTTP ' + response.status + ').');
  process.exit(1);
}
const command = await response.json();
if (command.name !== 'setup' || !snowflake(command.id)) throw new Error('Unexpected command registration response.');
console.log('Registered /setup (' + scope.slice(2) + '). Existing commands were not replaced.');
