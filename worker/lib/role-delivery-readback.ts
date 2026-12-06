import type { Env } from '../types';
import { fetchDiscordGuildMemberById, type FetchLike } from './discord-api';
import { createRoleDeliveryGuard } from './role-delivery-guard';

const settleMs = 60_000;
const reviewWindowMs = 24 * 60 * 60_000;

/** Reconciliation records only what Discord shows now. It cannot prove who set the role and never retries a mutation. */
export async function runJoinRoleReadback(env: Env, fetcher: FetchLike = fetch, now = Date.now()) {
  const auto = Number(env.COMMUNITY_AUTO_ROLES_ENABLED === 'true');
  const persistent = Number(env.COMMUNITY_PERSISTENT_ROLES_ENABLED === 'true');
  if (!auto && !persistent) return 0;
  const guard = createRoleDeliveryGuard(env.DB, fetcher, now);
  if (await guard.backedOff()) return 0;
  const { results } = await env.DB.prepare(`SELECT r.guild_id,r.event_key,r.member_id,r.role_id FROM community_auto_role_receipts r
    JOIN community_event_intake i ON i.guild_id=r.guild_id AND i.enabled=1
    WHERE r.status IN ('claimed','uncertain') AND r.readback_at IS NULL AND r.created_at BETWEEN ? AND ?
     AND ((r.source='auto' AND ?=1) OR (r.source='persistent' AND ?=1))
    ORDER BY r.created_at,r.guild_id LIMIT 2`).bind(now - reviewWindowMs, now - settleMs, auto, persistent)
    .all<{ guild_id: string; event_key: string; member_id: string; role_id: string }>();
  let total = 0;
  for (const row of results) {
    if (guard.stopped() || await guard.backedOff()) break;
    const prefix = 'join:' + row.member_id + ':';
    const stamp = row.event_key.startsWith(prefix) ? Number(row.event_key.slice(prefix.length)) : NaN;
    const member = Number.isSafeInteger(stamp) && stamp > 0
      ? await fetchDiscordGuildMemberById(env, row.guild_id, row.member_id, guard.fetcher) : null;
    if (await guard.backedOff()) break;
    const actual = Date.parse(member?.joined_at ?? '');
    const readback = !member || member.user?.id !== row.member_id || !Array.isArray(member.roles) ||
        !Number.isSafeInteger(actual) ? 'unavailable' : actual !== stamp ? 'different_join' :
      member.roles.includes(row.role_id) ? 'present' : 'absent';
    const result = await env.DB.prepare(`UPDATE community_auto_role_receipts SET readback=?,readback_at=?
      WHERE guild_id=? AND event_key=? AND role_id=? AND status IN ('claimed','uncertain') AND readback_at IS NULL
      AND EXISTS (SELECT 1 FROM community_event_intake WHERE guild_id=? AND enabled=1)`)
      .bind(readback, now, row.guild_id, row.event_key, row.role_id, row.guild_id).run();
    total += result.meta.changes;
  }
  return total;
}
