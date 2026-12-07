export type MemberPerkSettings = { title: string; description: string; requiredRoleId: string | null; rewardUrl: string; claimCap: number };
export type MemberPerk = Omit<MemberPerkSettings, 'rewardUrl'> & {
  id: string; claimCount: number; createdAt: number; closedAt: number | null;
};
export type MemberPerkPreview = { title: string; description: string; eligible: boolean; claimed: boolean; status: 'open' | 'full' | 'closed' };
export const memberPerkGuildId = (value: unknown): value is string => typeof value === 'string' && /^\d{17,20}$/.test(value);
export const memberPerkId = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
export const memberPerkPath = (guildId: string, id: string) => '/perks/' + guildId + '/' + id;
export const memberPerksApiPath = (guildId: string, id?: string) => '/api/guilds/' + guildId + '/community/member-perks' + (id ? '/' + id : '');
export const memberPerkLimit = 30;

export function memberPerkStatus(perk: Pick<MemberPerk, 'closedAt' | 'claimCount' | 'claimCap'>): MemberPerkPreview['status'] {
  return perk.closedAt !== null ? 'closed' : perk.claimCount >= perk.claimCap ? 'full' : 'open';
}

export function safeRewardUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 1024) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !url.hostname.includes('.') ||
      url.hostname.endsWith('.localhost') || url.hostname.endsWith('.local') || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)) return null;
    return url.href;
  } catch { return null; }
}

export function parseMemberPerkSettings(value: unknown): MemberPerkSettings | null {
  if (!value || typeof value !== 'object') return null;
  const { title, description, requiredRoleId, rewardUrl, claimCap } = value as Record<string, unknown>;
  const safeUrl = safeRewardUrl(rewardUrl);
  if (typeof title !== 'string' || !title.trim() || title.length > 100 ||
    typeof description !== 'string' || description.length > 800 ||
    (requiredRoleId !== null && !memberPerkGuildId(requiredRoleId)) ||
    !safeUrl || typeof claimCap !== 'number' || !Number.isInteger(claimCap) || claimCap < 1 || claimCap > 10000) return null;
  return { title: title.trim(), description: description.trim(), requiredRoleId, rewardUrl: safeUrl, claimCap };
}
