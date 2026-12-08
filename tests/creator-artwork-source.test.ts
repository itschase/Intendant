import { describe, expect, it, vi } from 'vitest';
import { readCreatorArtworkSource } from '../worker/lib/creator-artwork-source';
import type { FetchLike } from '../worker/lib/discord-api';

const url = 'https://i.ytimg.com/vi/abcd1234567/maxresdefault.jpg';
const bytes = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1]);

describe('bounded Creator Studio artwork source', () => {
  it.each([url, url.replace("maxresdefault", "hq720_2"), url.replace('i.ytimg.com', 'img.youtube.com'), 'https://static-cdn.jtvnw.net/thumb.jpg',
    'https://scontent.example.cdninstagram.com/photo.jpg?_nc_ht=scontent'])('returns bytes with safe same-origin response headers: %s', async input => {
    const fetcher = vi.fn<FetchLike>(async () => new Response(bytes, { headers: { 'Content-Type': 'image/jpeg' } }));
    const response = await readCreatorArtworkSource(input, fetcher);
    expect(response?.headers.get('Content-Type')).toBe('image/jpeg');
    expect(response?.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(await response?.arrayBuffer()).toEqual(bytes.buffer);
    expect(fetcher).toHaveBeenCalledWith(input, expect.objectContaining({ redirect: 'manual' }));
  });

  it.each(['https://example.org/photo.jpg', 'https://i.ytimg.com:444/vi/abcd1234567/maxresdefault.jpg',
    'https://user:pass@i.ytimg.com/vi/abcd1234567/maxresdefault.jpg',
    'https://scontent.cdninstagram.com/photo.jpg?access_token=sensitive',
    'https://static-cdn.jtvnw.net/a.svg'])('rejects untrusted URL without a fetch: %s', async input => {
    const fetcher = vi.fn();
    expect(await readCreatorArtworkSource(input, fetcher)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('does not follow redirects, relay non-image bytes, or buffer over-budget responses', async () => {
    const fetcher = vi.fn<FetchLike>()
      .mockResolvedValueOnce(new Response('', { status: 302, headers: { Location: 'https://example.com/' } }))
      .mockResolvedValueOnce(new Response('not really an image', { headers: { 'Content-Type': 'image/jpeg' } }))
      .mockResolvedValueOnce(new Response(new Uint8Array(3 * 1024 * 1024 + 1), { headers: { 'Content-Type': 'image/jpeg' } }));
    for (let i = 0; i < 3; i++) expect(await readCreatorArtworkSource(url, fetcher)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
