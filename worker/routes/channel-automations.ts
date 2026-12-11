import type { ChannelAutomationWorkspace } from '../../shared/channel-automation-settings';
import { automationChannels, automationFreshnessMs, verifyLocalReaction, type ChannelAutomationRow } from '../lib/channel-automations';
import type { FetchLike } from '../lib/discord-api';
import { readRoleOperationJson } from '../lib/discord-role-operation';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { createServerPermissionCheck, serverPermissionResponse } from '../lib/server-permission-lock';
import { verifyStickyChannel } from '../lib/sticky-messages';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

const maxSettings = 12;
const invalid = () => errorResponse(400, 'Choose a channel and enter one emoji, a thread name, or both.', 'INVALID_CHANNEL_AUTOMATION');

export async function handleChannelAutomations(request: Request, env: Env, guildId: string, fetcher: FetchLike, now = Date.now()) {
  if (!isValidSnowflake(guildId)) return invalid();
  if (request.method !== 'GET' && request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to manage channel automations.', 'UNAUTHENTICATED');
  const writing = request.method === 'POST';
  if (writing && (!verifySameOrigin(request, env) || !await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Refresh before saving.', 'CSRF_INVALID');
  }
  const safeFetch: FetchLike = (input, init) => fetcher(input, { ...init, redirect: 'manual' });
  const viewer = await authorizeGuildLive(auth, env, guildId, safeFetch);
  if (!viewer.ok) return viewer.response;
  if (viewer.reason !== 'owner' && viewer.reason !== 'administrator') {
    return errorResponse(403, 'Discord Administrator is required to manage channel automations.', 'AUTOMATION_ADMIN_REQUIRED');
  }
  const prefix = guildId + ':';
  const scopedChannelIds = [...automationChannels(env)].filter(pair => pair.startsWith(prefix)).map(pair => pair.slice(prefix.length));
  if (writing) {
    let body: Record<string, unknown>;
    try {
      const input = await readRoleOperationJson(request, 1024);
      if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid();
      body = input as Record<string, unknown>;
    } catch (error) {
      return error instanceof RangeError ? errorResponse(413, 'Automation settings are too large.', 'BODY_TOO_LARGE') : invalid();
    }
    if (typeof body.channelId !== 'string' || !isValidSnowflake(body.channelId) ||
        typeof body.revision !== 'number' || !Number.isSafeInteger(body.revision) || body.revision < 0) return invalid();
    const { channelId, revision } = body;
    let changed: D1Result;
    if (body.action === 'remove') {
      changed = await env.DB.prepare(`DELETE FROM channel_automation_settings
        WHERE guild_id = ? AND channel_id = ? AND revision = ? AND enabled = 0`).bind(guildId, channelId, revision).run();
    } else {
      if (typeof body.reaction !== 'string' || body.reaction.length > 96 ||
          typeof body.threadName !== 'string' || body.threadName.length > 100 ||
          /[\p{Cc}\p{Zl}\p{Zp}]/u.test(body.threadName) || typeof body.enabled !== 'boolean') return invalid();
      const reaction = body.reaction.trim() || null;
      const threadName = body.threadName.trim() || null;
      if (!reaction && !threadName) return invalid();
      if (body.enabled || revision === 0) {
        if (!scopedChannelIds.includes(channelId)) return errorResponse(409, 'This channel is outside the configured Gateway scope.', 'AUTOMATION_NOT_SCOPED');
        const blocked = serverPermissionResponse(await createServerPermissionCheck(env, safeFetch, 1800, true)(guildId));
        if (blocked) return blocked;
        if (!await verifyStickyChannel(env, guildId, channelId, safeFetch)) {
          return errorResponse(409, 'Choose a text or announcement channel that Intendant can verify in this server.', 'AUTOMATION_CHANNEL_UNVERIFIED');
        }
        if (reaction && !await verifyLocalReaction(env, guildId, reaction, safeFetch)) {
          return errorResponse(400, 'Enter one Unicode emoji or an available, unrestricted custom emoji from this server.', 'AUTOMATION_EMOJI_UNAVAILABLE');
        }
        if (revision === 0) await ensureGuildParentRow(env.DB, guildId, viewer.guild.name, viewer.guild.icon, new Date(now).toISOString());
      }
      changed = revision === 0 ? await env.DB.prepare(`INSERT INTO channel_automation_settings
        (guild_id, channel_id, reaction, thread_name, enabled, updated_at)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT COUNT(*) FROM channel_automation_settings WHERE guild_id = ?1) < ?7
        ON CONFLICT(guild_id, channel_id) DO NOTHING`).bind(guildId, channelId, reaction, threadName, Number(body.enabled), now, maxSettings).run()
        : await env.DB.prepare(`UPDATE channel_automation_settings SET reaction = ?, thread_name = ?, enabled = ?,
          updated_at = ?, revision = revision + 1 WHERE guild_id = ? AND channel_id = ? AND revision = ?`)
          .bind(reaction, threadName, Number(body.enabled), now, guildId, channelId, revision).run();
    }
    if (changed.meta.changes !== 1) {
      return errorResponse(409, 'Settings changed, the channel limit was reached, or the automation is still enabled. Refresh settings.', 'AUTOMATION_SETTINGS_CONFLICT');
    }
  }

  const [settings, recent] = await Promise.all([
    env.DB.prepare(`SELECT channel_id, reaction, thread_name, enabled, revision
      FROM channel_automation_settings WHERE guild_id = ? ORDER BY channel_id LIMIT ?`).bind(guildId, maxSettings).all<ChannelAutomationRow>(),
    env.DB.prepare(`SELECT channel_id AS channelId, message_id AS messageId, action,
      CASE WHEN status = 'pending' AND attempted_at <= ? THEN 'unconfirmed' ELSE status END AS status,
      attempted_at AS attemptedAt FROM channel_automation_receipts
      WHERE guild_id = ? AND attempted_at >= ? ORDER BY attempted_at DESC, channel_id, action LIMIT 30`)
      .bind(now - automationFreshnessMs, guildId, now - 60 * 60_000).all<ChannelAutomationWorkspace['recent'][number]>(),
  ]);
  return jsonResponse({
    scopedChannelIds, settings: settings.results.map(row => ({
      channelId: row.channel_id, reaction: row.reaction ?? '', threadName: row.thread_name ?? '',
      enabled: row.enabled === 1, revision: row.revision,
    })), recent: recent.results,
  } satisfies ChannelAutomationWorkspace);
}
