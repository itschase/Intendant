import { bannerProfile, type BannerProfile } from './announcement-profile';
export const COMMUNITY_EVENT_KINDS = ['member_join', 'member_leave', 'member_update', 'ban_add', 'ban_remove'] as const;
export type CommunityEventKind = typeof COMMUNITY_EVENT_KINDS[number];

export interface CommunityEvent {
  version: 1;
  guildId: string;
  kind: CommunityEventKind;
  subjectId: string;
  observedAt: number;
  sessionId: string;
  sequence: number;
  replayed?: true;
  profile?: BannerProfile;
  member: { displayName?: string; bot: boolean; pending: boolean | null; joinedAt: string | null; premiumSince: string | null; boostKnown: boolean } | null;
}

const dispatchKinds = new Map<string, CommunityEventKind>([
  ['GUILD_MEMBER_ADD', 'member_join'], ['GUILD_MEMBER_REMOVE', 'member_leave'],
  ['GUILD_MEMBER_UPDATE', 'member_update'], ['GUILD_BAN_ADD', 'ban_add'], ['GUILD_BAN_REMOVE', 'ban_remove'],
]);

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const snowflake = (value: unknown): value is string => typeof value === 'string' && /^\d{17,20}$/.test(value);
const instant = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 35 && Number.isFinite(Date.parse(value));

export function safeAnnouncementMemberName(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const cleaned = Array.from(value.normalize('NFC').replace(/[^\p{L}\p{M}\p{N} .’'-]/gu, ' ')
    .replace(/\s+/g, ' ').trim()).slice(0, 40).join('');
  return cleaned || undefined;
}

export function isCommunityEvent(value: unknown): value is CommunityEvent {
  const event = record(value);
  if (!event || event.version !== 1 || !snowflake(event.guildId) || !snowflake(event.subjectId) ||
      !COMMUNITY_EVENT_KINDS.some((kind) => kind === event.kind) ||
      typeof event.sessionId !== 'string' || !/^[\w-]{1,128}$/.test(event.sessionId) ||
      typeof event.sequence !== 'number' || !Number.isSafeInteger(event.sequence) || event.sequence < 0 ||
      (event.replayed !== undefined && event.replayed !== true) ||
      typeof event.observedAt !== 'number' || !Number.isSafeInteger(event.observedAt) || event.observedAt <= 0) return false;
  if(event.profile !== undefined){
    const raw=record(event.profile), clean=bannerProfile(event.profile) as Record<string,unknown>;
    if(!raw||Object.entries(raw).some(([k,v])=>!Object.hasOwn(clean,k)||v!==clean[k]))return false;
  }
  if (event.kind !== 'member_join' && event.kind !== 'member_update') return event.member === null;
  const member = record(event.member);
  return !!member && typeof member.bot === 'boolean' && typeof member.boostKnown === 'boolean' &&
    (member.displayName === undefined || (typeof member.displayName === 'string'
      && safeAnnouncementMemberName(member.displayName) === member.displayName)) &&
    (member.pending === null || typeof member.pending === 'boolean') &&
    (member.joinedAt === null || instant(member.joinedAt)) &&
    (member.premiumSince === null || instant(member.premiumSince));
}

export function normalizeCommunityDispatch(frame: unknown, sessionId: string, observedAt: number): CommunityEvent | null {
  const dispatch = record(frame);
  if (!dispatch || dispatch.op !== 0 || typeof dispatch.t !== 'string') return null;
  const kind = dispatchKinds.get(dispatch.t);
  const data = record(dispatch.d);
  const user = record(data?.user);
  if (!kind || !data || !user) return null;

  const event = {
    version: 1, guildId: data.guild_id, kind, subjectId: user.id, observedAt, sessionId, sequence: dispatch.s,
    profile: bannerProfile({displayName:data.nick??user.global_name??user.username,username:user.username,
      avatarHash:user.avatar,guildAvatarHash:data.avatar,discriminator:user.discriminator}),
    member: kind === 'member_join' || kind === 'member_update' ? {
      displayName: [data.nick, user.global_name, user.username].map(safeAnnouncementMemberName).find(Boolean),
      bot: user.bot === true,
      pending: typeof data.pending === 'boolean' ? data.pending : null,
      joinedAt: instant(data.joined_at) ? data.joined_at : null,
      premiumSince: instant(data.premium_since) ? data.premium_since : null,
      boostKnown: data.premium_since === null || instant(data.premium_since),
    } : null,
  };
  const {profile,...base} = event;
  const result = Object.keys(profile).length ? event : base;
  return isCommunityEvent(result) ? result : null;
}

export function communityEventKey(event: CommunityEvent): string {
  if (event.kind === 'member_join' && event.member?.joinedAt) {
    return `join:${event.subjectId}:${Date.parse(event.member.joinedAt)}`;
  }
  return `dispatch:${event.sessionId}:${event.sequence}`;
}
