import { expect, it, vi } from 'vitest';
import { consumeGatewayDispatch } from '../shared/community-gateway';
import { announcementFreshnessMs, classifyAnnouncement, departureCorrelationMs } from '../shared/announcement-events';
import { normalizeCommunityDispatch } from '../shared/community-events';

it('resumes from the last acknowledged dispatch after an ingest failure and skips replay', async () => {
  const deliver = vi.fn().mockRejectedValueOnce(new Error('temporary failure')).mockResolvedValue(undefined);
  const checkpoint = await consumeGatewayDispatch({ op: 0, t: 'READY', s: 1, d: {
    session_id: 'session', resume_gateway_url: 'wss://gateway-us-east1-b.discord.gg',
  } }, null, deliver);
  const packet = { op: 0, t: 'GUILD_MEMBER_REMOVE', s: 2, d: {
    guild_id: '100000000000000001', user: { id: '900000000000000001' },
  } };
  await expect(consumeGatewayDispatch(packet, checkpoint, deliver)).rejects.toThrow('temporary failure');
  expect(checkpoint?.sequence).toBe(1);
  const resumed = await consumeGatewayDispatch(packet, checkpoint, deliver);
  expect(resumed?.sequence).toBe(2);
  expect(await consumeGatewayDispatch(packet, resumed, deliver)).toBe(resumed);
  expect(deliver).toHaveBeenCalledTimes(2);
});

it('correlates bans in either order and requires observed screening and boost transitions', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  const joinedAt = new Date(now).toISOString();
  function event(t: string, s: number, fields: Record<string, unknown> = {}) {
    return normalizeCommunityDispatch({ op: 0, t, s, d: {
      guild_id: '100000000000000001', user: { id: '900000000000000001' }, ...fields,
    } }, 'session', now + s)!;
  }
  const leave = event('GUILD_MEMBER_REMOVE', 2);
  for (const ban of [event('GUILD_BAN_ADD', 1), event('GUILD_BAN_ADD', 3)]) {
    expect(classifyAnnouncement(leave, [ban], now + departureCorrelationMs + 3, true)).toBeNull();
    expect(classifyAnnouncement(ban, [leave], now + 3, true)).toBe('ban');
  }
  expect(classifyAnnouncement(leave, [], now + departureCorrelationMs + 3, true)).toBe('leave');
  const join = event('GUILD_MEMBER_ADD', 1, { joined_at: joinedAt, pending: true, premium_since: null });
  const passed = event('GUILD_MEMBER_UPDATE', 2, { joined_at: joinedAt, pending: false, premium_since: null });
  const boosted = event('GUILD_MEMBER_UPDATE', 3, { joined_at: joinedAt, premium_since: new Date(now + 3).toISOString() });
  expect(classifyAnnouncement(join, [], now + 3, true)).toBeNull();
  expect(classifyAnnouncement(join, [passed], now + 3, true)).toBe('join');
  expect(classifyAnnouncement(boosted, [], now + 3, true)).toBe('boost');
  expect(classifyAnnouncement(boosted, [passed, join], now + 3, true)).toBe('boost');
  const duplicateUpdate = { ...boosted, observedAt: now + 4, sequence: 4 };
  expect(classifyAnnouncement(duplicateUpdate, [boosted, duplicateUpdate], now + 4, true)).toBeNull();
  const olderBoost = { ...boosted, observedAt: now + announcementFreshnessMs + 4 };
  expect(classifyAnnouncement(olderBoost, [], olderBoost.observedAt, true)).toBeNull();
  expect(classifyAnnouncement({ ...leave, replayed: true }, [], now + departureCorrelationMs + 3, true)).toBeNull();
  expect(classifyAnnouncement({ ...event('GUILD_BAN_ADD', 3), replayed: true }, [], now + 4, true)).toBeNull();
  const oldJoin = { ...join, replayed: true as const, observedAt: now + announcementFreshnessMs + 1 };
  expect(classifyAnnouncement(oldJoin, [], oldJoin.observedAt, false)).toBeNull();
  const screenedLater = { ...passed, observedAt: now + announcementFreshnessMs + 1 };
  expect(classifyAnnouncement(join, [screenedLater], screenedLater.observedAt, true)).toBe('join');
});

it('expands user, server, guild, and membercount aliases cleanly', async () => {
  const { renderBannerMessage } = await import('../shared/announcement-design');
  const rendered = renderBannerMessage('Hello {user.name} in {guild.name} ({membercount} members)', {
    'member.name': 'Aster',
    'server.name': 'Chadders',
    'server.members': '42',
  });
  expect(rendered).toBe('Hello Aster in Chadders (42 members)');
});

