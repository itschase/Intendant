import type { CommunityEvent } from './community-events';

export type AnnouncementEventKind = 'join' | 'leave' | 'ban' | 'boost';
export const departureCorrelationMs = 30_000;
export const announcementFreshnessMs = 5 * 60_000;
type Observation = Pick<CommunityEvent, 'guildId' | 'subjectId' | 'kind' | 'observedAt' | 'member' | 'replayed'>;

function withinWindow(time: number, now: number) {
  return time <= now && time >= now - announcementFreshnessMs;
}

/** Recompute after the hold window with all observations for this member. */
export function classifyAnnouncement(
  event: Observation,
  observations: readonly Observation[],
  now: number,
  waitForScreening: boolean,
): AnnouncementEventKind | null {
  const related = observations.filter((entry) => entry.guildId === event.guildId && entry.subjectId === event.subjectId);
  // Discord provides no occurrence timestamp on departures or bans during RESUME.
  if (event.kind === 'ban_add') return !event.replayed && withinWindow(event.observedAt, now) ? 'ban' : null;
  if (event.kind === 'member_leave') {
    if (event.replayed || !withinWindow(event.observedAt, now) || now < event.observedAt + departureCorrelationMs) return null;
    return related.some((entry) => entry.kind === 'ban_add' &&
      Math.abs(entry.observedAt - event.observedAt) <= departureCorrelationMs) ? null : 'leave';
  }
  if (event.kind === 'member_join') {
    const joinedAt = event.member?.joinedAt;
    if ((event.replayed && !joinedAt) || (joinedAt && !withinWindow(Date.parse(joinedAt), event.observedAt))) return null;
    if (related.some((entry) => (entry.kind === 'member_leave' || entry.kind === 'ban_add') &&
      entry.observedAt >= event.observedAt)) return null;
    if (!waitForScreening || event.member?.pending === false) return withinWindow(event.observedAt, now) ? 'join' : null;
    if (!joinedAt) return null;
    const passed = related.some((entry) => entry.kind === 'member_update' && entry.observedAt >= event.observedAt &&
      !entry.replayed && withinWindow(entry.observedAt, now) && entry.member?.joinedAt === joinedAt && entry.member.pending === false);
    return passed ? 'join' : null;
  }
  if (event.kind !== 'member_update' || !event.member?.premiumSince || !event.member.joinedAt) return null;
  const startedAt = Date.parse(event.member.premiumSince);
  if (!withinWindow(startedAt, event.observedAt) || !withinWindow(event.observedAt, now)) return null;
  const sameStart = related.filter((entry) => entry.kind === 'member_update' &&
    entry.member?.joinedAt === event.member?.joinedAt && Date.parse(entry.member?.premiumSince ?? '') === startedAt)
    .sort((left, right) => left.observedAt - right.observedAt)[0];
  if (sameStart && sameStart !== event) return null;
  const prior = related.filter((entry) => (entry.kind === 'member_join' || entry.kind === 'member_update') &&
    entry.member?.joinedAt === event.member?.joinedAt && entry.observedAt < event.observedAt)
    .sort((left, right) => right.observedAt - left.observedAt)
    .find((entry) => entry.member?.boostKnown);
  // A recent Discord-supplied start is usable for existing guild members without a baseline.
  return !prior || prior.member?.premiumSince === null ? 'boost' : null;
}
