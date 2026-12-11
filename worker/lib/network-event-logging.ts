import type { CommunityEvent } from '../../shared/community-events';
import { isNetworkLogKind, networkLogLabels, type NetworkLogOutcome } from '../../shared/network-event-logging';
import type { DiscordChannel, DiscordRole, Env } from '../types';
import { createDiscordBotMessage, discordRetryAfterSeconds, type FetchLike } from './discord-api';
import { isConfiguredValue, isValidSnowflake } from './http';
import { createServerPermissionCheck } from './server-permission-lock';

const maxEventAgeMs = 120_000;
const quietPeriodMs = 15_000;
const viewChannel = 1024n;
const staffPermissions = 8n | 32n | 8192n | 1099511627776n; // Administrator, Manage Server or Messages, Moderate Members
const validBits = (value: unknown): value is string => typeof value === 'string' && /^\d{1,40}$/.test(value);

/** No public defaults, individual allowances, or non-staff role allowances. */
function logChannelAllowedRoles(channel: DiscordChannel, guildId: string): string[] | null {
  if (channel.type !== 0 || !isValidSnowflake(channel.id) || !Array.isArray(channel.permission_overwrites) ||
      !channel.permission_overwrites.every(row => row && isValidSnowflake(row.id)
        && (row.type === 0 || row.type === 1) && validBits(row.allow) && validBits(row.deny))) return null;
  const everyone = channel.permission_overwrites.filter(row => row.type === 0 && row.id === guildId);
  if (everyone.length !== 1 || (BigInt(everyone[0].deny) & viewChannel) === 0n || (BigInt(everyone[0].allow) & viewChannel) !== 0n) return null;
  const allows = channel.permission_overwrites.filter(row => (BigInt(row.allow) & viewChannel) !== 0n);
  return allows.some(row => row.type === 1) ? null : allows.map(row => row.id);
}

export function isPrivateNetworkLogChannel(channel: DiscordChannel, guildId: string, roles: readonly DiscordRole[]): boolean {
  const allowedRoles = logChannelAllowedRoles(channel, guildId);
  const everyone = roles.filter(role => role?.id === guildId);
  return allowedRoles !== null && everyone.length === 1 && validBits(everyone[0].permissions) &&
    (BigInt(everyone[0].permissions) & 8n) === 0n && allowedRoles.every(id => roles.some(role =>
    role?.id === id && validBits(role.permissions) && (BigInt(role.permissions) & staffPermissions) !== 0n));
}

type Destination = { target_guild_id: string; channel_id: string; revision: string; next_attempt_at: number };

export async function getActiveNetworkLogRoute(env: Env, event: CommunityEvent, now: number) {
  if (!isNetworkLogKind(event.kind) || event.replayed || event.observedAt < now - maxEventAgeMs ||
      event.observedAt > now + maxEventAgeMs || event.member?.bot || !isConfiguredValue(env.DISCORD_BOT_TOKEN)) return null;
  return env.DB.prepare(`SELECT target_guild_id, channel_id, revision, next_attempt_at FROM network_event_log_settings n
    WHERE n.source_guild_id = ? AND n.kind = ? AND n.link_suspended = 0
      AND (n.target_guild_id = n.source_guild_id OR EXISTS (
        SELECT 1 FROM server_network_peers p WHERE p.owner_guild_id = n.link_owner_id
          AND p.peer_guild_id = n.link_peer_id AND p.state = 'active'))`)
    .bind(event.guildId, event.kind).first<Destination>();
}

