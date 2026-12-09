import { describe, expect, it, vi } from 'vitest';
import { fetchNativePublicAvatar } from '../worker/lib/creator-native-public-avatars';

const x = new URL('https://x.com/Example_69?s=21');
const snap = new URL('https://www.snapchat.com/add/example_69');
const xIdentity = 'https://x.com/Example_69';
const snapIdentity = 'https://www.snapchat.com/@example_69';
const xPhoto = 'https://pbs.twimg.com/profile_images/1234567/aProfile_400x400.jpg';
const snapPhoto = 'https://cf-st.sc-cdn.net/aps/bolt/abcdefghijklmnopqrstuvwxyzABCDEF._RS0,90_FMjpeg';
const snapAvatar = '<img width="84" class="profile-header-module-scss-module___A1__avatar" src="' + snapPhoto + '">';
const imageTag = (photo: string) => '<meta property="og:image" content="' + photo + '">';
const signal = new AbortController().signal;
const document = (identity: string, extraHead = '', body = '') =>
  '<html><head><meta property="og:url" content="' + identity + '">' + extraHead + '</head><body>' + body + '</body></html>';
const html = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const redirect = (location: string) => new Response(null, { status: 302, headers: { Location: location } });

describe('native public creator avatars', () => {
  it('reads native X avatar, matches handle regardless of case, and calls only the sanitized page', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(html(document(xIdentity, imageTag(xPhoto))));
    expect((await fetchNativePublicAvatar('X', x, fetcher, signal))?.href).toBe(xPhoto);
    expect(fetcher).toHaveBeenCalledWith(new URL('https://x.com/example_69'), expect.objectContaining({ redirect: 'manual', signal }));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Twitch', 'https://www.twitch.tv/example69', 'https://static-cdn.jtvnw.net/jtv_user_pictures/88888888-aaaa-bbbb-cccc-111111111111-profile_image-300x300.png'],
    ['Kick', 'https://kick.com/example69', 'https://files.kick.com/images/user/12345/profile_image/conversion/88888888-aaaa-bbbb-cccc-111111111111-fullsize.webp'],
  ] as const)('accepts only the native %s avatar with matching public profile identity', async (platform, identity, photo) => {
    const valid = vi.fn<typeof fetch>().mockResolvedValueOnce(html(document(identity, imageTag(photo))));
    expect((await fetchNativePublicAvatar(platform, new URL(identity), valid, signal))?.href).toBe(photo);
    const mismatch = vi.fn<typeof fetch>().mockResolvedValueOnce(html(document(identity.replace('example69', 'other69'), imageTag(photo))));
    expect(await fetchNativePublicAvatar(platform, new URL(identity), mismatch, signal)).toBeNull();
    const invalid = vi.fn<typeof fetch>().mockResolvedValueOnce(html(document(identity, imageTag(new URL('/default-profile.png', photo).href))));
    expect(await fetchNativePublicAvatar(platform, new URL(identity), invalid, signal)).toBeNull();
  });

  it('uses a sharper native Snapchat avatar, not the OG share card or another body image', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(html(document(snapIdentity,
      imageTag('https://www.snapchat.com/@example_69/preview/facebook.jpg'),
      '<img src="' + snapPhoto + '">' + snapAvatar)));
    expect((await fetchNativePublicAvatar('Snapchat', snap, fetcher, signal))?.href)
      .toBe(snapPhoto.replace(',90_', ',360_'));
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('matches Snapchat identity streamed in the body after the avatar', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(html(
      '<html><head></head><body>' + snapAvatar + 'x'.repeat(260 * 1024) +
      '<meta property="og:url" content="' + snapIdentity + '"></body></html>',
    ));
    expect((await fetchNativePublicAvatar('Snapchat', snap, fetcher, signal))?.href)
      .toBe(snapPhoto.replace(',90_', ',360_'));
  });

  it.each([
    ['https://x.com/Other_69', xPhoto],
    [xIdentity, 'https://pbs.twimg.com/profile_banners/1234567/avatar.jpg'],
    [xIdentity, 'https://pbs.twimg.com.evil.invalid/profile_images/1234567/avatar.jpg'],
    [xIdentity, 'https://abs.twimg.com/sticky/default_profile_images/default_profile_normal.png'],
  ])('rejects wrong X identity or non-avatar CDN route', async (identity, photo) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(html(document(identity, imageTag(photo))));
    expect(await fetchNativePublicAvatar('X', x, fetcher, signal)).toBeNull();
  });

  it.each([
    '<img src="' + snapPhoto + '">',
    '<!--' + snapAvatar + '-->',
    '<script>' + snapAvatar + '</script>',
    snapAvatar.replace('cf-st.sc-cdn.net', 'other.invalid'),
    'x'.repeat(384 * 1024) + snapAvatar,
  ])('rejects non-avatar or unbounded Snapchat markup', async (body) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(html(document(snapIdentity, '', body)));
    expect(await fetchNativePublicAvatar('Snapchat', snap, fetcher, signal)).toBeNull();
  });

  it('permits one same-origin same-handle redirect', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(redirect('/Example_69'))
      .mockResolvedValueOnce(html(document(xIdentity, imageTag(xPhoto))));
    expect((await fetchNativePublicAvatar('X', x, fetcher, signal))?.href).toBe(xPhoto);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each(['/login', '/other69', 'https://example.invalid/example_69'])(
    'never follows an unverified redirect (%s)',
    async (location) => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(redirect(location));
      expect(await fetchNativePublicAvatar('X', x, fetcher, signal)).toBeNull();
      expect(fetcher).toHaveBeenCalledOnce();
    },
  );

  it('cancels the response body after native X metadata is available', async () => {
    const encoder = new TextEncoder();
    const cancel = vi.fn();
    let sent = false;
    const stream = new ReadableStream({
      pull(controller) {
        if (!sent) {
          sent = true;
          controller.enqueue(encoder.encode(document(xIdentity, imageTag(xPhoto))));
        }
      },
      cancel,
    });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(stream, {
      headers: { 'Content-Type': 'text/html' },
    }));
    expect((await fetchNativePublicAvatar('X', x, fetcher, signal))?.href).toBe(xPhoto);
    expect(cancel).toHaveBeenCalledOnce();
  });
});
