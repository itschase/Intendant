import { communityInboxRetentionMs } from '../../shared/community-ingest-auth';
import type { CommunityEvent } from '../../shared/community-events';
import type { Env } from '../types';
import { createAutoRoleDiscord } from './community-auto-role-discord';
import { autoRoleReadyWindowMs, processAutoRoleJoin } from './community-auto-roles';
import { discordRetryAfterSeconds, type FetchLike } from './discord-api';

export async function runAutoRoleTick(env: Env, fetcher: FetchLike = fetch, now = Date.now()) {
  if (env.COMMUNITY_AUTO_ROLES_ENABLED !== 'true') return 0;
  const db = env.DB;
  const backedOff = async () => Boolean(await db.prepare('SELECT 1 FROM auto_role_dispatch_backoff WHERE id = 1 AND resume_at > ?').bind(now).first());
  if (await backedOff()) return 0;

  const { results } = await db.prepare(`WITH ready_join_events AS (
    SELECT j.guild_id, j.event_key, j.subject_id, j.observed_at, j.member_json, j.observed_at AS ready_at
    FROM community_event_inbox j WHERE j.kind='member_join' AND j.observed_at BETWEEN ?1 AND ?2
      AND json_extract(j.member_json, '$.pending')=0
    UNION ALL
    SELECT j.guild_id, j.event_key, j.subject_id, j.observed_at, j.member_json, MIN(u.observed_at) AS ready_at
    FROM community_event_inbox u
    JOIN community_event_inbox j ON j.guild_id=u.guild_id AND j.subject_id=u.subject_id
      AND j.kind='member_join' AND j.observed_at BETWEEN ?3 AND u.observed_at
      AND json_extract(j.member_json, '$.pending') IS NOT 0
      AND json_extract(j.member_json, '$.joinedAt')=json_extract(u.member_json, '$.joinedAt')
    WHERE u.kind='member_update' AND u.observed_at BETWEEN ?1 AND ?2
      AND json_extract(u.member_json, '$.pending')=0 AND json_extract(u.member_json, '$.bot')=0
      AND NOT EXISTS (
        SELECT 1 FROM community_event_inbox p WHERE p.guild_id=u.guild_id AND p.subject_id=u.subject_id
          AND p.kind='member_update' AND p.observed_at >= j.observed_at AND p.observed_at < ?1
          AND json_extract(p.member_json, '$.pending')=0 AND json_extract(p.member_json, '$.bot')=0
          AND json_extract(p.member_json, '$.joinedAt')=json_extract(j.member_json, '$.joinedAt')
      )
    GROUP BY j.guild_id, j.event_key, j.subject_id, j.observed_at, j.member_json
  )
  SELECT j.guild_id, j.subject_id, j.observed_at, j.member_json, j.ready_at, c.role_id
    FROM ready_join_events j
    JOIN community_auto_role_settings c ON c.guild_id=j.guild_id AND c.enabled=1 AND c.enabled_since <= j.observed_at
    JOIN community_event_intake i ON i.guild_id=j.guild_id AND i.enabled=1
    WHERE json_extract(j.member_json, '$.bot')=0 AND json_extract(j.member_json, '$.joinedAt') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM community_auto_role_receipts r WHERE r.guild_id=j.guild_id AND r.event_key=j.event_key AND r.role_id=c.role_id)
      AND NOT EXISTS (SELECT 1 FROM community_event_inbox e WHERE e.guild_id=j.guild_id AND e.subject_id=j.subject_id
        AND e.kind IN ('member_leave', 'ban_add') AND e.observed_at >= j.observed_at)
    ORDER BY j.ready_at, j.guild_id, j.event_key, c.role_id LIMIT 4`).bind(now - autoRoleReadyWindowMs, now, now - communityInboxRetentionMs)
    .all<{ guild_id: string; subject_id: string; observed_at: number; member_json: string; ready_at: number; role_id: string }>();
  let pause: Promise<unknown> | undefined;
  const guardedFetch: FetchLike = async (input, init) => {
    if (pause) {
      await pause;
      return new Response(null, { status: 429 });
    }
    const result = await fetcher(input, init);
    if (result.status === 429) {
      const persist = async () => {
        // A concurrent read may discover a longer route or global limit.
        const seconds = await discordRetryAfterSeconds(result);
        const retryAt = now + 1000 * Math.max(60, seconds ?? 60);
        await db.prepare(`INSERT INTO auto_role_dispatch_backoff (id, resume_at) VALUES (1, ?)
          ON CONFLICT(id) DO UPDATE SET resume_at=MAX(resume_at,excluded.resume_at)`).bind(retryAt).run();
      };
      const priorPause = pause;
      pause = Promise.all([priorPause, persist()]);
      await pause;
    }
    return result;
  };
  const discord = { ...createAutoRoleDiscord(env, guardedFetch), backedOff };
  let processed = 0;
  for (const row of results) {
    if (pause || await backedOff()) break;
    const member = JSON.parse(row.member_json) as CommunityEvent['member'];
    if (!member) continue;
    // The queue verified the corresponding screening update. Keep the canonical join, not the update, as the receipt key.
    await processAutoRoleJoin(db, discord, { version: 1, guildId: row.guild_id, subjectId: row.subject_id,
      observedAt: row.observed_at, kind: 'member_join', sessionId: 'persisted', sequence: 0,
      member: { ...member, pending: false },
    }, now, true, row.ready_at, row.role_id);
    processed++;
  }
  return processed;
}
