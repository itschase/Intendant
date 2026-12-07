import { expect, it } from 'vitest';
import { parseRolloutPlans } from '../src/lib/rollout-plans';

const first = { guildId: '100000000000000001', channelId: '100000000000000101' };
const second = { guildId: '100000000000000002', channelId: '100000000000000102' };
const plan = { version: 1, id: 'plan-1', label: 'Rollout', message: 'Test copy', targets: [first, second] };

it('rejects unknown versions, invalid/duplicate destinations, excess records, and unsafe drafts', () => {
  for (const value of [{ ...plan, version: 2 }, { ...plan, targets: [first, first] },
    { ...plan, targets: [first, { ...second, channelId: 'invalid' }] },
    { ...plan, targets: Array.from({ length: 6 }, (_, i) => ({ ...first, guildId: '10000000000000000' + i })) },
    { ...plan, message: 'x'.repeat(2001) }, { ...plan, label: ' ' }]) {
    expect(parseRolloutPlans(JSON.stringify([value]), 2000)).toEqual([]);
  }
  expect(parseRolloutPlans(JSON.stringify(Array(6).fill(plan)), 2000)).toEqual([]);
});

it('whitelists the persisted draft shape without carrying over send state or authority', () => {
  expect(parseRolloutPlans(JSON.stringify([{ ...plan, status: 'sent', idempotencyKey: 'must-not-replay',
    targets: [{ ...first, permissions: 'old' }, second] }]), 2000)).toEqual([plan]);
});
