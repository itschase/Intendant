// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { ARTWORK_MAX_BYTES, artworkPercent, coverCrop, exportArtwork, putCreatorCover } from '../src/lib/creator-artwork';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('centers a wide background without distorting it and bounds logo positions', () => {
  expect(coverCrop(2400, 900, 1200, 675)).toEqual({ x: 400, y: 0, w: 1600, h: 900 });
  expect(artworkPercent(-3, 300)).toBe(0);
  expect(artworkPercent(304, 300)).toBe(100);
  expect(artworkPercent(75, 300)).toBe(25);
});

it('tries smaller WebP encodes before accepting an oversized cover', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const small = new Blob(['webp'], { type: 'image/webp' });
  const tooLarge = new Blob([new Uint8Array(ARTWORK_MAX_BYTES + 1)], { type: 'image/webp' });
  const encoder = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementationOnce(cb => cb(tooLarge)).mockImplementationOnce(cb => cb(small));
  await expect(exportArtwork({} as ImageBitmap, [])).resolves.toBe(small);
  expect(encoder).toHaveBeenNthCalledWith(1, expect.any(Function), 'image/webp', .96);
  expect(encoder).toHaveBeenNthCalledWith(2, expect.any(Function), 'image/webp', .9);
});

it('uploads only the composite through the existing guild media route', async () => {
  const url = 'https://intendant.test/media/rendered-cover';
  const fetchMock = vi.fn(async () => Response.json({ asset: { discordFetchUrl: url } }, { status: 201 }));
  vi.stubGlobal('fetch', fetchMock);
  await expect(putCreatorCover('test-guild', 'csrf', 'YouTube cover', new Blob(['cover'], { type: 'image/webp' }))).resolves.toBe(url);
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/guilds/test-guild/media', {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'csrf' },
    body: JSON.stringify({ name: 'YouTube cover', kind: 'banner', sourceType: 'generated_card', dataUri: 'data:image/webp;base64,Y292ZXI=' }),
  });
});
