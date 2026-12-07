import { memberPerkStatus, type MemberPerk, type MemberPerkPreview } from '../../shared/member-perks';

export type PerkClaimRow = {
  id: string; title: string; description: string; claim_cap: number; claim_count: number;
  required_role_id: string | null; created_at: number; closed_at: number | null; receipt: string | null;
};

export const memberPerkKey = () => crypto.randomUUID().replaceAll('-', '');

export function memberPerkFromRow(row: Omit<PerkClaimRow, 'receipt'>): MemberPerk {
  return { id: row.id, title: row.title, description: row.description, requiredRoleId: row.required_role_id,
    claimCap: row.claim_cap, claimCount: row.claim_count, createdAt: row.created_at, closedAt: row.closed_at };
}

export function readPerkForMember(db: D1Database, guildId: string, perkId: string, memberId: string) {
  return db.prepare(`SELECT p.id,p.title,p.description,p.claim_cap,p.claim_count,p.required_role_id,p.created_at,p.closed_at,c.receipt
    FROM member_perks p LEFT JOIN member_perk_claims c ON c.guild_id=p.guild_id AND c.perk_id=p.id AND c.member_id=?
    WHERE p.guild_id=? AND p.id=?`).bind(memberId, guildId, perkId).first<PerkClaimRow>();
}

export function previewMemberPerk(row: PerkClaimRow, eligible: boolean): MemberPerkPreview {
  return { title: row.title, description: row.description, eligible, claimed: row.receipt !== null,
    status: memberPerkStatus({ closedAt: row.closed_at, claimCount: row.claim_count, claimCap: row.claim_cap }) };
}

export async function makeMemberPerkClaim(db: D1Database, guildId: string, perkId: string, memberId: string, now: number) {
  const receipt = memberPerkKey();
  const result = await db.batch<{ reward_url: string }>([
    db.prepare(`INSERT INTO member_perk_claims(guild_id,perk_id,member_id,receipt,claimed_at)
      SELECT guild_id,id,?,?,? FROM member_perks WHERE guild_id=? AND id=? AND closed_at IS NULL AND claim_count < claim_cap
      ON CONFLICT(guild_id,perk_id,member_id) DO NOTHING`).bind(memberId, receipt, now, guildId, perkId),
    db.prepare(`UPDATE member_perks SET claim_count=claim_count+1 WHERE guild_id=? AND id=? AND EXISTS
      (SELECT 1 FROM member_perk_claims WHERE guild_id=? AND perk_id=? AND member_id=? AND receipt=?)`)
      .bind(guildId, perkId, guildId, perkId, memberId, receipt),
    db.prepare(`SELECT p.reward_url FROM member_perks p JOIN member_perk_claims c
      ON c.guild_id=p.guild_id AND c.perk_id=p.id AND c.member_id=?
      WHERE p.guild_id=? AND p.id=? AND p.closed_at IS NULL`).bind(memberId, guildId, perkId),
  ]);
  return result[2].results[0]?.reward_url ?? null;
}
