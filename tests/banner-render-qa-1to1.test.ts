import { expect, it, describe } from 'vitest';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';
import { encodeAnnouncementWebp } from '../worker/lib/announcement-webp';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { bannerTextDefaults, bannerFontNativeWeight, type BannerFont } from '../shared/announcement-design';
import { measureBannerText } from '../worker/lib/announcement-design-render';
import { decodeBannerWebp } from './banner-webp-helpers';

// Reproduce — or prove cannot reproduce — the reported "blurry 1:1 rendered
// name" by exercising the real lossless WebP export path at native scale,
// across several shipped faces (including two script faces), and asserting
// objective, defensible metrics. No perceptual sharpness threshold is used;
// the hard invariants are the byte-exact round-trip and the density class the
// compositor actually selected.
const WIDTH = 720;
const HEIGHT = 320;
const CANVAS_RADIUS = 34;
const NAME = 'Chase'; // same synthetic name the rest of the suite anchors on.

// Large sizes that must all resolve to the 144-density display atlas.
// The detail threshold is 32 for the five script faces and 64 for everything
// else (see measureBannerText). Apparent size is matched by face group, not
// pixel size, so a script face reads as large as a display face here.
const LARGE_CASES: Array<{ font: BannerFont; fontSize: number; script: boolean }> = [
  { font: 'oswald', fontSize: 103, script: false },
  { font: 'sans', fontSize: 103, script: false },
  { font: 'caveat', fontSize: 68, script: true },
  { font: 'greatvibes', fontSize: 54, script: true },
];

type Capture = { bytes: Uint8Array; decoded: Awaited<ReturnType<typeof decodeBannerWebp>>; inkPixels: number; alphaPixels: number; maxAlpha: number };

// Render one card through the real lossless export path, capturing the exact
// pre-encoder RGBA so the round-trip can be compared byte-for-byte.
async function renderCapture(font: BannerFont, fontSize: number): Promise<Capture> {
  const titleStyle = {
    ...bannerTextDefaults,
    font,
    fontSize,
    fontWeight: bannerFontNativeWeight(font),
    shadowOpacity: 0,
    outline: 0,
  };
  const settings = {
    ...defaultAnnouncementArtwork,
    width: WIDTH,
    height: HEIGHT,
    layout: 'text-only' as const,
    edge: 'none' as const,
    background: '#000000',
    foreground: '#ffffff',
    canvasRadius: CANVAS_RADIUS,
    titleStyle,
  };
  let preEncoder: Uint8Array | undefined;
  const result = await renderAnnouncementArtwork(settings, { title: NAME }, (rows, w, h, hasAlpha) => {
    expect([w, h, hasAlpha]).toEqual([WIDTH, HEIGHT, true]);
    const stride = w * 4 + 1;
    preEncoder = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      preEncoder.set(rows.subarray(y * stride + 1, (y + 1) * stride), y * w * 4);
    }
    return encodeAnnouncementWebp(rows, w, h, hasAlpha);
  });
  const decoded = await decodeBannerWebp(result.bytes);
  const rgba = decoded.rgba;
  const inkPixels = rgba.filter((_, i) => i % 4 !== 3 && rgba[i] > 30).length;
  const alphaPixels = rgba.filter((_, i) => i % 4 === 3 && rgba[i] > 0).length;
  const maxAlpha = rgba.reduce((m, v, i) => (i % 4 === 3 && v > m ? v : m), 0);
  return { bytes: result.bytes, decoded, inkPixels, alphaPixels, maxAlpha };
}

function assertLosslessRoundTrip(capture: { bytes: Uint8Array; decoded: Awaited<ReturnType<typeof decodeBannerWebp>> }, preEncoder: Uint8Array | undefined) {
  expect(Buffer.from(capture.bytes).subarray(8, 16).toString()).toBe('WEBPVP8L');
  expect([capture.decoded.width, capture.decoded.height]).toEqual([WIDTH, HEIGHT]);
  expect(Buffer.compare(Buffer.from(capture.decoded.rgba), Buffer.from(preEncoder!))).toBe(0);
}

