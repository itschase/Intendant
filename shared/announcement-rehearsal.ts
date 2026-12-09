import { announcementFreshnessMs, classifyAnnouncement, departureCorrelationMs, type AnnouncementEventKind } from './announcement-events';
import type { CommunityEvent } from './community-events';

export const announcementRehearsalCases = {
  join: { normal: 'Member joins', screening: 'Screening still pending', passed: 'Member passes screening', 'closed-dm': 'Member does not accept DMs' },
  leave: { normal: 'Member leaves', banned: 'Member leaves because of a ban', resumed: 'Discord replays a departure after reconnect' },
  boost: { normal: 'Member starts boosting', existing: 'Member already boosts' },
  ban: { normal: 'Member is banned', resumed: 'Discord replays a ban after reconnect', 'closed-dm': 'Member does not accept DMs' },
} as const;

type Observation = Pick<CommunityEvent, 'guildId' | 'subjectId' | 'kind' | 'observedAt' | 'member' | 'replayed'>;

export function rehearseAnnouncement(kind: AnnouncementEventKind, chosen: string, waitForScreening: boolean) {
  const scenario = Object.hasOwn(announcementRehearsalCases[kind], chosen) ? chosen : 'normal';
  const at = 1_800_000_000_000;
  const joinedAt = new Date(kind === 'boost' ? at - 86400_000 : at).toISOString();
  const fixture = { guildId: '100000000000000001', subjectId: '100000000000000002', observedAt: at };
  const member = { bot: false, pending: false, joinedAt, premiumSince: null, boostKnown: true } satisfies NonNullable<Observation['member']>;
  const event: Observation = { ...fixture, kind: kind === 'join' ? 'member_join' : kind === 'leave' ? 'member_leave' : kind === 'boost' ? 'member_update' : 'ban_add',
    member: kind === 'join' ? { ...member, pending: scenario === 'screening' || scenario === 'passed' }
      : kind === 'boost' ? { ...member, premiumSince: new Date(scenario === 'existing' ? at - announcementFreshnessMs - 1 : at).toISOString() }
      : null,
    ...(scenario === 'resumed' ? { replayed: true as const } : {}),
  };
  const observed: Observation[] = [event];
  const hold = kind === 'leave' ? departureCorrelationMs : scenario === 'passed' && waitForScreening ? 20_000 : 0;
  if (scenario === 'passed') observed.push({ ...event, kind: 'member_update', observedAt: at + 20_000, member });
  if (scenario === 'banned') observed.push({ ...fixture, kind: 'ban_add', observedAt: at + 1000, member: null });
  const eligible = classifyAnnouncement(event, observed, at + hold, waitForScreening) === kind;
  const explanation = eligible ? (
    hold && kind === 'leave' ? 'Goodbye waits 30 seconds for a matching ban before it can send.'
      : hold ? 'Welcome becomes eligible after Discord reports that the member passed screening.'
      : scenario === 'screening' || scenario === 'passed' ? 'This Welcome is not set to wait for screening.'
      : 'This event qualifies for the announcement.'
  ) : scenario === 'screening' ? 'Welcome waits until Discord reports that the member passed screening.'
    : scenario === 'banned' ? 'The matching ban suppresses Goodbye. Ban has its own announcement settings.'
    : scenario === 'existing' ? 'Only a new boost start qualifies.'
    : 'Replayed departures and bans do not trigger announcements.';
  return { eligible, explanation, dmClosed: scenario === 'closed-dm' };
}
