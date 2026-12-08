import { describe, expect, it } from 'vitest';
import { COLOR_PALETTE_MAX_HEIGHT, COLOR_PALETTE_WIDTH, colorPaletteInk, colorPaletteLayout } from '../shared/color-palette-layout';
import { DEFAULT_COLOR_PALETTE_STYLE, type ColorRoleGroupSettings } from '../shared/color-roles';
import { renderColorPalettePageWebp } from '../worker/lib/color-palette-render';
import { decodeBannerWebp } from './banner-webp-helpers';

const settings: ColorRoleGroupSettings = {
  title: 'Server swatches',
  description: '',
  channelId: '',
  transportMode: 'select',
  allowDeselect: true,
  singleChoice: true,
  paletteStyle: {
    ...DEFAULT_COLOR_PALETTE_STYLE,
    columns: 1,
    density: 'comfortable',
    showHex: true,
    swatchAppearance: 'filled',
  },
  options: Array.from({ length: 25 }, (_, index) => ({
    roleId: String(195000000000000200n + BigInt(index)),
    label: `Color ${index + 1}`,
    colorHexSnapshot: index === 24 ? '#1a2b3c' : '#da55ce',
    roleColorStyle: 'solid',
  })),
};

describe('Color Roles full-width palette artwork', () => {
  it('fits the maximum legacy page without clipping a final swatch', async () => {
    const page = colorPaletteLayout(settings.paletteStyle, 25);
    const rendered = await renderColorPalettePageWebp({ settings, pageIndex: 0 });
    expect(rendered.width).toBe(COLOR_PALETTE_WIDTH);
    expect(rendered.height).toBe(page.height);
    expect(rendered.height).toBeLessThanOrEqual(COLOR_PALETTE_MAX_HEIGHT);
    expect(page.columns).toBe(3);
    expect(new TextDecoder().decode(rendered.bytes.subarray(8, 16))).toBe('WEBPVP8L');

    const pixels = await decodeBannerWebp(rendered.bytes);
    expect([pixels.width, pixels.height]).toEqual([rendered.width, rendered.height]);
    const x = page.padX + page.tileWidth - 10;
    const y = page.padY + page.headerHeight + 8 * (page.tileHeight + page.rowGap) + Math.floor(page.tileHeight / 2);
    const pos = (y * pixels.width + x) * 4;
    expect([...pixels.rgba.subarray(pos, pos + 4)]).toEqual([26, 43, 60, 255]);
  });

  it('renders four tall columns and preserves the final swatch at full resolution', async () => {
    const wideSettings: ColorRoleGroupSettings = { ...settings, transportMode: 'buttons', paletteStyle: { ...settings.paletteStyle, columns: 4, colorsPerPage: '10', showNumbers: false, buttonLabelMode: 'number' } };
    const shape = colorPaletteLayout(wideSettings.paletteStyle, 10);
    expect(shape.columns).toBe(4);
    expect(shape.tileHeight).toBeGreaterThan(90);
    expect(colorPaletteLayout(wideSettings.paletteStyle, 25).columns).toBe(4);
    const image = await renderColorPalettePageWebp({ settings: wideSettings, pageIndex: 0 });
    expect([image.width, image.height]).toEqual([1024, shape.height]);
    const data = await decodeBannerWebp(image.bytes);
    const x = shape.padX + (shape.tileWidth + shape.colGap) + 10;
    const y = shape.padY + shape.headerHeight + 2 * (shape.tileHeight + shape.rowGap) + 18;
    const pos = (y * data.width + x) * 4;
    expect([...data.rgba.subarray(pos, pos + 4)]).toEqual([218, 85, 206, 255]);
  });

  it('fills the screenshot-sized Discord gallery without stretching short pages or clipping the last swatch', async () => {
    const fit: ColorRoleGroupSettings = { ...settings, paletteStyle: { ...settings.paletteStyle, columns: 4, artworkShape: 'tall' } };
    const layout = colorPaletteLayout(fit.paletteStyle, 25);
    const shortLayout = colorPaletteLayout(fit.paletteStyle, 4);
    expect(layout.columns).toBe(4);
    expect(shortLayout.tileHeight).toBe(layout.tileHeight);
    expect(shortLayout.height).toBeLessThan(layout.height / 2);

    // Screenshot had ~694px available width and ~855px maximum display height.
    // This tests the geometry, not a guarantee about every Discord client.
    const viewportWidth = 694;
    const viewportHeight = 855;
    const visibleWidth = (width: number, height: number) => Math.min(viewportWidth, viewportHeight * width / height);
    expect(visibleWidth(512, 1536)).toBeLessThan(300);
    expect(visibleWidth(layout.width, layout.height)).toBe(viewportWidth);
    for (const swatchAppearance of ['chip', 'filled'] as const) {
      for (const columns of [1, 2, 3, 4, 'auto'] as const) {
        const dense = colorPaletteLayout({ ...fit.paletteStyle, columns, swatchAppearance }, 25);
        expect(dense.height / dense.width).toBeLessThanOrEqual(1.15);
      }
    }

    const rendered = await renderColorPalettePageWebp({ settings: fit, pageIndex: 0 });
    expect([rendered.width, rendered.height]).toEqual([768, layout.height]);
    const { rgba } = await decodeBannerWebp(rendered.bytes);
    const x = layout.padX + layout.tileWidth - 10;
    const y = layout.padY + layout.headerHeight + 6 * (layout.tileHeight + layout.rowGap) + 12;
    const offset = (y * rendered.width + x) * 4;
    expect([...rgba.subarray(offset, offset + 4)]).toEqual([26, 43, 60, 255]);
  });
  it('centers a partial row without stretching or adding any tiles', async () => {
    const balanced: ColorRoleGroupSettings = { ...settings, options: settings.options.slice(0, 3),
      paletteStyle: { ...settings.paletteStyle, columns: 4, balanceRows: true } };
    const layout = colorPaletteLayout(balanced.paletteStyle, balanced.options.length);
    const rendered = await renderColorPalettePageWebp({ settings: balanced, pageIndex: 0 });
    const { rgba } = await decodeBannerWebp(rendered.bytes);
    const y = layout.padY + layout.headerHeight + 11;
    const pixel = (x: number) => [...rgba.subarray((y * rendered.width + x) * 4, (y * rendered.width + x) * 4 + 4)];
    expect(pixel(layout.padX + 10)).not.toEqual([218, 85, 206, 255]);
    expect(pixel(layout.padX + Math.floor((layout.tileWidth + layout.colGap) / 2) + 10)).toEqual([218, 85, 206, 255]);
  });

  it('uses the requested columns on smaller pages and contrasts text against each solid fill', () => {
    expect(colorPaletteLayout(settings.paletteStyle, 8).columns).toBe(1);
    expect(colorPaletteInk('#000000')).toBe('#FFFFFF');
    expect(colorPaletteInk('#ffffff')).toBe('#000000');
    expect(colorPaletteInk('#1a2b3c')).toBe('#FFFFFF');
    expect(colorPaletteInk('#ff0000')).toBe('#000000');
  });
});