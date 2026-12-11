import type { StickyMessageEvent } from '../../shared/sticky-message-events';
import type { Env } from '../types';
import { createDiscordBotMessage, deleteDiscordBotMessage, type FetchLike } from './discord-api';
import { isConfiguredValue, isValidSnowflake } from './http';

const api = 'https://discord.com/api/v10';
export const maxStickyChannels = 12;
export const stickyFreshnessMs = 60_000;
export const stickyClaimTimeoutMs = 60_000;

export interface StickyMessageRow {
  channel_id: string;
  content: string;
  interval_ms: number;
  enabled: number;
  revision: number;
  updated_at: number;
  last_attempt_at: number;
  last_event_id: string | null;
  state: 'idle' | 'posting' | 'cleanup' | 'uncertain';
  last_message_id: string | null;
  old_message_id: string | null;
}

export async function verifyStickyChannel(env: Env, guildId: string, channelId: string, fetcher: FetchLike) {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) return false;
  try {
    const resp = await fetcher(api + '/channels/' + channelId, {
      headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN }, signal: AbortSignal.timeout(3500), redirect: 'manual',
    });
    if (!resp.ok) { await resp.body?.cancel().catch(() => {}); return false; }
    const ch = await resp.json<{ id?: unknown; guild_id?: unknown; type?: unknown }>();
    return ch?.id === channelId && ch?.guild_id === guildId && (ch.type === 0 || ch.type === 5);
  } catch { return false; }
}

type DiscordStickyReceipt = { id?: string; channel_id?: string; author?: { id?: string };
  content?: string; timestamp?: string; nonce?: string | number; code?: number };

export async function reconcileStickyMessage(
  env: Env, guildId: string, channelId: string, candidateId: string | null, now: number, fetcher: FetchLike,
) {
  const where = 'WHERE guild_id = ?1 AND channel_id = ?2';
  const row = await env.DB.prepare('SELECT * FROM sticky_messages ' + where).bind(guildId, channelId).first<StickyMessageRow>();
  if (!row || !isConfiguredValue(env.DISCORD_BOT_TOKEN) || !await verifyStickyChannel(env, guildId, channelId, fetcher)) return false;
  async function read(messageId: string) {
    try {
      if (!isValidSnowflake(messageId)) return null;
      const response = await fetcher(api + '/channels/' + channelId + '/messages/' + messageId, {
        headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN }, redirect: 'manual', signal: AbortSignal.timeout(3500),
      });
      const data = await response.json<DiscordStickyReceipt>().catch(() => null);
      return { status: response.status, data };
    } catch { return null; }
  }
  if (row.state === 'cleanup' && row.old_message_id && !candidateId) {
    const old = await read(row.old_message_id);
    if (old?.status !== 404 || old.data?.code !== 10008) return false;
    const result = await env.DB.prepare(`UPDATE sticky_messages SET old_message_id = NULL, state = 'idle'
      ${where} AND state = 'cleanup' AND old_message_id = ?3`).bind(guildId, channelId, row.old_message_id).run();
    return result.meta.changes === 1;
  }
  if (!candidateId || row.last_message_id === candidateId || row.last_attempt_at > now - stickyClaimTimeoutMs
    || (row.state !== 'uncertain' && row.state !== 'posting') || !isConfiguredValue(env.DISCORD_CLIENT_ID)) return false;
  const candidate = await read(candidateId);
  const found = candidate?.data;
  const sent = Date.parse(found?.timestamp ?? '');
  if (candidate?.status !== 200 || found?.id !== candidateId || found.channel_id !== channelId ||
    found.author?.id !== env.DISCORD_CLIENT_ID || found.content !== row.content ||
    !Number.isFinite(sent) || sent < row.last_attempt_at - 5000 || sent > row.last_attempt_at + stickyClaimTimeoutMs ||
    !row.last_event_id || found.nonce === undefined || String(found.nonce) !== row.last_event_id) return false;
  const result = await env.DB.prepare(`UPDATE sticky_messages SET last_message_id = ?3, old_message_id = ?4, state = ?5
    ${where} AND last_event_id = ?6 AND state IN ('posting', 'uncertain')`)
    .bind(guildId, channelId, candidateId, row.last_message_id, row.last_message_id ? 'cleanup' : 'idle', row.last_event_id).run();
  return result.meta.changes === 1;
}

