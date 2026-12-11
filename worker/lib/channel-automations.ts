import { planChannelAutomation } from '../../shared/channel-automation-plan';
import type { ChannelAutomationOutcome } from '../../shared/channel-automation-settings';
import { reactionEmojiKey } from '../../shared/reaction-role-events';
import {
  channelAutomationScope, CHANNEL_AUTOMATION_INTERVAL_MS, type ChannelAutomationEvent,
} from '../../shared/sticky-message-events';
import type { Env } from '../types';
import { discordRetryAfterSeconds, snowflakeToIsoString, type FetchLike } from './discord-api';
import { isConfiguredValue } from './http';
import { verifyStickyChannel } from './sticky-messages';

const api = 'https://discord.com/api/v10';
export const automationFreshnessMs = 60_000;
const receiptRetentionMs = 60 * 60_000;

export interface ChannelAutomationRow {
  channel_id: string;
  reaction: string | null;
  thread_name: string | null;
  enabled: number;
  revision: number;
  updated_at: number;
  last_message_id: string | null;
}

export function automationChannels(env: Env) {
  return channelAutomationScope(env.COMMUNITY_CHANNEL_AUTOMATION_CHANNELS ?? '') ?? new Set<string>();
}

function botRequest(env: Env, fetcher: FetchLike, path: string, method = 'GET', body?: object) {
  return fetcher(api + path, {
    method, headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(3500),
  });
}

export async function verifyLocalReaction(env: Env, guildId: string, emoji: string, fetcher: FetchLike) {
  const key = reactionEmojiKey(emoji);
  if (key?.startsWith('unicode:')) return true;
  const custom = /^<a?:(\w{2,32}):(\d{17,20})>$/.exec(emoji);
  if (!custom) return false;
  const [ , name, id] = custom;
  const response = await botRequest(env, fetcher, '/guilds/' + guildId + '/emojis/' + id).catch(() => null);
  if (!response?.ok) return false;
  const item = await response.json<{ id?: string; name?: string; available?: boolean; roles?: string[] }>().catch(() => null);
  return item?.id === id && item.name === name && item.available !== false && (item.roles?.length ?? 0) === 0;
}

