import { expect, it } from 'vitest';
import { createGatewayVoiceMinutes } from '../shared/gateway-voice-minutes';

const guildId = '100000000000000001';
const channel1 = '200000000000000001';
const channel2 = '200000000000000002';
const member = '300000000000000001';
const base = 1_800_000_000_000;

it('reports participant milliseconds across channel moves using a complete snapshot', () => {
  const voice = createGatewayVoiceMinutes(new Set([guildId]));
  voice.observe('GUILD_CREATE', { id: guildId, voice_states: [{ user_id: member, channel_id: channel1 }] }, base + 10);
  expect(voice.advance(base + 60_000)).toEqual([]);
  voice.observe('VOICE_STATE_UPDATE', { guild_id: guildId, user_id: member, channel_id: channel2 }, base + 80_000);
  voice.observe('VOICE_STATE_UPDATE', { guild_id: guildId, user_id: member, channel_id: null }, base + 110_000);
  const [result] = voice.advance(base + 120_000);
  expect(result).toEqual({ version: 1, type: 'stats_minute', guildId, kind: 'voice', minute: base + 60_000,
    channels: [{ channelId: channel1, total: 20_000 }, { channelId: channel2, total: 30_000 }] });
  expect(JSON.stringify(result)).not.toContain(member);
  expect(voice.advance(base + 180_000)[0].channels).toEqual([]);
});

it('does not infer zero or coverage from partial snapshots, a replay gap, or a single delta', () => {
  const voice = createGatewayVoiceMinutes(new Set([guildId]));
  voice.observe('GUILD_CREATE', { id: guildId }, base + 1);
  voice.observe('VOICE_STATE_UPDATE', { guild_id: guildId, user_id: member, channel_id: channel1 }, base + 2);
  expect(voice.advance(base + 120_000)).toEqual([]);
  voice.observe('GUILD_CREATE', { id: guildId, voice_states: [] }, base + 120_001);
  voice.advance(base + 180_000);
  voice.disconnect();
  voice.observe('VOICE_STATE_UPDATE', { guild_id: guildId, user_id: member, channel_id: channel1 }, base + 180_002);
  expect(voice.advance(base + 240_000)).toEqual([]);
});
