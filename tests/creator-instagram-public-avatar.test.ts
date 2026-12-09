import { describe, expect, it, vi } from 'vitest';
import { instagramEmbedPhoto, refreshInstagramPublicAvatar, storeCreatorPublicAvatar } from '../worker/lib/creator-instagram-public-avatar';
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

describe('native public photo cache formats', () => {
  // Existing fixture supplies the RIFF framing; the two encoded axis fields
  // are set to 64x96 so this test exercises the photo dimension bounds.
  const webp = Uint8Array.from(atob('UklGRh4AAABXRUJQVlA4TBEAAAAvA4AAAAfQwmJ0uv+BiOh/AAA='), c => c.charCodeAt(0));
  webp[21] = 63;
  webp[22] = 192;
  webp[23] = 23;
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAYAAAEhL4UpAAAAJUlEQVR4nBXHsQ0AAAyDMO5kzon5L1UXZICMfmjWZvjnCzPNajhpgxHR8uwzZQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
  png[19] = 64;
  png[23] = 96;
  const photo = new URL('https://cdn.invalid/verified/avatar');
  const signal = new AbortController().signal;
  function fakeStore() {
    const first = vi.fn(async () => null);
    const run = vi.fn(async () => ({ meta: { changes: 1 } }));
    const bind = vi.fn(() => ({ first, run }));
    return { db: { prepare: vi.fn(() => ({ bind })) } as unknown as Env['DB'], bind, run };
  }
  it.each([['image/png', png], ['image/webp', webp]])('validates bytes and retains native %s', async (contentType, bytes) => {
    const { db, bind, run } = fakeStore();
    const fetcher = vi.fn(async () => new Response(bytes.slice().buffer, { headers: { 'content-type': contentType } }));
    const result = await storeCreatorPublicAvatar({ DB: db } as Env, '1', 'a', origin, fetcher, photo, signal, 'native photo');
    expect(result).toContain('/api/media/public/creatoravatar_');
    expect(bind).toHaveBeenLastCalledWith(expect.stringContaining('creatoravatar_'), '1', 'native photo',
      contentType, bytes.length, 64, 96, expect.any(String), expect.any(String), expect.any(String));
    expect(run).toHaveBeenCalledOnce();
  });
  it('does not cache bytes mislabeled as a different image type', async () => {
    const { db, run } = fakeStore();
    const fetcher = vi.fn(async () => new Response(png.slice().buffer, { headers: { 'content-type': 'image/webp' } }));
    expect(await storeCreatorPublicAvatar({ DB: db } as Env, '1', 'a', origin, fetcher, photo, signal, 'native photo')).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });
});
