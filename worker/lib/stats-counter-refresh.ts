import { createServerPermissionCheck } from './server-permission-lock';
import { counterIntervalMax, counterIntervalMin, type CounterPreview } from '../../shared/community-stats';
import type { Env } from '../types';
import type { FetchLike } from './discord-api';
import { createRoleDeliveryGuard } from './role-delivery-guard';
import { previewStatsCounter, statsCounterCooldownMs, StatsCounterError } from './stats-counter';
import { isConfiguredValue, isValidSnowflake } from './http';

type Binding = { guild_id: string; channel_id: string; template: string; expected_name: string;
  outcome: 'ready' | 'pending' | 'uncertain'; refresh_due_at: number; refresh_interval_minutes: number;
  refresh_owner_id: string };

export async function configureCounterRefresh(db: D1Database, guildId: string, channelId: string, ownerId: string,
  minutes: number | null, now: number) {
  if (![guildId, channelId, ownerId].every(isValidSnowflake) || (minutes !== null &&
      (!Number.isSafeInteger(minutes) || minutes < counterIntervalMin || minutes > counterIntervalMax))) {
    throw new StatsCounterError(400, 'Choose a saved channel and a refresh interval from 15 to 1,440 minutes.');
  }
  const result = await db.prepare(`UPDATE community_stats_counters
    SET refresh_due_at=?, refresh_interval_minutes=?, refresh_owner_id=?, refresh_error=NULL
    WHERE guild_id=? AND channel_id=? AND (? IS NULL OR outcome='ready')`)
    .bind(minutes === null ? null : now + minutes * 60_000, minutes, minutes === null ? null : ownerId,
      guildId, channelId, minutes).run();
  if (result.meta.changes !== 1) throw new StatsCounterError(409, 'Save and confirm a live channel preview before setting automatic refresh.');
}

