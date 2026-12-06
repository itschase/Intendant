import type { Env } from '../types';
import { dispatchGuildAnnouncements } from './announcement-dispatch';
import { enqueueSubjectAnnouncements } from './announcement-queue';
import type { FetchLike } from './discord-api';

export async function runAnnouncementTick(env: Env, fetcher: FetchLike = fetch, now = Date.now()) {
  if (env.COMMUNITY_ANNOUNCEMENTS_ENABLED !== 'true') return;
  const { DB: db } = env;
  const work = await db.prepare(`SELECT w.guild_id, w.event_key, w.subject_id FROM announcement_work w
    JOIN community_event_intake i ON i.guild_id = w.guild_id AND i.enabled = 1
    WHERE w.due_at <= ? ORDER BY w.due_at LIMIT 20`).bind(now)
    .all<{ guild_id: string; event_key: string; subject_id: string }>();
  for (const row of work.results) {
    await enqueueSubjectAnnouncements(db, row.guild_id, row.subject_id, now);
    await db.prepare('DELETE FROM announcement_work WHERE guild_id = ? AND event_key = ?')
      .bind(row.guild_id, row.event_key).run();
  }

  await db.prepare(`UPDATE announcement_deliveries SET status = 'ambiguous', error_code = 'SEND_INTERRUPTED'
    WHERE rowid IN (SELECT rowid FROM announcement_deliveries WHERE status = 'sending' AND attempted_at <= ? LIMIT 30)`)
    .bind(now - 60_000).run();
  const pending = await db.prepare(`SELECT d.guild_id FROM announcement_deliveries d
    JOIN community_event_intake i ON i.guild_id = d.guild_id AND i.enabled = 1
    JOIN announcement_rules r ON r.guild_id = d.guild_id AND r.id = d.rule_id AND r.enabled = 1 AND r.id = 'announcement-' || r.kind
    WHERE d.status = 'pending' AND d.next_attempt_at <= ?
    AND NOT EXISTS (SELECT 1 FROM announcement_guild_backoff b WHERE b.guild_id = d.guild_id AND b.retry_at > ?)
    GROUP BY d.guild_id ORDER BY MIN(d.queued_at) LIMIT 3`)
    .bind(now, now).all<{ guild_id: string }>();
  for (const { guild_id } of pending.results) await dispatchGuildAnnouncements(env, guild_id, fetcher, now);
}
