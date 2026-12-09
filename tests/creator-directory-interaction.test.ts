import { describe, expect, it, vi } from 'vitest';
import { handleCreatorDirectory } from '../worker/lib/creator-directory-interaction';
import { emptyCreatorSection } from '../shared/creator-hub';
import { parseCreatorFeedSource } from '../shared/creator-feed-sources';
import type { Env } from '../worker/types';

type InteractionResponse = { type: number; data: { flags: number; content?: string } };

const guild = '1463387834940657803';
const channel = '1578855850876080168';
const message = '1579927500518195254';
const viewer = '1532823859856670871';
const hub = { title: 'Profiles', sections: Array.from({ length: 23 }, (_, i) => ({
  ...emptyCreatorSection(), platform: 'YouTube', handle: 'profile' + i, profileUrl: 'https://www.youtube.com/@profile' + i,
})) };
const request = { guild_id: guild, channel_id: channel, message: { id: message }, member: { user: { id: viewer } }, data: { custom_id: 'ich:0' } };
const makeEnv = (row: { hub_json: string } | null) => {
  const first = vi.fn(async () => row);
  const bind = vi.fn(() => ({ first }));
  const prepare = vi.fn(() => ({ bind }));
  return { env: { DB: { prepare } } as unknown as Env, bind, prepare };
};
describe('Creator Hub public profile pagination', () => {
  it('accepts the exact requested profile formats but not post or share links', () => {
    expect(parseCreatorFeedSource('https://www.facebook.com/p/Chadshawnn-61576283694354/')).toMatchObject({ platform: 'Facebook', url: 'https://www.facebook.com/profile.php?id=61576283694354', handle: 'Chadshawnn' });
    expect(parseCreatorFeedSource('https://x.com/TheChadshawn69')).toMatchObject({ platform: 'X', url: 'https://x.com/thechadshawn69' });
    expect(parseCreatorFeedSource('https://www.snapchat.com/@thechadshawn69')).toMatchObject({ platform: 'Snapchat', handle: 'thechadshawn69' });
    expect(parseCreatorFeedSource('https://x.com/example/status/123')).toBeNull();
    expect(parseCreatorFeedSource('https://snapchat.com/t/shared')).toBeNull();
  });
  it('scopes the exact linked publication and paginates an ephemeral result', async () => {
    const { env, bind } = makeEnv({ hub_json: JSON.stringify(hub) });
    const first = await (await handleCreatorDirectory(request, env)).json() as InteractionResponse;
    expect(bind).toHaveBeenCalledExactlyOnceWith(guild, channel, message);
    expect(first.type).toBe(4);
    expect(first.data.flags).toBe(32768 | 64);
    expect(JSON.stringify(first)).toContain('ich:p:1:' + message + ':' + viewer);
    expect(JSON.stringify(first)).toContain('profile0');
    expect(JSON.stringify(first)).not.toContain('profile22');
    const later = await (await handleCreatorDirectory({ ...request, message: { id: '1580006671332286496', flags: 64 },
      data: { custom_id: 'ich:p:2:' + message + ':' + viewer } }, env)).json() as InteractionResponse;
    expect(later.type).toBe(7);
    expect(JSON.stringify(later)).toContain('profile22');
  });
  it('refuses nonmember, wrong pager viewer, non-ephemeral paging, and unpublished state', async () => {
    const { env, prepare } = makeEnv(null);
    const page = { custom_id: 'ich:p:1:' + message + ':' + viewer };
    for (const p of [{ ...request, member: undefined }, { ...request, message: { id: message, flags: 64 }, data: { custom_id: page.custom_id + '0' } },
      { ...request, data: page }]) {
      expect(await (await handleCreatorDirectory(p, env)).json()).toMatchObject({ type: 4, data: { content: expect.stringContaining('not available') } });
    }
    expect(prepare).not.toHaveBeenCalled();
    expect((await (await handleCreatorDirectory(request, env)).json() as InteractionResponse).data.content).toContain('not available');
  });
});
