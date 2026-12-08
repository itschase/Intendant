import { describe, expect, it, vi } from 'vitest';
import { fetchYouTubeChannelAvatar, resolveYouTubeChannel, safeYouTubeChannelAvatar } from '../worker/lib/youtube-channel';

const ID = 'UC1234567890abcdefghijkl';
const html = () => new Response(
  '<head><script>var ignored = "<link rel=canonical href=https://www.youtube.com/channel/UC1111111111111111111111>";</script>'
  + '<link href="https://www.youtube.com/channel/' + ID + '" rel="canonical"/>'
  + '<meta content="Alder &amp; Birch" property="og:title"></head>',
  { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
);

describe('YouTube alert channel resolution', () => {
  it.each([
    ['@Alder', '/@Alder'],
    ['youtube.com/@Alder/videos?si=share', '/@Alder'],
    ['http://m.youtube.com/Alder', '/Alder'],
    ['https://youtube.com/user/Alder/', '/user/Alder'],
    ['https://www.youtube.com/c/Alder', '/c/Alder'],
  ])('resolves %s from channel identity', async (input, path) => {
    const fetcher = vi.fn(async () => html());
    await expect(resolveYouTubeChannel(input, fetcher)).resolves.toMatchObject({
      ok: true, externalId: ID, displayName: 'Alder & Birch',
    });
    expect(fetcher).toHaveBeenCalledWith('https://www.youtube.com' + path,
      expect.objectContaining({ redirect: 'manual' }));
  });

  it('reads a channel identity image, not the video cover, and requests a small square', async () => {
    const avatar = 'https://yt3.googleusercontent.com/ExampleChannelAvatarKey=s900-c-k';
    const page = (id = ID) => new Response('<link rel="canonical" href="https://www.youtube.com/channel/' + id +
      '"><meta property="og:title" content="Example"><meta property="og:image" content="' + avatar + '">', {
      headers: { 'Content-Type': 'text/html' },
    });
    const expected = 'https://yt3.googleusercontent.com/ExampleChannelAvatarKey=s96-c-k-c0x00ffffff-no-rj';
    expect((await resolveYouTubeChannel('@Example', async () => page()))).toMatchObject({ ok: true, avatarUrl: expected });
    expect(await fetchYouTubeChannelAvatar(ID, async () => page())).toBe(expected);
    expect(await fetchYouTubeChannelAvatar(ID, async () => page('UC1111111111111111111111'))).toBeUndefined();
    expect(safeYouTubeChannelAvatar('https://yt3.googleusercontent.com/ytc/ExampleChannelAvatarKey=s900-c-k')).toBe(
      'https://yt3.googleusercontent.com/ytc/ExampleChannelAvatarKey=s96-c-k-c0x00ffffff-no-rj');
    expect(safeYouTubeChannelAvatar('https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg')).toBeUndefined();
    expect(safeYouTubeChannelAvatar('https://yt3.googleusercontent.com.evil.example/ExampleChannelAvatarKey')).toBeUndefined();
  });

  it('takes a direct ID or channel URL without a network lookup', async () => {
    const fetcher = vi.fn();
    await expect(resolveYouTubeChannel(ID, fetcher)).resolves.toMatchObject({ ok: true, externalId: ID });
    await expect(resolveYouTubeChannel('youtube.com/channel/' + ID + '/shorts', fetcher)).resolves.toMatchObject({ ok: true, externalId: ID });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('tries a same-name handle when a bare vanity URL has no channel', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response('', { status: 404 })).mockImplementationOnce(async () => html());
    await expect(resolveYouTubeChannel('youtube.com/Alder', fetcher)).resolves.toMatchObject({ ok: true, externalId: ID });
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['https://www.youtube.com/Alder', 'https://www.youtube.com/@Alder']);
  });

  it('rejects non-channel links and stops unsupported redirects', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 302, headers: { Location: 'https://example.com/channel/' + ID } }));
    for (const input of ['https://example.com/@Alder', 'https://youtu.be/some_video', 'youtube.com/watch?v=foo']) {
      expect((await resolveYouTubeChannel(input, fetcher)).ok).toBe(false);
    }
    expect(fetcher).not.toHaveBeenCalled();
    expect((await resolveYouTubeChannel('@Alder', fetcher)).ok).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('reports a provider outage as retryable rather than an invalid handle', async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 503 }));
    await expect(resolveYouTubeChannel('@Alder', fetcher)).resolves.toMatchObject({ ok: false, retryable: true });
  });
});
