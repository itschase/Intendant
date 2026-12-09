import { describe, expect, it, vi } from 'vitest';
import { fetchFacebookPublicAvatar } from '../worker/lib/creator-facebook-public-avatar';

const requested = new URL('https://www.facebook.com/profile.php?id=123456789012345&tracking=1');
const canonical = 'https://www.facebook.com/people/Example/123456789012345/';
const other = 'https://www.facebook.com/people/Other/543210987654321/';
const avatar = 'https://scontent.example-1.fna.fbcdn.net/v/t39.30808-1/123_456_789_n.jpg?stp=s720x720&oe=123';
const publicHead = [
  '<meta content="' + canonical + '" property="og:url">',
  '<meta property="og:image" content="' + avatar.replace('&', '&amp;') + '" />',
  '<link href="' + canonical + '" rel="canonical">',
].join('');
const signal = new AbortController().signal;
function html(inner: string) {
  return new Response('<!doctype html><html><head>' + inner + '</head><body></body></html>', {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
function redirect(location: string) {
  return new Response(null, { status: 302, headers: { Location: location } });
}

describe('public Facebook profile photo', () => {
  it('selects the exact numeric profile OG photo and decodes CDN query separators', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(html(publicHead));
    expect((await fetchFacebookPublicAvatar(requested, fetcher, signal))?.href).toBe(avatar);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect((fetcher.mock.calls[0]?.[0] as URL).href)
      .toBe('https://www.facebook.com/profile.php?id=123456789012345');
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ redirect: 'manual', signal });
  });

  it('accepts a canonical public profile URL directly', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(html(publicHead));
    expect((await fetchFacebookPublicAvatar(new URL(canonical), fetcher, signal))?.href).toBe(avatar);
  });

  it('accepts the same Facebook page ID across people and p naming schemes', async () => {
    const friendly = 'https://www.facebook.com/p/Example-123456789012345/';
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(redirect(canonical))
      .mockResolvedValueOnce(html(publicHead.replaceAll(canonical, friendly)));
    expect((await fetchFacebookPublicAvatar(requested, fetcher, signal))?.href).toBe(avatar);
    const mismatched = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(redirect(canonical))
      .mockResolvedValueOnce(html(publicHead.replaceAll(canonical, friendly.replace('123456789012345', '999999999999999'))));
    expect(await fetchFacebookPublicAvatar(requested, mismatched, signal)).toBeNull();
  });

  it('allows only one redirect and only to the same numeric profile', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(redirect(canonical))
      .mockResolvedValueOnce(html(publicHead));
    expect((await fetchFacebookPublicAvatar(requested, fetcher, signal))?.href).toBe(avatar);
    expect(fetcher).toHaveBeenCalledTimes(2);

    const twice = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(redirect(canonical))
      .mockResolvedValueOnce(redirect(requested.href));
    expect(await fetchFacebookPublicAvatar(requested, twice, signal)).toBeNull();
    expect(twice).toHaveBeenCalledTimes(2);
  });

  it.each([other, '/login/', 'https://example.invalid/profile.php?id=123456789012345'])(
    'does not follow an unsafe profile redirect (%s)',
    async (location) => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(redirect(location));
      expect(await fetchFacebookPublicAvatar(requested, fetcher, signal)).toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    publicHead.replace(canonical, other),
    publicHead.replace('scontent.example-1.fna.fbcdn.net', 'fbcdn.net.example.invalid'),
    publicHead.replace('/v/t39.30808-1/', '/v/t39.30808-6/'),
    publicHead.replace('.jpg', '.svg'),
    '<meta property="og:image" content="https://www.facebook.com/images/fb_icon.jpg">',
    '<!--' + publicHead + '--><script>' + publicHead + '</script>',
    'x'.repeat(384 * 1024) + publicHead,
  ])('rejects mismatched identity, non-photo images, and unavailable head metadata', async (head) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(html(head));
    expect(await fetchFacebookPublicAvatar(requested, fetcher, signal)).toBeNull();
  });

  it('accepts a split head tag and cancels the body without downloading it', async () => {
    const encoder = new TextEncoder();
    const chunks = ['<htm', 'l><he', 'ad>' + publicHead + '</h', 'ead><body>'];
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({
      pull(controller) {
        const next = chunks.shift();
        if (next) controller.enqueue(encoder.encode(next));
      },
      cancel,
    }), { headers: { 'Content-Type': 'text/html' } });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response);
    expect((await fetchFacebookPublicAvatar(requested, fetcher, signal))?.href).toBe(avatar);
    expect(cancel).toHaveBeenCalledOnce();
  });
});
