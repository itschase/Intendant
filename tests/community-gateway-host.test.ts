import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openSingleHostState, readCommunityHostConfig } from '../scripts/community-gateway-host';

it('validates explicitly scoped keys without network access', () => {
  const env = {
    INTENDANT_COMMUNITY_ENDPOINT: 'https://intendant.example.org/api/internal/community/events',
    INTENDANT_GATEWAY_STATE_DIR: './fixture-path',
    INTENDANT_COMMUNITY_GUILD_KEYS: JSON.stringify({ '100000000000000001': 'ab'.repeat(32) }),
  };
  expect(readCommunityHostConfig(env).keys.get('100000000000000001')?.byteLength).toBe(32);
  expect(readCommunityHostConfig(env).intents).toBe(7);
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
