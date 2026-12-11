import {
  defaultChannelCooldownSeconds, minimumReactionSetCooldownSeconds, parseChannelReactions, type ChannelAutomationWorkspace,
} from '../../shared/channel-automation-settings';
import { automationChannels, automationFreshnessMs, channelReactionsFromRow, verifyLocalReaction, type ChannelAutomationRow } from '../lib/channel-automations';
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
const invalid = () => errorResponse(400, 'Choose a channel and enter up to five emojis, a thread name, or both.', 'INVALID_CHANNEL_AUTOMATION');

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
      const input = await readRoleOperationJson(request, 2048);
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
        WHERE guild_id = ? AND channel_id = ? AND revision = ? AND COALESCE(advanced_enabled, enabled) = 0`)
        .bind(guildId, channelId, revision).run();
    } else if (body.action === 'pause') {
      changed = await env.DB.prepare(`UPDATE channel_automation_settings SET enabled = 0,
        advanced_enabled = CASE WHEN advanced_enabled IS NULL THEN NULL ELSE 0 END,
        updated_at = ?, revision = revision + 1 WHERE guild_id = ? AND channel_id = ? AND revision = ?`)
        .bind(now, guildId, channelId, revision).run();
    } else {
      if (typeof body.reaction !== 'string' || body.reaction.length > 484 ||
          typeof body.threadName !== 'string' || body.threadName.length > 100 ||
          /[\p{Cc}\p{Zl}\p{Zp}]/u.test(body.threadName) || typeof body.enabled !== 'boolean') return invalid();
      const reactions = parseChannelReactions(body.reaction);
      const threadName = body.threadName.trim() || null;
      if (!reactions || (!reactions.length && !threadName)) return invalid();
      const minCooldown = reactions.length > 1 ? minimumReactionSetCooldownSeconds : defaultChannelCooldownSeconds;
      const seconds = body.cooldownSeconds === undefined ? minCooldown : body.cooldownSeconds;
      if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < minCooldown || seconds > 3600) {
        return errorResponse(400, 'Choose a cooldown from ' + minCooldown + ' to 3600 seconds.', 'INVALID_AUTOMATION_COOLDOWN');
      }
      const isAdvanced = reactions.length > 1 || seconds !== defaultChannelCooldownSeconds;
      const settings = [reactions[0] ?? null, threadName, isAdvanced ? 0 : Number(body.enabled),
        isAdvanced ? JSON.stringify(reactions) : null, seconds * 1000, isAdvanced ? Number(body.enabled) : null] as const;
      if (body.enabled || revision === 0) {
        if (!scopedChannelIds.includes(channelId)) return errorResponse(409, 'This channel is outside the configured Gateway scope.', 'AUTOMATION_NOT_SCOPED');
        const blocked = serverPermissionResponse(await createServerPermissionCheck(env, safeFetch, 1800, true)(guildId));
        if (blocked) return blocked;
        if (!await verifyStickyChannel(env, guildId, channelId, safeFetch)) {
          return errorResponse(409, 'Choose a text or announcement channel that Intendant can verify in this server.', 'AUTOMATION_CHANNEL_UNVERIFIED');
        }
        if (!(await Promise.all(reactions.map(emoji => verifyLocalReaction(env, guildId, emoji, safeFetch)))).every(Boolean)) {
          return errorResponse(400, 'Use Unicode emojis or available, unrestricted custom emojis from this server.', 'AUTOMATION_EMOJI_UNAVAILABLE');
        }
        if (revision === 0) await ensureGuildParentRow(env.DB, guildId, viewer.guild.name, viewer.guild.icon, new Date(now).toISOString());
      }
      changed = revision === 0 ? await env.DB.prepare(`INSERT INTO channel_automation_settings
        (guild_id, channel_id, reaction, thread_name, enabled, reaction_set_json, cooldown_ms, advanced_enabled, updated_at)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE (SELECT COUNT(*) FROM channel_automation_settings WHERE guild_id = ?1) < ?10
        ON CONFLICT(guild_id, channel_id) DO NOTHING`).bind(guildId, channelId, ...settings, now, maxSettings).run()
        : await env.DB.prepare(`UPDATE channel_automation_settings SET reaction = ?, thread_name = ?, enabled = ?,
          reaction_set_json = ?, cooldown_ms = ?, advanced_enabled = ?,
          updated_at = ?, revision = revision + 1 WHERE guild_id = ? AND channel_id = ? AND revision = ?`)
          .bind(...settings, now, guildId, channelId, revision).run();
    }
    if (changed.meta.changes !== 1) {
      return errorResponse(409, 'Settings changed, the channel limit was reached, or the automation is still enabled. Refresh settings.', 'AUTOMATION_SETTINGS_CONFLICT');
    }
  }

  const [settings, recent] = await Promise.all([
    env.DB.prepare(`SELECT channel_id, reaction, thread_name, enabled, revision, reaction_set_json, cooldown_ms, advanced_enabled
      FROM channel_automation_settings WHERE guild_id = ? ORDER BY channel_id LIMIT ?`).bind(guildId, maxSettings).all<ChannelAutomationRow>(),
    env.DB.prepare(`WITH latest AS (
      SELECT channel_id, message_id, action, emoji, status, attempted_at FROM channel_automation_receipts
      WHERE guild_id = ?2 AND attempted_at >= ?3 ORDER BY attempted_at DESC, channel_id, action LIMIT 30
    ), extras AS (
      SELECT channel_id, message_id, 'reaction' AS action, emoji, status, attempted_at
      FROM channel_automation_extra_reactions WHERE guild_id = ?2 AND attempted_at >= ?3
      ORDER BY attempted_at DESC, channel_id LIMIT 30
    )
    SELECT channel_id AS channelId, message_id AS messageId, action, emoji,
      CASE WHEN status = 'pending' AND attempted_at <= ?1 THEN 'unconfirmed' ELSE status END AS status,
      attempted_at AS attemptedAt FROM (SELECT * FROM latest UNION ALL SELECT * FROM extras)
      ORDER BY attempted_at DESC, channel_id, action, emoji LIMIT 30`)
      .bind(now - automationFreshnessMs, guildId, now - 60 * 60_000).all<ChannelAutomationWorkspace['recent'][number]>(),
  ]);
  return jsonResponse({
    scopedChannelIds, settings: settings.results.map(row => ({
      channelId: row.channel_id, reaction: channelReactionsFromRow(row)?.join(' ') ?? '', threadName: row.thread_name ?? '',
      enabled: (row.advanced_enabled ?? row.enabled) === 1, revision: row.revision, cooldownSeconds: row.cooldown_ms / 1000,
    })), recent: recent.results,
  } satisfies ChannelAutomationWorkspace);
}
