import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { createAnnouncementDirectoryRefresh, createHostAnnouncementCoordinator, openSingleHostState, readCommunityHostConfig } from '../scripts/community-gateway-host';

afterEach(() => { vi.useRealTimers(); });

it('refreshes a paired directory without restart and keeps the last verified keys after a failed check', async () => {
  const first = '100000000000000001', second = '100000000000000002';
  const config = { keys: new Map([[first, new ArrayBuffer(32)]]), announcementGuilds: new Set([first]) };
  const discover = vi.fn<() => Promise<string[]>>().mockResolvedValueOnce([first, second])
    .mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce([second]);
  let at = 1;
  const refresh = createAnnouncementDirectoryRefresh(config, discover, async () => new ArrayBuffer(32), () => at);
  await Promise.all([refresh(), refresh()]);
  expect(discover).toHaveBeenCalledTimes(1);
  expect([...config.keys.keys()]).toEqual([first, second]);
  at += 20_001;
  await expect(refresh()).rejects.toThrow('unavailable');
  expect([...config.announcementGuilds]).toEqual([first, second]);
  at += 20_001;
  await refresh();
  expect([...config.keys.keys()]).toEqual([second]);
  expect([...config.announcementGuilds]).toEqual([second]);
});

it('validates explicitly scoped keys without network access', () => {
  const env = {
    INTENDANT_COMMUNITY_ENDPOINT: 'https://intendant.example.org/api/internal/community/events',
    INTENDANT_GATEWAY_STATE_DIR: './fixture-path',
    INTENDANT_COMMUNITY_GUILD_KEYS: JSON.stringify({ '100000000000000001': 'ab'.repeat(32) }),
  };
  expect(readCommunityHostConfig(env).keys.get('100000000000000001')?.byteLength).toBe(32);
  expect(readCommunityHostConfig(env).intents).toBe(7);
  expect(readCommunityHostConfig(env).announcementGuilds.size).toBe(0);
  expect([...readCommunityHostConfig({ ...env, INTENDANT_ANNOUNCEMENT_WAKE_GUILDS: '100000000000000001' }).announcementGuilds]).toEqual(['100000000000000001']);
  expect(() => readCommunityHostConfig({ ...env, INTENDANT_ANNOUNCEMENT_WAKE_GUILDS: '100000000000000002' })).toThrow(/scoped intake keys/);
  expect(readCommunityHostConfig({ ...env, INTENDANT_MESSAGE_STATS_GUILDS: '100000000000000001',
    INTENDANT_VOICE_STATS_GUILDS: '100000000000000001' }).intents).toBe(7 | (1 << 9) | (1 << 7));
  expect(readCommunityHostConfig({ ...env, INTENDANT_REACTION_ROLE_GUILDS: '100000000000000001' }).intents).toBe(7 | (1 << 10));
  expect(() => readCommunityHostConfig({ ...env, INTENDANT_REACTION_ROLE_GUILDS: '100000000000000002' })).toThrow(/scoped intake keys/);
  expect(() => readCommunityHostConfig({ ...env, INTENDANT_MESSAGE_STATS_GUILDS: '100000000000000002' })).toThrow(/scoped intake keys/);
  expect(() => readCommunityHostConfig({ ...env, INTENDANT_COMMUNITY_ENDPOINT: 'http://intendant.example.org/api/internal/community/events' })).toThrow();
  expect(() => readCommunityHostConfig({ ...env, INTENDANT_COMMUNITY_GUILD_KEYS: '{"all":"abc"}' })).toThrow();
});

