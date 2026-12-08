import { describe, expect, it, vi } from 'vitest';
import { parseCreatorFeedSource } from '../shared/creator-feed-sources';
import type { FetchLike } from '../worker/lib/discord-api';
import { refreshCreatorFeed, repairCreatorMedia } from '../worker/lib/creator-feed-provider';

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
  ])('keeps %s link-only when its feed is not configured', async (url, platform, canonical) => {
    const fetcher = vi.fn();
    expect(parseCreatorFeedSource(url)).toMatchObject({ platform, url: canonical, automatic: platform === 'Instagram' });
    await expect(refreshCreatorFeed(url, fetcher)).resolves.toMatchObject({ status: 'unsupported', platform });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('YouTube Creator feeds', () => {
  it('hydrates an allowlisted handle, profile avatar and at most three unique recent posts from the resolved channel', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (url === origin + '/@Creator') return new Response(html, { headers: { 'Content-Type': 'text/html' } });
      if (url === 'https://i.ytimg.com/vi/44444444444/maxresdefault.jpg') {
        return new Response(null, { headers: { 'Content-Type': 'image/jpeg' } });
      }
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
      title: '<Example> & more', imageUrl: 'https://i.ytimg.com/vi/44444444444/maxresdefault.jpg', publishedAt: '2025-12-04T00:00:00.000Z',
    });
    expect(result.posts[1].imageUrl).toBe('https://i.ytimg.com/vi/33333333333/mqdefault.jpg');
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher).toHaveBeenCalledWith('https://i.ytimg.com/vi/44444444444/maxresdefault.jpg',
      expect.objectContaining({ method: 'HEAD', redirect: 'manual' }));
  });

  it('falls back to a widescreen thumbnail when max quality is unavailable, without following redirects', async () => {
    const fetcher = vi.fn<FetchLike>(async (url, init) => {
      if (url === origin + '/@Creator') return new Response(html, { headers: { 'Content-Type': 'text/html' } });
      if (url === origin + '/feeds/videos.xml?channel_id=' + channel) return feed(entry('44444444444', '04'));
      expect(String(url)).toMatch(/^https:\/\/i\.ytimg\.com\/vi\/44444444444\/(maxresdefault|hq720|hq720_2)\.jpg$/);
      expect(init).toMatchObject({ method: 'HEAD', redirect: 'manual' });
      return new Response(null, { status: 302, headers: { Location: 'https://untrusted.example/thumb' } });
    });
    const result = await refreshCreatorFeed(origin + '/@Creator', fetcher);
    expect(result).toMatchObject({ status: 'ok', posts: [{ imageUrl: 'https://i.ytimg.com/vi/44444444444/mqdefault.jpg' }] });
    expect(fetcher).toHaveBeenCalledTimes(5);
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
  await expect(refreshCreatorFeed(sourceUrl, cached, { sourceUrl, profile }, undefined, 'https://i.ytimg.com/vi/44444444444/maxresdefault.jpg')).resolves.toMatchObject({
    status: 'ok', profile: { label: 'Alder & Birch' },
  });
  expect(cached).toHaveBeenCalledTimes(1);
  expect(cached).toHaveBeenCalledWith(origin + '/feeds/videos.xml?channel_id=' + channel, expect.anything());

  const fresh = vi.fn(async () => new Response(null, { status: 404 }));
  await expect(refreshCreatorFeed(origin + '/@NewOwner', fresh, { sourceUrl, profile })).resolves.toMatchObject({ status: 'unavailable' });
  expect(fresh).toHaveBeenCalledTimes(1);
  expect(fresh).toHaveBeenCalledWith(origin + '/@NewOwner', expect.anything());
});

