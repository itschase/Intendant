import type { CommunityEvent } from '../../shared/community-events';
import type { Env } from '../types';
import { createAutoRoleDiscord } from './community-auto-role-discord';
import { processAutoRoleJoin } from './community-auto-roles';
import type { FetchLike } from './discord-api';

const eligibilityMs = 300_000;

export async function runAutoRoleTick(env: Env, fetcher: FetchLike = fetch, now = Date.now()) {
  if (env.COMMUNITY_AUTO_ROLES_ENABLED !== 'true') return 0;
  const db = env.DB;
  if (await db.prepare('SELECT 1 FROM auto_role_dispatch_backoff WHERE id = 1 AND resume_at > ?').bind(now).first()) return 0;

  const { results } = await db.prepare(`SELECT j.guild_id, j.subject_id, j.observed_at, j.member_json
    FROM community_event_inbox j
    JOIN community_auto_role_settings c ON c.guild_id=j.guild_id AND c.enabled=1 AND c.enabled_since <= j.observed_at
    JOIN community_event_intake i ON i.guild_id=j.guild_id AND i.enabled=1
    WHERE j.kind='member_join' AND j.observed_at BETWEEN ? AND ?
      AND json_extract(j.member_json, '$.bot')=0 AND json_extract(j.member_json, '$.joinedAt') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM community_auto_role_receipts r WHERE r.guild_id=j.guild_id AND r.event_key=j.event_key)
      AND NOT EXISTS (SELECT 1 FROM community_event_inbox e WHERE e.guild_id=j.guild_id AND e.subject_id=j.subject_id
        AND e.kind IN ('member_leave', 'ban_add') AND e.observed_at >= j.observed_at)
      AND (json_extract(j.member_json, '$.pending')=0 OR EXISTS (
        SELECT 1 FROM community_event_inbox u WHERE u.guild_id=j.guild_id AND u.subject_id=j.subject_id
          AND u.kind='member_update' AND u.observed_at BETWEEN j.observed_at AND ?
          AND json_extract(u.member_json, '$.pending')=0 AND json_extract(u.member_json, '$.bot')=0
          AND json_extract(u.member_json, '$.joinedAt')=json_extract(j.member_json, '$.joinedAt')))
    ORDER BY j.observed_at, j.guild_id LIMIT 4`).bind(now - eligibilityMs, now, now)
    .all<{ guild_id: string; subject_id: string; observed_at: number; member_json: string }>();
  let retryAt = 0;
  const guardedFetch: FetchLike = async (input, init) => {
    if (retryAt) return new Response(null, { status: 429 });
    const result = await fetcher(input, init);
    if (result.status === 429) {
      const retryAfter = Number(result.headers.get('Retry-After') ?? 60);
      retryAt = now + 1000 * Math.max(60, Number.isFinite(retryAfter) ? retryAfter : 60);
      await db.prepare(`INSERT INTO auto_role_dispatch_backoff (id, resume_at) VALUES (1, ?)
        ON CONFLICT(id) DO UPDATE SET resume_at=MAX(resume_at,excluded.resume_at)`).bind(retryAt).run();
    }
    return result;
  };
  const discord = createAutoRoleDiscord(env, guardedFetch);
  let processed = 0;
  for (const row of results) {
    if (retryAt) break;
    const member = JSON.parse(row.member_json) as CommunityEvent['member'];
    if (!member) continue;
    // The queue verified the corresponding screening update. Keep the canonical join, not the update, as the receipt key.
    await processAutoRoleJoin(db, discord, { version: 1, guildId: row.guild_id, subjectId: row.subject_id,
      observedAt: row.observed_at, kind: 'member_join', sessionId: 'persisted', sequence: 0,
      member: { ...member, pending: false },
    }, now, true);
    processed++;
  }
  return processed;
}