export async function runStatsCounterRefresh(env: Env, fetcher: FetchLike = fetch, now = Date.now()) {
  if (env.COMMUNITY_COUNTER_REFRESH_ENABLED !== 'true' || !isConfiguredValue(env.DISCORD_BOT_TOKEN)) return 0;
  const db = env.DB;
  const guard = createRoleDeliveryGuard(db, fetcher, now);
  if (await guard.backedOff()) return 0;
  const { results } = await db.prepare(`SELECT guild_id,channel_id,template,expected_name,outcome,
    refresh_due_at,refresh_interval_minutes,refresh_owner_id FROM community_stats_counters
    WHERE refresh_due_at <= ? AND next_attempt_at <= ? AND refresh_owner_id IS NOT NULL AND refresh_interval_minutes IS NOT NULL
    ORDER BY refresh_due_at,guild_id,channel_id LIMIT 3`).bind(now, now).all<Binding>();
  let handled = 0;
  const checkServerPermission = createServerPermissionCheck(env, fetcher);
  for (const row of results) {
    if (guard.stopped() || await guard.backedOff()) break;
    if (await checkServerPermission(row.guild_id) !== 'ready') {
      await db.prepare('UPDATE community_stats_counters SET next_attempt_at=? WHERE guild_id=? AND channel_id=? AND refresh_due_at=? AND next_attempt_at<=?')
        .bind(now + 15 * 60_000, row.guild_id, row.channel_id, row.refresh_due_at, now).run();
      continue;
    }
    const key = [row.guild_id, row.channel_id];
    const revision = [row.refresh_due_at, row.refresh_owner_id, row.template, row.expected_name, row.outcome];
    const condition = 'guild_id=? AND channel_id=? AND refresh_due_at=? AND refresh_owner_id=? AND template=? AND expected_name=? AND outcome=?';
    const interval = row.refresh_interval_minutes * 60_000;
    const next = now + interval;
    const pause = (reason: string) => db.prepare(`UPDATE community_stats_counters SET refresh_due_at=NULL, refresh_error=? WHERE ${condition}`)
      .bind(reason, ...key, ...revision).run();
    handled++;
    if (row.outcome !== 'ready') {
      await pause('Verify the live channel after an unconfirmed rename.');
      continue;
    }
    let live: CounterPreview;
    try {
      live = await previewStatsCounter(env, row.guild_id, row.channel_id, row.template, guard.fetcher, row.refresh_owner_id);
    } catch (error) {
      if (await guard.backedOff()) break;
      if (error instanceof StatsCounterError && error.status < 500) await pause(error.message);
      else await db.prepare(`UPDATE community_stats_counters SET refresh_due_at=?, refresh_error=? WHERE ${condition}`)
        .bind(now + Math.min(interval, 15 * 60_000), 'Discord counts are unavailable; will check again.', ...key, ...revision).run();
      continue;
    }
    if (live.currentName !== row.expected_name) {
      await pause('The Discord channel name changed outside this schedule. Preview it to resume.');
      continue;
    }
    if (live.currentName === live.proposedName) {
      await db.prepare(`UPDATE community_stats_counters SET refresh_due_at=?, refresh_error=NULL WHERE ${condition}`)
        .bind(next, ...key, ...revision).run();
      continue;
    }
    if (await guard.backedOff()) break;
    const cooldown = now + statsCounterCooldownMs;
    const claim = await db.prepare(`UPDATE community_stats_counters SET outcome='pending', next_attempt_at=?, refresh_due_at=?
      WHERE ${condition} AND next_attempt_at<=?`).bind(cooldown, next, ...key, ...revision, now).run();
    if (claim.meta.changes !== 1) continue;
    // A pause/edit can occur while the preview resolves. Never send after observing that change.
    const stillScheduled = await db.prepare(`SELECT 1 FROM community_stats_counters WHERE guild_id=? AND channel_id=?
      AND refresh_due_at=? AND refresh_owner_id=? AND template=? AND outcome='pending' AND next_attempt_at=?`)
      .bind(...key, next, row.refresh_owner_id, row.template, cooldown).first();
    if (!stillScheduled || await guard.backedOff()) {
      await db.prepare(`UPDATE community_stats_counters SET outcome='ready', next_attempt_at=?
        WHERE guild_id=? AND channel_id=? AND outcome='pending' AND next_attempt_at=?`).bind(now, ...key, cooldown).run();
      continue;
    }
    const response = await guard.fetcher('https://discord.com/api/v10/channels/' + live.channelId, {
      method: 'PATCH', redirect: 'manual', signal: AbortSignal.timeout(4000),
      headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, 'Content-Type': 'application/json',
        'X-Audit-Log-Reason': 'Intendant scheduled Statistics Channel refresh' },
      body: JSON.stringify({ name: live.proposedName }),
    }).catch(() => null);
    const result = (response?.ok ? await response.json().catch(() => null) : null) as { id?: string; name?: string } | null;
    const confirmed = result?.id === live.channelId && result.name === live.proposedName;
    const throttled = response?.status === 429;
    if (confirmed || throttled) {
      await db.prepare(`UPDATE community_stats_counters SET outcome='ready', expected_name=?, refresh_error=NULL,
        refresh_due_at=CASE WHEN refresh_due_at=? AND refresh_owner_id=? AND ?=1 THEN ? ELSE refresh_due_at END
        WHERE guild_id=? AND channel_id=? AND outcome='pending' AND next_attempt_at=?`)
        .bind(confirmed ? live.proposedName : row.expected_name, next, row.refresh_owner_id, Number(throttled), cooldown,
          ...key, cooldown).run();
    } else {
      await db.prepare(`UPDATE community_stats_counters SET outcome='uncertain', refresh_due_at=NULL,
        refresh_error='The rename was not confirmed. Check the live channel before enabling another update.'
        WHERE guild_id=? AND channel_id=? AND outcome='pending' AND next_attempt_at=?`).bind(...key, cooldown).run();
    }
  }
  return handled;
}
