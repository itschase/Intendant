// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import type { DeliveryDiagnosticPublication } from '../shared/delivery-diagnostics';
import { deliveryReviewKey, observedDeliveryEvidence, readDeliveryReviews, updateDeliveryReview } from '../src/lib/studio-delivery-review';

const accountId = '100000000000000010';
const guildId = '100000000000000001';
const otherGuild = '100000000000000002';
const key = deliveryReviewKey(accountId, guildId)!;
const idFor = (i: number) => 'pub_11111111-1111-4111-8111-' + i.toString(16).padStart(12, '0');
const row: DeliveryDiagnosticPublication = {
  id: idFor(1), status: 'ambiguous', channelName: 'Never store the channel label', channelId: '100000000000000012', threadId: null,
  discordMessageId: null, isTest: false, createdAt: '2026-12-07T16:00:00Z',
};
afterEach(() => window.localStorage.clear());

it('keeps only exact non-content observations and isolates account and server storage keys', () => {
  const evidence = observedDeliveryEvidence(row)!;
  expect(evidence).not.toContain(row.channelName);
  expect(observedDeliveryEvidence({ ...row, status: 'failed' })).not.toBe(evidence);
  expect(observedDeliveryEvidence({ ...row, discordMessageId: 'untrusted text' })).toBeNull();
  expect(deliveryReviewKey(undefined, guildId)).toBeNull();
  const result = updateDeliveryReview(key, [], row.id, { publicationId: row.id, evidence, state: 'pending', notedAt: Date.now() });
  expect(result.storageAvailable).toBe(true);
  expect(readDeliveryReviews(key).notes).toHaveLength(1);
  expect(readDeliveryReviews(deliveryReviewKey(accountId, otherGuild)).notes).toEqual([]);
  expect(readDeliveryReviews(deliveryReviewKey('100000000000000011', guildId)).notes).toEqual([]);
});

it('bounds, expires, and validates stored observations without reviving malformed notes', () => {
  const now = Date.now();
  for (let i = 1; i <= 24; i++) {
    const publicationId = idFor(i);
    updateDeliveryReview(key, [], publicationId,
      { publicationId, evidence: observedDeliveryEvidence({ ...row, id: publicationId })!, state: 'pending', notedAt: now + i - 24 });
  }
  const accepted = readDeliveryReviews(key, now).notes;
  expect(accepted).toHaveLength(20);
  expect(accepted.map(item => item.publicationId)).not.toContain(idFor(4));
  expect(readDeliveryReviews(key, now + 31 * 86_400_000).notes).toEqual([]);
  window.localStorage.setItem(key, JSON.stringify([{ ...accepted[0], evidence: 'untrusted arbitrary content' }]));
  expect(readDeliveryReviews(key, now).notes).toEqual([]);
});