it('locks one local owner and persists the resume checkpoint across restarts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'intendant-gateway-test-'));
  try {
    const state = await openSingleHostState(root);
    let after: Awaited<ReturnType<typeof openSingleHostState>> | undefined;
    try {
      expect(await state.load()).toBeNull();
      await expect(openSingleHostState(root)).rejects.toThrow('owns this directory');
      await state.save({ sessionId: 'fixture', sequence: 29, resumeUrl: 'wss://gateway.discord.gg' });
    } finally { await state.close(); }
    try {
      after = await openSingleHostState(root);
      expect(await after.load()).toEqual({ sessionId: 'fixture', sequence: 29, resumeUrl: 'wss://gateway.discord.gg' });
      await after.save(null);
      expect(await after.load()).toBeNull();
    } finally { await after?.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
});

it('recovers a dead desktop owner without taking a live lock or losing the checkpoint', async () => {
  const root = await mkdtemp(join(tmpdir(), 'intendant-gateway-abrupt-stop-'));
  try {
    const old = await openSingleHostState(root);
    await old.save({ sessionId: 'fixture', sequence: 17, resumeUrl: 'wss://gateway.discord.gg' });
    await expect(openSingleHostState(root, 7, true)).rejects.toThrow(/owns this directory/);
    await old.close();
    await writeFile(join(root, 'gateway.lock'), '2147483647');
    const recovered = await openSingleHostState(root, 7, true);
    try {
      expect(await recovered.load()).toMatchObject({ sessionId: 'fixture', sequence: 17 });
    } finally { await recovered.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
});

it('schedules 30s coalesced wakes for member_leave, fires resume wakes, and cleans timers on abort', async () => {
  vi.useFakeTimers();
  const base = 1_800_000_000_000;
  vi.setSystemTime(base);
  const wakes: Array<{ guildId: string; observedAt: number }> = [];
  const controller = new AbortController();
  const coordinator = createHostAnnouncementCoordinator(
    ['100000000000000001', '100000000000000002'],
    async (wake) => { wakes.push({ guildId: wake.guildId, observedAt: wake.observedAt }); },
    controller.signal,
    () => Date.now(),
  );

  coordinator.observeEvent({
    version: 1,
    kind: 'member_join',
    guildId: '100000000000000001',
    subjectId: '200000000000000001',
    observedAt: base,
    sessionId: 'fixture-session',
    sequence: 1,
    member: { bot: false, pending: false, joinedAt: null, premiumSince: null, boostKnown: true },
  });
  coordinator.observeEvent({
    version: 1,
    kind: 'member_leave',
    guildId: '100000000000000001',
    subjectId: '200000000000000001',
    observedAt: base,
    sessionId: 'fixture-session',
    sequence: 2,
    member: null,
  });
  coordinator.observeEvent({
    version: 1,
    kind: 'member_leave',
    guildId: '100000000000000001',
    subjectId: '200000000000000002',
    observedAt: base + 20,
    sessionId: 'fixture-session',
    sequence: 3,
    member: null,
  });

  await vi.advanceTimersByTimeAsync(29_900);
  expect(wakes).toEqual([]);
  await vi.advanceTimersByTimeAsync(400);
  expect(wakes).toHaveLength(1);
  expect(wakes[0]?.guildId).toBe('100000000000000001');

  coordinator.wakeAfterResume();
  await coordinator.drainWakes();
  expect(wakes.slice(1).map(item => item.guildId)).toEqual(['100000000000000001', '100000000000000002']);

  coordinator.observeEvent({
    version: 1,
    kind: 'member_leave',
    guildId: '100000000000000002',
    subjectId: '200000000000000003',
    observedAt: Date.now(),
    sessionId: 'fixture-session',
    sequence: 4,
    member: null,
  });
  controller.abort();
  await vi.advanceTimersByTimeAsync(35_000);
  expect(wakes).toHaveLength(3);
});

it('keeps later departures pending independently across and within guilds', async () => {
  vi.useFakeTimers();
  const base = 1_800_000_000_000;
  vi.setSystemTime(base);
  const a = '100000000000000001', b = '100000000000000002', excluded = '100000000000000003';
  const wakes: Array<[string, number]> = [];
  const controller = new AbortController();
  const coordinator = createHostAnnouncementCoordinator([a, b], async item => {
    wakes.push([item.guildId, item.observedAt - base]);
  }, controller.signal, () => Date.now());
  const leave = (guildId: string, sequence: number) => coordinator.observeEvent({
    version: 1, kind: 'member_leave', guildId, subjectId: '200000000000000001',
    observedAt: Date.now(), sessionId: 'fixture-session', sequence, member: null,
  });
  leave(a, 1);
  await vi.advanceTimersByTimeAsync(10_000);
  leave(b, 2);
  leave(excluded, 3);
  await vi.advanceTimersByTimeAsync(5_000);
  leave(a, 4);
  await vi.advanceTimersByTimeAsync(15_100);
  expect(wakes).toEqual([[a, 30_100]]);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(wakes).toEqual([[a, 30_100], [b, 40_100]]);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(wakes).toEqual([[a, 30_100], [b, 40_100], [a, 45_100]]);
  coordinator.wakeAfterResume();
  coordinator.wakeAfterResume();
  await coordinator.drainWakes();
  expect(wakes.slice(3).map(([id]) => id)).toEqual([a, b]);
  controller.abort();
});