export async function runChannelAutomation(
  env: Env, event: ChannelAutomationEvent, now: number, fetcher: FetchLike, authorizeBot: () => Promise<boolean>,
) {
  const { guildId, channelId, messageId, observedAt } = event;
  const createdAt = Date.parse(snowflakeToIsoString(messageId));
  if (observedAt <= now - automationFreshnessMs || observedAt > now + 5000 ||
      createdAt <= now - automationFreshnessMs || createdAt > observedAt + 5000 ||
      !isConfiguredValue(env.DISCORD_BOT_TOKEN) || !automationChannels(env).has(guildId + ':' + channelId)) return;

  const row = await env.DB.prepare(`SELECT * FROM channel_automation_settings WHERE guild_id = ? AND channel_id = ?
    AND enabled = 1 AND next_attempt_at <= ? AND updated_at <= ?`).bind(guildId, channelId, now, createdAt).first<ChannelAutomationRow>();
  if (!row) return;
  const plan = planChannelAutomation({
    guildId, channelId, revision: row.revision, active: true,
    reaction: row.reaction ? { emoji: row.reaction } : undefined,
    thread: row.thread_name ? { name: row.thread_name } : undefined,
  }, { guildId, channelId, messageId, author: 'human', kind: 'ordinary', observedAtMs: observedAt },
  row.last_message_id ? { lastMessageId: row.last_message_id, stickyCount: 0, lastStickyScheduledAtMs: null } : null,
  { addReaction: true, createThread: true, sendSticky: false });
  if (!plan.accepted || !plan.actions.length) return;
  const actions = plan.actions.filter(action => action.type !== 'sticky');
  const claimId = crypto.randomUUID();
  const [claim] = await env.DB.batch([
    env.DB.prepare(`UPDATE channel_automation_settings SET last_message_id = ?3, next_attempt_at = ?6, claim_id = ?7
      WHERE guild_id = ?1 AND channel_id = ?2 AND enabled = 1 AND revision = ?4 AND next_attempt_at <= ?5
      AND (last_message_id IS NULL OR length(last_message_id) < length(?3)
        OR (length(last_message_id) = length(?3) AND last_message_id < ?3))`)
      .bind(guildId, channelId, messageId, row.revision, now, now + CHANNEL_AUTOMATION_INTERVAL_MS, claimId),
    ...actions.map(action => env.DB.prepare(`INSERT INTO channel_automation_receipts
      (guild_id, channel_id, message_id, action, status, attempted_at)
      SELECT guild_id, channel_id, ?3, ?5, 'pending', ?6 FROM channel_automation_settings
      WHERE guild_id = ?1 AND channel_id = ?2 AND claim_id = ?4`).bind(guildId, channelId, messageId, claimId, action.type, now)),
    env.DB.prepare(`DELETE FROM channel_automation_receipts WHERE guild_id = ? AND channel_id = ? AND attempted_at < ?
      AND EXISTS (SELECT 1 FROM channel_automation_settings WHERE guild_id = ? AND channel_id = ? AND claim_id = ?)`)
      .bind(guildId, channelId, now - receiptRetentionMs, guildId, channelId, claimId),
  ]);
  if (claim.meta.changes !== 1) return;

  const finish = (action: 'reaction' | 'thread', status: ChannelAutomationOutcome) => env.DB.prepare(
    `UPDATE channel_automation_receipts SET status = ? WHERE guild_id = ? AND channel_id = ? AND message_id = ?
      AND action = ? AND status = 'pending'`).bind(status, guildId, channelId, messageId, action).run();
  const ready = await authorizeBot().catch(() => false) && await verifyStickyChannel(env, guildId, channelId, fetcher);
  let globalThrottle = false;
  for (const action of actions) {
    if (!ready || globalThrottle) {
      await finish(action.type, globalThrottle ? 'rate_limited' : 'blocked');
      continue;
    }
    const current = await env.DB.prepare(`SELECT 1 FROM channel_automation_settings
      WHERE guild_id = ? AND channel_id = ? AND enabled = 1 AND revision = ? AND claim_id = ?`)
      .bind(guildId, channelId, row.revision, claimId).first();
    if (!current) { await finish(action.type, 'changed'); continue; }

    const path = '/channels/' + channelId + '/messages/' + messageId;
    const response = await (action.type === 'thread'
      ? botRequest(env, fetcher, path + '/threads', 'POST', { name: action.name })
      : botRequest(env, fetcher, path + '/reactions/' +
        encodeURIComponent(action.emoji.replace(/^<a?:(\w{2,32}:\d{17,20})>$/, '$1')) + '/@me', 'PUT'))
      .catch(() => null);
    if (!response || response.status >= 500 || response.status < 200) {
      await finish(action.type, 'unconfirmed');
    } else if (response.status === 429) {
      globalThrottle = response.headers.get('X-RateLimit-Global') === 'true';
      const seconds = await discordRetryAfterSeconds(response) ?? 60;
      await env.DB.prepare(`UPDATE channel_automation_settings SET next_attempt_at = MAX(next_attempt_at, ?)
        WHERE guild_id = ? AND channel_id = ?`)
        .bind(Math.min(Number.MAX_SAFE_INTEGER, now + seconds * 1000), guildId, channelId).run();
      await finish(action.type, 'rate_limited');
    } else if (response.ok && action.type === 'reaction') {
      await finish(action.type, response.status === 204 ? 'applied' : 'unconfirmed');
    } else if (response.ok) {
      const thread = await response.json<{ id?: string; parent_id?: string; guild_id?: string; type?: number }>().catch(() => null);
      await finish(action.type, thread?.id === messageId && thread.parent_id === channelId && thread.guild_id === guildId
        && (thread.type === 10 || thread.type === 11) ? 'applied' : 'unconfirmed');
    } else {
      const result = await response.json<{ code?: number }>().catch(() => null);
      const status = response.status === 403 || response.status === 401 ? 'blocked'
        : result?.code === 10008 ? 'message_missing'
        : action.type === 'reaction' && result?.code === 10014 ? 'emoji_unavailable'
        : action.type === 'thread' && result?.code === 160004 ? 'already_exists' : 'failed';
      await finish(action.type, status);
    }
  }
}