export async function deliverNetworkEventLog(
  env: Env, event: CommunityEvent, now: number, fetcher: FetchLike = fetch, activeRoute?: Destination,
) {
  const route = activeRoute ?? await getActiveNetworkLogRoute(env, event, now);
  if (!isNetworkLogKind(event.kind) || !route || !isValidSnowflake(route.channel_id) || !isValidSnowflake(route.target_guild_id)) return;
  const sameRoute = `WHERE source_guild_id = ?1 AND kind = ?2 AND revision = ?3 AND link_suspended = 0
      AND (target_guild_id = source_guild_id OR EXISTS (
        SELECT 1 FROM server_network_peers p WHERE p.owner_guild_id = link_owner_id
          AND p.peer_guild_id = link_peer_id AND p.state = 'active'))`;
  const key = [event.guildId, event.kind, route.revision] as const;
  // A burst increments one capped counter per route revision with no Discord I/O.
  const coalesce = () => env.DB.prepare(`UPDATE network_event_log_settings
    SET coalesced_count = coalesced_count + 1 ${sameRoute}
    AND next_attempt_at > ?4 AND last_attempt_at <= ?4 AND last_attempt_at > ?4 - ?5
    AND coalesced_count < 9999`).bind(...key, now, quietPeriodMs).run();
  if (route.next_attempt_at > now) {
    await coalesce();
    return;
  }
  const claimed = await env.DB.prepare(`UPDATE network_event_log_settings
    SET next_attempt_at = ?5, last_attempt_at = ?4, last_outcome = 'unconfirmed' ${sameRoute} AND next_attempt_at <= ?4`)
    .bind(...key, now, now + quietPeriodMs).run();
  if (claimed.meta.changes !== 1) {
    await coalesce();
    return;
  }
  const finish = (outcome: NetworkLogOutcome, retryAfter = 60) => env.DB.prepare(`UPDATE network_event_log_settings
    SET last_outcome = ?, next_attempt_at = MAX(next_attempt_at, ?)
    WHERE source_guild_id = ? AND kind = ? AND revision = ? AND last_attempt_at = ?`)
    .bind(outcome, outcome === 'rate_limited' ? Math.min(Number.MAX_SAFE_INTEGER, now + retryAfter * 1000) : now,
      event.guildId, event.kind, route.revision, now).run();
  const safeFetch: FetchLike = (url, init) => fetcher(url, { ...init, redirect: 'manual' });
  // Source permissions were already checked by signed ingestion. For a linked destination, check it too.
  if (route.target_guild_id !== event.guildId &&
      await createServerPermissionCheck(env, safeFetch, 1800, true)(route.target_guild_id) !== 'ready') {
    await finish('blocked');
    return;
  }
  const check = await safeFetch('https://discord.com/api/v10/channels/' + route.channel_id, {
    headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN }, signal: AbortSignal.timeout(2500),
  }).catch(() => null);
  if (!check?.ok) {
    if (check?.status === 429) await finish('rate_limited', await discordRetryAfterSeconds(check) ?? undefined);
    else await finish('blocked');
    return;
  }
  const channel = await check.json().catch(() => null) as (DiscordChannel & { guild_id?: string }) | null;
  const allowedRoles = channel?.id === route.channel_id && channel.guild_id === route.target_guild_id
    ? logChannelAllowedRoles(channel, route.target_guild_id) : null;
  if (allowedRoles === null) {
    await finish('blocked');
    return;
  }
  // Administrator bypasses channel overwrites, including when there are no explicit allows.
  const proof = await safeFetch('https://discord.com/api/v10/guilds/' + route.target_guild_id + '/roles', {
    headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN }, signal: AbortSignal.timeout(2500),
  }).catch(() => null);
  const roles = proof?.ok ? await proof.json().catch(() => null) as unknown : null;
  if (!channel || !Array.isArray(roles) || !isPrivateNetworkLogChannel(channel, route.target_guild_id, roles as DiscordRole[])) {
    if (proof?.status === 429) await finish('rate_limited', await discordRetryAfterSeconds(proof) ?? undefined);
    else await finish('blocked');
    return;
  }
  // Re-check after Discord reads. A paused link, removed destination or newer settings are not a replay target.
  const current = await env.DB.prepare(`SELECT 1 FROM network_event_log_settings
    WHERE source_guild_id = ? AND kind = ? AND revision = ? AND link_suspended = 0
      AND (target_guild_id = source_guild_id OR EXISTS (
        SELECT 1 FROM server_network_peers p WHERE p.owner_guild_id = link_owner_id
          AND p.peer_guild_id = link_peer_id AND p.state = 'active'))`)
    .bind(event.guildId, event.kind, route.revision).first();
  if (!current) return;
  const posted = await createDiscordBotMessage(env, {
    targetChannelOrThreadId: route.channel_id,
    payload: { content: '**' + networkLogLabels[event.kind] + '** • <t:' + Math.floor(event.observedAt / 1000) + ':f>\n'
      + 'Member ID: `' + event.subjectId + '`\nServer ID: `' + event.guildId + '`' },
    allowedRoleIds: [],
  }, safeFetch);
  await finish(posted.ok ? 'sent' : posted.kind === 'ambiguous' ? 'unconfirmed'
    : posted.kind === 'blocked_permissions' ? 'blocked' : posted.kind, posted.ok ? undefined : posted.retryAfterSeconds);
}
