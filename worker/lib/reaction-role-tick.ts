import { createServerPermissionCheck } from './server-permission-lock';
import type { Env } from '../types';
import type { FetchLike } from './discord-api';
import { createAutoRoleDiscord } from './community-auto-role-discord';
import { evaluateCommunityRoleChange } from './community-role-policy';
import { createRoleDeliveryGuard } from './role-delivery-guard';
import { memberStillReacted, reactionRoleWindowMs, type ReactionRoleRule } from './reaction-roles';

type Candidate = ReactionRoleRule & { event_key: string; member_id: string; observed_at: number };

const stillEligible = `
    JOIN reaction_role_rules r ON r.guild_id=w.guild_id AND r.channel_id=w.channel_id AND r.message_id=w.message_id
      AND r.emoji_key=w.emoji_key AND r.revision=w.revision AND r.enabled_since<=w.observed_at
    JOIN community_event_intake i ON i.guild_id=w.guild_id AND i.enabled=1
    WHERE w.cancelled_at IS NULL AND NOT EXISTS (
      SELECT 1 FROM community_event_inbox m WHERE m.guild_id=w.guild_id AND m.subject_id=w.member_id
        AND m.kind IN ('member_leave','ban_add') AND m.observed_at>=w.observed_at
    )
`;

export async function runReactionRoleTick(env: Env, fetcher: FetchLike = fetch, now = Date.now()) {
  if (env.COMMUNITY_REACTION_ROLES_ENABLED !== 'true') return 0;
  const db = env.DB;
  const guard = createRoleDeliveryGuard(db, fetcher, now);
  if (await guard.backedOff()) return 0;
  const discord = createAutoRoleDiscord(env, guard.fetcher);
  const { results } = await db.prepare(`SELECT r.*,w.event_key,w.member_id,w.observed_at
    FROM reaction_role_work w ${stillEligible}
    AND w.status='pending' AND w.observed_at BETWEEN ? AND ?
    ORDER BY w.observed_at,w.guild_id,w.event_key LIMIT 4`)
    .bind(now - reactionRoleWindowMs, now - 5000).all<Candidate>();
  let processed = 0;
  const checkServerPermission = createServerPermissionCheck(env, fetcher);
  for (const row of results) {
    if (await checkServerPermission(row.guild_id) !== 'ready') continue;
    if (guard.stopped() || await guard.backedOff()) break;
    const key = [row.guild_id, row.event_key];
    const claim = await db.prepare("UPDATE reaction_role_work SET status='claimed' WHERE guild_id=? AND event_key=? AND status='pending' AND cancelled_at IS NULL")
      .bind(...key).run();
    if (claim.meta.changes !== 1) continue;
    processed++;
    let outcome: 'skipped' | 'pending' | 'accepted' | 'rejected' | 'uncertain' | 'throttled' = 'skipped';
    try {
      const context = await discord.load(row.guild_id, row.member_id);
      if (await guard.backedOff()) { outcome = 'pending'; continue; }
      const member = context?.member;
      const joinedAt = Date.parse(member?.joined_at ?? '');
      if (!context || context.guild.id !== row.guild_id || context.guild.owner_id !== row.updated_by ||
          !context.channels?.some(ch => ch.id === row.channel_id) || member?.user?.id !== row.member_id ||
          member.user.bot || member.pending !== false || !Number.isSafeInteger(joinedAt) || joinedAt > row.observed_at) continue;
      const role = evaluateCommunityRoleChange({ ...context, roleId: row.role_id,
        configuredRoleIds: new Set([row.role_id]), protectedRoleIds: new Set(), ownedRoleIds: new Set(), operation: 'add' });
      if (!role.ok || !role.changeRequired) continue;
      const reacted = await memberStillReacted(env, guard.fetcher, row, row.member_id);
      if (await guard.backedOff()) { outcome = 'pending'; continue; }
      if (!reacted || !await db.prepare(`SELECT 1 FROM reaction_role_work w ${stillEligible}
        AND w.guild_id=? AND w.event_key=? AND w.status='claimed'`).bind(...key).first()) continue;
      if (await guard.backedOff()) { outcome = 'pending'; continue; }
      outcome = 'uncertain';
      outcome = await discord.add(row.guild_id, row.member_id, row.role_id, 'reaction');
    } finally {
      const next = outcome === 'throttled' ? 'pending' : outcome;
      await db.prepare(`UPDATE reaction_role_work SET status=CASE
        WHEN ?='pending' AND cancelled_at IS NOT NULL THEN 'cancelled' ELSE ? END
        WHERE guild_id=? AND event_key=? AND status='claimed'`).bind(next, next, ...key).run();
    }
  }
  return processed;
}
