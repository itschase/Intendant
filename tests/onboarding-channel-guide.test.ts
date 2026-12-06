import { describe, expect, it } from 'vitest';
import {
  NEW_MEMBER_CHANNEL_GUIDE_MAX,
  buildNewMemberChannelGuide,
  discordChannelLink,
  type OnboardingChannelEntry,
} from '../shared/onboarding-channel-guide';

// All data here is synthetic: no Discord, Cloudflare, or network access.
const GUILD = '100000000000000001';
const RULES = '100000000000000101';
const INTRO = '100000000000000102';
const ANNOUNCE = '100000000000000103';
const SUPPORT = '100000000000000104';
const GAMES = '100000000000000105';
const META = '100000000000000106';

function entry(channelId: string, label: string, extra: Partial<OnboardingChannelEntry> = {}): OnboardingChannelEntry {
  return { channelId, label, guildId: GUILD, viewable: true, available: true, ...extra };
}

describe('new-member channel guide helper', () => {
  it('formats the compact in-client channel link the codebase already uses', () => {
    expect(discordChannelLink(GUILD, RULES)).toBe(
      `https://discord.com/channels/${GUILD}/${RULES}`,
    );
  });

  it('emits a stable, plain guide with a link for each offered channel, in order', () => {
    const guide = buildNewMemberChannelGuide({
      guildId: GUILD,
      channels: [
        entry(RULES, 'Rules'),
        entry(INTRO, 'Introductions'),
        entry(ANNOUNCE, 'Announcements'),
      ],
    });

    expect(guide.channels.map((c) => c.channelId)).toEqual([RULES, INTRO, ANNOUNCE]);
    expect(guide.channels.map((c) => c.index)).toEqual([0, 1, 2]);
    expect(guide.channels[0].link).toBe(discordChannelLink(GUILD, RULES));
    expect(guide.skipped).toEqual([]);
    expect(guide.text).toBe(
      `Where to start in this server\n` +
        `- Rules: ${discordChannelLink(GUILD, RULES)}\n` +
        `- Introductions: ${discordChannelLink(GUILD, INTRO)}\n` +
        `- Announcements: ${discordChannelLink(GUILD, ANNOUNCE)}`,
    );
  });

  it('preserves the caller-supplied order rather than re-sorting', () => {
    const guide = buildNewMemberChannelGuide({
      guildId: GUILD,
      channels: [entry(SUPPORT, 'Support'), entry(GAMES, 'Games'), entry(RULES, 'Rules')],
    });
    expect(guide.channels.map((c) => c.channelId)).toEqual([SUPPORT, GAMES, RULES]);
  });

  it('skips a duplicate channel id and keeps the first occurrence', () => {
    const guide = buildNewMemberChannelGuide({
      guildId: GUILD,
      channels: [entry(RULES, 'Rules'), entry(RULES, 'Rules (again)'), entry(INTRO, 'Introductions')],
    });
    expect(guide.channels.map((c) => c.channelId)).toEqual([RULES, INTRO]);
    expect(guide.skipped).toEqual([
      { channelId: RULES, label: 'Rules (again)', reason: 'duplicate' },
    ]);
  });

  it('skips unviewable channels', () => {
    const guide = buildNewMemberChannelGuide({
      guildId: GUILD,
      channels: [entry(RULES, 'Rules'), entry(SUPPORT, 'Support', { viewable: false })],
    });
    expect(guide.channels.map((c) => c.channelId)).toEqual([RULES]);
    expect(guide.skipped).toEqual([{ channelId: SUPPORT, label: 'Support', reason: 'unviewable' }]);
  });

  it('skips unavailable channels', () => {
    const guide = buildNewMemberChannelGuide({
      guildId: GUILD,
      channels: [entry(GAMES, 'Games', { available: false }), entry(INTRO, 'Introductions')],
    });
    expect(guide.channels.map((c) => c.channelId)).toEqual([INTRO]);
    expect(guide.skipped).toEqual([{ channelId: GAMES, label: 'Games', reason: 'unavailable' }]);
  });

  it('reports unavailable before unviewable when both apply', () => {
    const guide = buildNewMemberChannelGuide({
      guildId: GUILD,
      channels: [entry(META, 'Meta', { available: false, viewable: false })],
    });
    expect(guide.channels).toEqual([]);
    expect(guide.skipped).toEqual([{ channelId: META, label: 'Meta', reason: 'unavailable' }]);
  });

  it('skips an entry with no usable channel id as unavailable', () => {
    const guide = buildNewMemberChannelGuide({
      guildId: GUILD,
      channels: [entry('', 'No id yet'), entry(RULES, 'Rules')],
    });
    expect(guide.channels.map((c) => c.channelId)).toEqual([RULES]);
    expect(guide.skipped).toEqual([{ channelId: '', label: 'No id yet', reason: 'unavailable' }]);
  });

  it('caps the guide at five entries and records the rest as over_limit', () => {
    const guide = buildNewMemberChannelGuide({
      guildId: GUILD,
      channels: [
        entry(RULES, 'Rules'),
        entry(INTRO, 'Introductions'),
        entry(ANNOUNCE, 'Announcements'),
        entry(SUPPORT, 'Support'),
        entry(GAMES, 'Games'),
        entry(META, 'Meta'),
      ],
    });
    expect(NEW_MEMBER_CHANNEL_GUIDE_MAX).toBe(5);
    expect(guide.channels.map((c) => c.channelId)).toEqual([RULES, INTRO, ANNOUNCE, SUPPORT, GAMES]);
    expect(guide.skipped).toEqual([{ channelId: META, label: 'Meta', reason: 'over_limit' }]);
  });

  it('applies the cap only after a channel is known to be includable', () => {
    // Six channels where the 6th is unavailable: it must be reported as
    // unavailable, not over_limit, even though the guide is already full.
    const guide = buildNewMemberChannelGuide({
      guildId: GUILD,
      channels: [
        entry(RULES, 'Rules'),
        entry(INTRO, 'Introductions'),
        entry(ANNOUNCE, 'Announcements'),
        entry(SUPPORT, 'Support'),
        entry(GAMES, 'Games'),
        entry(META, 'Meta', { available: false }),
      ],
    });
    expect(guide.channels).toHaveLength(5);
    expect(guide.skipped).toEqual([{ channelId: META, label: 'Meta', reason: 'unavailable' }]);
  });

  it('fails closed when channel evidence is missing or belongs to another server', () => {
    const guide = buildNewMemberChannelGuide({
      guildId: GUILD,
      channels: [
        entry(RULES, 'Rules', { viewable: undefined }),
        entry(INTRO, 'Introductions', { available: undefined }),
        entry(ANNOUNCE, 'Announcements', { guildId: '100000000000000099' }),
        entry(SUPPORT, 'Support'),
      ],
    });
    expect(guide.channels.map((c) => c.channelId)).toEqual([SUPPORT]);
    expect(guide.skipped.map((c) => c.reason)).toEqual(['unviewable', 'unavailable', 'wrong_guild']);
  });

  it('keeps malformed destinations out and labels on a single bounded line', () => {
    const guide = buildNewMemberChannelGuide({
      guildId: GUILD,
      heading: 'Start\n here',
      channels: [entry('../wrong', 'Bad link'), entry(RULES, 'Rules\n and ' + 'x'.repeat(160))],
    });
    expect(guide.channels).toHaveLength(1);
    expect(guide.channels[0].label).toHaveLength(80);
    expect(guide.text.split('\n')).toHaveLength(2);
    expect(guide.text.startsWith('Start here\n- Rules and ')).toBe(true);
    expect(buildNewMemberChannelGuide({ guildId: 'invalid', channels: [entry(RULES, 'Rules')] }).text).toBe('');
  });

  it('produces an empty guide with no text when no channels survive', () => {
    const guide = buildNewMemberChannelGuide({
      guildId: GUILD,
      channels: [entry(SUPPORT, 'Support', { viewable: false })],
    });
    expect(guide.channels).toEqual([]);
    expect(guide.text).toBe('');
  });

  it('honours a custom heading and falls back to the default one', () => {
    const custom = buildNewMemberChannelGuide({
      guildId: GUILD,
      channels: [entry(RULES, 'Rules')],
      heading: 'Getting set up',
    });
    expect(custom.text.startsWith('Getting set up\n')).toBe(true);

    const blank = buildNewMemberChannelGuide({
      guildId: GUILD,
      channels: [entry(RULES, 'Rules')],
      heading: '   ',
    });
    expect(blank.text.startsWith('Where to start in this server\n')).toBe(true);
  });

  it('is idempotent for a repeated selection (no-op on the same input)', () => {
    const channels = [entry(RULES, 'Rules'), entry(INTRO, 'Introductions'), entry(RULES, 'Rules')];
    const first = buildNewMemberChannelGuide({ guildId: GUILD, channels });
    const second = buildNewMemberChannelGuide({ guildId: GUILD, channels });
    expect(second).toEqual(first);
    expect(first.channels.map((c) => c.channelId)).toEqual([RULES, INTRO]);
  });
});
