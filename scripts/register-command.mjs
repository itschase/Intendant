#!/usr/bin/env node
/**
 * Manual test-guild slash command registration for Intendant Phase 0.
 * Never invoked automatically on Worker startup.
 *
 * Required environment variables:
 *   DISCORD_APPLICATION_ID - Staging Discord application ID
 *   DISCORD_BOT_TOKEN      - Staging Discord bot token (never committed)
 *   DISCORD_TEST_GUILD_ID  - Target disposable test guild snowflake ID
 */

const applicationId = process.env.DISCORD_APPLICATION_ID;
const botToken = process.env.DISCORD_BOT_TOKEN;
const guildId = process.env.DISCORD_TEST_GUILD_ID;

if (!applicationId || !botToken || !guildId) {
  console.error(
    'Missing required environment variables: DISCORD_APPLICATION_ID, DISCORD_BOT_TOKEN, DISCORD_TEST_GUILD_ID',
  );
  process.exit(1);
}

if (!/^\d{17,20}$/.test(applicationId) || !/^\d{17,20}$/.test(guildId)) {
  console.error('DISCORD_APPLICATION_ID and DISCORD_TEST_GUILD_ID must be valid Discord snowflake IDs.');
  process.exit(1);
}

const commandPayload = [
  {
    name: 'intendant',
    description: 'Intendant Phase 0 server diagnostics',
    type: 1,
    default_member_permissions: '32', // MANAGE_GUILD
    dm_permission: false,
    contexts: [0], // Guild only
    options: [
      {
        name: 'check',
        description: 'Run a private installation and permission diagnostic for this server',
        type: 1, // SUB_COMMAND
      },
      {
        name: 'preview',
        description: 'Preview a saved announcement privately without posting to any channel',
        type: 1, // SUB_COMMAND
        options: [
          {
            name: 'event',
            description: 'Announcement event to preview',
            type: 3, // STRING
            required: false,
            choices: [
              { name: 'Welcome', value: 'join' },
              { name: 'Goodbye', value: 'leave' },
              { name: 'Boost', value: 'boost' },
              { name: 'Ban', value: 'ban' },
            ],
          },
        ],
      },
    ],
  },
];

const endpoint = `https://discord.com/api/v10/applications/${applicationId}/guilds/${guildId}/commands`;

const response = await fetch(endpoint, {
  method: 'PUT',
  headers: {
    Authorization: `Bot ${botToken}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(commandPayload),
});

if (!response.ok) {
  const errorText = await response.text();
  console.error(`Failed to register /intendant check (HTTP ${response.status}): ${errorText}`);
  process.exit(1);
}

const registered = await response.json();
console.log(
  `Registered ${Array.isArray(registered) ? registered.length : 1} guild command(s) on guild ${guildId}.`,
);
