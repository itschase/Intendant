import { expect, it } from 'vitest';
import { FixturePreviewAdapter } from '@/fixture/fixture-adapter';
import { findPublishingConflicts } from '@/lib/publishing-conflicts';

const guild = '100000000000000001';
const at = (day: number, minute: number) => new Date(Date.UTC(2026, 11, day, 10, minute)).toISOString();
const now = Date.parse(at(10, 0));
async function setup() {
  const workspace = await new FixturePreviewAdapter('dual_operator', 'normal').getEmbedsWorkspace(guild);
  const sample = { ...workspace.scheduledJobs[0], status: 'scheduled' as const, recurrence: 'once' as const, threadId: null };
  return { workspace, sample };
}

it('projects fixed elapsed daily repeats and uses the configured spacing', async () => {
  const { workspace, sample } = await setup();
  workspace.scheduledJobs = [
    { ...sample, id: 'daily', recurrence: 'daily', nextRunAt: at(10, 20) },
    { ...sample, id: 'once', nextRunAt: at(11, 30) },
  ];
  expect(findPublishingConflicts(workspace, now, 7, 5).groups).toEqual([]);
  const result = findPublishingConflicts(workspace, now, 7, 15);
  expect(result.groups).toHaveLength(1);
  expect(result.groups[0].occurrences).toMatchObject([
    { id: 'daily', at: Date.parse(at(11, 20)), isRepeat: true },
    { id: 'once', at: Date.parse(at(11, 30)), isRepeat: false },
  ]);
});

it('does not mix channels, the parent and its thread, or jobs without a dependable next run', async () => {
  const { workspace, sample } = await setup();
  workspace.scheduledJobs = [
    { ...sample, id: 'channel', nextRunAt: at(10, 10) },
    { ...sample, id: 'thread', nextRunAt: at(10, 10), threadId: '100000000000001888' },
    { ...sample, id: 'elsewhere', nextRunAt: at(10, 10), channelId: '100000000000001887' },
    { ...sample, id: 'paused', nextRunAt: at(10, 10), status: 'paused' },
    { ...sample, id: 'missed', nextRunAt: at(9, 10), recurrence: 'daily' },
    { ...sample, id: 'unknown', nextRunAt: 'invalid' },
    { ...sample, id: 'other-guild', nextRunAt: at(10, 10), guildId: '200000000000000002' },
  ];
  expect(findPublishingConflicts(workspace, now, 7, 30)).toEqual({ groups: [], checked: 3, omitted: 0 });
});

it('bounds eligible schedules and reports incomplete coverage', async () => {
  const { workspace, sample } = await setup();
  workspace.scheduledJobs = Array.from({ length: 251 }, (_, index) => ({ ...sample, id: 'job-' + index, nextRunAt: at(10, 10) }));
  expect(findPublishingConflicts(workspace, now, 7, 15)).toMatchObject({ checked: 250, omitted: 1 });
});
