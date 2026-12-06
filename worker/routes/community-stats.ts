import { configureCounterRefresh } from '../lib/stats-counter-refresh';
import { purgeMembershipStats, readMembershipStats, setMembershipStatsEnabled } from '../lib/community-stats';
import type { FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';
import { readActivityStats, setActivityStatsEnabled, setStatsExclusions } from '../lib/stats-activity';
import { applyStatsCounter, previewStatsCounter, StatsCounterError } from '../lib/stats-counter';

const hourMs = 3_600_000;

/**
 * Private stats workspace. Active gateway intake is configured independently
 * from a guild owner's decision to collect stats.
 */
export async function handleCommunityStats(request: Request, env: Env, guildId: string,
  fetcher: FetchLike, now = Date.now()) {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  const access = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!access.ok) return access.response;
  if (!access.guild.owner) return errorResponse(403, 'Community stats require the server owner.', 'OWNER_REQUIRED');

  if (request.method === 'GET') {
    const query = new URL(request.url).searchParams;
    const counterRequest = query.get('counter');
    if (counterRequest === '1' || counterRequest === 'all') {
      const statement = env.DB.prepare(`SELECT channel_id AS channelId, template, expected_name AS expectedName,
        next_attempt_at AS nextAttemptAt, outcome, refresh_due_at AS refreshDueAt,
        refresh_interval_minutes AS refreshIntervalMinutes, refresh_error AS refreshError
        FROM community_stats_counters WHERE guild_id = ? ORDER BY channel_id`).bind(guildId);
      const available = (row: Record<string, unknown>) => ({ ...row, refreshAvailable: env.COMMUNITY_COUNTER_REFRESH_ENABLED === 'true' });
      if (counterRequest === 'all') return jsonResponse((await statement.all<Record<string, unknown>>()).results.map(available));
      const first = await statement.first<Record<string, unknown>>();
      return jsonResponse(first ? available(first) : null);
    }
    const days = query.has('days') ? Number(query.get('days')) : 7;
    if (!Number.isInteger(days) || days < 1 || days > 90) {
      return errorResponse(400, 'Choose between 1 and 90 days.', 'INVALID_STATS_RANGE');
    }
    const until = query.has('until') ? Number(query.get('until')) : Math.ceil(now / hourMs) * hourMs;
    const from = query.has('from') ? Number(query.get('from')) : Math.max(0, until - days * 24 * hourMs);
    try {
      const [data, intake, lastMembershipObservation] = await Promise.all([
        readMembershipStats(env.DB, guildId, from, until, now),
        env.DB.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?').bind(guildId)
          .first<{ enabled: number }>(),
        env.DB.prepare(`SELECT observed_at FROM community_stats_receipts WHERE guild_id = ?
          ORDER BY observed_at DESC LIMIT 1`).bind(guildId).first<number>('observed_at'),
      ]);
      return jsonResponse({
        ...data, from, until, bucketSizeMs: hourMs, intakeEnabled: intake?.enabled === 1, lastMembershipObservation,
        activity: await readActivityStats(env.DB, guildId, from, until, now),
      });
    } catch (error) {
      if (error instanceof RangeError) return errorResponse(400, error.message, 'INVALID_STATS_RANGE');
      throw error;
    }
  }

  if (request.method !== 'PATCH' && request.method !== 'DELETE') {
    return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  }
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  }
  const raw: unknown = await request.json().catch(() => null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return errorResponse(400, 'Invalid stats settings.', 'INVALID_STATS_SETTINGS');
  }
  if (request.method === 'DELETE') {
    if (!('confirmGuildId' in raw) || raw.confirmGuildId !== guildId) {
      return errorResponse(400, 'Confirm the server ID to delete its stored statistics.', 'PURGE_CONFIRMATION_REQUIRED');
    }
    await purgeMembershipStats(env.DB, guildId);
    return new Response(null, { status: 204 });
  }

  const ensureParent = () => ensureGuildParentRow(env.DB, guildId, access.guild.name,
    access.guild.icon ?? null, new Date(now).toISOString());
  if ('action' in raw && raw.action === 'scheduleCounter') {
    const id = 'channelId' in raw ? raw.channelId : null;
    const minutes = 'minutes' in raw ? raw.minutes : undefined;
    if (typeof id !== 'string' || (typeof minutes !== 'number' && minutes !== null)) {
      return errorResponse(400, 'Choose a saved channel and a refresh interval.', 'INVALID_COUNTER_SCHEDULE');
    }
    try {
      await configureCounterRefresh(env.DB, guildId, id, auth.session.user_id, minutes, now);
      return new Response(null, { status: 204 });
    } catch (error) {
      if (error instanceof StatsCounterError) return errorResponse(error.status, error.message, 'COUNTER_SCHEDULE_UNAVAILABLE');
      throw error;
    }
  }
  if ('action' in raw && raw.action === 'detachCounter') {
    if (!('channelId' in raw) || typeof raw.channelId !== 'string' || !isValidSnowflake(raw.channelId)) {
      return errorResponse(400, 'Choose a saved channel.', 'INVALID_COUNTER');
    }
    // Detach does not touch Discord or enable a second rename during cooldown.
    const deleted = await env.DB.prepare(
      'DELETE FROM community_stats_counters WHERE guild_id = ? AND channel_id = ? AND next_attempt_at <= ?',
    ).bind(guildId, raw.channelId, now).run();
    if (deleted.meta.changes !== 1) {
      const saved = await env.DB.prepare('SELECT channel_id FROM community_stats_counters WHERE guild_id = ? AND channel_id = ?')
        .bind(guildId, raw.channelId).first();
      if (saved) return errorResponse(409, 'Wait for this channel’s rename cooldown before removing it.', 'COUNTER_COOLDOWN');
    }
    return new Response(null, { status: 204 });
  }
  if ('action' in raw && (raw.action === 'previewCounter' || raw.action === 'applyCounter')) {
    if (!('channelId' in raw) || typeof raw.channelId !== 'string' ||
        !('template' in raw) || typeof raw.template !== 'string') {
      return errorResponse(400, 'Choose a channel ID and name template.', 'INVALID_COUNTER');
    }
    try {
      if (raw.action === 'previewCounter') {
        return jsonResponse(await previewStatsCounter(env, guildId, raw.channelId, raw.template, fetcher));
      }
      if (!('currentName' in raw) || typeof raw.currentName !== 'string' ||
          !('proposedName' in raw) || typeof raw.proposedName !== 'string') {
        return errorResponse(400, 'Preview the channel rename first.', 'INVALID_COUNTER');
      }
      await ensureParent();
      await applyStatsCounter(env, guildId, raw.template, {
        channelId: raw.channelId, currentName: raw.currentName, proposedName: raw.proposedName, approximateMembers: 0,
      }, fetcher, now);
      return new Response(null, { status: 204 });
    } catch (error) {
      if (error instanceof StatsCounterError) return errorResponse(error.status, error.message, 'COUNTER_UNAVAILABLE');
      throw error;
    }
  }
  if ('excludedChannels' in raw) {
    if (!Array.isArray(raw.excludedChannels) || raw.excludedChannels.length > 50 ||
        !raw.excludedChannels.every((id) => typeof id === 'string' && isValidSnowflake(id))) {
      return errorResponse(400, 'Enter up to 50 valid channel IDs.', 'INVALID_STATS_EXCLUSIONS');
    }
    await ensureParent();
    await setStatsExclusions(env.DB, guildId, raw.excludedChannels, now);
    return new Response(null, { status: 204 });
  }
  if (!('enabled' in raw) || typeof raw.enabled !== 'boolean') {
    return errorResponse(400, 'Choose whether to collect statistics.', 'INVALID_STATS_SETTINGS');
  }
  const metric = 'metric' in raw ? raw.metric : 'membership';
  if (metric !== 'membership' && metric !== 'messages' && metric !== 'voice') {
    return errorResponse(400, 'Choose a supported statistic.', 'INVALID_STATS_SETTINGS');
  }
  if (raw.enabled) await ensureParent();
  // Disabling an unused guild is already satisfied and needs no parent row.
  if (raw.enabled || await env.DB.prepare('SELECT 1 FROM community_stats_settings WHERE guild_id = ?').bind(guildId).first()) {
    if (metric === 'membership') await setMembershipStatsEnabled(env.DB, guildId, raw.enabled, now);
    else await setActivityStatsEnabled(env.DB, guildId, metric, raw.enabled, now);
  }
  return new Response(null, { status: 204 });
}