export async function runStickyMessageActivity(
  env: Env, event: StickyMessageEvent, now: number, fetcher: FetchLike,
  authorizeBot: () => Promise<boolean>,
) {
  if (env.COMMUNITY_STICKY_MESSAGES_ENABLED !== 'true' || event.observedAt <= now - stickyFreshnessMs) return;
  const { guildId, channelId, messageId } = event;
  // Read against an exact primary key so opted-in metadata is cheap, and don't
  // touch Discord for paused, cooling-down or already processing channels.
  const row = await env.DB.prepare(`SELECT * FROM sticky_messages WHERE guild_id = ?1 AND channel_id = ?2
    AND enabled = 1 AND state = 'idle' AND last_attempt_at + interval_ms <= ?4 AND backoff_until <= ?4
    AND (last_event_id IS NULL OR length(last_event_id) < length(?3) OR
      (length(last_event_id) = length(?3) AND last_event_id < ?3))`)
    .bind(guildId, channelId, messageId, now).first<StickyMessageRow>();
  if (!row || !await authorizeBot() || !await verifyStickyChannel(env, guildId, channelId, fetcher)) return;
  const claim = await env.DB.prepare(`UPDATE sticky_messages SET state = 'posting', last_event_id = ?3, last_attempt_at = ?4
    WHERE guild_id = ?1 AND channel_id = ?2 AND revision = ?5 AND enabled = 1 AND state = 'idle'
      AND last_attempt_at + interval_ms <= ?4 AND backoff_until <= ?4
      AND (last_event_id IS NULL OR length(last_event_id) < length(?3) OR
        (length(last_event_id) = length(?3) AND last_event_id < ?3))`).bind(guildId, channelId, messageId, now, row.revision).run();
  if (claim.meta.changes !== 1) return;
  const noRedirect: FetchLike = (input, init) => fetcher(input, { ...init, redirect: 'manual' });
  const result = await createDiscordBotMessage(env, {
    targetChannelOrThreadId: channelId, payload: { content: row.content, nonce: messageId, enforce_nonce: true }, allowedRoleIds: [],
  }, noRedirect);
  const lock = `WHERE guild_id = ?1 AND channel_id = ?2 AND last_event_id = ?3 AND revision = ?4`;
  const failed = async (state: 'idle' | 'uncertain', backoff = 0) => {
    await env.DB.prepare(`UPDATE sticky_messages SET state = ?5, backoff_until = ?6 ${lock} AND state = 'posting'`)
      .bind(guildId, channelId, messageId, row.revision, state, backoff).run();
  };
  if (!result.ok) {
    const retry = result.kind === 'rate_limited' && Number.isFinite(result.retryAfterSeconds)
      ? now + Math.ceil(Math.max(60, Math.min(result.retryAfterSeconds!, 86400)) * 1000) : 0;
    await failed(result.kind === 'ambiguous' || result.statusCode >= 500 ? 'uncertain' : 'idle', retry);
    return;
  }
  if (result.channelId !== channelId || !isValidSnowflake(result.messageId)) { await failed('uncertain'); return; }
  const prior = row.last_message_id && row.last_message_id !== result.messageId && isValidSnowflake(row.last_message_id) ? row.last_message_id : null;
  const accepted = await env.DB.prepare(`UPDATE sticky_messages SET last_message_id = ?5, old_message_id = ?6, state = ?7
    ${lock} AND state = 'posting'`).bind(guildId, channelId, messageId, row.revision, result.messageId, prior, prior ? 'cleanup' : 'idle').run();
  if (accepted.meta.changes !== 1 || !prior) return;
  // Persist the accepted replacement before deleting only the previous owned receipt.
  const cleanup = await env.DB.prepare(`SELECT 1 FROM sticky_messages ${lock} AND enabled = 1 AND state = 'cleanup'`)
    .bind(guildId, channelId, messageId, row.revision).first();
  if (!cleanup) return;
  const deleted = await deleteDiscordBotMessage(env, { targetChannelOrThreadId: channelId, messageId: prior }, noRedirect);
  if (deleted.ok) {
    await env.DB.prepare(`UPDATE sticky_messages SET old_message_id = NULL, state = 'idle' ${lock} AND state = 'cleanup'`)
      .bind(guildId, channelId, messageId, row.revision).run();
  }
}
