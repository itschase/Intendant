import { expect, it } from 'vitest';
import { createGatewayMessageMinutes } from '../shared/gateway-message-minutes';

const guildId = '100000000000000001';
const channelId = '200000000000000001';
const other = '100000000000000002';
const base = 1_800_000_000_000;
const message = { guild_id: guildId, channel_id: channelId, author: { bot: false }, content: 'must not be exported' };

it('publishes only scopes and totals from uninterrupted full minutes; true zeros stay observed', () => {
  const collector = createGatewayMessageMinutes(new Set([guildId]));
  collector.observe('GUILD_CREATE', { id: guildId }, base + 500);
  collector.observe('GUILD_CREATE', { id: other }, base + 505);
  collector.observe('MESSAGE_CREATE', message, base + 1000);
  expect(collector.advance(base + 60_000)).toEqual([]);
  collector.observe('MESSAGE_CREATE', { ...message, author: { bot: true } }, base + 60_100);
  collector.observe('MESSAGE_CREATE', { ...message, webhook_id: channelId }, base + 60_200);
  collector.observe('MESSAGE_CREATE', { ...message, guild_id: other }, base + 60_300);
  collector.observe('MESSAGE_CREATE', message, base + 60_400);
  const report = collector.advance(base + 120_000);
  expect(report).toEqual([{ version: 1, type: 'stats_minute', guildId, kind: 'messages', minute: base + 60_000,
    channels: [{ channelId, total: 1 }] }]);
  expect(collector.advance(base + 120_000)).toEqual([]);
  expect(collector.advance(base + 180_000)[0].channels).toEqual([]);
});

it('invalidates partial, unavailable, and over-capacity minutes instead of publishing false zeroes', () => {
  const collector = createGatewayMessageMinutes(new Set([guildId]));
  collector.observe('GUILD_CREATE', { id: guildId }, base + 1);
  collector.advance(base + 60_000);
  collector.observe('MESSAGE_CREATE', message, base + 60_001);
  collector.disconnect();
  expect(collector.advance(base + 120_000)).toEqual([]);
  collector.observe('MESSAGE_CREATE', message, base + 120_001);
  collector.advance(base + 180_000);
  for (let i = 0; i < 61; i += 1) collector.observe('MESSAGE_CREATE', {
    ...message, channel_id: String(200000000000000000n + BigInt(i)),
  }, base + 180_100);
  expect(collector.advance(base + 240_000)).toEqual([]);
  collector.observe('GUILD_DELETE', { id: guildId, unavailable: true }, base + 240_001);
  expect(collector.advance(base + 300_000)).toEqual([]);
});