describe('1:1 lossless WebP render QA', () => {
  for (const { font, fontSize, script } of LARGE_CASES) {
    it(`exports ${font} (script=${script}) at ${fontSize}px byte-exact at 1:1 with rounded translucent corners`, async () => {
      const titleStyle = { ...bannerTextDefaults, font, fontSize, fontWeight: bannerFontNativeWeight(font), shadowOpacity: 0, outline: 0 };
      const plan = await measureBannerText(NAME, WIDTH - 120, HEIGHT * 0.6, titleStyle);
      // The fixture must run the high-detail atlas; a silent downgrade to the
      // base 48-density atlas is the "blurry name" candidate this guards.
      expect(plan.glyphLines.length).toBeGreaterThan(0);
      expect(plan.glyphLines[0].every((g) => g.density === 144), font).toBe(true);

      let preEncoder: Uint8Array | undefined;
      const result = await renderAnnouncementArtwork(
        { ...defaultAnnouncementArtwork, width: WIDTH, height: HEIGHT, layout: 'text-only', edge: 'none',
          background: '#000000', foreground: '#ffffff', canvasRadius: CANVAS_RADIUS, titleStyle },
        { title: NAME },
        (rows, w, h, hasAlpha) => {
          expect([w, h, hasAlpha]).toEqual([WIDTH, HEIGHT, true]);
          const stride = w * 4 + 1;
          preEncoder = new Uint8Array(w * h * 4);
          for (let y = 0; y < h; y++) preEncoder!.set(rows.subarray(y * stride + 1, (y + 1) * stride), y * w * 4);
          return encodeAnnouncementWebp(rows, w, h, hasAlpha);
        },
      );
      const capture = { bytes: result.bytes, decoded: await decodeBannerWebp(result.bytes) };
      assertLosslessRoundTrip(capture, preEncoder);

      const rgba = capture.decoded.rgba;
      // Transparent corners on a rounded canvas.
      const alphaAt = (x: number, y: number) => ((y * WIDTH + x) * 4 + 3);
      expect(rgba[alphaAt(0, 0)]).toBe(0);
      expect(rgba[alphaAt(WIDTH - 1, 0)]).toBe(0);
      expect(rgba[alphaAt(0, HEIGHT - 1)]).toBe(0);
      expect(rgba[alphaAt(WIDTH - 1, HEIGHT - 1)]).toBe(0);
      // The rounded edges must carry antialiased (0<a<255) pixels.
      expect(rgba.some((v, i) => i % 4 === 3 && v > 0 && v < 255)).toBe(true);
      // Real ink, fully opaque interior, and fully opaque max alpha.
      expect(rgba.some((v, i) => i % 4 === 0 && v > 200), font).toBe(true);
      expect(rgba.reduce((m, v, i) => (i % 4 === 3 && v > m ? v : m), 0)).toBe(255);
    });
  }

  it('pins the density class the compositor actually picks at a large and the default-shipped title size', async () => {
    const style = (font: BannerFont, size: number) =>
      ({ ...bannerTextDefaults, font, fontSize: size, fontWeight: bannerFontNativeWeight(font), shadowOpacity: 0, outline: 0 });

    // Large title: script and display faces must both use the 144 atlas.
    const LARGE_SIZE: Partial<Record<BannerFont, number>> = { oswald: 103, sans: 103, caveat: 68, greatvibes: 54 };
    for (const font of ['caveat', 'greatvibes', 'oswald', 'sans'] as BannerFont[]) {
      const large = await measureBannerText(NAME, WIDTH - 120, 220, style(font, LARGE_SIZE[font]!));
      expect(large.glyphLines[0].every((g) => g.density === 144), `${font}@large`).toBe(true);
    }

    // Default-shipped title size is height*0.12 = 38 for a 320px canvas.
    // The documented thresholds mean: script face >= 32 -> 144, other face >= 64 -> 144.
    // So a script *name* at the default size is sharp (144), while a
    // non-script name at the default size is intentionally the coarser base
    // 48 atlas. This is by design, not a defect; the fixture just records it.
    const scriptAtDefault = await measureBannerText(NAME, WIDTH - 120, 220, style('caveat', 38));
    expect(scriptAtDefault.glyphLines[0].every((g) => g.density === 144)).toBe(true);
    const sansAtDefault = await measureBannerText(NAME, WIDTH - 120, 220, style('sans', 38));
    expect(sansAtDefault.glyphLines[0].every((g) => g.density === 48)).toBe(true);

    console.log(
      `[QA] density pinned at default-shipped title size (38px): caveat=144 sans=48; large-size faces all=144`,
    );
  });

  it('keeps cross-face ink coverage in a healthy band at the 144 atlas (diagnostic, not a sharpness gate)', async () => {
    const captures = await Promise.all(LARGE_CASES.map(async (c) => ({ c, cap: await renderCapture(c.font, c.fontSize) })));
    const script = captures.filter(({ c }) => c.script).map(({ cap }) => cap.inkPixels);
    const display = captures.filter(({ c }) => !c.script).map(({ cap }) => cap.inkPixels);
    for (const s of script) for (const d of display) {
      const ratio = s / d;
      // Script faces have thinner strokes; a wildly off ratio would indicate a
      // density or compositing regression. Warn-only; the hard invariant is
      // already the byte-exact round-trip above.
      if (ratio < 0.15 || ratio > 4) console.warn(`[QA] ink ratio script/display ${ratio.toFixed(3)} outside typical band`);
      expect(s).toBeGreaterThan(0);
    }
    console.log(
      '[QA] cross-face ink@144:',
      captures.map(({ c, cap }) => `${c.font}@${c.fontSize}=${cap.inkPixels}`).join(' | '),
    );
  });
});
