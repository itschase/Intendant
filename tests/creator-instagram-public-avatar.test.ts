import { describe, expect, it, vi } from 'vitest';
import { instagramEmbedPhoto, refreshInstagramPublicAvatar } from '../worker/lib/creator-instagram-public-avatar';
import type { Env } from '../worker/types';

const url = 'https://scontent.cdninstagram.com/v/t51.82787-19/892419141_17914841286550985_4103279201802733776_n.jpg?stp=dst-jpg_s150x150_tt6&oe=6B1E5867';
const embed = (username: string, profile_pic_url: string) => JSON.stringify({ tag: 'not HTML',
  isProfileEmbed: true,
  contextJSON: JSON.stringify({ context: { username, full_name: 'Public profile', profile_pic_url, type: 'Profile' } }).replaceAll('/', '\\/'),
});
const handle = 'chadshawntwo';
const origin = 'https://intendant.itschase.workers.dev';
const fakeDb = (first: () => Promise<{ public_token: string } | null>) =>
  ({ prepare: vi.fn(() => ({ bind: () => ({ first, run: vi.fn() }) })) }) as unknown as Env['DB'];

describe('public Instagram profile photo', () => {
  it('accepts the exact account photo in the profile embed only', () => {
    expect(instagramEmbedPhoto(embed(handle, url), handle)?.href).toBe(url);
    expect(instagramEmbedPhoto(embed('other', url), handle)).toBeNull();
    expect(instagramEmbedPhoto(embed(handle, 'https://static.cdninstagram.com/rsrc.php/v4/yD/r/R0fBIMurK8v.png'), handle)).toBeNull();
    expect(instagramEmbedPhoto(embed(handle, 'https://evil.test/v/t51.82787-19/333_n.jpg'), handle)).toBeNull();
    expect(instagramEmbedPhoto(embed(handle, url).replace('"isProfileEmbed":true', '"isProfileEmbed":false'), handle)).toBeNull();
    expect(instagramEmbedPhoto(embed(handle, url).replace('profile_pic_url', 'media_url'), handle)).toBeNull();
  });
  it('does not download or rewrite a verified photo already stored for this guild', async () => {
    const first = vi.fn(async () => ({ public_token: 'testtoken' }));
    const fetcher = vi.fn(async () => new Response(embed(handle, url), { headers: { 'Content-Type': 'text/html' } }));
    const result = await refreshInstagramPublicAvatar({ DB: fakeDb(first) } as Env, '1', handle, origin, fetcher);
    expect(result).toMatch(new RegExp('^' + origin + '/api/media/public/creatoravatar_[a-f0-9]{64}/testtoken$'));
    expect(fetcher).toHaveBeenCalledExactlyOnceWith('https://www.instagram.com/chadshawntwo/embed/', expect.objectContaining({ redirect: 'manual' }));
  });
  it('does not follow redirects or show a different account when Instagram is unavailable', async () => {
    const first = vi.fn(async () => null);
    const fetcher = vi.fn(async () => new Response(null, { status: 302, headers: { Location: 'https://www.instagram.com/accounts/login/' } }));
    expect(await refreshInstagramPublicAvatar({ DB: fakeDb(first) } as Env, '1', handle, origin, fetcher)).toBeNull();
    expect(first).not.toHaveBeenCalled();
  });
});
