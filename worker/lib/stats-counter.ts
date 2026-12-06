import { isCounterNameTemplate, renderCounterName, type CounterPreview } from '../../shared/community-stats';
import { DISCORD_PERMISSIONS, fetchDiscordGuildLiveContext, type FetchLike } from './discord-api';
import { isValidSnowflake } from './http';
import { parseRawBits } from './roles';
import type { Env } from '../types';

const api = 'https://discord.com/api/v10';
const manageChannels = 1n << 4n;
const connect = 1n << 20n;
const view = DISCORD_PERMISSIONS.VIEW_CHANNEL;
export const statsCounterCooldownMs = 10 * 60_000;

export class StatsCounterError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function previewStatsCounter(env: Env, guildId: string, channelId: string,
  template: string, fetcher: FetchLike, confirmedOwnerId?: string): Promise<CounterPreview> {
  if (!isValidSnowflake(channelId) || !isCounterNameTemplate(template)) {
    throw new StatsCounterError(400, 'Include {count}, {online}, or {boosts} in a channel name without control characters.');
  }
  const context = await fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher);
  if (context.status !== 'ok' || context.guild?.id !== guildId || !context.botMember || !context.channels) {
    throw new StatsCounterError(503, 'Could not verify this server and its channels with Discord.');
  }
  if (confirmedOwnerId && context.guild.owner_id !== confirmedOwnerId) {
    throw new StatsCounterError(403, 'The authorized owner changed. Preview the current channel and re-enable automatic refresh.');
  }
  const channel = context.channels.find((item) => item.id === channelId);
  const everyone = channel?.permission_overwrites?.find((item) => item.id === guildId && item.type === 0);
  if (channel?.type !== 2 || !channel.name || channel.permission_overwrites?.length !== 1 || !everyone ||
      (parseRawBits(everyone.allow) & view) !== view || (parseRawBits(everyone.deny) & connect) !== connect ||
      (parseRawBits(everyone.deny) & (view | manageChannels)) !== 0n) {
    throw new StatsCounterError(409, 'Choose a dedicated public voice channel with View Channel allowed and Connect denied for @everyone, with no other overwrites.');
  }
  const roleIds = new Set([guildId, ...context.botMember.roles]);
  const permissions = context.guild.roles.filter((role) => roleIds.has(role.id))
    .reduce((flags, role) => flags | parseRawBits(role.permissions), 0n);
  if ((permissions & (manageChannels | DISCORD_PERMISSIONS.ADMINISTRATOR)) === 0n &&
      (parseRawBits(everyone.allow) & manageChannels) === 0n) {
    throw new StatsCounterError(403, 'Intendant needs Manage Channels in the selected channel.');
  }

  const countResponse = await fetcher(`${api}/guilds/${guildId}?with_counts=true`, {
    headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` }, signal: AbortSignal.timeout(4000),
  }).catch(() => null);
  const data = (countResponse?.ok ? await countResponse.json().catch(() => null) : null) as
    { id?: string; approximate_member_count?: number; approximate_presence_count?: number; premium_subscription_count?: number } | null;
  const proposedName = data?.id === guildId ? renderCounterName(template, {
    '{count}': data.approximate_member_count, '{online}': data.approximate_presence_count, '{boosts}': data.premium_subscription_count,
  }) : null;
  if (proposedName === null) throw new StatsCounterError(503, 'Discord did not supply all counts used in this channel name.');
  if (!proposedName || proposedName.length > 100) throw new StatsCounterError(400, 'The generated channel name must be 1 to 100 characters.');
  return { channelId, currentName: channel.name, proposedName, approximateMembers: data?.approximate_member_count ?? null };
}

/** Confirm an explicit dry run. Never retry an attempted rename automatically. */
export async function applyStatsCounter(env: Env, guildId: string, template: string, expected: CounterPreview,
  fetcher: FetchLike, now: number) {
  const live = await previewStatsCounter(env, guildId, expected.channelId, template, fetcher);
  if (live.currentName !== expected.currentName || live.proposedName !== expected.proposedName) {
    throw new StatsCounterError(409, 'Discord changed since the preview. Preview the rename again.');
  }
  const changesName = live.currentName !== live.proposedName;
  const claim = await env.DB.prepare(`INSERT INTO community_stats_counters
      (guild_id, channel_id, template, expected_name, next_attempt_at, outcome)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (guild_id, channel_id) DO UPDATE SET template = excluded.template,
      expected_name = excluded.expected_name, next_attempt_at = excluded.next_attempt_at, outcome = excluded.outcome
    WHERE community_stats_counters.next_attempt_at <= ?`)
    .bind(guildId, live.channelId, template, live.proposedName, now + statsCounterCooldownMs, changesName ? 'pending' : 'ready', now).run();
  if (claim.meta.changes !== 1) throw new StatsCounterError(429, 'A counter change is pending or was attempted recently.');
  if (!changesName) return;
  const result = await fetcher(`${api}/channels/${live.channelId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json',
      'X-Audit-Log-Reason': 'Intendant owner confirmed Statistics Channel rename' },
    body: JSON.stringify({ name: live.proposedName }), signal: AbortSignal.timeout(4000),
  }).catch(() => null);
  const data = (result?.ok ? await result.json().catch(() => null) : null) as { id?: string; name?: string } | null;
  const confirmed = data?.id === live.channelId && data.name === live.proposedName;
  await env.DB.prepare('UPDATE community_stats_counters SET outcome = ? WHERE guild_id = ? AND channel_id = ? AND next_attempt_at = ?')
    .bind(confirmed ? 'ready' : 'uncertain', guildId, live.channelId, now + statsCounterCooldownMs).run();
  if (!confirmed) throw new StatsCounterError(502, 'The rename was not confirmed. Check the live channel before trying again.');
}
