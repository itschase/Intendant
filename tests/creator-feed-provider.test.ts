import { describe, expect, it, vi } from 'vitest';
import { parseCreatorFeedSource } from '../shared/creator-feed-sources';
import { refreshCreatorFeed } from '../worker/lib/creator-feed-provider';

const channel = 'UC1234567890abcdefghijkl';
const otherChannel = 'UC1111111111111111111111';
const origin = 'https://www.youtube.com';
const html = '<head><link rel="canonical" href="' + origin + '/channel/' + channel + '">'
  + '<meta property="og:title" content="Alder &amp; Birch">'
  + '<meta property="og:image" content="https://yt3.googleusercontent.com/ExampleChannelAvatarKey=s900-c-k"></head>';

function entry(video: string, day: string, id = channel) {
  return '<entry><yt:channelId>' + id + '</yt:channelId><yt:videoId>' + video + '</yt:videoId>'
    + '<title> &lt;Example&gt; &amp; more </title><author><name>Alder &amp; Birch</name></author>'
    + '<link href="https://untrusted.example/path"/><published>2025-12-' + day + 'T00:00:00Z</published></entry>';
}

function feed(content = '') {
  return new Response('<feed>' + content + '</feed>', { headers: { 'Content-Type': 'application/atom+xml' } });
}

describe('Creator feed profile sources', () => {
  it.each([
    'https://youtube.com.evil.example/@name', 'https://www.youtube.com@evil.example/@name',
    'https://evil.example/@name', 'https://www.youtube.com:8080/@name', 'https://www.youtube.com/watch?v=x',
    'https://www.youtube.com/@name%2fsubpath', 'https://www.youtube.com/@name%40example', 'http://youtube.com/@name',
    'https://www.tiktok.com/@name/video/1234', 'https://www.instagram.com/p/abcd', 'https://www.instagram.com/explore/',
    'https://youtube.com\\@foo', 'https://youtube.com/@foo%0a',
  ])('rejects an unsafe or non-profile URL without a provider call: %s', async (url) => {
    const fetcher = vi.fn();
    expect(parseCreatorFeedSource(url)).toBeNull();
    await expect(refreshCreatorFeed(url, fetcher)).resolves.toMatchObject({ status: 'invalid' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    ['https://www.tiktok.com/@Chase?lang=en', 'TikTok', 'https://www.tiktok.com/@chase'],
    ['https://instagram.com/Chase/?igsh=test', 'Instagram', 'https://www.instagram.com/chase/'],
  ])('recognizes %s as a link, not an automatic feed', async (url, platform, canonical) => {
    const fetcher = vi.fn();
    expect(parseCreatorFeedSource(url)).toMatchObject({ platform, url: canonical, automatic: false });
    await expect(refreshCreatorFeed(url, fetcher)).resolves.toMatchObject({ status: 'unsupported', platform });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('YouTube Creator feeds', () => {
  it('hydrates an allowlisted handle, profile avatar and at most three unique recent posts from the resolved channel', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (url === origin + '/@Creator') return new Response(html, { headers: { 'Content-Type': 'text/html' } });
      expect(url).toBe(origin + '/feeds/videos.xml?channel_id=' + channel);
      return feed(entry('11111111111', '01') + entry('22222222222', '02') + entry('55555555555', '05', otherChannel)
        + entry('33333333333', '03') + entry('33333333333', '03') + entry('44444444444', '04'));
    });
    const result = await refreshCreatorFeed('https://m.youtube.com/@Creator?si=abc', fetcher);
    expect(result).toMatchObject({
      status: 'ok',
      profile: { handle: 'Creator', label: 'Alder & Birch', url: origin + '/channel/' + channel,
        avatarUrl: 'https://yt3.googleusercontent.com/ExampleChannelAvatarKey=s96-c-k-c0x00ffffff-no-rj' },
    });
    if (result.status !== 'ok') throw new Error('expected refresh');
    expect(result.posts.map(post => post.url)).toEqual(['44444444444', '33333333333', '22222222222'].map(id => origin + '/watch?v=' + id));
    expect(result.posts[0]).toMatchObject({
      title: '<Example> & more', imageUrl: 'https://i.ytimg.com/vi/44444444444/hqdefault.jpg', publishedAt: '2025-12-04T00:00:00.000Z',
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('checks a channel ID directly and does not follow a feed redirect off-provider', async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 302, headers: { Location: 'https://untrusted.example/feed' } }));
    await expect(refreshCreatorFeed(origin + '/channel/' + channel, fetcher)).resolves.toMatchObject({ status: 'unavailable' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(origin + '/feeds/videos.xml?channel_id=' + channel, expect.objectContaining({ redirect: 'manual' }));
  });
});


it('reuses a server-verified YouTube identity for the same profile, not across different profile URLs', async () => {
  const sourceUrl = 'https://www.youtube.com/@Creator';
  const profile = { platform: 'YouTube' as const, handle: 'Creator', url: origin + '/channel/' + channel, label: 'Old', avatarUrl:
    'https://yt3.googleusercontent.com/ExampleChannelAvatarKey=s900-c-k' };
  const cached = vi.fn(async () => feed(entry('44444444444', '04')));
  await expect(refreshCreatorFeed(sourceUrl, cached, { sourceUrl, profile })).resolves.toMatchObject({
    status: 'ok', profile: { label: 'Alder & Birch' },
  });
  expect(cached).toHaveBeenCalledTimes(1);
  expect(cached).toHaveBeenCalledWith(origin + '/feeds/videos.xml?channel_id=' + channel, expect.anything());

  const fresh = vi.fn(async () => new Response(null, { status: 404 }));
  await expect(refreshCreatorFeed(origin + '/@NewOwner', fresh, { sourceUrl, profile })).resolves.toMatchObject({ status: 'unavailable' });
  expect(fresh).toHaveBeenCalledTimes(1);
  expect(fresh).toHaveBeenCalledWith(origin + '/@NewOwner', expect.anything());
});
