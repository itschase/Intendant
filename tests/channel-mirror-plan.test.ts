import { expect, it } from 'vitest';
import { planMirrorDelivery } from '../shared/channel-mirror-plan';

const source = { guildId: '130000000000000001', channelId: '130000000000000002' };
const destination = { guildId: '130000000000000003', channelId: '130000000000000004' };
const route = { active: true, networkLinkActive: true, crossServerConsent: true, source, destination };
const create = { ...source, action: 'create', origin: 'human', messageId: '130000000000000005' } as const;
const access = { sourceReadable: true, destinationWritable: true, audience: 'verified-equivalent-or-narrower' } as const;
const receipt = {
  source: { ...source, messageId: create.messageId },
  destination: { ...destination, messageId: '130000000000000006' },
};

it('requires a current network link, explicit consent and a verified audience before planning a cross-server operation', () => {
  expect(planMirrorDelivery(route, create, access)).toEqual({ action: 'create', suppressMentions: true });
  expect(planMirrorDelivery({ ...route, networkLinkActive: false }, create, access)).toEqual({ action: 'skip', reason: 'link_unapproved' });
  expect(planMirrorDelivery({ ...route, crossServerConsent: false }, create, access)).toEqual({ action: 'skip', reason: 'link_unapproved' });
  for (const audience of ['unverified', 'wider'] as const) {
    expect(planMirrorDelivery(route, create, { ...access, audience })).toEqual({ action: 'skip', reason: 'access_unverified' });
  }
});

it('prevents relay loops and same-channel copies', () => {
  expect(planMirrorDelivery({ ...route, destination: source }, create, access)).toEqual({ action: 'skip', reason: 'out_of_scope' });
  const untypedEvent = { ...create, action: 'unknown' as typeof create.action };
  expect(planMirrorDelivery(route, untypedEvent, access, receipt)).toEqual({ action: 'skip', reason: 'out_of_scope' });
  for (const origin of ['bot', 'webhook', 'unknown'] as const) {
    expect(planMirrorDelivery(route, { ...create, origin }, access)).toEqual({ action: 'skip', reason: 'out_of_scope' });
  }
});

it('never guesses which message to edit or delete; exact original and destination receipts are required', () => {
  expect(planMirrorDelivery(route, create, access, receipt)).toEqual({ action: 'skip', reason: 'already_created' });
  expect(planMirrorDelivery(route, { ...create, action: 'edit' }, access, receipt)).toEqual({
    action: 'edit', messageId: receipt.destination.messageId, suppressMentions: true,
  });
  expect(planMirrorDelivery(route, { ...create, action: 'delete' }, access, receipt)).toEqual({
    action: 'delete', messageId: receipt.destination.messageId,
  });
  expect(planMirrorDelivery(route, { ...create, action: 'delete' }, access)).toEqual({ action: 'skip', reason: 'receipt_missing' });
  expect(planMirrorDelivery(route, { ...create, action: 'delete' }, access, {
    ...receipt, destination: { ...receipt.destination, channelId: source.channelId },
  })).toEqual({ action: 'skip', reason: 'receipt_missing' });
});
