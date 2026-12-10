import type { Env } from '../types';
import { announcementFreshnessMs } from '../../shared/announcement-events';
import { announcementDeliveryBatchSize, dispatchGuildAnnouncements } from './announcement-dispatch';
import { enqueueSubjectAnnouncements } from './announcement-queue';
import { isManagedAnnouncementGuild, parseManagedAnnouncementScope, usesInstalledAnnouncementGuilds } from './announcement-scope';
import type { FetchLike } from './discord-api';

const announcementWorkBatchSize = 20;
const pendingGuildBatchSize = 3;

export async function runAnnouncementTick(env: Env, fetcher: FetchLike = fetch, now = Date.now()) {
  if (env.COMMUNITY_ANNOUNCEMENTS_ENABLED !== 'true') return false;
  const scope = parseManagedAnnouncementScope(env);
  if (usesInstalledAnnouncementGuilds(env)) return runScopedAnnouncementTick(env, fetcher, now, []);
  if (!scope.valid) return false;
  return runScopedAnnouncementTick(env, fetcher, now, [...scope.guildIds]);
}

/** A verified intake event can wake only its own explicitly managed guild. */
export async function runGuildAnnouncementTick(env: Env, guildId: string, fetcher: FetchLike = fetch, now = Date.now()) {
  if (env.COMMUNITY_ANNOUNCEMENTS_ENABLED !== 'true' || !isManagedAnnouncementGuild(env, guildId)) return false;
  return runScopedAnnouncementTick(env, fetcher, now, [guildId], guildId);
}

async function runScopedAnnouncementTick(env: Env, fetcher: FetchLike, now: number, scopedGuilds: string[], liveGuild?: string) {
  const startedAt = performance.now();
  // Use measured elapsed time with the tick's logical wall-clock origin.
  const currentTime = () => now + Math.ceil(Math.max(0, performance.now() - startedAt));
  const { DB: db } = env;
  const guildClause = (column: string) =>
    scopedGuilds.length ? `${column} IN (${scopedGuilds.map(() => '?').join(',')})` : '1 = 1';
  const guildBinds = scopedGuilds;
  const installation = (column: string) => usesInstalledAnnouncementGuilds(env) ?
    `AND EXISTS (SELECT 1 FROM guilds g WHERE g.id = ${column} AND g.installed_at IS NOT NULL AND g.last_diagnostic_status <> 'not_installed')` : '';

  await db.prepare(`UPDATE announcement_deliveries SET status = 'cancelled', error_code = 'EVENT_EXPIRED'
    WHERE rowid IN (SELECT rowid FROM announcement_deliveries WHERE status = 'pending' AND queued_at < ? AND ${guildClause('guild_id')}
      ORDER BY queued_at LIMIT 100)`).bind(now - announcementFreshnessMs, ...guildBinds).run();
  const work = await db.prepare(`SELECT w.guild_id, w.event_key, w.subject_id FROM announcement_work w
    JOIN community_event_intake i ON i.guild_id = w.guild_id AND i.enabled = 1
    WHERE w.due_at <= ? AND ${guildClause('w.guild_id')} ${installation('w.guild_id')} ORDER BY w.due_at LIMIT ${announcementWorkBatchSize}`).bind(now, ...guildBinds)
    .all<{ guild_id: string; event_key: string; subject_id: string }>();
  for (const row of work.results) {
    await enqueueSubjectAnnouncements(db, row.guild_id, row.subject_id, now);
    await db.prepare('DELETE FROM announcement_work WHERE guild_id = ? AND event_key = ?')
      .bind(row.guild_id, row.event_key).run();
  }

  await db.prepare(`UPDATE announcement_deliveries SET status = 'ambiguous', error_code = 'SEND_INTERRUPTED'
    WHERE rowid IN (SELECT rowid FROM announcement_deliveries WHERE status = 'sending' AND attempted_at <= ? AND ${guildClause('guild_id')} LIMIT 30)`)
    .bind(now - 60_000, ...guildBinds).run();
  const pending = await db.prepare(`SELECT d.guild_id FROM announcement_deliveries d
    JOIN community_event_intake i ON i.guild_id = d.guild_id AND i.enabled = 1
    JOIN announcement_rules r ON r.guild_id = d.guild_id AND r.id = d.rule_id AND r.enabled = 1 AND r.id = 'announcement-' || r.kind
    WHERE d.status = 'pending' AND d.next_attempt_at <= ? AND d.queued_at >= ? AND ${guildClause('d.guild_id')} ${installation('d.guild_id')}
    AND NOT EXISTS (SELECT 1 FROM announcement_guild_backoff b WHERE b.guild_id = d.guild_id AND b.retry_at > ?)
    AND NOT EXISTS (SELECT 1 FROM announcement_deliveries sending WHERE sending.guild_id = d.guild_id AND sending.status = 'sending')
    GROUP BY d.guild_id ORDER BY MIN(d.queued_at) LIMIT ${pendingGuildBatchSize}`)
    .bind(now, now - announcementFreshnessMs, ...guildBinds, now).all<{ guild_id: string }>();
  let saturated = work.results.length === announcementWorkBatchSize || pending.results.length === pendingGuildBatchSize;
  let attemptedAny = false;
  for (const { guild_id } of pending.results) {
    const attempted = await dispatchGuildAnnouncements(env, guild_id, fetcher, now, currentTime);
    attemptedAny ||= attempted > 0;
    saturated ||= attempted === announcementDeliveryBatchSize;
  }
  if (liveGuild && attemptedAny && !saturated) {
    // A later request can queue work while this request is awaiting Discord.
    // Its wake cannot take the guild's send slot. Recheck after releasing it;
    // the wake coordinator permits at most two passes for backlog alone.
    const recheckAt = currentTime();
    const moreReady = await db.prepare(`SELECT 1 FROM announcement_deliveries d
      JOIN community_event_intake i ON i.guild_id = d.guild_id AND i.enabled = 1
      JOIN announcement_rules r ON r.guild_id = d.guild_id AND r.id = d.rule_id AND r.enabled = 1 AND r.id = 'announcement-' || r.kind
      WHERE d.guild_id = ? AND d.status = 'pending' AND d.next_attempt_at <= ? AND d.queued_at >= ?
      AND NOT EXISTS (SELECT 1 FROM announcement_guild_backoff b WHERE b.guild_id = d.guild_id AND b.retry_at > ?)
      AND NOT EXISTS (SELECT 1 FROM announcement_deliveries sending WHERE sending.guild_id = d.guild_id AND sending.status = 'sending')
      LIMIT 1`).bind(liveGuild, recheckAt, recheckAt - announcementFreshnessMs, recheckAt).first();
    return Boolean(moreReady);
  }
  return saturated;
}
