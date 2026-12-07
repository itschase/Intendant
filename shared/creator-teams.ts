export type CreatorTeam = { id: string; name: string; contributorIds: string[] };
export type CreatorTeamSubmission = { title: string; body: string; url: string | null };
export type CreatorTeamDraft = CreatorTeamSubmission & {
  id: string; memberId: string; status: 'pending' | 'approved' | 'returned'; note: string; createdAt: number;
};
export type CreatorTeamWorkspace = { name: string; drafts: CreatorTeamDraft[]; csrfToken?: string | null };
export const creatorTeamId = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
export const creatorTeamMemberId = (value: unknown): value is string => typeof value === 'string' && /^\d{17,20}$/.test(value);
export const creatorTeamPortalPath = (guildId: string, teamId: string) => '/creator-team/' + guildId + '/' + teamId;
export const creatorTeamsApiPath = (guildId: string, teamId?: string) =>
  '/api/guilds/' + guildId + '/creator-teams' + (teamId ? '/' + teamId : '');

export function parseCreatorTeamDraft(raw: Record<string, unknown>): CreatorTeamSubmission | null {
  const { title, body, url } = raw;
  if (typeof title !== 'string' || !title.trim() || title.length > 100 ||
      typeof body !== 'string' || !body.trim() || body.length > 1800 ||
      (url !== undefined && url !== null && typeof url !== 'string')) return null;
  let safeUrl: string | null = null;
  if (typeof url === 'string' && url.trim()) {
    if (url.length > 500) return null;
    try {
      const address = new URL(url.trim());
      if (address.protocol !== 'https:' || address.username || address.password || address.port ||
          !address.hostname.includes('.') || address.hostname.endsWith('.local') ||
          /(^|\.)discord(?:app)?\.com$/.test(address.hostname) && /\/api(?:\/v\d+)?\/webhooks(?:\/|$)/i.test(address.pathname)) return null;
      safeUrl = address.href;
    } catch { return null; }
  }
  return { title: title.trim(), body: body.trim(), url: safeUrl };
}
