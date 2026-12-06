import { isValidSnowflake } from './http';

export const maxPersistentRoleDays = 90;
const pageSize = 25;
const dayMs = 86_400_000;

export type PersistentRoleEnrollment = {
  member_id: string;
  role_id: string;
  enabled_since: number;
  verified_join_at: number;
  expires_at: number;
  updated_by: string;
  revision: number;
};

export async function getPersistentRole(db: D1Database, guildId: string, memberId: string, roleId: string) {
  return db.prepare(`SELECT member_id, role_id, enabled_since, verified_join_at, expires_at, updated_by, revision
    FROM persistent_role_enrollments WHERE guild_id=? AND member_id=? AND role_id=?`)
    .bind(guildId, memberId, roleId).first<PersistentRoleEnrollment>();
}

export async function listPersistentRoles(db: D1Database, guildId: string, cursor: [string, string]) {
  const { results } = await db.prepare(`SELECT member_id, role_id, expires_at FROM persistent_role_enrollments
    WHERE guild_id=? AND (member_id, role_id) > (?, ?) ORDER BY member_id, role_id LIMIT ?`)
    .bind(guildId, ...cursor, pageSize + 1).all<Pick<PersistentRoleEnrollment, 'member_id' | 'role_id' | 'expires_at'>>();
  const enrollments = results.slice(0, pageSize);
  const last = enrollments.at(-1);
  return { enrollments, nextCursor: results.length > pageSize && last ? last.member_id + ':' + last.role_id : null };
}

/** Call only after fresh owner, member, screening, role and hierarchy verification. */
export async function rememberPersistentRole(db: D1Database, input: {
  guildId: string; memberId: string; roleId: string; ownerId: string; joinedAt: number; days: number; now: number;
}) {
  const { guildId, memberId, roleId, ownerId, joinedAt, days, now } = input;
  if (![guildId, memberId, roleId, ownerId].every(isValidSnowflake) || !Number.isSafeInteger(now) ||
      !Number.isSafeInteger(joinedAt) || joinedAt <= 0 || joinedAt > now ||
      !Number.isSafeInteger(days) || days < 1 || days > maxPersistentRoleDays) throw new RangeError('Invalid persistent role enrollment.');
  const revision = crypto.getRandomValues(new Uint32Array(2));
  return db.prepare(`INSERT INTO persistent_role_enrollments
    (guild_id,member_id,role_id,enabled_since,verified_join_at,expires_at,updated_by,revision)
    SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (
      SELECT 1 FROM community_event_inbox WHERE guild_id=? AND subject_id=? AND kind='ban_add' AND observed_at>=?
    )
    ON CONFLICT(guild_id,member_id,role_id) DO UPDATE SET enabled_since=excluded.enabled_since,
      verified_join_at=excluded.verified_join_at, expires_at=excluded.expires_at, updated_by=excluded.updated_by,
      revision=excluded.revision`)
    .bind(guildId, memberId, roleId, now, joinedAt, now + days * dayMs, ownerId, revision[0] * 1_048_576 + (revision[1] & 1_048_575),
      guildId, memberId, joinedAt).run().then(result => result.meta.changes === 1);
}

export async function forgetPersistentRole(db: D1Database, guildId: string, memberId: string, roleId: string) {
  await db.prepare('DELETE FROM persistent_role_enrollments WHERE guild_id=? AND member_id=? AND role_id=?')
    .bind(guildId, memberId, roleId).run();
}

/** Include only after inserting the matching verified ban into the same D1 batch. */
export function retirePersistentRolesForBan(db: D1Database, guildId: string, memberId: string, banKey: string, at: number) {
  return db.prepare(`DELETE FROM persistent_role_enrollments WHERE guild_id=? AND member_id=? AND enabled_since<=?
    AND EXISTS (SELECT 1 FROM community_event_inbox WHERE guild_id=? AND event_key=? AND subject_id=? AND kind='ban_add')`)
    .bind(guildId, memberId, at, guildId, banKey, memberId);
}
