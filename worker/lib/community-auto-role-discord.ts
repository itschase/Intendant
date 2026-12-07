import type { Env } from '../types';
import type { AutoRoleDiscord } from './community-auto-roles';
import { DISCORD_PERMISSIONS, fetchDiscordGuildLiveContext, fetchDiscordGuildMemberById, type FetchLike } from './discord-api';
import { isConfiguredValue, isValidSnowflake } from './http';
import { parseRawBits } from './roles';

export function createAutoRoleDiscord(env: Env, fetcher: FetchLike): AutoRoleDiscord {
  return {
    async load(guildId, memberId) {
      const [context, member] = await Promise.all([
        fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher),
        fetchDiscordGuildMemberById(env, guildId, memberId, fetcher),
      ]);
      if (context.status !== 'ok' || context.guild?.id !== guildId || !context.channels ||
          !context.botMember || context.botMember.user?.id !== env.DISCORD_CLIENT_ID || !member || member.user?.id !== memberId) return null;
      const botRoles = new Set([guildId, ...context.botMember.roles]);
      if (!context.guild.roles.some(role => botRoles.has(role.id) &&
          (parseRawBits(role.permissions) & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n)) return null;
      return { guild: context.guild, channels: context.channels, bot: context.botMember, member };
    },
    async add(guildId, memberId, roleId, source) {
      if (![guildId, memberId, roleId].every(isValidSnowflake) || !isConfiguredValue(env.DISCORD_BOT_TOKEN)) return 'rejected';
      try {
        const response = await fetcher('https://discord.com/api/v10/guilds/' + guildId + '/members/' + memberId + '/roles/' + roleId, {
          method: 'PUT', redirect: 'manual', signal: AbortSignal.timeout(4000),
          headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, 'X-Audit-Log-Reason': source === 'reaction' ? 'Intendant Reaction Roles' : source === 'persistent' ? 'Intendant Persistent Roles' : 'Intendant Auto Roles' },
        });
        if (response.status === 204) return 'accepted';
        if (response.status === 429) return 'throttled';
        return response.status >= 400 && response.status < 500 && response.status !== 408 ? 'rejected' : 'uncertain';
      } catch { return 'uncertain'; }
    },
  };
}
