import { expect, it } from 'vitest';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { bannerTextDefaults } from '../shared/announcement-design';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';
import { measureBannerText } from '../worker/lib/announcement-design-render';
import { encodeAnnouncementWebp } from '../worker/lib/announcement-webp';
import { decodeBannerWebp } from './banner-webp-helpers';

it('reserves the correct advances instead of painting punctuation in ordinary typography spaces', async () => {
  const style = { ...bannerTextDefaults, fontSize: 48, font: 'archivo' as const };
  const plan = await measureBannerText('A\u202fB A\u2009B A\u2003B', 800, 60, style);
  const separatorGlyphs = plan.glyphLines[0].filter(({ c }) => ['\u202f', '\u2009', '\u2003'].includes(c));
  expect(separatorGlyphs.map(({ info }) => info[3] * info[4])).toEqual([0, 0, 0]);
  expect(separatorGlyphs.map(({ advance }) => advance)).toEqual([48 * .2, 48 * .2, 48]);
});

it('exports two clean letter strokes, not an extra question mark, at native WebP size', async () => {
  const width = 720, height = 320;
  const art = {
    ...defaultAnnouncementArtwork, width, height, format: 'webp' as const,
    layout: 'text-only' as const, edge: 'none' as const, canvasRadius: 32,
    background: '#000000', foreground: '#ffffff',
    titleStyle: {
      ...bannerTextDefaults, font: 'archivo' as const, fontSize: 48,
      fontWeight: 400, outline: 0, shadowOpacity: 0,
    },
  };
  let composited: Uint8Array | undefined;
  const actual = await renderAnnouncementArtwork(art, { title: 'I\u2003I' }, (rows, w, h, hasAlpha) => {
    expect(hasAlpha).toBe(true);
    expect([w, h]).toEqual([width, height]);
    composited = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      composited.set(rows.subarray(y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1)), y * w * 4);
    }
    return encodeAnnouncementWebp(rows, w, h, hasAlpha);
  });
  const literal = await renderAnnouncementArtwork(art, { title: 'I?I' });
  const actualRaster = await decodeBannerWebp(actual.bytes);
  const literalRaster = await decodeBannerWebp(literal.bytes);
  expect([actualRaster.width, actualRaster.height]).toEqual([width, height]);
  expect(Buffer.compare(Buffer.from(actualRaster.rgba), Buffer.from(composited!))).toBe(0);
  expect(actualRaster.rgba[3]).toBe(0);

  function inkGroups(rgba: Uint8Array) {
    let groups = 0, previous = false;
    for (let x = 0; x < width; x++) {
      let ink = false;
      for (let y = 0; y < height && !ink; y++) ink = rgba[(y * width + x) * 4] > 80;
      if (ink && !previous) groups++;
      previous = ink;
    }
    return groups;
  }

  expect(inkGroups(actualRaster.rgba)).toBe(2);
  expect(inkGroups(literalRaster.rgba)).toBe(3);
});
