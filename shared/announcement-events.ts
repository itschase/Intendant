import type { CommunityEvent } from './community-events';

export type AnnouncementEventKind = 'join' | 'leave' | 'ban' | 'boost';
export const departureCorrelationMs = 30_000;
type Observation = Pick<CommunityEvent, 'guildId' | 'subjectId' | 'kind' | 'observedAt' | 'member'>;

/** Recompute after the hold window with all observations for this member. */
export function classifyAnnouncement(
  event: Observation,
  observations: readonly Observation[],
  now: number,
  waitForScreening: boolean,
): AnnouncementEventKind | null {
  const related = observations.filter((entry) => entry.guildId === event.guildId && entry.subjectId === event.subjectId);
  if (event.kind === 'ban_add') return 'ban';
  if (event.kind === 'member_leave') {
    if (now < event.observedAt + departureCorrelationMs) return null;
    return related.some((entry) => entry.kind === 'ban_add' &&
      Math.abs(entry.observedAt - event.observedAt) <= departureCorrelationMs) ? null : 'leave';
  }
  if (event.kind === 'member_join') {
    if (!waitForScreening || event.member?.pending === false) return 'join';
    const joinedAt = event.member?.joinedAt;
    if (!joinedAt) return null;
    const passed = related.some((entry) => entry.kind === 'member_update' && entry.observedAt >= event.observedAt &&
      entry.member?.joinedAt === joinedAt && entry.member.pending === false);
    const departed = related.some((entry) => (entry.kind === 'member_leave' || entry.kind === 'ban_add') &&
      entry.observedAt >= event.observedAt);
    return passed && !departed ? 'join' : null;
  }
  if (event.kind !== 'member_update' || !event.member?.premiumSince || !event.member.joinedAt) return null;
  const prior = related.filter((entry) => (entry.kind === 'member_join' || entry.kind === 'member_update') &&
    entry.member?.joinedAt === event.member?.joinedAt && entry.observedAt < event.observedAt)
    .sort((left, right) => right.observedAt - left.observedAt)[0];
  return prior?.member?.boostKnown && prior.member.premiumSince === null ? 'boost' : null;
}
