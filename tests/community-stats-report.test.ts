import { expect, it } from 'vitest';
import { communityStatsCsv } from '../src/lib/community-stats-report';

it('exports UTC days with observation coverage without inventing observations', () => {
  const from = Date.UTC(2026, 11, 4);
  expect(communityStatsCsv({
    from, until: Date.UTC(2026, 11, 6), collectingSince: from, lastMembershipObservation: from,
    intakeEnabled: true, buckets: [{ bucket_start: from, joins: 3, leaves: 0 }],
    activity: {
      messages: [{ bucket_start: from, total: 0, covered_minutes: 18 }],
      voice: [{ bucket_start: from, total: 150_000, covered_minutes: 14 }],
      messagesSince: from, voiceSince: from, excludedChannels: [], lastReceivedAt: from,
    },
  }).trimEnd().split(/\r?\n/).slice(1)).toEqual(['2026-12-04,3,,0,18,2.5,14', '2026-12-05,,,,,,']);
});
