import { expect, it, vi } from 'vitest';
import { creatorFeedEnvForGuild, refreshCreatorFeed } from '../worker/lib/creator-feed-provider';

const guild = '111111111111111111';
const token = 'test-credential-not-real';
const credentials = {
  CREATOR_INSTAGRAM_GUILD_ID: guild, CREATOR_INSTAGRAM_USERNAME: 'example.creator',
  CREATOR_INSTAGRAM_ACCESS_TOKEN: token, CREATOR_INSTAGRAM_GRAPH_VERSION: 'v27.0',
};
const profileUrl = 'https://instagram.com/Example.Creator/';
const id = '17841404878781312';
const photo = 'https://scontent.example.cdninstagram.com/photo.jpg?oe=providerExpiry';
const avatar = 'https://scontent.example.fbcdn.net/avatar.jpg?oe=providerExpiry';

it('requires exact username and guild-scoped professional connection', async () => {
  const fetcher = vi.fn();
  expect(await refreshCreatorFeed(profileUrl, fetcher, undefined, creatorFeedEnvForGuild(credentials, '222222222222222222'))).toMatchObject({
    status: 'unsupported', platform: 'Instagram',
  });
  expect(await refreshCreatorFeed('https://instagram.com/other/', fetcher, undefined, creatorFeedEnvForGuild(credentials, guild))).toMatchObject({
    status: 'unsupported', platform: 'Instagram',
  });
  expect(fetcher).not.toHaveBeenCalled();
});

it('verifies identity and imports at most three public posts without leaking token or following pagination', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ user_id: id, username: 'Example.Creator', name: 'Example Creator', profile_picture_url: avatar })).mockResolvedValueOnce(Response.json({
    data: [
      { caption: '   First  photo  ', media_type: 'IMAGE', media_url: photo, permalink: 'https://instagram.com/p/image/?igsh=tracking', timestamp: '2026-12-01T10:00:00+0000' },
      { caption: 'Video', media_type: 'VIDEO', media_url: 'https://scontent.example.cdninstagram.com/video.mp4', thumbnail_url: photo, permalink: 'https://instagram.com/reel/video/', timestamp: '2026-12-03T10:00:00+0000' },
      { caption: 'No image', media_type: 'IMAGE', media_url: 'https://www.example.com/private', permalink: 'https://instagram.com/p/third/', timestamp: '2026-12-02T10:00:00+0000' },
      { caption: 'Older', media_type: 'IMAGE', media_url: photo, permalink: 'https://instagram.com/p/older/', timestamp: '2026-11-30T10:00:00+0000' },
      { caption: 'Wrong host', media_type: 'IMAGE', media_url: photo, permalink: 'https://www.example.com/p/rejected/', timestamp: '2026-12-04T10:00:00+0000' },
    ], paging: { next: 'https://example.com/' + token },
  }));
  const result = await refreshCreatorFeed(profileUrl, fetcher, undefined, creatorFeedEnvForGuild(credentials, guild));
  expect(result).toMatchObject({
    status: 'ok', profile: { platform: 'Instagram', label: 'Example Creator', avatarUrl: avatar, url: 'https://www.instagram.com/example.creator/' },
    posts: [
      { url: 'https://www.instagram.com/reel/video/', imageUrl: photo },
      { url: 'https://www.instagram.com/p/third/' },
      { url: 'https://www.instagram.com/p/image/', title: 'First photo', imageUrl: photo },
    ],
  });
  expect(JSON.stringify(result)).not.toContain(token);
  expect(JSON.stringify(result)).not.toContain('example.com');
  expect(fetcher).toHaveBeenCalledTimes(2);
  const urls = fetcher.mock.calls.map(([url]) => new URL(url));
  expect(urls.map(url => url.origin + url.pathname)).toEqual(['https://graph.instagram.com/v27.0/me', 'https://graph.instagram.com/v27.0/' + id + '/media']);
  expect(urls[0].searchParams.get('fields')).toContain('profile_picture_url');
  expect(urls[1].searchParams.get('limit')).toBe('8');
  expect(urls[1].searchParams.get('fields')).toContain('children.limit(2){media_type,media_url,thumbnail_url}');
  for (const [url, init] of fetcher.mock.calls) {
    expect(String(url)).not.toContain(token);
    expect(init).toMatchObject({ headers: { Authorization: 'Bearer ' + token }, redirect: 'manual' });
  }
});

