import { describe, expect, it } from 'vitest';
import { isSafeDiscordMessageUrl } from '../src/lib/discord-urls';

describe('Discord message links', () => {
  const path = '/channels/100000000000000001/100000000000000002/100000000000000003';
  it('accepts the canonical permalink', () => {
    expect(isSafeDiscordMessageUrl('https://discord.com' + path)).toBe(true);
  });
  it.each([
    undefined, '', 'https://discord.com', 'http://discord.com' + path,
    'https://discord.com.evil.test' + path, 'https://discord.com@evil.test' + path,
    'https://discord.com' + path + '?extra=1', 'https://discord.com' + path + '#other',
    'https://discord.com' + path + '/suffix', 'https://discord.com' + path + '\n',
  ])('rejects noncanonical input %j', (url) => {
    expect(isSafeDiscordMessageUrl(url)).toBe(false);
  });
});