describe('Twitch and Kick Creator Hub sources', () => {
  const env = { TWITCH_CLIENT_ID: 'fixture-id', TWITCH_CLIENT_SECRET: 'fixture-secret' };
  const login = 'example_creator';
  const user = { id: '12345', login, display_name: 'Example Streamer', profile_image_url: 'https://static-cdn.jtvnw.net/profile.jpg' };
  const thumbnail_url = 'https://static-cdn.jtvnw.net/video-%{width}x%{height}.jpg';
  const endpoint = 'https://www.twitch.tv/' + login;
  function fakeTwitch(responses: Response[]) {
    return vi.fn<FetchLike>(async () => {
      const response = responses.shift();
      if (!response) throw new Error('Unexpected Twitch request');
      return response;
    });
  }
  it('recognizes canonical Twitch and Kick channels but rejects post paths and false hosts', () => {
    expect(parseCreatorFeedSource('twitch.tv/Example_Creator/videos?tracking=x')).toEqual({
      platform: 'Twitch', url: endpoint, handle: login, automatic: true,
    });
    expect(parseCreatorFeedSource('https://www.kick.com/EXAMPLE/about')).toEqual({
      platform: 'Kick', url: 'https://kick.com/example', handle: 'example', automatic: false,
    });
    expect(parseCreatorFeedSource('https://www.twitch.tv/videos/123')).toBeNull();
    expect(parseCreatorFeedSource('https://www.kick.com.evil.example/streamer')).toBeNull();
  });

  it('does not fetch or invent feeds for unconfigured Twitch or Kick', async () => {
    const fetcher = vi.fn();
    expect(await refreshCreatorFeed(endpoint, fetcher)).toMatchObject({ status: 'unsupported', platform: 'Twitch' });
    expect(await refreshCreatorFeed('https://kick.com/example', fetcher, undefined, env)).toMatchObject({
      status: 'unsupported', platform: 'Kick',
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('uses only fixed official endpoints and returns verified broadcasts with normalized thumbnails', async () => {
    const fetcher = fakeTwitch([
      Response.json({ access_token: 'fixture-token' }), Response.json({ data: [user] }),
      Response.json({ data: [
        { id: '123456', user_id: user.id, created_at: '2026-12-02T14:00:00Z', title: 'Live archive', thumbnail_url },
        { id: '555', user_id: '999', created_at: '2026-12-02T18:00:00Z', title: 'Wrong channel' },
      ] }),
    ]);
    const result = await refreshCreatorFeed(endpoint, fetcher, undefined, env);
    expect(result).toEqual({
      status: 'ok', profile: { platform: 'Twitch', handle: login, url: endpoint, label: 'Example Streamer', avatarUrl: user.profile_image_url },
      posts: [{ title: 'Live archive', url: 'https://www.twitch.tv/videos/123456', imageUrl: 'https://static-cdn.jtvnw.net/video-640x360.jpg', publishedAt: '2026-12-02T14:00:00.000Z' }],
    });
    expect(fetcher.mock.calls.map(([input]) => new URL(String(input)).pathname)).toEqual(['/oauth2/token', '/helix/users', '/helix/videos']);
    expect(fetcher.mock.calls.every(([, opts]) => opts?.redirect === 'manual')).toBe(true);
    expect(fetcher.mock.calls[0][1]?.body).toBeInstanceOf(URLSearchParams);
    expect(JSON.stringify(result)).not.toContain('fixture-token');
  });

  it('falls back to recent public clips, but preserves the old feed when Twitch is unavailable', async () => {
    const fetcher = fakeTwitch([
      Response.json({ access_token: 'fixture-token' }), Response.json({ data: [user] }), Response.json({ data: [] }),
      Response.json({ data: [{ broadcaster_id: user.id, created_at: '2026-12-04T14:00:00Z', title: 'Good clip', url: 'https://clips.twitch.tv/ExampleSlug',
        thumbnail_url: 'https://evil.example.fake/thumb.png' }] }),
    ]);
    const result = await refreshCreatorFeed(endpoint, fetcher, undefined, env);
    expect(result).toMatchObject({ status: 'ok', posts: [{ title: 'Good clip', url: 'https://clips.twitch.tv/ExampleSlug' }] });
    if (result.status === 'ok') expect(result.posts[0].imageUrl).toBeUndefined();
    expect(await refreshCreatorFeed(endpoint, fakeTwitch([new Response('', { status: 429 })]), undefined, env)).toMatchObject({
      status: 'unavailable', platform: 'Twitch',
    });
  });
});
it('upgrades the same lead on the next regular refresh after a temporary thumbnail failure', async () => {
  const sourceUrl = origin + '/@Creator';
  const cache = { sourceUrl, profile: { platform: 'YouTube' as const, handle: 'Creator',
    url: origin + '/channel/' + channel, label: 'Creator', avatarUrl: 'https://yt3.googleusercontent.com/ExampleChannelAvatarKey=s900-c-k' } };
  const max = 'https://i.ytimg.com/vi/44444444444/maxresdefault.jpg';
  const fallback = 'https://i.ytimg.com/vi/44444444444/mqdefault.jpg';
  let probes = 0;
  const fetcher = vi.fn<FetchLike>(async (input, init) => {
    if (String(input) !== max) return feed(entry('44444444444', '04'));
    expect(init).toMatchObject({ method: 'HEAD', redirect: 'manual' });
    if (++probes === 1) throw new Error('CDN timed out');
    return new Response(null, { headers: { 'content-type': 'image/jpeg' } });
  });
  const refresh = (previous?: string) => refreshCreatorFeed(sourceUrl, fetcher, cache, undefined, previous);
  const original = await refresh();
  expect(original).toMatchObject({ status: 'ok', posts: [{ imageUrl: fallback }] });
  const recovered = await refresh(original.status === 'ok' ? original.posts[0]?.imageUrl : undefined);
  expect(recovered).toMatchObject({ status: 'ok', posts: [{ imageUrl: max }] });
  expect(await refresh(recovered.status === 'ok' ? recovered.posts[0]?.imageUrl : undefined))
    .toMatchObject({ status: 'ok', posts: [{ imageUrl: max }] });
  expect(probes).toBe(2);
  expect(fetcher).toHaveBeenCalledTimes(5);
});

it('repairs exact saved YouTube videos and a canonical channel avatar without replacing post URLs', async () => {
  const selected = 'https://youtu.be/44444444444?si=legacy';
  const oldImage = 'https://img.youtube.com/vi/44444444444/hqdefault.jpg';
  const max = 'https://i.ytimg.com/vi/44444444444/maxresdefault.jpg';
  const fetcher = vi.fn<FetchLike>(async (input, init) => {
    if (String(input) === max) {
      expect(init).toMatchObject({ method: 'HEAD', redirect: 'manual' });
      return new Response(null, { headers: { 'Content-Type': 'image/jpeg' } });
    }
    expect(String(input)).toBe(origin + '/channel/' + channel);
    return new Response(html, { headers: { 'Content-Type': 'text/html' } });
  });
  expect(await repairCreatorMedia(origin + '/channel/' + channel, [
    { url: selected, imageUrl: oldImage },
    { url: 'https://www.youtube.com.evil.test/watch?v=44444444444' },
  ], fetcher)).toEqual({
    avatarUrl: 'https://yt3.googleusercontent.com/ExampleChannelAvatarKey=s96-c-k-c0x00ffffff-no-rj',
    cards: [{ url: selected, imageUrl: max }],
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('uses an unaltered official HD still for the lead when both preferred thumbnails are missing', async () => {
  const id = 'ByhQjJ_f8xo';
  const artwork = 'https://i.ytimg.com/vi/' + id + '/';
  const fetcher = vi.fn<FetchLike>(async (url, init) => {
    if (url === origin + '/@Creator') return new Response(html, { headers: { 'Content-Type': 'text/html' } });
    if (url === origin + '/feeds/videos.xml?channel_id=' + channel) return feed(entry(id, '04') + entry('33333333333', '03'));
    expect(init).toMatchObject({ method: 'HEAD', redirect: 'manual' });
    return new Response(null, { status: url === artwork + 'hq720_2.jpg' ? 200 : 404, headers: { 'Content-Type': 'image/jpeg' } });
  });
  const result = await refreshCreatorFeed(origin + '/@Creator', fetcher);
  expect(result).toMatchObject({ status: 'ok', posts: [
    { imageUrl: artwork + 'hq720_2.jpg' },
    { imageUrl: 'https://i.ytimg.com/vi/33333333333/mqdefault.jpg' },
  ] });
  expect(fetcher.mock.calls.slice(2).map(([url]) => url)).toEqual(
    ['maxresdefault.jpg', 'hq720.jpg', 'hq720_2.jpg'].map(name => artwork + name),
  );
});

it('repairs the chosen lead into HD while retaining all three reviewed URLs and the six-request cap', async () => {
  const ids = ['ByhQjJ_f8xo', '44444444444', '33333333333'];
  const cards = ids.map(id => ({ url: 'https://youtu.be/' + id }));
  const still = 'https://i.ytimg.com/vi/' + ids[0] + '/hq720_2.jpg';
  const fetcher = vi.fn<FetchLike>(async (url, init) => {
    if (url === origin + '/channel/' + channel) return new Response(html, { headers: { 'Content-Type': 'text/html' } });
    expect(init).toMatchObject({ method: 'HEAD', redirect: 'manual' });
    return new Response(null, { status: url === still ? 200 : 404, headers: { 'Content-Type': 'image/jpeg' } });
  });
  expect(await repairCreatorMedia(origin + '/channel/' + channel, cards, fetcher)).toMatchObject({
    avatarUrl: 'https://yt3.googleusercontent.com/ExampleChannelAvatarKey=s96-c-k-c0x00ffffff-no-rj',
    cards: cards.map((card, i) => ({ ...card, imageUrl: i === 0 ? still : 'https://i.ytimg.com/vi/' + ids[i] + '/mqdefault.jpg' })),
  });
  expect(fetcher).toHaveBeenCalledTimes(6);
});
