import { reactionEmojiKey, type ReactionRoleEvent } from '../../shared/reaction-role-events';
import type { Env } from '../types';
import type { FetchLike } from './discord-api';
import { isConfiguredValue, isValidSnowflake } from './http';

export const reactionRoleWindowMs = 15 * 60_000;
export const reactionRoleRetentionMs = 86_400_000;

export type ReactionRoleRule = {
  guild_id: string; channel_id: string; message_id: string; emoji_key: string; role_id: string;
  revision: string; updated_by: string; enabled_since: number;
};

export function reactionRoleParams(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { channelId, messageId, emoji, roleId } = body as Record<string, unknown>;
  if (typeof channelId !== 'string' || !isValidSnowflake(channelId) || typeof messageId !== 'string' ||
      !isValidSnowflake(messageId) || typeof emoji !== 'string') return null;
  const key = reactionEmojiKey(emoji);
  return key ? { channelId, messageId, key, roleId: typeof roleId === 'string' && isValidSnowflake(roleId) ? roleId : null } : null;
}

/** Only called by the scoped, signed Gateway ingress. Unconfigured reactions are not stored. */
export async function applyReactionRoleEvent(db: D1Database, event: ReactionRoleEvent, now: number) {
  const guild = event.guildId;
  const keys = [guild, event.channelId, event.messageId];
  if (event.kind === 'add') {
    await db.prepare(`INSERT INTO reaction_role_work
      (guild_id,event_key,channel_id,message_id,emoji_key,member_id,session_id,sequence,observed_at,received_at,revision,status)
      SELECT r.guild_id,?,r.channel_id,r.message_id,r.emoji_key,?,?,?,?,?,r.revision,'pending'
      FROM reaction_role_rules r JOIN community_event_intake i ON i.guild_id=r.guild_id AND i.enabled=1
      WHERE r.guild_id=? AND r.channel_id=? AND r.message_id=? AND r.emoji_key=? AND r.enabled_since<=?
      ON CONFLICT(guild_id,event_key) DO NOTHING`)
      .bind(event.sessionId + ':' + event.sequence, event.memberId, event.sessionId, event.sequence,
        event.observedAt, now, ...keys, event.emojiKey, event.observedAt).run();
    return;
  }
  await db.prepare(`UPDATE reaction_role_work SET cancelled_at=?,
    status=CASE WHEN status='pending' THEN 'cancelled' ELSE status END
    WHERE guild_id=? AND channel_id=? AND message_id=? AND status IN ('pending','claimed') AND cancelled_at IS NULL
      AND (?5 IS NULL OR emoji_key=?5) AND (?6 IS NULL OR member_id=?6)
      AND ((session_id=?7 AND sequence<?8) OR (session_id<>?7 AND observed_at<=?9))`)
    .bind(now, ...keys, event.emojiKey, event.memberId, event.sessionId, event.sequence, event.observedAt).run();
}

export function fetchReactionMessage(env: Env, fetcher: FetchLike, channel: string, message: string) {
  return reactionRead(env, fetcher, channel, message, '');
}

async function reactionRead(env: Env, fetcher: FetchLike, channel: string, message: string, suffix: string) {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN) || !isValidSnowflake(channel) || !isValidSnowflake(message)) return null;
  try {
    const result = await fetcher('https://discord.com/api/v10/channels/' + channel + '/messages/' + message + suffix, {
      headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN }, redirect: 'manual', signal: AbortSignal.timeout(4000),
    });
    return result.ok ? await result.json() as unknown : null;
  } catch { return null; }
}

export function ownedReactionMessage(value: unknown, botId: string, channelId: string, messageId: string) {
  const m = value as { id?: string; channel_id?: string; author?: { id?: string }; webhook_id?: string; reactions?: unknown } | null;
  return m && m.author?.id === botId && m.id === messageId && m.channel_id === channelId && !m.webhook_id ? m : null;
}

export async function memberStillReacted(env: Env, fetcher: FetchLike, rule: ReactionRoleRule, member: string) {
  if (!env.DISCORD_CLIENT_ID || !isValidSnowflake(member)) return false;
  const message = ownedReactionMessage(await fetchReactionMessage(env, fetcher, rule.channel_id, rule.message_id),
    env.DISCORD_CLIENT_ID, rule.channel_id, rule.message_id);
  if (!Array.isArray(message?.reactions)) return false;
  for (const reaction of message.reactions as { emoji?: { id?: unknown; name?: unknown } }[]) {
    const name = reaction?.emoji?.name;
    const id = reaction?.emoji?.id;
    if (typeof name !== 'string' || (typeof id === 'string' ? reactionEmojiKey(id) : reactionEmojiKey(name)) !== rule.emoji_key) continue;
    const route = '/reactions/' + encodeURIComponent(typeof id === 'string' ? name + ':' + id : name);
    const query = new URLSearchParams({ type: '0', limit: '1', after: (BigInt(member) - 1n).toString() });
    const users = await reactionRead(env, fetcher, rule.channel_id, rule.message_id, route + '?' + query);
    return Array.isArray(users) && users.some(user => user?.id === member && user.bot !== true);
  }
  return false;
}