it('stops before fetching media if the token owner is a different account', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ user_id: id, username: 'other' }));
  expect(await refreshCreatorFeed(profileUrl, fetcher, undefined, credentials)).toMatchObject({ status: 'unavailable' });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('does not expose revoked-token response details or follow an upstream redirect', async () => {
  for (const response of [
    Response.json({ error: { message: token } }, { status: 401 }),
    new Response(null, { status: 302, headers: { Location: 'https://example.com/' + token } }),
    new Response(null, { status: 200, headers: { 'content-length': '140000' } }),
  ]) {
    const fetcher = vi.fn().mockResolvedValueOnce(response);
    const result = await refreshCreatorFeed(profileUrl, fetcher, undefined, credentials);
    expect(result).toMatchObject({ status: 'unavailable' });
    expect(JSON.stringify(result)).not.toContain(token);
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
});

it('uses a verified carousel child image instead of the carousel video URL', async () => {
  const video = 'https://scontent.example.cdninstagram.com/carousel.mp4';
  const carousel = {
    caption: 'Carousel', media_type: 'CAROUSEL_ALBUM', media_url: video,
    permalink: 'https://instagram.com/p/carousel/', timestamp: '2026-12-02T10:00:00+0000',
  };
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({
    user_id: id, username: 'example.creator', profile_picture_url: 'https://evilcdninstagram.com/avatar.jpg',
  })).mockResolvedValueOnce(Response.json({ data: [
    { ...carousel, children: { data: [{ media_type: 'VIDEO', media_url: video }, { media_type: 'IMAGE', media_url: photo }] } },
    { ...carousel, permalink: 'https://instagram.com/p/carousel-two/' },
  ] }));
  const result = await refreshCreatorFeed(profileUrl, fetcher, undefined, credentials);
  expect(result).toMatchObject({ status: 'ok', posts: [{ imageUrl: photo }, { title: 'Carousel' }] });
  expect(JSON.stringify(result)).not.toContain(video);
  expect(JSON.stringify(result)).not.toContain('evilcdninstagram.com');
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('falls back to proven identity and media fields when a version rejects optional fields', async () => {
  const unsupported = () => Response.json({ error: { code: 100, message: 'Tried accessing nonexisting field' } }, { status: 400 });
  const fetcher = vi.fn().mockResolvedValueOnce(unsupported())
    .mockResolvedValueOnce(Response.json({ user_id: id, username: 'example.creator' }))
    .mockResolvedValueOnce(unsupported())
    .mockResolvedValueOnce(Response.json({ data: [{ media_type: 'IMAGE', media_url: photo,
      permalink: 'https://instagram.com/p/photo/', timestamp: '2026-12-02T10:00:00+0000' }] }));
  const result = await refreshCreatorFeed(profileUrl, fetcher, undefined, credentials);
  expect(result).toMatchObject({ status: 'ok', profile: { label: 'example.creator' }, posts: [{ imageUrl: photo }] });
  expect(fetcher).toHaveBeenCalledTimes(4);
  const urls = fetcher.mock.calls.map(([url]) => new URL(url));
  expect(urls[1].searchParams.get('fields')).toBe('user_id,username');
  expect(urls[3].searchParams.get('fields')).not.toContain('children');
});

it('rejects encoded credentials on allowlisted provider imagery', async () => {
  const encoded = '%74' + token.slice(1);
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({
    user_id: id, username: 'example.creator', name: token, profile_picture_url: 'https://foo.cdninstagram.com/' + encoded + '.jpg',
  })).mockResolvedValueOnce(Response.json({ data: [{ media_type: 'IMAGE',
    media_url: 'https://foo.cdninstagram.com/cover.jpg?redirect=' + encoded,
    permalink: 'https://instagram.com/p/photo/', timestamp: '2026-12-02T10:00:00+0000',
  }] }));
  const result = await refreshCreatorFeed(profileUrl, fetcher, undefined, credentials);
  expect(result).toMatchObject({ status: 'ok', profile: { label: 'example.creator' } });
  expect(JSON.stringify(result)).not.toMatch(/avatarUrl|imageUrl|test-credential|%74est/);
});
